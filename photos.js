// Photos live in this browser's IndexedDB (localStorage is too small). sync.js copies them to
// Firestore when signed in. IndexedDB database names are shared by every site on
// alexknight0.github.io, hence the prefix.

const dbReady = new Promise((resolve, reject) => {
  const req = indexedDB.open("mahjong-calculator", 1);
  req.onupgradeneeded = () => req.result.createObjectStore("photos");
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

async function idb(mode, fn) {
  const db = await dbReady;
  return new Promise((resolve, reject) => {
    const tx = db.transaction("photos", mode);
    const req = fn(tx.objectStore("photos"));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
  });
}

export const getBlob = (id) => idb("readonly", (st) => st.get(id));
export const putBlob = (id, blob) => idb("readwrite", (st) => st.put(blob, id));
export const delBlob = (id) => idb("readwrite", (st) => st.delete(id));

// A Firestore document holds at most 1 MiB, so a photo is shrunk (1600 px, then smaller and
// lower quality if it still doesn't fit in 800 KB).
const MAX_BYTES = 800 * 1024;

export async function shrink(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  let edge = 1600;
  let quality = 0.85;
  for (;;) {
    const k = Math.min(1, edge / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error("encode"))), "image/jpeg", quality));
    if (blob.size <= MAX_BYTES || edge <= 600) return blob;
    edge = Math.round(edge * 0.8);
    quality = Math.max(0.6, quality - 0.05);
  }
}
