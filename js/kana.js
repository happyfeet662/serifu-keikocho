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

/* ---- ざっくり判定：伸ばし・くり返し・小さい「っ」は数を問わない ---- */
const SMALL = { "ぁ": "あ", "ぃ": "い", "ぅ": "う", "ぇ": "え", "ぉ": "お" };
const pure = c => ("あいうえお".includes(c) ? c : SMALL[c] || "");
// 打つべき文字の並び。返り値: [{ k:語の番号, n:語の中の位置, c, prev, stretch:このあと伸ばしてもよい }]
export function required(tokens, strict = false) {
  const all = [];
  tokens.forEach((t, k) => { const free = isKana(t[0]); if (t[1]) [...t[1]].forEach((c, n) => all.push({ k, n, c, free })); else if (all.length) all[all.length - 1].pause = true; });
  if (all.length) all[all.length - 1].pause = true;
  all.forEach((x, i) => (x.prev = all[i - 1]?.c || ""));
  if (strict) return all;
  const same = (i, j) => all[i] && all[j] && all[i].c === all[j].c;
  const out = [];
  all.forEach((x, i) => {
    const p = all[i - 1], v = pure(x.c), pv = p ? vowel(p.c) || (p.c === "ー" ? p.pv : "") : "";
    x.pv = x.c === "ー" ? pv : vowel(x.c);
    let skip = false;
    if (out.length && (x.free || x.c === "ー")) {
      const next = all[i + 1], nv = next && next.free ? pure(next.c) || (next.c === "ー" ? pv : "") : "";
      skip = x.c === "ー" // のばす音
        || (SMALL[x.c] && v === pv) // なぁ
        || (x.c === "っ" && (x.pause || p?.c === "ー" || /[っーぁぃぅぇぉ]/.test(next?.c || ""))) // あっ…
        || (v && p.free && pure(p.c) === v) // ああああ
        || (v && v === pv && nv === v) // なああ
        || (p.free && same(i, i - 1) && (same(i, i - 2) || same(i, i + 1) || p.rep)); // はははは
      if (p.free && same(i, i - 1) && skip) x.rep = true;
    }
    if (skip) out[out.length - 1].stretch = true; else out.push(x);
  });
  // 「ああっ、あいつ」のように伸ばしの直後に同じ字が続くときは、どちらの字として打ったか決められないので両方で許す
  for (let i = 1; i < out.length; i++) if (isStretch(out[i].c, out[i - 1])) out[i].stretch = true;
  return out;
}
// 伸ばしの打ちすぎ（key のあとの「ぁぁぁ」「ー」「っ」や、同じ字のくり返し）か
export const isStretch = (c, key) => !!key?.stretch && (c === "ー" || c === "っ" || c === "つ" || kanaOk(c, key.c, key.prev) || pure(c) === (vowel(key.c) || "-"));

// 比べる前に伸ばしやくり返しをつめる。at は元の位置
export function squash(kana) {
  let out = "", prev = ""; const at = [];
  [...fold(kana)].forEach((c, i) => {
    c = SMALL[c] || c;
    if (c === "っ" || c === prev || (prev && pure(c) && pure(c) === vowel(prev))) return;
    out += c; at.push(i); prev = c;
  });
  return { out, at };
}
export const sameSound = (a, b, strict) => (strict ? fold(a) === fold(b) : squash(a).out === squash(b).out);

