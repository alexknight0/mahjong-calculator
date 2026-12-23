// Keeps sessions and photos in step with Firestore (project mahjong-calc-2a36da) when signed in
// with Google. The app works fully without it: everything is saved locally first, and this just
// copies changes both ways. Firebase is loaded on demand, so a blocked gstatic can't break the app.
//
// Data (only the signed-in person can read or write their own folder, see firestore.rules):
//   users/{uid}/sessions/{id} = { json, updated, mode }   whole session, last writer wins
//   users/{uid}/photos/{id}   = { data: Bytes, size }     one JPEG under 1 MiB

import { getBlob, putBlob } from "./photos.js";

const FB = "https://www.gstatic.com/firebasejs/13.0.0/";
const CONFIG = {
  apiKey: "AIzaSyBnPujwtAvOAgECs2BM3lR-reJF3TILQWM",
  authDomain: "mahjong-calc-2a36da.firebaseapp.com",
  projectId: "mahjong-calc-2a36da",
  appId: "1:872683696405:web:8fe48bee9139716cfff91c",
};
const UPLOADED = "mahjong-calculator.uploaded"; // photo ids known to be in the cloud
const DELETES = "mahjong-calculator.photo-deletes"; // photo ids still to delete in the cloud
// Re-read a little before the newest change seen, in case another device's clock runs slow.
const OVERLAP_MS = 10 * 60 * 1000;

let h; // handlers from the app
let A; // firebase-auth module
let F; // firebase-firestore-lite module
let auth;
let db;
let user = null;
let status = { state: "loading" };
let timer;
let running = false;
let again = false;
const inflight = new Map();

const readSet = (k) => new Set(JSON.parse(localStorage.getItem(k) || "[]"));
const writeSet = (k, s) => localStorage.setItem(k, JSON.stringify([...s]));

function setStatus(state, extra = {}) {
  status = { state, email: user?.email || "", ...extra };
  h.onStatus(status);
}
export const getStatus = () => status;

export async function initSync(handlers) {
  h = handlers;
  try {
    const [app, authMod, fs] = await Promise.all([
      import(FB + "firebase-app.js"),
      import(FB + "firebase-auth.js"),
      import(FB + "firebase-firestore-lite.js"),
    ]);
    A = authMod;
    F = fs;
    const fbApp = app.initializeApp(CONFIG);
    // localStorage persistence: the default IndexedDB one is shared by every site on this origin.
    auth = A.initializeAuth(fbApp, { persistence: A.browserLocalPersistence, popupRedirectResolver: A.browserPopupRedirectResolver });
    db = F.getFirestore(fbApp);
  } catch (e) {
    console.warn("sync unavailable:", e);
    setStatus("off", { message: "Sync couldn't load (offline?)." });
    return;
  }
  setStatus("signedout");
  A.onAuthStateChanged(auth, (u) => {
    user = u;
    if (!u) return setStatus("signedout");
    setStatus("syncing");
    request(0);
  });
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && request(300));
  window.addEventListener("online", () => request(300));
  setInterval(() => document.visibilityState === "visible" && request(0), 60000);
}

export function signIn() {
  return A.signInWithPopup(auth, new A.GoogleAuthProvider()).catch((e) => {
    if (e.code === "auth/popup-closed-by-user" || e.code === "auth/cancelled-popup-request") return;
    setStatus("error", { message: `Sign-in failed: ${e.message}` });
  });
}
export const signOut = () => A.signOut(auth);

// Ask for a sync soon (changes arrive in bursts, so wait a moment).
export function request(delay = 1500) {
  if (!user) return;
  clearTimeout(timer);
  timer = setTimeout(run, delay);
}

async function run() {
  if (!user) return;
  if (running) {
    again = true;
    return;
  }
  running = true;
  setStatus("syncing");
  try {
    await pass();
    setStatus("ok", { at: Date.now() });
  } catch (e) {
    console.warn("sync:", e);
    if (e.code === "permission-denied") {
      setStatus("denied", { message: `${user.email} doesn't have access to sync. Sign out and use an account that's been given access.` });
    } else {
      setStatus("error", { message: navigator.onLine ? `Sync failed: ${e.message}` : "Offline. Will sync when you're back online." });
    }
  } finally {
    running = false;
    if (again) {
      again = false;
      request(500);
    }
  }
}

async function pass() {
  const uid = user.uid;

  // 1. Pull sessions changed elsewhere.
  const last = h.getLastPull();
  const snap = await F.getDocs(F.query(F.collection(db, "users", uid, "sessions"), F.where("updated", ">", Math.max(0, last - OVERLAP_MS))));
  let newest = last;
  let changed = false;
  snap.forEach((d) => {
    const r = d.data();
    newest = Math.max(newest, r.updated);
    try {
      if (h.applyRemote(JSON.parse(r.json))) changed = true;
    } catch (e) {
      console.warn("bad remote session", d.id, e);
    }
  });
  h.setLastPull(newest);

  // 2. Push sessions changed here.
  for (const s of h.dirty()) {
    const { synced, ...plain } = s; // `synced` only means something on this device
    void synced;
    await F.setDoc(F.doc(db, "users", uid, "sessions", s.id), { json: JSON.stringify(plain), updated: s.updated, mode: s.mode });
    h.markSynced(s.id, s.updated);
  }

  // 3. Delete photos removed here, then upload new ones.
  const dels = readSet(DELETES);
  for (const id of [...dels]) {
    await F.deleteDoc(F.doc(db, "users", uid, "photos", id));
    dels.delete(id);
    writeSet(DELETES, dels);
  }
  const up = readSet(UPLOADED);
  for (const id of h.photoIds()) {
    if (up.has(id)) continue;
    const blob = await getBlob(id);
    if (!blob) continue;
    const data = F.Bytes.fromUint8Array(new Uint8Array(await blob.arrayBuffer()));
    await F.setDoc(F.doc(db, "users", uid, "photos", id), { data, size: blob.size });
    up.add(id);
    writeSet(UPLOADED, up);
  }

  if (changed) h.onRemoteChange();
}

// A photo this device doesn't have yet (added on another device): fetch it from the cloud.
export function fetchPhoto(id) {
  if (!user) return Promise.resolve(null);
  if (!inflight.has(id)) {
    inflight.set(id, (async () => {
      try {
        const d = await F.getDoc(F.doc(db, "users", user.uid, "photos", id));
        if (!d.exists()) return null;
        const blob = new Blob([d.data().data.toUint8Array()], { type: "image/jpeg" });
        await putBlob(id, blob);
        const up = readSet(UPLOADED);
        up.add(id);
        writeSet(UPLOADED, up);
        return blob;
      } catch (e) {
        console.warn("photo fetch:", e);
        return null;
      } finally {
        inflight.delete(id);
      }
    })());
  }
  return inflight.get(id);
}

// A photo deleted here must go from the cloud too (possibly later, if offline now).
export function deletePhoto(id) {
  const dels = readSet(DELETES);
  dels.add(id);
  writeSet(DELETES, dels);
  const up = readSet(UPLOADED);
  up.delete(id);
  writeSet(UPLOADED, up);
  request();
}
