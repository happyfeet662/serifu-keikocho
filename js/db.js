// 端末の中だけに保存する（IndexedDB）
let dbp;
function open() {
  return dbp ||= new Promise((ok, ng) => {
    const r = indexedDB.open("serifu", 1);
    r.onupgradeneeded = () => { r.result.createObjectStore("scripts", { keyPath: "id" }); r.result.createObjectStore("crops"); r.result.createObjectStore("records"); };
    r.onsuccess = () => { r.result.onclose = () => (dbp = null); r.result.onversionchange = () => { r.result.close(); dbp = null; }; ok(r.result); }; r.onerror = () => { dbp = null; ng(r.error); };
  });
}
async function tx(store, mode, fn, again = true) {
  const db = await open(); let t;
  // iPhoneでは、しばらく裏に回すと保存先との接続が切れることがある
  try { t = db.transaction(store, mode); } catch (e) { if (!again) throw e; dbp = null; return tx(store, mode, fn, false); }
  return new Promise((ok, ng) => { const q = fn(t.objectStore(store)); t.oncomplete = () => ok(q?.result); t.onerror = t.onabort = () => ng(t.error); });
}
export const all = () => tx("scripts", "readonly", s => s.getAll());
export const get = (st, k) => tx(st, "readonly", s => s.get(k));
export const put = (st, v, k) => tx(st, "readwrite", s => (k === undefined ? s.put(v) : s.put(v, k)));
export const del = (st, k) => tx(st, "readwrite", s => s.delete(k));
const DEF = { mode: "flick", unit: "scene", pace: "fast", level: "auto", strict: "normal", flick: "all", theme: "auto" };
export const settings = Object.assign({}, DEF, (() => { try { return JSON.parse(localStorage.getItem("serifu:settings")) || {}; } catch { return {}; } })());
export function setting(k, v) { settings[k] = v; try { localStorage.setItem("serifu:settings", JSON.stringify(settings)); } catch {} }
export const uid = () => Math.random().toString(36).slice(2, 10);