// tokens: [表記, よみ, 文節の頭か]。input: 入力のよみ（ひらがな）
export function judge(tokens, inputKana, strict = false) {
  const chars = []; // fold は1文字ずつ対応するので、消える文字だけ外して語に割り当てる
  tokens.forEach((t, k) => [...toHira(t[1])].forEach((c, n) => { if (/[\u3041-\u3096ー]/.test(c)) chars.push({ k, n }); }));
  const whole = fold(tokens.map(t => t[1]).join("")), a = strict ? { out: whole, at: [...whole].map((_, i) => i) } : squash(whole);
  const got = strict ? fold(inputKana) : squash(inputKana).out;
  if (!a.out) return { score: 1, ok: tokens.map(() => true), tail: true };
  const { dist, hit } = align(a.out, got);
  const good = tokens.map(t => [...t[1]].map(() => true));
  a.at.forEach((i, j) => { if (!hit[j] && chars[i]) good[chars[i].k][chars[i].n] = false; });
  const ok = good.map((h, i) => {
    if (h.every(Boolean)) return true;
    // かなだけの語は1文字ずつ、漢字まじりの語はまとめて示す
    if (h.some(Boolean) && isKana(tokens[i][0]) && [...tokens[i][0]].length === h.length) return h;
    return h.filter(Boolean).length / h.length >= 0.6;
  });
  return { score: Math.max(0, 1 - dist / a.out.length), ok, tail: hit.slice(-2).every(Boolean) };
}
export const plain = s => toHira(s.normalize("NFKC")).toLowerCase().replace(/[^\p{L}\p{N}ー]/gu, "");

// 打ち終わった文字列を、答えの並び keys（required の結果。opt は見えているので打たなくてもよい字）と比べる
// 返り値: score、bad（入力の何文字目がちがうか）、at（最初にちがう場所）、miss（足りない key の番号）
export function compare(keys, input) {
  const a = keys, b = [...toHira(input)], n = a.length, m = b.length, w = m + 1, d = new Uint16Array((n + 1) * w);
  const del = i => (a[i].opt ? 0 : 1), ins = (i, j) => (!/[\u3041-\u3096ー]/.test(b[j]) || (i > 0 && isStretch(b[j], a[i - 1])) ? 0 : 1);
  for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) {
    if (!i && !j) continue;
    let v = 65535;
    if (i) v = Math.min(v, d[(i - 1) * w + j] + del(i - 1));
    if (j) v = Math.min(v, d[i * w + j - 1] + ins(i, j - 1));
    if (i && j) v = Math.min(v, d[(i - 1) * w + j - 1] + (kanaOk(b[j - 1], a[i - 1].c, a[i - 1].prev) ? 0 : 1));
    d[i * w + j] = v;
  }
  const bad = new Array(m).fill(false), miss = []; let at = m;
  for (let i = n, j = m; i > 0 || j > 0;) {
    const v = d[i * w + j], ok = i && j && kanaOk(b[j - 1], a[i - 1].c, a[i - 1].prev);
    if (ok && v === d[(i - 1) * w + j - 1]) { i--; j--; }
    else if (j && ins(i, j - 1) === 0 && v === d[i * w + j - 1]) j--;
    else if (i && del(i - 1) === 0 && v === d[(i - 1) * w + j]) i--;
    else if (i && v === d[(i - 1) * w + j] + 1) { miss.push(i - 1); at = j; i--; } // 打ちちがいより、打ち足りないとみなす
    else if (i && j && v === d[(i - 1) * w + j - 1] + 1) { if (!a[i - 1].opt) miss.push(i - 1); bad[j - 1] = true; at = j; i--; j--; }
    else { bad[j - 1] = true; at = j; j--; }
  }
  const need = a.filter(k => !k.opt).length || 1;
  return { score: Math.max(0, 1 - d[n * w + m] / need), dist: d[n * w + m], bad, at, miss: miss.reverse() };
}

// 「゛゜小」：直前の字を か→が、は→ば→ぱ、つ→っ→づ のように切りかえる
const TURN = ["かが", "きぎ", "くぐ", "けげ", "こご", "さざ", "しじ", "すず", "せぜ", "そぞ", "ただ", "ちぢ", "つっづ", "てで", "とど", "はばぱ", "ひびぴ", "ふぶぷ", "へべぺ", "ほぼぽ", "やゃ", "ゆゅ", "よょ", "あぁ", "いぃ", "うぅゔ", "えぇ", "おぉ", "わゎ"];
export const turn = c => { const r = TURN.find(x => x.includes(c)); return r ? r[(r.indexOf(c) + 1) % r.length] : c; };
