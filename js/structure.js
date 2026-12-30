// 読み取った行の並び → シーン / セリフ / ト書き に組み立てる
// 入力の行: { text, indent?(字下げ), short?(行末まで届いていない), conf?, page?, ref? }

export function clean(s) {
  s = s.replace(/[\u2E80-\u2FDF\uFE10-\uFE4F\uFF61-\uFF9F]+/g, c => c.normalize("NFKC"));
  s = s.replace(/[\u0000-\u001f\u200b-\u200f\ufeff]/g, "").replace(/\u00a0/g, " ");
  s = s.replace(/!/g, "！").replace(/\?/g, "？").replace(/｢/g, "「").replace(/｣/g, "」").replace(/\.{3}/g, "…").replace(/~/g, "〜");
  s = s.replace(/^\s*[\[［]\s*\d{1,4}\s*[\]］]\s*/, "");
  return s.replace(/[ \t　]+$/g, "").replace(/^[ \t　]+/, "");
}
const JP = "\\u3000-\\u30ff\\u3400-\\u9fff\\uff00-\\uffef々〆…―";
const squeeze = s => s.replace(new RegExp(`(?<=[${JP}])\\s+(?=[${JP}])`, "g"), "").trim();

const NUM = "[0-9０-９一二三四五六七八九十百]+";
const HEAD = [
  /^[\u2460-\u2473\u3251-\u325F\u32B1-\u32BF]/,
  /^[○◯〇●◎■□◆◇♯#＃][\s　]*[^○◯〇●◎■□◆◇♯#＃\s]/,
  new RegExp(`^(S|Ｓ|シーン|SCENE|Scene|scene)\\s*[#＃\\-－.]?\\s*${NUM}`),
  new RegExp(`^第?\\s*${NUM}\\s*[幕場景話章](?![所面合])`),
  /^(プロローグ|エピローグ|序幕|序章|終幕|終章|幕間|オープニング|エンディング)/,
  /^[0-9０-９]{1,3}\s*[.．、:：\s　]\s*[^0-9０-９\s].{0,28}$/,
  /^[『【][^』】]{1,30}[』】]$/,
];
export function isHeading(t) {
  if (!t || t.length > 42 || /[。！？]$/.test(t) || /「/.test(t)) return false;
  if (/^[『【（(]?(終|了|完|終わり|おわり|END|幕)[』】）)]?$/i.test(t)) return false;
  return HEAD.some(r => r.test(t));
}

export function editDistance(a, b) {
  a = [...a]; b = [...b];
  let p = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const q = [i];
    for (let j = 1; j <= b.length; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    p = q;
  }
  return p[b.length];
}

const NAME = "[^\\s　：:「」『』（）()。、！？\\[\\]…・]{1,10}(?:[・＆&][^\\s　：:「」『』（）()。、！？]{1,10})*";
const BRACKET = new RegExp(`^(${NAME})\\s*(?:[（(]([^）)]{1,20})[）)])?\\s*「\\s*(.*)$`);
const COLON = new RegExp(`^(${NAME})\\s*[：:]\\s*(.+)$`);
const SPACED = new RegExp(`^(${NAME})(?:\\s{2,}|　+|\\t+)(.+)$`);

function dropNoise(lines) {
  const pages = new Map();
  for (const l of lines) if (l.text.length <= 30) {
    const k = l.text.replace(/[0-9０-９]+/g, "#");
    if (!pages.has(k)) pages.set(k, new Set());
    pages.get(k).add(l.page);
  }
  const total = new Set(lines.map(l => l.page)).size;
  return lines.filter(l => {
    const t = l.text;
    if (/^[\s\-–—‐ー－・|.Pp]*[0-9０-９]{1,4}[\s\-–—‐ー－.]*(?:[\/／]\s*[0-9０-９]{1,4})?$/.test(t)) return false;
    if (total >= 4 && !/[「」]/.test(t) && !isHeading(t) && pages.get(t.replace(/[0-9０-９]+/g, "#"))?.size > total * 0.6) return false;
    return true;
  });
}

// 登場人物のページから役名を拾う
function castNames(lines) {
  const names = [], used = new Set();
  const at = lines.findIndex(l => /^(登場人物|人物|キャスト|出演|配役)(表|一覧|紹介)?$/.test(l.text.replace(/\s/g, "")));
  if (at < 0) return { names, used };
  used.add(lines[at]);
  for (let i = at + 1; i < lines.length && i < at + 60; i++) {
    const l = lines[i], t = l.text;
    if (l.page !== lines[at].page && names.length) break;
    if (isHeading(t) && !/[：:]/.test(t) || BRACKET.test(t)) break;
    used.add(l);
    const m = t.match(new RegExp(`^[・●○]?(${NAME})\\s*(?:[：:（(]|\\s|　|・・|…|$)`));
    if (m && m[1].length <= 8 && !/[はがをにで]$/.test(m[1])) names.push(m[1]);
  }
  return { names, used };
}

function fixOcr(t) {
  t = t.replace(/\s+/g, "");
  t = t.replace(/^[^\u2460-\u2473]{1,2}(?=[\u2460-\u2473])/, "");
  t = t.replace(/[・.:：;,'…]{2,}/g, m => (/^・+$/.test(m) ? m : /^[・.,;]+$/.test(m) ? "・・・" : "……"));
  t = t.replace(/(?<=[\u4e00-\u9fff])[|｜](?=[「\[［、がはをにのとも\u4e00-\u9fff])/g, "一");
  return t;
}
// 「１、喫茶「みなと」」のような番号つきの場
const NUMBERED = /^[0-9０-９]{1,3}\s*[、.．,，]\s*(?![0-9０-９]+$)\S.{0,28}$/;
const isScene = l => isHeading(l.text) || ((NUMBERED.test(l.text) || l.numbered) && (l.indent || 0) < 1 && l.short !== false);
const CAPTION = /^(テロップ|タイトル|字幕|テキスト|ＳＥ|SE|音響|照明)$/;

export function build(rawLines, { ocr = false } = {}) {
  let lines = rawLines.map(l => ({ ...l, text: clean(l.text) })).filter(l => l.text);
  if (ocr) for (const l of lines) l.text = fixOcr(l.text);
  lines = dropNoise(lines);
  const { names: cast, used: castUsed } = castNames(lines);

  // 役名の候補を数える
  const count = new Map(), bump = (n, v = 1) => count.set(n, (count.get(n) || 0) + v);
  for (const l of lines) {
    if (castUsed.has(l)) continue;
    const m = l.text.match(BRACKET);
    if (m) { bump(m[1]); continue; }
  }
  // ほかの場が「３、教室」型なら、「７放課後の教室」のような打ちもらしも場とみなす
  if (!ocr && lines.filter(l => NUMBERED.test(l.text) && !(l.indent > 0)).length >= 3)
    for (const l of lines) if (/^[0-9０-９]{1,2}[^0-9０-９。、！？\s]{2,20}$/.test(l.text)) l.numbered = true;
  // 「役名「セリフ」」型か、「役名：セリフ」「役名　　セリフ」型かを多い方で決める
  const tmp = new Map(), hangs = new Map(), hangOf = m => [...m[0]].length - [...m[2]].length;
  for (const l of lines) {
    if (castUsed.has(l) || (l.indent || 0) > 0 || BRACKET.test(l.text) || isScene(l)) continue;
    const m = l.text.match(COLON) || l.text.match(SPACED);
    if (!m) continue;
    tmp.set(m[1], (tmp.get(m[1]) || 0) + 1);
    hangs.set(hangOf(m), (hangs.get(hangOf(m)) || 0) + 1);
  }
  const sum = m => [...m.values()].reduce((a, b) => a + b, 0);
  const loose = [...tmp].filter(([, c]) => c >= 2).reduce((a, [, c]) => a + c, 0);
  const bracketStyle = ocr ? sum(count) >= 2 : sum(count) >= 2 && sum(count) >= loose;
  const hasIndent = !ocr && lines.some(l => l.indent > 0);
  // セリフの書き出し位置（役名＋空白の幅）
  let hang = null;
  if (!bracketStyle) {
    count.clear();
    const top = [...hangs].sort((a, b) => b[1] - a[1])[0];
    if (hasIndent && top && top[1] > sum(hangs) * 0.5) hang = top[0];
    for (const [n, c] of tmp) if (c >= 2 || cast.includes(n)) bump(n, c);
  }
  // OCRの読み違いをよく出る役名に寄せる
  const strong = [...new Set([...cast, ...[...count].filter(([, c]) => c >= 3).map(([n]) => n)])]
    .sort((a, b) => (count.get(b) || 0) - (count.get(a) || 0));
  for (const [n, c] of count) if (c >= 2 && !strong.includes(n) && cast.some(x => x.includes(n))) strong.push(n);
  const canon = (n) => {
    if (!ocr) return n;
    n = n.replace(/[\-ー|｜っぃ]+$/, m => (strong.includes(n) ? m : m.replace(/[\-｜]/g, "")));
    if (strong.includes(n)) {
      if (cast.includes(n) || !cast.length) return n;
    }
    let best = null, bd = 9;
    for (const s of strong) { if (s === n) continue; const d = editDistance(n, s); if (d < bd) { bd = d; best = s; } }
    const c = count.get(n) || 0, bc = best ? count.get(best) || 0 : 0;
    if (best && bd <= Math.max(1, Math.floor(best.length / 3)) && best.length > 1 && (c <= 2 || c * 4 <= bc)) return best;
    return n;
  };

  // 読めなかった役名は、登場人物のうちまだ出てこない人とみなす
  const spare = () => cast.find(c => ![...count].some(([k, n]) => n > 1 && (c.includes(k) || k.includes(c)))) || "？";
  const speaker = (l) => {
    let t = l.text;
    if (ocr) t = t.replace(/^([^「\[［]{1,10})[\[［|]+(?=「)/, "$1");
    let m = t.match(BRACKET);
    if (m && ocr && !strong.includes(canon(m[1])) && /[>＞<＜|｜_=\]】』]/.test(m[1])) return { who: spare(), body: m[3], bracket: true, guess: true };
    if (m) return { who: canon(m[1]), note: m[2], body: m[3], bracket: true };
    if (ocr && bracketStyle && (l.indent == null || l.indent < 0.8)) {
      // 「 が別の記号に化けた・消えた
      for (const n of strong) {
        for (const v of new Set([n, n.replace(/一/g, "|"), n.replace(/一/g, "ー")])) {
          if (t.startsWith(v) && t.length > v.length) {
            const rest = t.slice(v.length);
            if (l.indent == null && !/^[\[［|｜っ\-]/.test(rest)) continue;
            return { who: n, body: rest.replace(/^[\[［|｜っ\-〔【(（1lIr\s]{1,2}(?=「)|^[\[［|｜\-〔【1lI「]/, "").replace(/^「/, ""), bracket: true, guess: true };
          }
        }
      }
    }
    if (ocr && bracketStyle && l.indent != null && l.indent < 0.8 && (m = t.match(/^([^「『\[［。、]{1,6})[『「\[［]{1,3}(.+)$/)) && !isHeading(t)) {
      return { who: spare(), body: m[2], bracket: true, guess: true };
    }
    if (!bracketStyle && !isScene(l)) {
      m = t.match(COLON) || t.match(SPACED);
      if (m && (l.indent || 0) < 1 && (count.has(m[1]) || (/[・＆&]/.test(m[1]) && m[1].split(/[・＆&]/).every(n => count.has(n))) || (hang && Math.abs(hangOf(m) - hang) < 1))) return { who: m[1], body: m[2].replace(/^「/, "").replace(/」$/, ""), bracket: false };
    }
    return null;
  };

  const scenes = [];
  let scene = null, cur = null, prev = null, seenBody = false;
  const newScene = title => { scene = { title, lines: [] }; scenes.push(scene); cur = null; };
  const push = (o, l) => {
    if (!scene) newScene("");
    cur = { ...o, conf: l.conf ?? 100, off: !!l.off, refs: l.ref != null ? [l.ref] : [], indent: l.indent };
    scene.lines.push(cur);
  };
  const extend = (l, t) => { cur.text += t; cur.conf = Math.min(cur.conf, l.conf ?? 100); cur.off ||= !!l.off; if (l.ref != null) cur.refs.push(l.ref); };
  const setBody = (body) => { const i = body.lastIndexOf("」"); if (i >= 0) { cur.text = body.slice(0, i); cur.open = false; const tail = body.slice(i + 1).trim(); return tail; } cur.open = true; return ""; };

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (castUsed.has(l)) continue;
    let t = l.text;
    // 役名だけの行 + 次の行が「…
    if (new RegExp(`^${NAME}$`).test(t) && lines[i + 1] && /^「/.test(lines[i + 1].text)) { lines[i + 1].text = t + lines[i + 1].text; continue; }
    const sp = speaker(l);
    if (sp && CAPTION.test(sp.who)) { push({ type: "dir", text: t }, l); prev = { ...l, short: true }; continue; }
    if (sp) {
      seenBody = true;
      push({ type: "line", who: sp.who, text: sp.body, open: sp.bracket, note: sp.note, guess: sp.guess }, l);
      if (sp.bracket) {
        const tail = setBody(sp.body);
        if (tail && tail.length > 1 && !ocr) push({ type: "dir", text: tail }, l);
      }
      prev = l; continue;
    }
    if (isScene(l) || (ocr && /^[（(]?[0-9]{1,2}[）)]?[^0-9。]{2,20}$/.test(t) && (l.indent ?? 9) < 0.8 && !cur?.open)) {
      if (!(cur?.open && !ocr)) { newScene(squeeze(t.replace(/^[（(]([0-9]{1,2})[）)]/, "$1 ")).length ? t.replace(/\s{2,}/g, "　") : t); seenBody = true; prev = l; continue; }
    }
    if (cur?.type === "line" && cur.open) {
      const dedent = l.indent != null && cur.indent != null && l.indent - cur.indent;
      const lost = ocr && dedent !== false && dedent >= 2.4 && prev?.short;
      if (!lost) {
        const j = t.lastIndexOf("」");
        if (j >= 0) { extend(l, t.slice(0, j)); cur.open = false; }
        else extend(l, t);
        prev = l; continue;
      }
      cur.open = false; cur.guess = true;
    }
    if (cur?.type === "line" && hang && ((l.indent >= hang - 1 && l.indent <= hang + 1) || (l.indent < 1 && /[。！？…」]$/.test(t)))) { extend(l, t); prev = l; continue; }
    if (cur?.type === "line" && !bracketStyle && !hang && prev && !prev.short && l.page - prev.page <= 1 && (l.indent == null || cur.indent == null || l.indent >= cur.indent)) { extend(l, t); prev = l; continue; }
    if (cur?.type === "dir" && prev && prev.short === false && !/^[（(]/.test(t) && !/。$/.test(cur.text)) { extend(l, t); prev = l; continue; }
    push({ type: "dir", text: t }, l);
    prev = l;
  }

  // 表紙など、最初のシーンの前にあるセリフなしの部分を落とす
  let title = "";
  if (scenes.length > 1 && !scenes[0].title && scenes[0].lines.filter(l => l.type === "line").length <= (scenes.length > 2 ? 2 : 0)) {
    title = (scenes[0].lines[0]?.text || "").split(/[\s　]{2,}/)[0].slice(0, 30);
    scenes.shift();
  }
  for (const s of scenes) {
    s.title = squeeze(s.title.replace(/^#\s*/, ""));
    for (const l of s.lines) {
      l.text = squeeze(l.text);
      if (ocr) {
        l.text = l.text.replace(/^[\[［|「っッ]+/, "").replace(/[|｜]$/, "").replace(/[\]］]$/, "").replace(/(?<=[^\x00-\x7f])[|｜](?=[^\x00-\x7f]|$)/g, "一");
        for (const n of strong) if (n.length > 1) l.text = l.text.replaceAll(n[0] + n, n);
        for (const n of strong) if (n.includes("一")) l.text = l.text.replaceAll(n.replace("一", "ー"), n);
        l.text = l.text.replace(/(?<=[！？])[-・]+$/, "").replace(/(?<=[^\x00-\x7f])-/g, "");
      }
      l.check = ocr && (l.conf < 78 || !!l.off || !!l.guess);
      if (l.note) { l.text = `（${l.note}）` + l.text; }
      delete l.open; delete l.off; delete l.indent; delete l.guess; delete l.note;
    }
    s.lines = s.lines.filter(l => l.text);
  }
  return { title, scenes: scenes.filter(s => s.lines.length) };
}

// 手で直すためのテキスト ⇄ データ
export function toText(scenes) {
  return scenes.map(s => (s.title ? `# ${s.title}\n` : "") + s.lines.map(l => l.type === "line" ? `${l.who}「${l.text}」` : l.text).join("\n")).join("\n\n");
}
export function fromText(text) {
  const lines = text.split(/\r?\n/).map(t => ({ text: t, short: true, page: 0 }));
  return build(lines).scenes;
}
