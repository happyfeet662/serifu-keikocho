import { $, esc, toast, sheet, modeTabs } from "./ui.js";
import { settings, setting, put } from "./db.js";
import { tokenize, kanaOf, spoken } from "./yomi.js";
import { judge, kanaOk, plain, required, isStretch, sameSound } from "./kana.js";

export const parts = w => (w || "").split(/[・＆&]/);
export const isMine = (l, roles) => l.type === "line" && (roles.includes(l.who) || (/[・＆&]/.test(l.who) && parts(l.who).some(p => roles.includes(p))));
export const canSay = l => /[\p{L}\p{N}]/u.test(spoken(l.text));

const PASS = { voice: { loose: 0.62, normal: 0.78, strict: 0.92 }, key: { loose: 0.72, normal: 0.88, strict: 0.97 } };
const FL = { あ: "あいうえお", か: "かきくけこ", さ: "さしすせそ", た: "たちつてと", な: "なにぬねの", は: "はひふへほ", ま: "まみむめも", や: "や（ゆ）よ", ら: "らりるれろ", わ: "わをんー〜" };
const PAD = ["あ", "か", "さ", "た", "な", "は", "ま", "や", "ら", "゛゜", "わ", "、。"];
const recognizer = () => window.SpeechRecognition || window.webkitSpeechRecognition;

export async function ensureYomi(script, lines) {
  const need = lines.filter(l => !l.yomi || l.yomiOf !== l.text);
  if (!need.length) return;
  const out = await tokenize(need.map(l => spoken(l.text)));
  need.forEach((l, i) => { l.yomi = out[i]; l.yomiOf = l.text; });
  await put("scripts", script);
}

