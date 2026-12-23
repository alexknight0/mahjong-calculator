"""Two fake devices sharing one fake Firestore: sessions and photos sync, edits and deletes arrive.
Firebase modules are replaced by in-memory fakes that talk to a Python dict (shared by both pages)."""
import base64, functools, http.server, json, pathlib, threading
from playwright.sync_api import sync_playwright
from PIL import Image

root = pathlib.Path(__file__).resolve().parent.parent
out = pathlib.Path.home() / ".tmp"
handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(root))
handler.log_message = lambda *a, **k: None
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
threading.Thread(target=srv.serve_forever, daemon=True).start()
url = f"http://127.0.0.1:{srv.server_port}/"

CLOUD = {}  # path -> data

FAKE_APP = "export const initializeApp = (c) => ({ c });"
FAKE_AUTH = """
export const browserLocalPersistence = {}, browserPopupRedirectResolver = {};
export class GoogleAuthProvider {}
const U = { uid: 'u1', email: 'alex@example.com' };
let cb = null;
export const initializeAuth = () => ({});
export const onAuthStateChanged = (a, f) => { cb = f; setTimeout(() => f(localStorage.getItem('fake-signed-in') ? U : null), 0); };
export const signInWithPopup = async () => { localStorage.setItem('fake-signed-in', '1'); cb(U); };
export const signOut = async () => { localStorage.removeItem('fake-signed-in'); cb(null); };
"""
FAKE_FS = """
const enc = (v) => v instanceof Bytes ? { __bytes: v.b64 } : v;
const dec = (v) => v && v.__bytes ? Bytes.fromBase64(v.__bytes) : v;
export class Bytes {
  constructor(b64) { this.b64 = b64; }
  static fromUint8Array(a) { let s = ''; for (const c of a) s += String.fromCharCode(c); return new Bytes(btoa(s)); }
  static fromBase64(b) { return new Bytes(b); }
  toUint8Array() { return Uint8Array.from(atob(this.b64), (c) => c.charCodeAt(0)); }
}
export const getFirestore = () => ({});
export const collection = (db, ...p) => ({ path: p.join('/') });
export const doc = (db, ...p) => ({ path: p.join('/') });
export const where = (f, op, v) => ({ f, op, v });
export const query = (c, w) => ({ ...c, w });
const wrap = (path, d) => ({ id: path.split('/').pop(), exists: () => d != null, data: () => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, dec(v)])) });
export const getDocs = async (q) => {
  const rows = JSON.parse(await window.cloud_list(q.path, q.w.v));
  return { forEach: (fn) => rows.forEach(([p, d]) => fn(wrap(p, d))) };
};
export const getDoc = async (r) => { const d = JSON.parse(await window.cloud_get(r.path)); return wrap(r.path, d); };
export const setDoc = (r, d) => window.cloud_set(r.path, JSON.stringify(Object.fromEntries(Object.entries(d).map(([k, v]) => [k, enc(v)]))));
export const deleteDoc = (r) => window.cloud_del(r.path);
"""

def cloud_list(col, minv):
    rows = [[p, d] for p, d in CLOUD.items() if p.startswith(col + "/") and "/" not in p[len(col) + 1:] and d.get("updated", 0) > minv]
    return json.dumps(rows)

def serve(body):
    return lambda route: route.fulfill(body=body, content_type="text/javascript")

def device(browser):
    ctx = browser.new_context(viewport={"width": 390, "height": 844})
    ctx.expose_function("cloud_list", cloud_list)
    ctx.expose_function("cloud_get", lambda p: json.dumps(CLOUD.get(p)))
    ctx.expose_function("cloud_set", lambda p, d: CLOUD.__setitem__(p, json.loads(d)))
    ctx.expose_function("cloud_del", lambda p: CLOUD.pop(p, None) and None)
    for name, body in (("firebase-app", FAKE_APP), ("firebase-auth", FAKE_AUTH), ("firebase-firestore-lite", FAKE_FS)):
        ctx.route(f"**/{name}.js", serve(body))
    ctx.route("**/cdn.jsdelivr.net/**", lambda r: r.abort())
    ctx.add_init_script("if (location.search.includes('signed')) localStorage.setItem('fake-signed-in','1')")
    pg = ctx.new_page()
    errors = []
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.on("dialog", lambda d: d.accept())
    return pg, errors

