// 役名の表記ゆれ（斉藤／斎藤 など）を見つける
import { editDistance } from "./structure.js";
import { toHira } from "./kana.js";
import { tokenize } from "./yomi.js";

const base = s => toHira(s.normalize("NFKC")).replace(/[\s　・.．]/g, "").replace(/[ーｰ―—‐-]/g, "ー").toLowerCase();
const glyphs = new Map();
function glyph(ch) {
  if (glyphs.has(ch)) return glyphs.get(ch);
  const n = 24, c = document.createElement("canvas"); c.width = c.height = n;
  const g = c.getContext("2d", { willReadFrequently: true });
  g.fillStyle = "#fff"; g.fillRect(0, 0, n, n); g.fillStyle = "#000"; g.font = `${n}px "Hiragino Sans","Noto Sans JP",sans-serif`; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(ch, n / 2, n / 2 + 1);
  const d = g.getImageData(0, 0, n, n).data, v = Array.from({ length: n * n }, (_, i) => 255 - d[i * 4]), m = v.reduce((a, b) => a + b, 0) / v.length;
  const out = v.map(x => x - m); glyphs.set(ch, out); return out;
}
// 1 に近いほど似た形
export function lookAlike(a, b) {
  const x = glyph(a), y = glyph(b); let p = 0, q = 0, r = 0;
  for (let i = 0; i < x.length; i++) { p += x[i] * y[i]; q += x[i] * x[i]; r += y[i] * y[i]; }
  return p / Math.sqrt(q * r || 1);
}
// 「男A・男B」「兄・弟」のように、1文字違いでも別人を表す字
const APART = /[0-9a-z一二三四五六七八九十甲乙丙丁男女父母兄弟姉妹子親夫妻娘息老若大小上下前後]/;

// 続けて言い合っている2人は別の役とみなす
function talk(scenes, a, b) {
  let n = 0;
  for (const s of scenes) { let p = null; for (const l of s.lines) if (l.type === "line") { if ((p === a && l.who === b) || (p === b && l.who === a)) n++; p = l.who; } }
  return n;
}

export async function findVariants(scenes, counts, no = []) {
  counts = counts.filter(c => c[0] && c[0] !== "？");
  const names = counts.map(c => c[0]), out = [];
  let read = new Map();
  try {
    const t = await Promise.race([tokenize(names), new Promise((_, ng) => setTimeout(ng, 6000))]);
    names.forEach((n, i) => { if (t[i].every(x => x[1])) read.set(n, t[i].map(x => x[1]).join("")); });
  } catch {}
  for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
    const a = names[i], b = names[j];
    if (no.includes([a, b].sort().join("|"))) continue;
    const x = base(a), y = base(b), A = [...x], B = [...y], len = Math.min(A.length, B.length);
    let hit = x === y;
    if (!hit && len > 1 && editDistance(x, y) === 1) {
      if (A.length === B.length) {
        const k = A.findIndex((c, n) => c !== B[n]);
        if (!APART.test(A[k]) && !APART.test(B[k])) hit = lookAlike(A[k], B[k]) > 0.5 || (read.has(a) && read.get(a) === read.get(b)) || len >= 4;
      } else if (len >= 3) { // 「えりな」「えりなー」
        const l = A.length > B.length ? A : B, s = l === A ? B : A, k = l.findIndex((c, n) => c !== s[n]);
        hit = !APART.test(l[k]) && !/[声達役]/.test(l[k]);
      }
    } else if (!hit && len > 1 && read.has(a) && read.get(a) === read.get(b) && /[一-龯]/.test(a + b)) hit = true;
    // 表記ゆれでも、たまたま隣り合うことはある。会話と呼べるほど多いときだけ外す
    if (hit && (x === y || talk(scenes, a, b) < Math.max(2, Math.min(counts[i][1], counts[j][1]) * 0.2))) out.push([a, b]);
  }
  return out;
}