// unit: { title, items:[{line, ctx}] }
export function practice(root, { script, unit, rec, saveRec, nextUnit, onExit, onNext }) {
  let queue = unit.items, i = 0, round = 1, missed = [], firstMiss = [], state = null, timer = 0, alive = true, voice = null, started = Date.now();
  const all = script.scenes.flatMap(s => s.lines).filter(l => l.type === "line" && canSay(l));

  root.innerHTML = `<div class="play"><header><div class="bar"><button class="txt" data-a="exit">終わる</button><span>${esc(unit.title)}</span><span class="n" id="cnt"></span><button class="txt" data-a="opt">設定</button></div><div class="prog"><i id="pg"></i></div></header><div class="feed" id="feed"></div><div class="panel"><div class="tools"><button class="txt" data-a="hint">ヒント</button><button class="txt" data-a="back">ひとつ前</button><button class="txt" data-a="answer">答えを見る</button></div><div id="in"></div><div id="tabs">${modeTabs(settings.mode)}</div></div></div>`;
  const feed = $("#feed", root), box = $("#in", root), play = $(".play", root);
  const fit = () => { const v = window.visualViewport; if (v) { play.style.setProperty("--vh", v.height + "px"); play.style.top = v.offsetTop + "px"; feed.scrollTop = feed.scrollHeight; } };
  window.visualViewport?.addEventListener("resize", fit); window.visualViewport?.addEventListener("scroll", fit); fit();
  let wake; navigator.wakeLock?.request("screen").then(w => (alive ? (wake = w) : w.release())).catch(() => {});

  const down = () => requestAnimationFrame(() => (feed.scrollTop = feed.scrollHeight));
  const add = html => { feed.insertAdjacentHTML("beforeend", html); while (feed.children.length > 50) feed.firstChild.remove(); return feed.lastElementChild; };
  const lineHTML = l => l.type === "line" ? `<div class="ln${isMine(l, script.roles) ? " me" : ""}"><span class="who">${esc(l.who)}</span><p>${esc(l.text)}</p></div>` : `<div class="ln dir">${esc(l.text)}</div>`;

  /* ---- 1つのセリフ ---- */
  async function show() {
    clearTimeout(timer); stopVoice();
    if (i >= queue.length) return endRound();
    const { line, ctx } = queue[i];
    feed.querySelectorAll(".ln").forEach(n => { n.classList.add("old"); n.classList.remove("now"); });
    ctx.forEach(l => add(lineHTML(l)));
    const el = add(`<div class="ln me now"><span class="who">${esc(line.who)}</span><p></p></div>`);
    state = { line, el, p: $("p", el), dirty: false, done: false, tries: 0, tokens: null, open: new Set(), cur: 0, t: Date.now() };
    $("#cnt", root).textContent = `${i + 1} / ${queue.length}`; $("#pg", root).style.width = (i / queue.length) * 100 + "%";
    const s = state;
    try { await ensureYomi(script, [line]); if (s !== state || !alive) return; s.tokens = line.yomi; }
    catch { s.noYomi = true; s.tokens = [...new Intl.Segmenter("ja", { granularity: "word" }).segment(spoken(line.text))].map(x => [x.segment, "", 1]); }
    s.note = (line.text.match(/^[（(][^）)]*[）)]/) || [""])[0];
    preset(s); targets(s); draw(); input(); down();
    const q = early; early = []; q.forEach(kana);
  }
  // 見え方の設定にあわせて、はじめから見せる語を決める
  function preset(s) {
    const w = s.tokens.map((t, k) => (canWord(t[0]) ? k : -1)).filter(k => k >= 0);
    if (settings.view === "all") w.forEach(k => s.open.add(k));
    if (settings.view === "head" && w.length > 1) s.open.add(w[0]);
    if (settings.view === "half") w.forEach((k, n) => { if ((n + round) % 2) s.open.add(k); });
  }
  const canWord = t => /[\p{L}\p{N}]/u.test(t);
  function targets(s) {
    s.keys = [];
    s.tokens.forEach((t, k) => { if (settings.flick === "head") { if (t[2] && t[1]) s.keys.push({ k, c: t[1][0], n: 0, prev: "" }); } });
    if (settings.flick !== "head") s.keys = required(s.tokens, settings.strict === "strict");
    s.cur = 0;
  }
  function draw(ok) {
    const s = state; if (!s) return;
    let h = s.note ? `<span class="note">${esc(s.note)}</span>` : "";
    if (s.done) h += s.tokens.map((t, k) => { const m = x => `<span class="miss">${esc(x)}</span>`, o = ok ? ok[k] : true; return Array.isArray(o) ? [...t[0]].map((c, n) => (o[n] ? esc(c) : m(c))).join("") : o ? esc(t[0]) : m(t[0]); }).join("");
    else if (settings.mode === "flick" && !s.noYomi) {
      const key = s.keys[s.cur], at = key ? key.k : s.tokens.length;
      s.tokens.forEach((t, k) => {
        if (k < at) h += esc(t[0]);
        else if (k === at) { const typed = settings.flick === "head" ? "" : t[1].slice(0, key.n); h += `<span class="typed">${esc(typed)}</span><span class="caret">${s.peek ? esc(key.c) : "&nbsp;"}</span>`; if (s.open.has(k)) h += `<span class="note">${esc(t[0])}</span>`; }
        else if (s.open.has(k)) h += `<span class="note">${esc(t[0])}</span>`;
        else if (settings.view !== "none" && !canWord(t[0])) h += esc(t[0]);
      });
      h += `<span class="left">あと${s.keys.length - s.cur}</span>`;
    } else if (settings.view === "none") { let gap = false; s.tokens.forEach((t, k) => { if (s.open.has(k)) { h += esc(t[0]); gap = false; } else if (!gap) { h += `<span class="hole" style="width:3.2em"></span>`; gap = true; } }); }
    else s.tokens.forEach((t, k) => { h += s.open.has(k) || !canWord(t[0]) ? esc(t[0]) : `<span class="hole" style="width:${[...t[0]].length}em"></span>`; });
    s.p.innerHTML = h;
  }
  const next = () => { clearTimeout(timer); timer = 0; i++; show(); };
  function finish(good, ok, wait) {
    const s = state; if (!s || s.done) return;
    s.done = true; stopVoice();
    if (!good) s.dirty = true;
    if (s.dirty) { if (!missed.includes(queue[i])) missed.push(queue[i]); if (round === 1) firstMiss.push(queue[i]); }
    if (round === 1) { const r = rec[s.line.id] || { ok: 0, ng: 0 }; r.last = s.dirty ? 0 : 1; s.dirty ? r.ng++ : r.ok++; rec[s.line.id] = r; saveRec(); }
    draw(ok); s.el.classList.toggle("ok", good); down();
    if (good) timer = setTimeout(next, wait ?? 420); else nextPanel();
  }
  function nextPanel(again) {
    box.innerHTML = `<div class="${again ? "two" : ""}">${again ? '<button class="big line" data-a="again">もう一回</button>' : ""}<button class="big" data-a="next">次へ</button></div>`;
  }
  function hint() {
    const s = state; if (!s || s.done || !s.tokens) return; s.dirty = true;
    if (settings.mode === "flick" && !s.noYomi) { if (s.peek) return; s.peek = true; const k = s.keys[s.cur]?.k; if (k !== undefined) s.open.add(k); }
    else { const k = s.tokens.findIndex((t, k) => canWord(t[0]) && !s.open.has(k)); if (k < 0) return; s.open.add(k); }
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
      if (!$(".pad", box)) box.innerHTML = `<div class="pad">${PAD.map(k => { const f = FL[k]; return `<div class="key" data-k="${k}">${k}${f ? `<small class="l">${f[1]}</small><small class="u">${f[2]}</small><small class="r">${f[3]}</small>${k === "わ" ? "" : `<small class="d">${f[4]}</small>`}` : ""}</div>`; }).join("")}</div>`;
    }
    if (m === "key") {
      if (!$("textarea", box)) { box.innerHTML = `<div class="kb"><textarea id="kb" rows="1" placeholder="セリフを入力" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done" aria-label="セリフを入力"></textarea><button data-a="check">判定</button></div>`; }
      const t = $("#kb", box); t.value = ""; t.focus({ preventScroll: true });
    }
    if (m === "voice") voicePanel(), listen();
  }
  function cards() {
    const s = state, len = s.line.text.length, seen = new Set([plain(s.line.text)]);
    const pool = all.filter(l => l !== s.line).map(l => ({ l, r: (isMine(l, script.roles) ? 0 : 40) + Math.abs(l.text.length - len) * 0.8 + Math.random() * 25 })).sort((a, b) => a.r - b.r);
    const pick = [s.line]; for (const { l } of pool) { const k = plain(l.text); if (!seen.has(k)) { seen.add(k); pick.push(l); } if (pick.length === 4) break; }
    for (let a = pick.length - 1; a > 0; a--) { const b = Math.floor(Math.random() * (a + 1)); [pick[a], pick[b]] = [pick[b], pick[a]]; }
    box.innerHTML = `<div class="cards">${pick.map(l => `<button class="card" data-c="${l === s.line ? 1 : 0}">${esc(spoken(l.text).slice(0, 64))}${spoken(l.text).length > 64 ? "…" : ""}</button>`).join("")}</div>`;
  }
  // フリック：指ごとに追い、離した瞬間に1文字判定
  const touches = new Map();
  let early = [], tail = null; // early:切り替え中に打たれた文字、tail:前のセリフの最後の文字
  const charAt = (k, dx, dy) => { const f = FL[k]; if (!f) return ""; if (Math.hypot(dx, dy) < 16) return f[0]; return Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? f[1] : f[3]) : dy < 0 ? f[2] : f[4]; };
  box.addEventListener("pointerdown", e => { const k = e.target.closest(".key"); if (!k) return; e.preventDefault(); touches.set(e.pointerId, { k, x: e.clientX, y: e.clientY, h: k.innerHTML }); try { k.setPointerCapture(e.pointerId); } catch {} k.classList.add("on"); });
  box.addEventListener("pointermove", e => { const t = touches.get(e.pointerId); if (!t || !FL[t.k.dataset.k]) return; const c = charAt(t.k.dataset.k, e.clientX - t.x, e.clientY - t.y); if (c !== t.c) { t.c = c; t.k.firstChild.nodeValue = c; } });
  const lift = e => { const t = touches.get(e.pointerId); if (!t) return; touches.delete(e.pointerId); t.k.classList.remove("on"); t.k.firstChild.nodeValue = t.k.dataset.k; if (e.type === "pointerup") kana(charAt(t.k.dataset.k, e.clientX - t.x, e.clientY - t.y)); };
  box.addEventListener("pointerup", lift); box.addEventListener("pointercancel", lift);
  function kana(c) {
    const s = state; if (!c || /[（）〜]/.test(c) || !s || settings.mode !== "flick") return;
    if (s.done) { if (timer && !isStretch(c, tail)) { early.push(c); next(); } return; }
    if (!s.keys) { early.push(c); return; }
    const q = s.keys[s.cur]; if (!q) return;
    if (kanaOk(c, q.c, q.prev)) { s.cur++; s.peek = false; s.bad = 0; if (s.cur >= s.keys.length) { tail = q; return finish(true, null, q.stretch ? 700 : 320); } draw(); down(); }
    else if (isStretch(c, s.cur ? s.keys[s.cur - 1] : Date.now() - s.t < 1500 ? tail : null)) return; // 「なぁぁぁ」の数はざっくりでよい
    else { s.dirty = true; s.bad = (s.bad || 0) + 1; if (s.bad >= 2) s.peek = true; draw(); s.p.classList.remove("shake"); void s.p.offsetWidth; s.p.classList.add("shake"); navigator.vibrate?.(30); }
  }
  // キーボード
  let kt = 0;
  async function check(final) {
    const s = state, t = $("#kb", box); if (!s?.tokens || s.done || !t || !t.value.trim()) return;
    const v = t.value, want = spoken(s.line.text);
    if (plain(v) === plain(want)) return finish(true);
    let k = ""; try { k = await kanaOf(v); } catch { k = v; }
    if (s !== state || s.done) return;
    if (s.noYomi) { if (final) { s.dirty = true; finish(false); } return; }
    const strict = settings.strict === "strict", r = judge(s.tokens, k, strict);
    if (!final) { if (t.value === v && sameSound(k, s.tokens.map(x => x[1]).join(""), strict)) finish(true); return; }
    s.heard = v;
    if (r.score >= PASS.key[settings.strict]) return finish(true, r.ok, r.score > 0.99 ? 420 : 1100);
    finish(false, r.ok); s.p.insertAdjacentHTML("beforeend", `<div class="heard">入力：${esc(v)}</div>`); down();
  }
  box.addEventListener("input", e => { if (e.target.id !== "kb" || e.isComposing) return; clearTimeout(kt); kt = setTimeout(() => check(false), 90); });
  box.addEventListener("compositionend", () => { clearTimeout(kt); kt = setTimeout(() => check(false), 90); });
  // 声
  function voicePanel(msg = "", live = false) { box.innerHTML = `<div class="voice"><b class="${live ? "live" : ""}">${live ? "聞いています" : "声で答える"}</b><span id="vt">${esc(msg)}</span></div>${live ? "" : '<button class="big" data-a="mic">話す</button>'}`; }
  function stopVoice() { if (voice) { const v = voice; voice = null; v.dead = true; try { v.r.abort(); } catch {} } }
  let last = 0;
  function listen() {
    const Rec = recognizer();
    if (!Rec) { voicePanel("このブラウザは音声入力に対応していません。iPhoneはSafari、AndroidはChromeで開いてください。"); return; }
    stopVoice();
    const s = state, r = new Rec(), v = (voice = { r, text: "" });
    r.lang = "ja-JP"; r.interimResults = true; r.continuous = true; r.maxAlternatives = 1;
    voicePanel("", true);
    let n = 0, quiet = 0;
    const weigh = async end => {
      const k = ++n, text = v.text; if (!text) return;
      let kn; try { kn = await kanaOf(text); } catch { kn = text; }
      if (v.dead || s !== state || s.done || k !== n) return;
      const q = judge(s.tokens, kn, settings.strict === "strict"), pass = PASS.voice[settings.strict];
      if (q.score >= pass && (q.tail || q.score > 0.95 || end)) { stopVoice(); return finish(true, q.ok, q.score > 0.95 ? 420 : 1000); }
      if (end) { stopVoice(); s.dirty = true; s.done = true; draw(q.ok); s.done = false; s.p.insertAdjacentHTML("beforeend", `<div class="heard">聞こえた言葉：${esc(text)}</div>`); s.wrong = q.ok; nextPanel(true); down(); }
    };
    r.onresult = e => { if (v.dead) return; v.text = [...e.results].map(x => x[0].transcript).join(""); const t = $("#vt", box); if (t) t.textContent = v.text; clearTimeout(quiet); quiet = setTimeout(() => weigh(true), 1600); weigh(false); };
    r.onerror = e => { if (v.dead) return; if (/not-allowed|service/.test(e.error)) { v.dead = true; voice = null; voicePanel("マイクを使えません。ブラウザの設定でマイクを許可してください。"); } };
    r.onend = () => { if (v.dead) return; clearTimeout(quiet); if (v.text) weigh(true); else { voice = null; if (Date.now() - last > 2500 && s === state && !document.hidden) listen(); else voicePanel("声が聞こえませんでした。"); } };
    const go = tries => { if (v.dead) return; try { last = Date.now(); r.start(); } catch { tries ? setTimeout(() => go(tries - 1), 150) : voicePanel("もう一度「話す」を押してください。"); } };
    go(4);
  }

  /* ---- 周の終わり ---- */
  function endRound() {
    $("#pg", root).style.width = "100%";
    if (missed.length) {
      round++; queue = missed; missed = []; i = 0;
      add(`<div class="sep">まちがい直し　${queue.length}個</div>`); return show();
    }
    result();
  }
  function result() {
    state = null; stopVoice(); document.activeElement?.blur?.();
    const total = unit.items.length, good = total - firstMiss.length, sec = Math.round((Date.now() - started) / 1000);
    play.innerHTML = `<div class="result"><p>${esc(unit.title)}</p><p class="score">${good}<small> / ${total} 一発で言えた</small></p><p class="sub">${Math.floor(sec / 60)}分${sec % 60}秒${round > 1 ? `・まちがい直し ${round - 1}回` : ""}</p>${firstMiss.length ? `<p class="lab">あやしいセリフ</p><ul>${firstMiss.map(q => `<li>${esc(q.line.text)}</li>`).join("")}</ul>` : `<div style="height:20px"></div>`}<div class="stack">${firstMiss.length ? `<button class="big" data-a="weak">あやしい${firstMiss.length}個をもう一周</button><button class="big line" data-a="redo">全部もう一周</button>` : `${nextUnit ? `<button class="big" data-a="nextunit">次へ：${esc(nextUnit.title)}</button>` : ""}<button class="big line" data-a="redo">もう一周</button>`}${firstMiss.length && nextUnit ? `<button class="big line" data-a="nextunit">次へ：${esc(nextUnit.title)}</button>` : ""}<button class="big line" data-a="exit">台本にもどる</button></div></div>`;
  }
  function restart(items) {
    quit(); practice(root, { script, unit: { ...unit, items }, rec, saveRec, nextUnit, onExit, onNext });
  }
  function options() {
    const sel = (k, n, o) => `<label class="f">${n}<select data-s="${k}">${o.map(([v, t]) => `<option value="${v}"${settings[k] === v ? " selected" : ""}>${t}</option>`).join("")}</select></label>`;
    sheet(`<h2>稽古の設定</h2>${sel("view", "自分のセリフの見え方", [["none", "全部かくす"], ["head", "最初の言葉だけ見せる"], ["half", "半分だけ見せる"], ["all", "全部見せる"]])}${sel("flick", "フリックで打つ量", [["all", "全部打つ"], ["head", "文節の頭の1文字だけ（速い）"]])}${sel("strict", "判定のきびしさ", [["loose", "ゆるめ（言い回しが少し違ってもOK）"], ["normal", "ふつう（！や…、伸ばしの数は気にしない）"], ["strict", "きっちり（伸ばしの数まで一字一句）"]])}<p class="sub" style="margin:14px 0">フリックの濁点・小さい文字は、打たなくても正解になります（「が」は「か」でOK）。「なぁぁぁ」「ああああ」「ー」などの伸ばしは、いくつ打っても、省いても大丈夫です。</p><button class="big" data-close>閉じる</button>`,
      d => d.querySelectorAll("select").forEach(x => (x.onchange = () => { setting(x.dataset.s, x.value); if (state && !state.done && state.tokens) { stopVoice(); state.open.clear(); state.peek = false; preset(state); targets(state); draw(); input(); } })));
  }
  function quit() { alive = false; clearTimeout(timer); stopVoice(); state = null; wake?.release(); window.visualViewport?.removeEventListener("resize", fit); window.visualViewport?.removeEventListener("scroll", fit); document.removeEventListener("keydown", keys); root.onclick = null; }

  root.onclick = e => {
    const mode = e.target.closest("[data-mode]"), card = e.target.closest("[data-c]"), a = e.target.closest("[data-a]")?.dataset.a, s = state;
    if (mode) { setting("mode", mode.dataset.mode); $("#tabs", root).innerHTML = modeTabs(settings.mode); if (s && !s.done && s.tokens) { stopVoice(); targets(s); draw(); input(); } return; }
    if (card) { if (!s || s.done) return; if (card.dataset.c === "1") { card.classList.add("hit"); finish(true); } else { s.dirty = true; card.classList.add("ng"); card.disabled = true; navigator.vibrate?.(30); } return; }
    if (a === "exit") { quit(); onExit(); }
    else if (a === "opt") options();
    else if (a === "hint") hint();
    else if (a === "answer") { if (s && !s.done && s.tokens) finish(false); }
    else if (a === "open") { if (!s?.tokens || s.done) return; s.shown = true; s.done = true; draw(); s.done = false; down(); box.innerHTML = `<div class="two"><button class="big line" data-a="ng">まだ</button><button class="big" data-a="good">言えた</button></div>`; }
    else if (a === "good") finish(true, null, 0);
    else if (a === "ng") { finish(false); next(); }
    else if (a === "next") { if (s && !s.done) { finish(false, s.wrong); } next(); }
    else if (a === "again") { draw(); listen(); }
    else if (a === "mic") listen();
    else if (a === "check") check(true);
    else if (a === "back") { if (i > 0) { missed = missed.filter(q => q !== queue[i - 1]); i--; feed.innerHTML = ""; show(); } }
    else if (a === "weak") restart(firstMiss);
    else if (a === "redo") restart(unit.full || unit.items);
    else if (a === "nextunit") { quit(); onNext(); }
    else if (s?.done && timer && e.target.closest(".feed")) next();
  };
  const keys = e => {
    if ($("#sheet").open) return;
    const press = a => { const b = $(`[data-a="${a}"]`, box); if (b) { e.preventDefault(); b.click(); return true; } };
    if (e.target.id === "kb") { if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); check(true); } return; }
    if (e.key === "Enter" || e.key === " ") press("next") || press("open") || press("good") || press("mic");
    if (/^[1-4]$/.test(e.key)) box.querySelectorAll(".card")[+e.key - 1]?.click();
  };
  document.addEventListener("keydown", keys);
  root.addEventListener("leave", quit, { once: true });
  show();
}
