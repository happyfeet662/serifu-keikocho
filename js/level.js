// 覚えた段階に合わせた難しさ（DOMに触らない）
import { plain } from "./kana.js";

export const LEVELS = [
  { n: 1, name: "はじめて", hide: "1か所だけかくす", cards: "長さと口調が近い" },
  { n: 2, name: "なれてきた", hide: "半分弱をかくす", cards: "もう少し近い" },
  { n: 3, name: "だいたい", hide: "半分以上をかくす", cards: "ニュアンスも近い" },
  { n: 4, name: "もう少し", hide: "最初の言葉だけ見せる", cards: "言葉づかいまで近い" },
  { n: 5, name: "本番", hide: "全部かくす", cards: "いちばん近い4枚" },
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
// 言葉をひとつだけ変えた偽物。[もとの形, 置きかえ]
const SWAP = [
  ["ませんでした", "ません"], ["ません(?!でした|か)", "ませんでした"], ["ました", "ます"], ["ます(?=[。、！？…かよね]|$)", "ました"],
  ["でした", "です"], ["です(?=[。、！？…かよねが]|$)", "でした"], ["だった", "だ"], ["なかった", "ない"], ["ない(?=[。、！？…よねか]|$)", "なかった"],
  ["てください", "てくれ"], ["だよ(?!な|ね)", "だね"], ["だよね", "だよな"], ["だよな", "だよね"], ["だね", "だよ"], ["ですよ(?!ね)", "ですね"], ["ですね", "ですよ"],
  ["だろう", "だよな"], ["でしょう", "ですよね"], ["かな(?=[。、！？…]|$)", "よね"], ["けど", "から"], ["だから", "だけど"], ["のに", "から"], ["かもしれない", "に違いない"],
  ["今日", "明日"], ["明日", "今日"], ["昨日", "今日"], ["さっき", "昨日"], ["いつも", "たまに"], ["ずっと", "いつも"], ["絶対", "きっと"], ["きっと", "絶対"], ["たぶん|多分", "きっと"],
  ["ちょっと", "少し"], ["少し", "かなり"], ["全部", "半分"], ["全然", "あまり"], ["本当に", "確かに"], ["本当", "確か"], ["すごく", "とても"], ["とても", "すごく"], ["やっぱり", "きっと"],
  ["みんな", "あいつら"], ["誰も", "みんな"], ["お前", "あんた"], ["あんた", "お前"], ["あなた", "君"], ["俺", "僕"], ["僕", "俺"], ["これ(?!は|から|まで)", "それ"], ["それ(?!で|から|じゃ|に)", "これ"], ["この(?!間|前)", "その"], ["ここ", "そこ"], ["こんな", "そんな"], ["そんな", "こんな"],
  ["好き", "嫌い"], ["嫌い", "好き"], ["嬉しい", "楽しい"], ["楽しい", "嬉しい"], ["悲しい", "寂しい"], ["怖い", "辛い"], ["大丈夫", "平気"], ["思って", "信じて"], ["思う", "感じる"], ["知って", "分かって"], ["分かって", "知って"], ["言って", "話して"], ["見て", "聞いて"], ["聞いて", "見て"], ["行って", "帰って"], ["ありがとう", "ごめん"], ["ごめん(?!なさい|ください)", "ありがとう"],
];
const LAST = [["よ(?=[。、！？…]|$)", "ね"], ["ね(?=[。、！？…]|$)", "よ"], ["(?<=[\\u30a1-\\u30ff\\u4e00-\\u9fff])は(?=[\\u30a1-\\u30ff\\u4e00-\\u9fff、])", "が"], ["(?<=[\\u30a1-\\u30ff\\u4e00-\\u9fff])を(?=[\\u30a1-\\u30ff\\u4e00-\\u9fff])", "も"]];
export const SHOW = 60; // カードに出す文字数
export function fakes(text, max) {
  const head = text.slice(0, SHOW - 4), rest = text.slice(SHOW - 4), out = [], seen = new Set([same(text)]);
  for (const list of [shuffle([...SWAP]), LAST]) for (const [x, y] of list) {
    if (out.length >= max) return out;
    const v = head.replace(new RegExp(x), y) + rest;
    if (!seen.has(same(v))) { seen.add(same(v)); out.push(v); }
  }
  return out;
}

// 伸ばしや記号だけの違いは同じ文とみなす
const same = t => plain(t).replace(/[ーっッぁぃぅぇぉァィゥェォ]/g, "").replace(/(.)\1+/gu, "$1") || t;

// 口調・気持ちの手がかり
const TONE = [
  [2, /[？?]|(?:ですか|ますか|のか|かな|かい)[。…]*$/], [1, /[！!]/], [0.7, /…[。]?$/], [0.5, /^…/], [1.5, /です|ます|ません|でした|ください|ございます/],
  [1.2, /ない|ません|ねえ[よ。]|なく|無理|駄目|ダメ|だめ|嫌|違/], [2, /ありがと|有難|感謝|助か/], [2, /ごめん|すみません|すいません|申し訳|悪かった|許し/], [1.5, /おはよ|こんにち|こんばん|いらっしゃ|よろしく|お疲れ|ただいま|おかえり|さよなら|じゃあね/],
  [1.5, /ふざけ|うるさ|黙|馬鹿|バカ|ばか|てめ|お前|殺|死|クソ|くそ|ムカつ|最低/], [1.5, /好き|愛|恋|付き合|可愛|かわいい|綺麗|きれい|会いた/], [1.5, /嬉し|楽し|最高|良かった|よかった|すごい|凄/], [1.5, /悲し|寂し|辛|つら|苦し|泣|怖|不安|心配/],
  [1.5, /^(?:はい|うん|ええ|ああ|そう|まあ|わかった|分かった|了解)/], [1.2, /^(?:え|は|あ|お|ん|う)[っー…、。！？!?ぁぇ]/], [1.2, /て(?:くれ|ください|よ[。！]|！)|なさい|しろ|やめ|頼|お願い/], [1, /よう[。よか！]|ましょう|たい[。！…んです]|つもり/], [0.8, /から|ので|だって/], [0.8, /た[。！…よね]|だった|でした/], [0.8, /けど|でも|しかし|だが/],
  [0.8, /俺|僕|私|自分/], [0.8, /君|あなた|あんた|お前|さん|くん|ちゃん/], [0.6, /思|知|分か|わか|考/], [0.6, /言|話|聞/], [0.6, /行|来|帰|待/],
];
const tones = t => TONE.map(([, re]) => re.test(t));
function toneSim(a, b) {
  let hit = 0, all = 0;
  TONE.forEach(([w], i) => { if (a[i] || b[i]) { all += w; if (a[i] && b[i]) hit += w; } });
  return all ? hit / all : 0.6;
}
const lenSim = (a, b) => { const x = Math.min(SHOW + 1, a), y = Math.min(SHOW + 1, b); return 1 - Math.abs(x - y) / Math.max(x, y); };
// 長いセリフからは、答えと同じくらいの長さになる文だけを借りる
function trim(t, len) {
  if (lenSim(t.length, len) > 0.75 || t.length < len) return t;
  const parts = t.match(/[^。！？!?…]*[。！？!?…‼︎]+[」』）)]*|.+$/gu) || [t]; let best = t, s = lenSim(t.length, len);
  for (let i = 0; i < parts.length; i++) for (let j = i + 1, v = ""; j <= parts.length; j++) {
    v += parts[j - 1]; if (v.length > len * 1.6) break;
    const x = v.trim(), q = lenSim(x.length, len);
    if (q > s && word(x) && (x.match(/[「『（(]/g) || []).length === (x.match(/[」』）)]/g) || []).length) { best = x; s = q; }
  }
  return best;
}
const STOCK = ["そうですね。", "いや、違うんだ。", "ちょっと待って。", "どういうこと？", "わかってるよ。"];

