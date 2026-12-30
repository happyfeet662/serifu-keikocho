// 覚えた段階に合わせた難しさ（DOMに触らない）
import { plain } from "./kana.js";

export const LEVELS = [
  { n: 1, name: "はじめて", hide: "1か所だけかくす", cards: "2枚・見分けやすい" },
  { n: 2, name: "なれてきた", hide: "半分弱をかくす", cards: "3枚" },
  { n: 3, name: "だいたい", hide: "半分以上をかくす", cards: "4枚" },
  { n: 4, name: "もう少し", hide: "最初の言葉だけ見せる", cards: "4枚・似たセリフ" },
  { n: 5, name: "本番", hide: "全部かくす", cards: "5枚・一部だけ違う偽物入り" },
];
// rec.c = いま言えている段階（0〜5）
export const levelOf = (r, setting) => (setting === "auto" ? Math.min(5, (r?.c || 0) + 1) : +setting);
export function record(r = { ok: 0, ng: 0 }, lv, good) {
  r.last = good ? 1 : 0; good ? r.ok++ : r.ng++;
  r.c = good ? Math.max(r.c || 0, lv) : Math.max(0, Math.min(r.c || 0, lv - 1));
  return r;
}

const word = t => /[\p{L}\p{N}]/u.test(t);
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// 見せておく語の番号。文節（自立語＋助詞など）ごとにかくす
export function visible(tokens, lv) {
  const open = new Set(), groups = [];
  tokens.forEach((t, k) => { if (!word(t[0])) return; if (t[2] || !groups.length) groups.push([k]); else groups[groups.length - 1].push(k); });
  if (lv >= 5 || !groups.length) return open;
  if (lv === 4) { if (groups.length > 1) open.add(groups[0][0]); return open; }
  const n = lv === 1 ? 1 : Math.max(1, Math.min(groups.length, Math.round(groups.length * (lv === 2 ? 0.45 : 0.65))));
  const hide = new Set(shuffle(groups.map((_, i) => i)).slice(0, n));
  groups.forEach((g, i) => g.forEach((k, j) => { if (!hide.has(i) || (lv === 1 && j > 0)) open.add(k); }));
  return open;
}

const pairs = s => { const p = plain(s), o = new Set(); for (let i = 0; i < p.length - 1; i++) o.add(p.slice(i, i + 2)); return o; };
export function similar(a, b) {
  const x = pairs(a), y = pairs(b); let n = 0; for (const v of x) if (y.has(v)) n++;
  return (x.size + y.size ? (2 * n) / (x.size + y.size) : 0) + (plain(a).slice(0, 2) === plain(b).slice(0, 2) ? 0.3 : 0) - Math.min(1, Math.abs(a.length - b.length) / Math.max(a.length, b.length)) * 0.5;
}
// 語尾や助詞をひとつだけ変えた偽物
const SWAP = [["ませんでした", "ません"], ["ました", "ます"], ["でした", "です"], ["だった", "だ"], ["なかった", "ない"], ["ください", "くれ"], ["だよ", "だね"], ["ですよ", "ですね"], ["だろう", "だよな"], ["でしょう", "ですか"], ["けど", "から"], ["のに", "ので"], ["俺", "僕"], ["私", "俺"], ["あなた", "お前"], ["これ", "それ"], ["この", "その"], ["ここ", "そこ"], ["もう", "まだ"], ["全部", "少し"], ["絶対", "きっと"], ["みんな", "誰か"], ["には", "では"], ["まで", "から"], ["は", "が"], ["を", "も"], ["に", "へ"], ["よ", "ね"], ["な", "ね"]];
export function fakes(text, max) {
  const out = [], head = text.slice(0, 58), rest = text.slice(58);
  for (const [a, b] of SWAP) for (const [x, y] of [[a, b], [b, a]]) {
    // 1文字の助詞は語の途中を壊しやすいので、漢字・カタカナのすぐ後か、文末だけ
    const re = x.length > 1 ? new RegExp(x) : new RegExp(/[よねな]/.test(x) ? `(?<=[\\u3041-\\u30ff\\u4e00-\\u9fff])${x}(?=[。、！？…]|$)` : `(?<=[\\u30a1-\\u30ff\\u4e00-\\u9fff])${x}(?=[\\u30a1-\\u30ff\\u4e00-\\u9fff、])`);
    if (!re.test(head)) continue;
    const v = head.replace(re, y) + rest;
    if (plain(v) !== plain(text) && !out.includes(v)) out.push(v);
    if (out.length >= max * 3) break;
  }
  return shuffle(out).slice(0, max);
}

// カードに並べる文。line は答え、pool は { text, mine }
export function choices(text, pool, lv) {
  const total = [2, 3, 4, 4, 5][lv - 1], seen = new Set([plain(text)]), out = [];
  const add = t => { const k = plain(t); if (k && !seen.has(k) && out.length < total - 1) { seen.add(k); out.push(t); } };
  if (lv === 5) fakes(text, 2).forEach(add);
  const score = p => {
    const s = similar(text, p.text), r = Math.random() * 0.35;
    if (lv === 1) return -s * 2 + (p.mine ? 0 : 0.4) + r - (p.text.length < 3 ? 1 : 0);
    if (lv <= 3) return (p.mine ? 0.6 : 0) - Math.abs(p.text.length - text.length) * 0.02 + r + (lv === 3 ? s * 0.3 : -s * 0.5);
    return s * 1.5 + (p.mine ? 0.3 : 0) + r * 0.5;
  };
  pool.map(p => [score(p), p.text]).sort((a, b) => b[0] - a[0]).forEach(p => add(p[1]));
  return shuffle([text, ...out]);
}