def scores(pg):
    return pg.locator(".seat .score").all_inner_texts()

def wait_synced(pg):
    pg.wait_for_function("document.querySelector('#sync').dataset.state === 'ok'")

img = out / "mj-sync-photo.jpg"
Image.new("RGB", (2400, 1600), (30, 90, 200)).save(img)

with sync_playwright() as p:
    b = p.chromium.launch()

    # old-format save is migrated and then synced
    a, errs_a = device(b)
    a.goto(url + "README.md?signed")  # same origin, but not the app, so nothing overwrites the seeded save
    old = {"mode": "hk", "hk": {"names": ["A", "B", "C", "D"], "scores": [8, 0, -8, 0], "history": [{"text": "A won", "deltas": [8, 0, -8, 0], "before": "{}"}], "settings": {"limit": 10}},
           "ri": {"names": ["A", "B", "C", "D"], "start": 25000, "scores": [25000] * 4, "idx": 0, "honba": 0, "sticks": 0, "history": []},
           "past": {"hk": [], "ri": []}}
    a.evaluate("s => localStorage.setItem('mahjong-calculator.state.v1', s)", json.dumps(old))
    a.goto(url + "?signed")
    wait_synced(a)
    assert scores(a) == ["8", "0", "-8", "0"], scores(a)
    assert any(k.startswith("users/u1/sessions/") for k in CLOUD), CLOUD.keys()

    # photo added on A reaches the cloud
    with a.expect_file_chooser() as fc:
        a.click("#add-photo")
    fc.value.set_files(str(img))
    a.wait_for_selector("#photos .ph")
    a.wait_for_timeout(2500)
    wait_synced(a)
    assert any(k.startswith("users/u1/photos/") for k in CLOUD), list(CLOUD)

    # device B (empty, signed in) gets the hand and the photo
    bdev, errs_b = device(b)
    bdev.goto(url + "?signed")
    bdev.wait_for_function("document.querySelectorAll('.seat .score')[0].innerText === '8'")
    assert bdev.locator("#photos .ph").count() == 1
    bdev.wait_for_function("getComputedStyle(document.querySelector('#photos .ph')).backgroundImage.startsWith('url(\"blob')")

    # B adds a hand; A gets it when it looks again
    bdev.click("#add"); bdev.click("[data-set=winner][data-val='3']"); bdev.click("[data-set=discarder][data-val='0']"); bdev.click("[data-act=save]")
    bdev.wait_for_timeout(2500); wait_synced(bdev)
    a.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
    a.wait_for_function("document.querySelectorAll('.seat .score')[3].innerText !== '0'", timeout=8000)
    assert scores(a) == scores(bdev), (scores(a), scores(bdev))

    # B deletes the session; A drops it and its photo
    bdev.click("#menu"); bdev.click("#new-game")  # finish it, so it can be deleted
    bdev.click("#open-sessions"); bdev.click(".sessions button >> nth=0"); bdev.click("#session-delete")
    bdev.wait_for_timeout(2500); wait_synced(bdev)
    assert not any(k.startswith("users/u1/photos/") for k in CLOUD), list(CLOUD)
    a.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
    a.wait_for_function("[...document.querySelectorAll('.seat .score')].every((e) => e.innerText === '0')", timeout=8000)
    assert a.locator("#photos .ph").count() == 0

    # signed-out device keeps working and shows the sign-in state
    c, errs_c = device(b)
    c.goto(url)
    c.wait_for_function("document.querySelector('#sync').dataset.state === 'signedout'")
    c.click("#sync"); c.wait_for_timeout(600); c.screenshot(path=str(out / "mj-sync-account.png"))
    assert "Sign in with Google" in c.inner_text("#account-body")
    for errs in (errs_a, errs_b, errs_c):
        assert not errs, errs
    b.close()
print("sync ok")