// ほとんど同じ文か（並べると同じカードに見えるもの）
function twin(a, b) {
  const x = same(a), y = same(b); if (x === y) return true;
  if (Math.min(x.length, y.length) >= 4 && (x.includes(y) || y.includes(x))) return true;
  const p = pairs(x), q = pairs(y); let n = 0; for (const v of p) if (q.has(v)) n++;
  return p.size + q.size > 0 && (2 * n) / (p.size + q.size) > 0.6;
}

// カードに並べる4枚。text は答え、pool は { text, mine }。段階が上がるほど近いものを選ぶ
// used は前に出したカードの回数。出したものは後ろに回す
export function choices(text, pool, lv, used = new Map()) {
  const out = [], add = t => { if (out.length < 3 && word(t) && ![text, ...out].some(o => twin(o.slice(0, SHOW), t.slice(0, SHOW)))) out.push(t); };
  const mine = tones(text), noise = [0.7, 0.5, 0.3, 0.2, 0.2][lv - 1];
  const list = pool.map(p => {
    const t = trim(p.text, text.length), s = Math.min(1, Math.max(0, similar(text, t)));
    return [lenSim(t.length, text.length) * 2 + toneSim(mine, tones(t)) * [0.8, 1.1, 1.5, 1.7, 1.7][lv - 1] + s * [0, 0.4, 1, 1.5, 1.5][lv - 1] + (p.mine ? 0.15 : 0) + Math.random() * noise - (used.get(same(t)) || 0) * 0.6, t];
  }).sort((a, b) => b[0] - a[0]);
  list.forEach(p => lenSim(p[1].length, text.length) >= 0.5 && add(p[1]));
  list.forEach(p => add(p[1])); STOCK.forEach(add);
  if (out.length < 3) for (const f of fakes(text, 9)) if (out.length < 3 && !out.includes(f)) out.push(f); // 台本がとても短いとき
  out.forEach(t => used.set(same(t), (used.get(same(t)) || 0) + 1));
  return shuffle([text, ...out]);
}
