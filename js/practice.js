import { $, esc, toast, sheet, modeTabs } from "./ui.js";
import { settings, setting, put } from "./db.js";
import { tokenize, spoken } from "./yomi.js";
import { judge, plain, required, compare, turn } from "./kana.js";
import { LEVELS, SHOW, levelOf, record, visible, choices } from "./level.js";

const usedCards = new Map(); // 選択カードに出した回数

export const parts = w => (w || "").split(/[・＆&]/);
export const isMine = (l, roles) => l.type === "line" && (roles.includes(l.who) || (/[・＆&]/.test(l.who) && parts(l.who).some(p => roles.includes(p))));
export const canSay = l => /[\p{L}\p{N}]/u.test(spoken(l.text));

const PASS = { voice: { loose: 0.62, normal: 0.78, strict: 0.92 }, key: { loose: 0.72, normal: 0.88, strict: 0.97 } };
const FL = { あ: "あいうえお", か: "かきくけこ", さ: "さしすせそ", た: "たちつてと", な: "なにぬねの", は: "はひふへほ", ま: "まみむめも", や: "や（ゆ）よ", ら: "らりるれろ", わ: "わをんー〜", "、": "、。？！…" };
const PAD = ["あ", "か", "さ", "た", "な", "は", "ま", "や", "ら", "゛゜小", "わ", "、"];
const recognizer = () => window.SpeechRecognition || window.webkitSpeechRecognition;

// Androidでは、同じ言葉が少しずつ伸びながら何度も届くことがあるので重ねない
const android = /Android/.test(navigator.userAgent);
const joinHeard = a => a.reduce((o, t) => (o && t.startsWith(o) && (android || t.length > o.length) ? t : o + t), "");

export async function ensureYomi(script, lines) {
  const need = lines.filter(l => !l.yomi || l.yomiOf !== l.text);
  if (!need.length) return;
  const out = await tokenize(need.map(l => spoken(l.text)));
  need.forEach((l, i) => { l.yomi = out[i]; l.yomiOf = l.text; });
  await put("scripts", script);
}

