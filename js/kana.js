// よみがな・文字の比較まわり（DOMに触らない）
export const toHira = s => s.replace(/[\u30a1-\u30f6]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
export const isKana = s => /^[\u3041-\u3096\u30a1-\u30fa\u30fc]+$/.test(s);
const DIGIT = ["ぜろ", "いち", "に", "さん", "よん", "ご", "ろく", "なな", "はち", "きゅう"];
const LETTER = { a: "えー", b: "びー", c: "しー", d: "でぃー", e: "いー", f: "えふ", g: "じー", h: "えいち", i: "あい", j: "じぇー", k: "けー", l: "える", m: "えむ", n: "えぬ", o: "おー", p: "ぴー", q: "きゅー", r: "あーる", s: "えす", t: "てぃー", u: "ゆー", v: "ぶい", w: "だぶりゅー", x: "えっくす", y: "わい", z: "ぜっと" };

export function numToKana(str) {
  const s = str.normalize("NFKC").replace(/,/g, "");
  if (!/^\d+$/.test(s)) return "";
  if (s.length > 8 || (s.length > 1 && s[0] === "0")) return [...s].map(d => DIGIT[+d]).join("");
  let n = +s; if (n === 0) return "ぜろ";
  const under = v => {
    let o = ""; const th = Math.floor(v / 1000), h = Math.floor(v / 100) % 10, t = Math.floor(v / 10) % 10, u = v % 10;
    if (th) o += { 1: "せん", 3: "さんぜん", 8: "はっせん" }[th] || DIGIT[th] + "せん";
    if (h) o += { 1: "ひゃく", 3: "さんびゃく", 6: "ろっぴゃく", 8: "はっぴゃく" }[h] || DIGIT[h] + "ひゃく";
    if (t) o += (t > 1 ? DIGIT[t] : "") + "じゅう";
    if (u) o += DIGIT[u];
    return o;
  };
  const man = Math.floor(n / 10000);
  return (man ? under(man) + "まん" : "") + under(n % 10000);
}
export const latinToKana = s => [...s.normalize("NFKC").toLowerCase()].map(c => LETTER[c] || "").join("");

// 「ー」を直前の母音に、似た音をひとつに寄せる
const ROWS = ["あかさたなはまやらわがざだばぱゃぁゎ", "いきしちにひみりぎじぢびぴぃ", "うくすつぬふむゆるぐずづぶぷゅぅゔ", "えけせてねへめれげぜでべぺぇ", "おこそとのほもよろをごぞどぼぽょぉ"];
export const vowel = c => { const i = ROWS.findIndex(r => r.includes(c)); return i < 0 ? "" : "あいうえお"[i]; };
export function fold(kana) {
  let out = "";
  for (let c of toHira(kana)) {
    if (c === "ー") c = vowel(out[out.length - 1] || "") || "";
    c = { "を": "お", "ぢ": "じ", "づ": "ず", "ゎ": "わ" }[c] || c;
    if (!/[\u3041-\u3096]/.test(c)) continue;
    const p = out[out.length - 1];
    if (c === "う" && p && vowel(p) === "お") c = "お";
    if (c === "い" && p && vowel(p) === "え") c = "え";
    out += c;
  }
  return out;
}

// フリック：打った1文字 k が、答えの1文字 want に合っているか（濁点・小文字は省略してよい）
const BASE = {};
"がかぎきぐくげけごこざさじしずすぜせぞそだたぢちづつでてどとばはびひぶふべへぼほぱはぴひぷふぺへぽほっつゃやゅゆょよぁあぃいぅうぇえぉおゎわゔう".match(/../g).forEach(p => (BASE[p[0]] = p[1]));
export function kanaOk(k, want, prev) {
  if (k === want || k === (BASE[want] || want)) return true;
  if (want === "ー") return k === vowel(prev || "");
  if (k === "ー") return !!prev && (want === vowel(prev) || fold(prev + want)[1] === vowel(prev)) && "あいうえお".includes(want);
  if (want === "を") return k === "お";
  if (want === "ぢ") return k === "し" || k === "じ";
  if (want === "づ") return k === "す" || k === "ず";
  return false;
}

// a（答え）の各文字が b（入力）と対応したかを返す
export function align(a, b) {
  const n = a.length, m = b.length, w = m + 1, d = new Uint16Array((n + 1) * w);
  for (let i = 0; i <= n; i++) d[i * w] = i;
  for (let j = 0; j <= m; j++) d[j] = j;
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++)
    d[i * w + j] = Math.min(d[(i - 1) * w + j] + 1, d[i * w + j - 1] + 1, d[(i - 1) * w + j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  const hit = new Array(n).fill(false);
  for (let i = n, j = m; i > 0 && j > 0;) {
    const v = d[i * w + j];
    if (a[i - 1] === b[j - 1] && v === d[(i - 1) * w + j - 1]) { hit[i - 1] = true; i--; j--; }
    else if (v === d[(i - 1) * w + j - 1] + 1) { i--; j--; }
    else if (v === d[(i - 1) * w + j] + 1) i--;
    else j--;
  }
  return { dist: d[n * w + m], hit };
}

// tokens: [表記, よみ, 文節の頭か]。input: 入力のよみ（ひらがな）
export function judge(tokens, inputKana) {
  const parts = tokens.map(t => fold(t[1]));
  // 語をまたぐ「おう」「えい」も同じ扱いにするため、全体を畳んでから長さで割り振る
  const target = fold(tokens.map(t => t[1]).join("")), got = fold(inputKana);
  if (!target) return { score: 1, ok: tokens.map(() => true) };
  const { dist, hit } = align(target, got);
  let p = 0;
  const ok = parts.map((s, i) => {
    if (!s.length) return true;
    const h = hit.slice(p, p + s.length); p += s.length;
    // かなだけの語は1文字ずつ、漢字まじりの語はまとめて示す
    if (h.some(x => !x) && h.some(Boolean) && isKana(tokens[i][0]) && [...tokens[i][0]].length === s.length) return h;
    return h.filter(Boolean).length / s.length >= 0.6;
  });
  const tail = hit.slice(-2).every(Boolean);
  return { score: Math.max(0, 1 - dist / target.length), ok, tail };
}
export const plain = s => toHira(s.normalize("NFKC")).toLowerCase().replace(/[^\p{L}\p{N}ー]/gu, "");
