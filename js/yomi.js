import { toHira, isKana, numToKana, latinToKana } from "./kana.js";

// kuromoji の結果 → [表記, よみ, 文節の頭か]
export function shape(raw) {
  const merged = [];
  for (const [s, r, pos, d1] of raw) {
    const num = /^[0-9０-９]+$/.test(s), last = merged[merged.length - 1];
    if (num && last && last.num) { last.s += s; continue; }
    merged.push({ s, r, pos, d1, num });
  }
  const out = []; let prevHead = false;
  for (const { s, r, pos, d1, num } of merged) {
    let k = "";
    if (num) k = numToKana(s);
    else if (r && r !== "*") k = toHira(r);
    else if (isKana(s)) k = toHira(s);
    else if (/^[A-Za-zＡ-Ｚａ-ｚ]+$/.test(s)) k = latinToKana(s);
    else k = [...s].filter(isKana).map(toHira).join("");
    k = k.replace(/[^\u3041-\u3096ー]/g, "");
    const dep = /^(助詞|助動詞|記号)$/.test(pos) || /^(接尾|非自立)$/.test(d1);
    const head = !!k && !dep && !(prevHead === "接頭詞");
    if (k) prevHead = pos;
    out.push([s, k, head ? 1 : 0]);
  }
  const f = out.find(t => t[1]); if (f) f[2] = 1;
  return out;
}
let worker = null, seq = 0; const wait = new Map();
export function tokenize(texts) {
  if (!worker) {
    worker = new Worker(new URL("./yomi-worker.js", import.meta.url));
    worker.onmessage = ({ data }) => { if (data.error) { worker?.terminate(); worker = null; for (const [i, x] of wait) if (i !== data.id) { wait.delete(i); x.ng(new Error(data.error)); } } const w = wait.get(data.id); wait.delete(data.id); data.error ? w.ng(new Error(data.error)) : w.ok(data.out.map(shape)); };
    worker.onerror = e => { for (const w of wait.values()) w.ng(new Error(e.message || "よみがな辞書を読み込めません")); wait.clear(); worker = null; };
  }
  const id = ++seq;
  return new Promise((ok, ng) => { wait.set(id, { ok, ng }); worker.postMessage({ id, texts }); });
}
export const kanaOf = async text => (await tokenize([text]))[0].map(t => t[1]).join("");
// （笑って）のような指示はセリフの判定から外す
export const spoken = text => text.replace(/[（(][^）)]*[）)]/g, "").trim();