// unit: { title, items:[{line, ctx}] }
export function practice(root, { script, unit, rec, saveRec, nextUnit, onExit, onNext }) {
  const levels = new Map();
  let queue = unit.items, i = 0, missed = [], state = null, timer = 0, alive = true, voice = null, started = Date.now();
  const all = script.scenes.flatMap(s => s.lines).filter(l => l.type === "line" && canSay(l));

  root.innerHTML = `<div class="play"><header><div class="bar"><button class="txt" data-a="exit">終わる</button><span>${esc(unit.title)}</span><span class="n" id="cnt"></span><button class="txt" data-a="opt">設定</button></div><div class="prog"><i id="pg"></i></div></header><div class="feed" id="feed"></div><div class="panel"><div class="tools"><button class="txt" data-a="hint">ヒント</button><button class="txt" data-a="back">ひとつ前</button><button class="txt" data-a="answer">答えを見る</button></div><div id="in"></div><div id="tabs">${modeTabs(settings.mode)}</div></div></div>`;
  const feed = $("#feed", root), box = $("#in", root), play = $(".play", root);
  const fit = () => { const v = window.visualViewport; if (v) { play.style.setProperty("--vh", v.height + "px"); play.style.top = v.offsetTop + "px"; feed.scrollTop = feed.scrollHeight; } };
  window.visualViewport?.addEventListener("resize", fit); window.visualViewport?.addEventListener("scroll", fit); fit();
  let wake, ahead = false;
  const awake = () => { if (!document.hidden) navigator.wakeLock?.request("screen").then(w => (alive ? (wake = w) : w.release())).catch(() => {}); };
  awake(); document.addEventListener("visibilitychange", awake);

  const down = () => requestAnimationFrame(() => (feed.scrollTop = feed.scrollHeight));
  const add = html => { feed.insertAdjacentHTML("beforeend", html); while (feed.children.length > 50) feed.firstChild.remove(); return feed.lastElementChild; };
  const lineHTML = l => l.type === "line" ? `<div class="ln${isMine(l, script.roles) ? " me" : ""}"><span class="who">${esc(l.who)}</span><p>${esc(l.text)}</p></div>` : `<div class="ln dir">${esc(l.text)}</div>`;

  /* ---- 1つのセリフ ---- */
  async function show() {
    clearTimeout(timer); stopVoice();
    if (i >= queue.length) return endRound();
    const { line } = queue[i], stepping = settings.pace === "step", ctx = stepping ? queue[i].all || queue[i].ctx : queue[i].ctx;
    feed.querySelectorAll(".ln").forEach(n => { n.classList.add("old"); n.classList.remove("now"); });
    // 1個ずつ見るときは、相手のセリフ1つ（とその前のト書き）をひとまとまりにする
    const chunks = [[]];
    ctx.forEach(l => { chunks[chunks.length - 1].push(l); if (stepping && l.type === "line") chunks.push([]); });
    if (!levels.has(line)) levels.set(line, levelOf(rec[line.id], settings.level)); // 「ひとつ前」でもどっても同じ段階のまま
    state = { line, lv: levels.get(line), chunks, dirty: false, done: false, tries: 0, tokens: null, open: new Set(), buf: [], pos: 0, note2: "", t: Date.now() };
    $("#cnt", root).textContent = `段階${state.lv}　${i + 1} / ${queue.length}`; $("#pg", root).style.width = (i / queue.length) * 100 + "%";
    const s = state;
    const wait = chunks.length > 1;
    if (wait) { early = []; feedChunk(); }
    try { await ensureYomi(script, [line]); if (s !== state || !alive) return; s.ready = line.yomi; }
    catch { s.noYomi = true; s.ready = [...new Intl.Segmenter("ja", { granularity: "word" }).segment(spoken(line.text))].map(x => [x.segment, "", 1]); }
    if (s !== state || !alive) return;
    if (!wait || s.go) begin();
  }
  // 相手のセリフをひとつ出す
  function feedChunk() {
    const s = state;
    feed.querySelectorAll(".ln").forEach(n => n.classList.add("old"));
    s.chunks.shift().forEach(l => add(lineHTML(l)));
    if (!$('[data-a="step"]', box)) { document.activeElement?.blur?.(); box.innerHTML = `<button class="big line tapzone" data-a="step"></button>`; }
    $('[data-a="step"]', box).textContent = s.chunks.length > 1 ? "タップで次のセリフ" : "タップで自分の番";
    down();
  }
  function step() {
    const s = state; if (!s || s.tokens) return;
    if (s.chunks.length > 1) return feedChunk();
    if (s.ready) begin(); else s.go = true;
  }
  // 自分の番
  function begin() {
    const s = state, { line } = s;
    s.chunks.flat().forEach(l => add(lineHTML(l))); s.chunks = [];
    s.el = add(`<div class="ln me now"><span class="who">${esc(line.who)}</span><p></p></div>`); s.p = $("p", s.el);
    s.tokens = s.ready; s.t = Date.now();
    s.note = (line.text.match(/^[（(][^）)]*[）)]/) || [""])[0];
    preset(s); targets(s); draw(); input(); down();
    const q = early; early = []; q.forEach(kana);
  }
  // 難しさにあわせて、はじめから見せる語を決める
  function preset(s) {
    s.open = settings.mode === "choice" ? (s.lv === 1 ? visible(s.tokens, 4) : new Set()) : visible(s.tokens, s.lv);
  }
  const canWord = t => /[\p{L}\p{N}]/u.test(t);
  function targets(s) {
    if (settings.mode === "flick" && settings.flick === "head") { s.keys = []; s.tokens.forEach((t, k) => { if (t[2] && t[1]) s.keys.push({ k, n: 0, c: t[1][0], prev: "" }); }); }
    else s.keys = required(s.tokens, settings.strict === "strict");
    if (s.keys.every(q => s.open.has(q.k))) s.open.clear();
    optional(s);
  }
  // 見えている言葉は打たなくてよい（打ってもよい）
  const optional = s => s.keys.forEach(q => (q.opt = s.open.has(q.k)));
  function draw(ok) {
    const s = state; if (!s) return;
    let h = s.note ? `<span class="note">${esc(s.note)}</span>` : "";
    if (s.done) h += s.tokens.map((t, k) => { const m = x => `<span class="miss">${esc(x)}</span>`, o = ok ? ok[k] : true; return Array.isArray(o) ? [...t[0]].map((c, n) => (o[n] ? esc(c) : m(c))).join("") : o ? esc(t[0]) : m(t[0]); }).join("");
    else if (settings.mode === "flick" && !s.noYomi && s.lv === 5 && !s.open.size) h += "";
    else if (s.lv === 5 || settings.mode === "choice") { let gap = false; s.tokens.forEach((t, k) => { if (s.open.has(k)) { h += esc(t[0]); gap = false; } else if (!gap) { h += `<span class="hole" style="width:3.2em"></span>`; gap = true; } }); }
    else s.tokens.forEach((t, k) => { h += s.open.has(k) || !canWord(t[0]) ? esc(t[0]) : `<span class="hole" style="width:${[...t[0]].length}em"></span>`; });
    if (!s.done && settings.mode === "flick" && !s.noYomi) {
      const caret = '<i class="caret"></i>', cs = s.buf.map((x, n) => `${n === s.pos ? caret : ""}<span data-n="${n}"${x.bad ? ' class="miss"' : ""}>${esc(x.c)}</span>`).join("");
      h += `<span class="buf">${cs}${s.pos >= s.buf.length ? caret : ""}${s.buf.length ? "" : `<span class="note">${settings.flick === "head" ? "文節の頭を1文字ずつ打つ" : s.lv < 5 ? "かくれた所を打つ" : "セリフを打つ"}</span>`}</span>${s.note2 ? `<span class="heard">${s.note2}</span>` : ""}`;
    }
    if (!s.done && (settings.mode === "key" || settings.mode === "voice") && s.note2) h += `<div class="heard">${s.note2}</div>`;
    s.p.innerHTML = h;
  }
  const next = () => { clearTimeout(timer); timer = 0; i++; show(); };
  function finish(good, ok, wait) {
    const s = state; if (!s || s.done) return;
    s.done = true; stopVoice();
    if (!good) s.dirty = true;
    if (s.dirty && !missed.includes(queue[i])) missed.push(queue[i]);
    rec[s.line.id] = record(rec[s.line.id], s.lv, !s.dirty); saveRec();
    const kb = settings.mode === "key" && good && $("#kb", box); if (kb) { kb.value = ""; kb.style.height = ""; ahead = true; } // すぐ次を打ち始めても消えないように
    draw(ok); s.el.classList.toggle("ok", good); down();
    if (good) timer = setTimeout(next, wait ?? 420); else nextPanel();
  }
  function nextPanel() {
    box.innerHTML = `<button class="big" data-a="next">次へ</button>`;
  }
  function hint() {
    const s = state; if (!s || s.done || !s.tokens || s.shown) return; s.dirty = true;
    let k = -1;
    if (settings.mode === "flick" && !s.noYomi) { const r = compare(s.keys, s.buf.map(x => x.c).join("")), q = r.miss[0]; if (q !== undefined) k = s.keys[q].k; }
    if (k < 0) k = s.tokens.findIndex((t, k) => canWord(t[0]) && !s.open.has(k));
    if (k < 0) return;
    s.open.add(k); optional(s);
    draw(); down();
  }

  /* ---- 入力のしかた ---- */
  function input() {
    const m = settings.mode, s = state;
    if (m !== "key") document.activeElement?.blur?.();
    if (m === "flip") box.innerHTML = `<button class="big line tapzone" data-a="open">言ったらタップ</button>`;
    if (m === "choice") cards();
    if (m === "flick") {
      if (s.noYomi || !s.keys.length) { box.innerHTML = `<p class="sub" style="padding:8px">${s.noYomi ? "よみがな辞書を読み込めませんでした。通信を確認するか、ほかの入力を使ってください。" : "読みが分からないセリフです。"}</p><button class="big" data-a="open">答えを見る</button>`; return; }
      if (!$(".pad", box)) box.innerHTML = `<div class="pad"><div class="op del" data-op="del" role="button" aria-label="1文字けす">削除</div><div class="op go" data-op="go" role="button">決定</div>${PAD.map(k => { const f = FL[k]; return `<div class="key" data-k="${k}">${k}${f ? `<small class="l">${f[1]}</small><small class="u">${f[2]}</small><small class="r">${f[3]}</small>${k === "わ" ? "" : `<small class="d">${f[4]}</small>`}` : ""}</div>`; }).join("")}</div>`;
    }
    if (m === "key") {
      if (!$("textarea", box)) { box.innerHTML = `<div class="kb"><textarea id="kb" rows="1" placeholder="セリフを入力" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done" aria-label="セリフを入力"></textarea><button data-a="check">決定</button></div>`; }
      const t = $("#kb", box); if (!ahead) { t.value = ""; t.style.height = ""; } ahead = false; t.focus({ preventScroll: true });
    }
    if (m === "voice") voicePanel(), listen();
  }
  function cards() {
    const s = state, want = spoken(s.line.text), pool = all.filter(l => l !== s.line).map(l => ({ text: spoken(l.text), mine: isMine(l, script.roles) }));
    box.innerHTML = `<div class="cards">${(s.cards ||= choices(want, pool, s.lv, usedCards)).map(t => `<button class="card" data-c="${t === want ? 1 : 0}">${esc(t.slice(0, SHOW))}${t.length > SHOW ? "…" : ""}</button>`).join("")}</div>`;
  }
  // フリック：指ごとに追い、離した瞬間に1文字入れる。判定は「決定」を押したときだけ
  const touches = new Map();
  let early = [], hold = 0; // early:次のセリフに切り替わる間に打たれた文字
  const charAt = (k, dx, dy) => { const f = FL[k]; if (!f) return ""; if (Math.hypot(dx, dy) < 16) return f[0]; return Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? f[1] : f[3]) : dy < 0 ? f[2] : f[4]; };
  box.addEventListener("pointerdown", e => {
    const op = e.target.closest(".op"); if (!op) return; e.preventDefault(); op.classList.add("on");
    if (op.dataset.op === "del") { erase(); clearTimeout(hold); const again = () => { erase(); hold = setTimeout(again, 70); }; hold = setTimeout(again, 420); }
    else { for (const t of [...touches.values()]) put1(t); touches.clear(); decide(); }
  });
  const unhold = () => { clearTimeout(hold); box.querySelectorAll(".op.on").forEach(x => x.classList.remove("on")); };
  ["pointerup", "pointercancel"].forEach(n => window.addEventListener(n, unhold));
  const put1 = t => { t.k.classList.remove("on"); t.k.firstChild.nodeValue = t.k.dataset.k; kana(t.k.dataset.k === "゛゜小" ? "゛" : t.c || t.k.dataset.k); };
  box.addEventListener("pointerdown", e => { const k = e.target.closest(".key"); if (!k) return; e.preventDefault(); touches.set(e.pointerId, { k, x: e.clientX, y: e.clientY, h: k.innerHTML }); try { k.setPointerCapture(e.pointerId); } catch {} k.classList.add("on"); });
  box.addEventListener("pointermove", e => { const t = touches.get(e.pointerId); if (!t || !FL[t.k.dataset.k]) return; const c = charAt(t.k.dataset.k, e.clientX - t.x, e.clientY - t.y); if (c !== t.c) { t.c = c; t.k.firstChild.nodeValue = c; } });
  const lift = e => { const t = touches.get(e.pointerId); if (!t) return; touches.delete(e.pointerId); t.k.classList.remove("on"); t.k.firstChild.nodeValue = t.k.dataset.k; if (e.type === "pointerup") kana(t.k.dataset.k === "゛゜小" ? "゛" : charAt(t.k.dataset.k, e.clientX - t.x, e.clientY - t.y)); };
  box.addEventListener("pointerup", lift); box.addEventListener("pointercancel", lift);
  function kana(c) {
    const s = state; if (!c || /[（）〜]/.test(c) || !s || settings.mode !== "flick") return;
    if (s.done) { if (timer) { early.push(c); next(); } return; }
    if (!s.keys) { early.push(c); return; }
    if (c === "゛") { const x = s.buf[s.pos - 1]; if (!x) return; x.c = turn(x.c); x.bad = false; }
    else s.buf.splice(s.pos++, 0, { c });
    s.note2 = ""; draw(); down();
  }
  function erase() {
    const s = state; if (!s) return;
    if (!s.keys) { early.pop(); return; }
    if (s.done || !s.pos) return;
    s.buf.splice(--s.pos, 1); s.note2 = ""; draw(); down();
  }
  // 長いセリフでも、許すのは打ちまちがい max 文字まで（「ゆるめ」は割合だけで見る）
  const passed = (score, dist, max) => score >= PASS.key[settings.strict] && (settings.strict === "loose" || dist < max + 0.5);
  const wrongs = (s, r) => { const k = new Set(r.miss.map(q => s.keys[q].k)); return s.tokens.map((_, n) => !k.has(n)); };
  function decide() {
    const s = state; if (!s?.keys || s.done || settings.mode !== "flick") return;
    const text = s.buf.map(x => x.c).join(""); if (!text && s.keys.every(q => q.opt)) return finish(true); // ヒントで全部見えたとき
    if (!/[\u3041-\u3096]/.test(text)) return;
    const r = compare(s.keys, text);
    if (passed(r.score, r.dist, 1)) return finish(true, wrongs(s, r), r.dist ? 1100 : 320);
    s.dirty = true; s.buf.forEach((x, n) => (x.bad = r.bad[n])); s.pos = r.at;
    s.note2 = r.bad.some(Boolean) ? "赤い字がちがいます。直して決定" : "言葉が足りません。続きを打って決定";
    draw(); down(); s.p.classList.remove("shake"); void s.p.offsetWidth; s.p.classList.add("shake"); navigator.vibrate?.(30);
  }
  // キーボード
  // 打った文・話した文を答えと比べる。合っていれば次へ、ちがえば true を返して直してもらう
  async function grade(v, voiced) {
    const s = state, want = spoken(s.line.text);
    if ([want, s.tokens.map((x, n) => (s.open.has(n) ? "" : x[0])).join("")].some(x => plain(x) === plain(v))) { finish(true); return false; }
    let w = null; try { w = (await tokenize([v]))[0]; } catch {}
    if (s !== state || s.done) return false;
    let html = esc(v), bad = true;
    if (w && !s.noYomi) {
      const k = w.map(x => x[1]).join(""), r = judge(s.tokens, k, settings.strict === "strict"), part = compare(s.keys, k);
      const need = s.keys.filter(q => !q.opt).length, good = voiced ? (x, d) => x >= PASS.voice[settings.strict] && (settings.strict === "loose" || d <= Math.max(2, need * 0.1)) : (x, d) => passed(x, d, 2); // 声は聞きまちがいがあるので、少し広めに見る
      if (good(part.score, part.dist) && part.score >= r.score) { finish(true, wrongs(s, part), part.dist ? 1100 : 420); return false; } // かくれた所だけのとき
      if (good(r.score, (1 - r.score) * s.keys.length)) { finish(true, r.ok, r.score > 0.99 ? 420 : 1100); return false; }
      let n = 0; bad = part.bad.some(Boolean);
      html = w.map(x => { const m = [...x[1]].length, ng = part.bad.slice(n, (n += m)).some(Boolean); return ng ? `<span class="miss">${esc(x[0])}</span>` : esc(x[0]); }).join("");
    }
    const fix = voiced ? "言い直して決定" : "直して決定";
    s.dirty = true; s.note2 = `${html}<br>${bad ? `${w && !s.noYomi ? "赤い所が" : ""}ちがいます。${fix}` : `言葉が足りません。続きを${voiced ? "話して" : "打って"}決定`}`;
    draw(); down(); s.p.classList.remove("shake"); void s.p.offsetWidth; s.p.classList.add("shake"); navigator.vibrate?.(30);
    return true;
  }
  async function check() {
    const s = state, t = $("#kb", box); if (!s?.tokens || s.done || !t || !t.value.trim()) return;
    if (await grade(t.value) && s === state && document.activeElement !== t) t.focus({ preventScroll: true }); // 打った文は残したまま
  }
  // 長い文は入力欄を広げて見えるようにする
  box.addEventListener("input", e => { const t = e.target; if (t.id !== "kb") return; t.style.height = "54px"; t.style.height = Math.min(t.scrollHeight + 2, 128) + "px"; });
  // 「決定」を押してもスマホのキーボードが閉じないようにする
  box.addEventListener("mousedown", e => { if (e.target.closest('[data-a="check"]')) e.preventDefault(); });
  // 声
  // 話している間は文字にするだけ。判定は「決定」を押したときだけ
  function voicePanel(msg = "", live = false) {
    const t = state?.said || "", b = (a, n, line) => `<button class="big${line ? " line" : ""}" data-a="${a}">${n}</button>`;
    box.innerHTML = `<div class="voice"><b class="${live ? "live" : ""}">${live ? "聞いています" : "声で答える"}</b><span id="vt">${esc(msg || t)}</span></div><div class="vb">${live ? b("mic", "言い直す", 1) : t ? b("mic", "言い直す", 1) + b("more", "続きを話す", 1) : b("mic", "話す", 1)}${live || t ? b("say", "決定") : ""}</div>`;
  }
  function stopVoice() { if (voice) { const v = voice; voice = null; v.dead = true; try { v.r.abort(); } catch {} } }
  async function say() {
    const s = state; if (!s?.tokens || s.done || !s.said) return;
    stopVoice(); voicePanel();
    await grade(s.said, true);
  }
  let last = 0;
  // more: これまでの言葉に続けて聞く
  function listen(more) {
    const Rec = recognizer(), s = state; if (!s || s.done) return;
    if (!more) s.said = "";
    if (!Rec) { voicePanel("このブラウザは音声入力に対応していません。iPhoneはSafari、AndroidはChromeで開いてください。"); return; }
    stopVoice();
    const r = new Rec(), v = (voice = { r }), before = s.said;
    r.lang = "ja-JP"; r.interimResults = true; r.continuous = true; r.maxAlternatives = 1;
    voicePanel("", true);
    r.onresult = e => { if (v.dead) return; s.said = before + joinHeard([...e.results].map(x => x[0].transcript)); const t = $("#vt", box); if (t) t.textContent = s.said; };
    r.onerror = e => { if (v.dead) return; if (/not-allowed|service/.test(e.error)) { v.dead = true; voice = null; voicePanel("マイクを使えません。ブラウザの設定でマイクを許可してください。"); } };
    // 間があくと端末が聞くのをやめるので、決定までは続けて聞く
    r.onend = () => { if (v.dead) return; voice = null; if (s !== state || s.done) return; if (Date.now() - last > 2500 && !document.hidden) listen(true); else voicePanel(s.said ? "" : "声が聞こえませんでした。"); };
    const go = tries => { if (v.dead) return; try { last = Date.now(); r.start(); } catch { tries ? setTimeout(() => go(tries - 1), 150) : voicePanel("もう一度「話す」を押してください。"); } };
    go(4);
  }

  /* ---- 周の終わり ---- */
  function endRound() {
    $("#pg", root).style.width = "100%";
    result();
  }
  function result() {
    state = null; stopVoice(); document.activeElement?.blur?.();
    const total = unit.items.length, good = total - missed.length, sec = Math.round((Date.now() - started) / 1000);
    const up = settings.level === "auto" && !missed.length && unit.items.some(q => (rec[q.line.id]?.c || 0) < 5);
    const buttons = [missed.length && ["redo", "もう一周"], up && ["redo", "難しくしてもう一周"], nextUnit && ["nextunit", `次へ：${nextUnit.title}`], !up && !missed.length && ["redo", "もう一周"]].filter(Boolean);
    play.innerHTML = `<div class="result"><p>${esc(unit.title)}</p><p class="score">${good}<small> / ${total} 一発で言えた</small></p><p class="sub">${Math.floor(sec / 60)}分${sec % 60}秒</p>${missed.length ? `<p class="lab">あやしいセリフ</p><ul>${missed.map(q => `<li>${esc(q.line.text)}</li>`).join("")}</ul>` : `<div style="height:20px"></div>`}<div class="stack">${buttons.map(([k, t], n) => `<button class="big${n ? " line" : ""}" data-a="${k}">${esc(t)}</button>`).join("")}<button class="big line" data-a="exit">台本にもどる</button></div></div>`;
  }
  function restart(items) {
    quit(); practice(root, { script, unit: { ...unit, items }, rec, saveRec, nextUnit, onExit, onNext });
  }
  function options() {
    const sel = (k, n, o) => `<label class="f">${n}<select data-s="${k}">${o.map(([v, t]) => `<option value="${v}"${settings[k] === v ? " selected" : ""}>${t}</option>`).join("")}</select></label>`;
    sheet(`<h2>稽古の設定</h2>${sel("pace", "相手のセリフ", [["fast", "一気に出して、すぐ自分の番"], ["step", "1個ずつタップで見ていく"]])}${sel("level", "難易度", [["auto", "自動（言えたら上がる）"], ...LEVELS.map(l => [String(l.n), `段階${l.n}　${l.hide}`])])}${sel("flick", "フリックで打つ量", [["all", "かくれた所を全部打つ"], ["head", "文節の頭の1文字だけ（速い）"]])}${sel("strict", "判定のきびしさ", [["loose", "ゆるめ（言い回しが少し違ってもOK）"], ["normal", "ふつう（！や…、伸ばしの数は気にしない）"], ["strict", "きっちり（伸ばしの数まで一字一句）"]])}<p class="sub" style="margin:14px 0">フリックの濁点・小さい文字は、打たなくても正解になります（「が」は「か」でOK）。「なぁぁぁ」「ああああ」「ー」などの伸ばしは、いくつ打っても、省いても大丈夫です。</p><button class="big" data-close>閉じる</button>`,
      d => d.querySelectorAll("select").forEach(x => (x.onchange = () => { setting(x.dataset.s, x.value); if (x.dataset.s === "pace") { if (state && !state.tokens && x.value === "fast") { if (state.ready) begin(); else state.chunks = [state.chunks.flat()], state.go = true; } return; } if (x.dataset.s === "level") levels.clear(); if (state && !state.done && state.tokens) { stopVoice(); if (x.dataset.s === "level") { state.cards = null; levels.clear(); levels.set(state.line, (state.lv = levelOf(rec[state.line.id], x.value))); $("#cnt", root).textContent = `段階${state.lv}　${i + 1} / ${queue.length}`; } preset(state); targets(state); draw(); input(); } })));
  }
  function quit() { alive = false; clearTimeout(timer); unhold(); document.removeEventListener("visibilitychange", awake); ["pointerup", "pointercancel"].forEach(n => window.removeEventListener(n, unhold)); stopVoice(); state = null; wake?.release(); window.visualViewport?.removeEventListener("resize", fit); window.visualViewport?.removeEventListener("scroll", fit); document.removeEventListener("keydown", keys); root.onclick = null; }

  root.onclick = e => {
    const mode = e.target.closest("[data-mode]"), card = e.target.closest("[data-c]"), a = e.target.closest("[data-a]")?.dataset.a, s = state;
    if (mode) { setting("mode", mode.dataset.mode); $("#tabs", root).innerHTML = modeTabs(settings.mode); if (s && !s.done && s.tokens) { stopVoice(); s.note2 = ""; preset(s); targets(s); draw(); input(); } return; }
    const ch = e.target.closest(".buf"); if (ch && s && !s.done) { const n = e.target.closest("[data-n]")?.dataset.n; s.pos = n === undefined ? s.buf.length : +n + 1; draw(); return; }
    if (card) { if (!s || s.done) return; if (card.dataset.c === "1") { card.classList.add("hit"); finish(true); } else { s.dirty = true; card.classList.add("ng"); card.disabled = true; navigator.vibrate?.(30); } return; }
    if (a === "exit") { quit(); onExit(); }
    else if (a === "opt") options();
    else if (a === "hint") hint();
    else if (a === "answer") { if (s && !s.done && s.tokens) finish(false); }
    else if (a === "open") { if (!s?.tokens || s.done) return; s.shown = true; s.done = true; draw(); s.done = false; down(); box.innerHTML = `<div class="two"><button class="big line" data-a="ng">まだ</button><button class="big" data-a="good">言えた</button></div>`; }
    else if (a === "good") finish(true, null, 0);
    else if (a === "ng") { finish(false); next(); }
    else if (a === "next") { if (s && !s.done) { finish(false); } next(); }
    else if (a === "mic") { if (s) { s.note2 = ""; draw(); listen(); } }
    else if (a === "more") listen(true);
    else if (a === "say") say();
    else if (a === "check") check();
    else if (a === "step") step();
    else if (a === "back") { if (i > 0) { missed = missed.filter(q => q !== queue[i - 1]); i--; feed.innerHTML = ""; show(); } }
    else if (a === "redo") restart(unit.full || unit.items);
    else if (a === "nextunit") { quit(); onNext(); }
    else if (e.target.closest(".feed")) { if (s?.done && timer) next(); else if (s && !s.tokens) step(); }
  };
  const keys = e => {
    if ($("#sheet").open) return;
    const press = a => { const b = $(`[data-a="${a}"]`, box); if (b) { e.preventDefault(); b.click(); return true; } };
    if (e.target.id === "kb") { if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); check(); } return; }
    if (settings.mode === "flick" && state?.keys && !state.done) { if (e.key === "Backspace") { e.preventDefault(); return erase(); } if (e.key === "Enter") { e.preventDefault(); return decide(); } }
    if (e.key === "Enter" || e.key === " ") press("step") || press("next") || press("open") || press("good") || press("say") || press("mic");
    if (/^[1-4]$/.test(e.key)) box.querySelectorAll(".card")[+e.key - 1]?.click();
  };
  document.addEventListener("keydown", keys);
  root.addEventListener("leave", quit, { once: true });
  show();
}
