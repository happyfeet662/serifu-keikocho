import { $, esc, toast, sheet, modeTabs } from "./ui.js";
import * as db from "./db.js";
import { settings, setting, uid } from "./db.js";
import { fromText } from "./structure.js";
import { LEVELS } from "./level.js";
import { findVariants } from "./variants.js";
import { practice, isMine, canSay, ensureYomi, parts } from "./practice.js";

const app = $("#app"), file = $("#file");
const COLORS = ["#9cc9d9", "#b3d3a0", "#f1bcc1", "#ecd675", "#cbbbe0", "#f2b98a"];
let script = null, rec = {};

const SAMPLE = `# 一場　放課後の教室
夕日が差し込んでいる。
ハルカ「まだ残ってたんだ」
ソウタ「うん、ちょっと考えごと」
ハルカ「また劇のこと？　本番、来週だもんね」
ソウタ「最後のセリフが、どうしても飛ぶんだよ」
ハルカ「じゃあ、ここで一回通してみようよ」
ソウタ「いいの？　助かる」
# 二場　屋上
風が強い。
ソウタ「ここなら大きな声を出しても平気だ」
ハルカ「先生に見つかったら怒られるけどね」
ソウタ「そのときは一緒に怒られてくれ」
ハルカ「やだよ。パンおごってくれるなら考える」
ソウタ「わかった、メロンパン二つ」`;

/* ---------- 本棚 ---------- */
async function library() {
  script = null; app.onclick = null;
  const list = (await db.all()).sort((a, b) => b.used - a.used);
  app.innerHTML = `<div class="page"><h1 class="brand">OBOE</h1>${list.length ? `<div class="shelf">${list.map(s => `<button class="book" data-id="${s.id}"><span class="cover" style="--c:${s.color}"><b>${esc(s.title)}</b></span><span class="sub">${esc(s.roles.join("・") || "役を選ぶ")}</span></button>`).join("")}</div>` : `<p class="empty">台本のPDFを読み込むと、役とシーンに分けて、自分のセリフだけを稽古できます。</p>`}<div class="stack"><button class="big" data-a="pdf">台本のPDFを読み込む</button><button class="big line" data-a="paste">文字を貼りつけて作る</button>${list.length ? "" : `<button class="big line" data-a="sample">見本の台本でためす</button>`}</div><p class="sub" style="margin-top:18px">写真（画像）も読み込めます。台本はこの端末の中だけに保存され、外には送られません。声の入力を使うときだけ、話した声が端末の音声認識（AppleやGoogle）に送られることがあります。</p></div>`;
  app.onclick = async e => {
    const id = e.target.closest("[data-id]")?.dataset.id, a = e.target.closest("[data-a]")?.dataset.a;
    if (id) go("s/" + id);
    if (a === "pdf") file.click();
    if (a === "sample") { const s = await create("放課後の稽古", fromText(SAMPLE)); s.roles = ["ソウタ"]; await db.put("scripts", s); go("s/" + s.id); }
    if (a === "paste") sheet(`<h2>文字を貼りつけて作る</h2><p class="sub">「役名「セリフ」」か「役名：セリフ」の形で、1行に1セリフ。シーンの行は先頭に # を付けてください。</p><label class="f">題名<input id="pt"></label><label class="f">台本<textarea id="px" style="min-height:34vh"></textarea></label><button class="big" id="ps" style="margin-top:16px">作る</button>`, d => ($("#ps", d).onclick = async () => {
      const sc = fromText($("#px", d).value); if (!sc.some(s => s.lines.some(l => l.type === "line"))) return toast("セリフが見つかりません。「役名：セリフ」の形にしてください。");
      const s = await create($("#pt", d).value.trim() || "無題の台本", sc); d.close(); go("s/" + s.id);
    }));
  };
}
async function create(title, scenes, crops) {
  const n = (await db.all()).length;
  const s = { id: uid(), title, color: COLORS[n % COLORS.length], roles: [], used: Date.now(), hasCrops: !!crops?.length,
    scenes: scenes.map(c => ({ id: uid(), title: c.title, lines: c.lines.map(l => ({ id: uid(), type: l.type, who: l.who, text: l.text, check: l.check || undefined, refs: l.refs?.length ? l.refs : undefined })) })) };
  if (crops?.length) await db.put("crops", crops, s.id);
  await db.put("scripts", s); navigator.storage?.persist?.();
  return s;
}
file.onchange = async () => {
  const files = [...file.files]; file.value = ""; if (!files.length) return;
  app.onclick = null;
  app.innerHTML = `<div class="page load"><h1 class="title">${esc(files[0].name)}</h1><div class="prog"><i id="ip" style="width:0"></i></div><p id="im">読み込んでいます</p><p class="sub" style="margin-top:12px">画面を開いたままお待ちください。</p></div>`;
  try {
    const { importFiles } = await import("./importer.js");
    const r = await importFiles(files, (m, p) => { const a = $("#im"), b = $("#ip"); if (a) { a.textContent = m; b.style.width = p * 100 + "%"; } });
    if (!r.scenes.some(s => s.lines.some(l => l.type === "line"))) throw new Error("セリフを見つけられませんでした。「役名「セリフ」」や「役名：セリフ」の形の台本か確認してください。");
    const name = files[0].name.replace(/\.[^.]+$/, "").replace(/[_＿]?(初稿|第.稿|決定稿|最終稿)$/, "");
    const s = await create(r.ocr || !r.title ? name : r.title, r.scenes, r.crops);
    go("s/" + s.id);
  } catch (e) { console.error(e); await library(); toast(e.message || "読み込めませんでした"); }
};

/* ---------- 台本ページ ---------- */
function roleCounts() { const m = new Map(); script.scenes.forEach(s => s.lines.forEach(l => { if (l.type === "line") for (const w of new Set(parts(l.who))) m.set(w, (m.get(w) || 0) + 1); })); return [...m].sort((a, b) => b[1] - a[1]); }
function items(scene) {
  const out = []; let from = 0;
  scene.lines.forEach((l, k) => { if (isMine(l, script.roles) && canSay(l)) { out.push({ line: l, ctx: scene.lines.slice(Math.max(from, k - 4), k), all: scene.lines.slice(from, k) }); from = k + 1; } });
  return out;
}
function units() {
  const per = { ten: 10, five: 5 }[settings.unit], sc = script.scenes.map((s, k) => ({ title: s.title || (script.scenes.length > 1 ? `シーン${k + 1}` : "全体"), items: items(s) }));
  if (settings.unit === "all") return [{ title: "通し", items: sc.flatMap(s => s.items) }];
  if (!per) return sc;
  return sc.flatMap(s => { if (!s.items.length) return []; const n = Math.max(1, Math.round(s.items.length / per)), z = Math.ceil(s.items.length / n); return Array.from({ length: n }, (_, k) => ({ title: n > 1 ? `${s.title}（${k + 1}/${n}）` : s.title, items: s.items.slice(k * z, (k + 1) * z) })).filter(u => u.items.length); });
}
const row = (u, k, cls = "") => { const c = q => rec[q.line.id]?.c || 0, ok = u.items.filter(q => c(q) >= 5).length, n = u.items.length, p = n ? u.items.reduce((a, q) => a + c(q), 0) / n / 5 : 0; return `<button class="row ${cls}" data-u="${k}"${n ? "" : " disabled"}><b>${esc(u.title)}</b><span class="n">${n ? (cls ? `${n}個` : `覚えた ${ok} / ${n}`) : "出番なし"}</span>${n && !cls ? `<i style="--p:${p * 100}%"></i>` : ""}</button>`; };
let showAll = false, rolesOpen = true;
async function openScript(id) {
  const same = script?.id === id; script = same ? script : await db.get("scripts", id); if (!script) return go("");
  { const has = new Set(roleCounts().map(r => r[0])); script.roles = script.roles.filter(r => has.has(r)); }
  if (!same || !script.roles.length) { showAll = false; rolesOpen = !script.roles.length; }
  if (script.notSame) { script.variants = [...(script.variants || []), ...script.notSame.map(k => ({ pair: k.split("|"), to: "", was: {}, had: [] }))]; delete script.notSame; }
  rec = (await db.get("records", id)) || {};
  script.used = Date.now(); db.put("scripts", script);
  drawScript(); askVariants();
}
// 似た役名があれば「表記ゆれですか？」と先に聞く
async function askVariants() {
  const s = script, here = () => s === script && !inPlay && location.hash === "#s/" + s.id;
  for (;;) {
    const pair = (await findVariants(s.scenes, roleCounts(), (s.variants || []).map(v => [...v.pair].sort().join("|"))))[0];
    if (!pair || !here() || $("#sheet").open) return;
    const n = new Map(roleCounts()), ex = r => s.scenes.flatMap(x => x.lines).find(l => l.type === "line" && parts(l.who).includes(r) && canSay(l))?.text || "";
    const answer = await new Promise(ok => {
      const d = sheet(`<h2>これは表記ゆれですか？</h2><p class="sub">よく似た役名が見つかりました。同じ役なら、ひとつにまとめます。</p><div class="rows" style="margin:14px 0 18px">${pair.map(r => `<div class="row"><b>${esc(r)}</b><span class="n">セリフ ${n.get(r)}個</span><span class="sub" style="grid-column:1/-1">「${esc(ex(r).slice(0, 40))}${ex(r).length > 40 ? "…" : ""}」</span></div>`).join("")}</div><div class="stack">${pair.map((r, k) => `<button class="big" data-v="${k}">はい、「${esc(r)}」にそろえる</button>`).join("")}<button class="big line" data-v="no">いいえ、別の役</button></div>`,
        d => d.querySelectorAll("[data-v]").forEach(b => (b.onclick = () => { ok(b.dataset.v); d.close(); })));
      d.addEventListener("close", () => ok(null), { once: true });
    });
    if (answer === null) return; // 閉じただけなら、次に開いたときにまた聞く
    setVariant(s, pair, answer === "no" ? "" : pair[+answer]);
    await db.put("scripts", s);
    if (!here()) return;
    drawScript();
  }
}
// 表記ゆれの答えを決める・変える。to が空なら「別の役」。元の役名を行ごとに残すので、いつでも戻せる
function setVariant(s, pair, to) {
  const list = (s.variants ||= []), key = p => [...p].sort().join("|"), lines = () => s.scenes.flatMap(x => x.lines);
  let v = list.find(x => key(x.pair) === key(pair));
  if (!v) list.push((v = { pair: [...pair], to: "", was: {}, had: [] }));
  if (v.to) { // いったん元に戻す
    for (const l of lines()) if (v.was[l.id] && parts(l.who).includes(v.to)) l.who = v.was[l.id];
    if (s.roles.includes(v.to) && v.had.length) s.roles = [...new Set(s.roles.flatMap(r => (r === v.to ? v.had : [r])))];
  }
  v.to = to; v.was = {}; v.had = [];
  if (!to) return;
  const from = v.pair.find(r => r !== to);
  v.had = v.pair.filter(r => s.roles.includes(r));
  for (const l of lines()) if (l.type === "line" && parts(l.who).includes(from)) v.was[l.id] = l.who;
  renameRoles(s, new Map([[from, to]]));
}
function variantSheet(after) {
  const s = script;
  sheet(`<h2>表記ゆれの設定</h2><p class="sub">答えはいつでも変えられます。稽古の記録は消えません。</p>${s.variants.map((v, k) => `<label class="f">「${esc(v.pair[0])}」と「${esc(v.pair[1])}」<select data-k="${k}">${v.pair.map((r, n) => `<option value="${n}"${v.to === r ? " selected" : ""}>同じ役：「${esc(r)}」にそろえる</option>`).join("")}<option value=""${v.to ? "" : " selected"}>別の役</option></select></label>`).join("")}<button class="big" id="ok" style="margin-top:18px">保存</button>`, d => ($("#ok", d).onclick = async () => {
    d.querySelectorAll("select").forEach(x => { const v = s.variants[+x.dataset.k], to = x.value === "" ? "" : v.pair[+x.value]; if (to !== v.to) setVariant(s, v.pair, to); });
    await db.put("scripts", s); d.close(); toast("変更しました"); after();
  }));
}
function renameRoles(s, m) {
  const f = w => m.get(w) || w;
  s.scenes.forEach(x => x.lines.forEach(l => { if (l.type === "line") l.who = [...new Set(parts(l.who).map(f))].join("・"); }));
  s.roles = [...new Set(s.roles.map(f))];
}
function drawScript() {
  const roles = roleCounts(), us = script.roles.length ? units() : [], bad = script.scenes.flatMap(s => s.lines).filter(l => l.check).length;
  const weak = script.roles.length ? { title: "苦手なセリフだけ", items: script.scenes.flatMap(items).filter(q => rec[q.line.id] && !rec[q.line.id].last) } : { items: [] };
  const shut = !rolesOpen && script.roles.length > 0, many = !shut && roles.length > 12 && !showAll, shown = shut ? roles.filter(r => script.roles.includes(r[0])) : many ? roles.filter((r, k) => k < 10 || script.roles.includes(r[0])) : roles;
  const y = window.scrollY;
  app.innerHTML = `<div class="page"><div class="bar"><button class="txt" data-a="home">本棚</button><button class="txt" data-a="edit">台本を直す</button></div><h1 class="title">${esc(script.title)}</h1>${bad ? `<button class="warn" data-a="edit">読み取りに自信がない行が${bad}行あります。タップして確認してください。</button>` : ""}<p class="lab">あなたの役${shut ? "" : "（いくつでも）"}</p><div class="chips">${shown.map(([r, n]) => `<button class="chip" data-r="${esc(r)}" aria-pressed="${script.roles.includes(r)}">${esc(r)}<small>${n}</small></button>`).join("")}${many ? `<button class="txt" data-a="more">ほかの役</button>` : ""}${shut ? `<button class="txt" data-a="roles">役を変える</button>` : ""}</div>${script.variants?.length && !shut ? `<button class="txt" data-a="variants">表記ゆれの設定</button>` : ""}${us.length ? `<div class="opt"><p class="lab">区切り</p><div class="seg">${[["scene", "シーン"], ["ten", "10個"], ["five", "5個"], ["all", "通し"]].map(([k, n]) => `<button data-unit="${k}" aria-pressed="${settings.unit === k}">${n}</button>`).join("")}</div></div><div class="opt"><p class="lab">難易度</p><div class="seg">${[["auto", "自動"], ...LEVELS.map(l => [String(l.n), l.n])].map(([k, n]) => `<button data-level="${k}" aria-pressed="${settings.level === k}">${n}</button>`).join("")}</div></div><p class="sub" style="margin-top:4px">${settings.level === "auto" ? "言えたら難しく、まちがえたらやさしくなります。" : (l => `${l.name}：${l.hide}（選ぶ：${l.cards}）`)(LEVELS[settings.level - 1])}</p><div class="opt"><p class="lab">相手のセリフ</p><div class="seg">${[["fast", "一気に出す"], ["step", "1個ずつ見る"]].map(([k, n]) => `<button data-pace="${k}" aria-pressed="${settings.pace === k}">${n}</button>`).join("")}</div></div><div class="rows" style="margin-top:16px">${weak.items.length ? row(weak, "weak", "weak") : ""}${us.map((u, k) => row(u, k)).join("")}</div><div class="dock">${modeTabs(settings.mode)}</div>` : `<p class="empty">自分の役を選ぶと、稽古をはじめられます。</p>`}</div>`;
  window.scrollTo(0, y);
  app.onclick = async e => {
    const t = e.target.closest("button"); if (!t) return; const d = t.dataset;
    if (d.a === "home") go(""); if (d.a === "edit") go("e/" + script.id); if (d.a === "variants") variantSheet(drawScript); if (d.a === "roles") { rolesOpen = true; drawScript(); } if (d.a === "more") { showAll = true; drawScript(); }
    if (d.r) { script.roles = script.roles.includes(d.r) ? script.roles.filter(r => r !== d.r) : [...script.roles, d.r]; await db.put("scripts", script); drawScript(); warm(); }
    if (d.unit) { setting("unit", d.unit); drawScript(); }
    if (d.level) { setting("level", d.level); drawScript(); }
    if (d.pace) { setting("pace", d.pace); drawScript(); }
    if (d.mode) { setting("mode", d.mode); drawScript(); }
    if (d.u) start(d.u === "weak" ? weak : us[+d.u], us, d.u === "weak" ? -1 : +d.u);
  };
  warm();
}
// 稽古を始めた瞬間に待たせないよう、よみがなを先に付けておく
let warming = 0;
function warm() { clearTimeout(warming); const s = script; warming = setTimeout(() => { if (s && s === script && s.roles.length) ensureYomi(s, s.scenes.flatMap(items).map(q => q.line)).catch(() => {}); }, 400); }
function start(unit, us, k) {
  const s = script; let nk = k < 0 ? -1 : us.findIndex((u, n) => n > k && u.items.length);
  if (!inPlay) { history.pushState({ play: 1 }, ""); inPlay = true; }
  app.onclick = null; window.scrollTo(0, 0);
  practice(app, { script: s, unit: { ...unit, full: unit.items }, rec, saveRec: () => db.put("records", rec, s.id), nextUnit: nk >= 0 ? us[nk] : null, onExit: () => history.back(), onNext: () => start(us[nk], us, nk) });
}
let inPlay = false;

/* ---------- 台本を直す ---------- */
let onlyBad = false;
async function editor(id) {
  if (script?.id !== id) script = await db.get("scripts", id); if (!script) return go("");
  const save = () => db.put("scripts", script);
  const crops = script.hasCrops ? (await db.get("crops", id)) || [] : [];
  const draw = () => {
    const bad = script.scenes.flatMap(s => s.lines).filter(l => l.check).length; if (!bad) onlyBad = false;
    const y = window.scrollY;
    app.innerHTML = `<div class="page"><div class="bar"><button class="txt" data-a="back">もどる</button><button class="txt" data-a="names">役名・題名</button></div>${bad ? `<div class="seg" style="margin-top:8px"><button data-a="all" aria-pressed="${!onlyBad}">すべて</button><button data-a="bad" aria-pressed="${onlyBad}">要確認 ${bad}</button></div>` : ""}<p class="sub" style="margin-top:10px">直したい行をタップしてください。</p>${script.scenes.map((s, a) => { const ls = s.lines.map((l, b) => (onlyBad && !l.check ? "" : `<button class="ed${l.type === "line" ? "" : " d"}${l.check ? " c" : ""}" data-l="${a},${b}"><span class="who">${esc(l.who || "")}</span><span>${esc(l.text)}</span></button>`)).join(""); return onlyBad && !ls ? "" : `<button class="ed s" data-s="${a}"><span>${esc(s.title || "（シーン名なし）")}</span></button>${ls}`; }).join("")}</div>`;
    window.scrollTo(0, y);
  };
  draw();
  app.onclick = e => {
    const t = e.target.closest("button"); if (!t) return; const d = t.dataset;
    if (d.a === "back") history.length > 1 ? history.back() : go("s/" + id);
    if (d.a === "all" || d.a === "bad") { onlyBad = d.a === "bad"; window.scrollTo(0, 0); draw(); }
    if (d.a === "names") names();
    if (d.s) sceneSheet(+d.s);
    if (d.l) lineSheet(...d.l.split(",").map(Number));
  };
  function sceneSheet(a) {
    const s = script.scenes[a];
    sheet(`<h2>シーン</h2><label class="f">シーン名<input id="st" value="${esc(s.title)}"></label><button class="big" id="ok" style="margin:16px 0 8px">保存</button>${a ? `<button class="txt" id="jo">前のシーンとつなげる</button>` : ""}`, d => {
      $("#ok", d).onclick = async () => { s.title = $("#st", d).value.trim(); await save(); d.close(); draw(); };
      if (a) $("#jo", d).onclick = async () => { script.scenes[a - 1].lines.push(...s.lines); script.scenes.splice(a, 1); await save(); d.close(); draw(); };
    });
  }
  function lineSheet(a, b) {
    const s = script.scenes[a], l = s.lines[b], who = roleCounts().map(r => r[0]), im = (l.refs || []).map(r => crops[r]).filter(Boolean);
    sheet(`<h2>行を直す</h2>${im.length ? `<div class="crop" id="cr">${im.map(x => `<img src="${x}" alt="元の台本">`).join("")}</div>` : ""}<label class="f">種類<select id="ty"><option value="line">セリフ</option><option value="dir">ト書き</option><option value="scene">ここから新しいシーン</option></select></label><label class="f" id="wl">役名<input id="wh" list="whos" value="${esc(l.who || "")}"><datalist id="whos">${who.map(w => `<option value="${esc(w)}">`).join("")}</datalist></label><label class="f">文<textarea id="tx">${esc(l.text)}</textarea></label>${l.type === "line" ? `<label class="f">よみ（フリックと声の判定に使います）<textarea id="yo" style="min-height:64px" placeholder="自動でつきます">${esc(l.yomiOf === l.text ? l.yomi.map(t => t[1]).join("") : "")}</textarea></label>` : ""}<button class="big" id="ok" style="margin:16px 0 8px">これでよい</button><div class="bar">${b ? `<button class="txt" id="jo">前の行とつなげる</button>` : "<span></span>"}<button class="txt" id="ad">下に行を足す</button><button class="txt" id="rm">この行を消す</button></div>`, d => {
      const ty = $("#ty", d); ty.value = l.type; const sync = () => ($("#wl", d).hidden = ty.value !== "line"); ty.onchange = sync; sync();
      const c = $("#cr", d); if (c) c.firstChild.onload = ev => { if (ev.target.naturalWidth > ev.target.naturalHeight * 1.5) c.classList.add("h"); };
      const y0 = $("#yo", d)?.value;
      const done = async () => { await save(); d.close(); draw(); };
      $("#ok", d).onclick = () => {
        const text = $("#tx", d).value.replace(/\s*\n\s*/g, "").trim();
        if (ty.value === "scene") { const rest = s.lines.splice(b); rest.shift(); script.scenes.splice(a + 1, 0, { id: uid(), title: text, lines: rest }); return done(); }
        if (!text) return toast("文が空です");
        l.type = ty.value; l.text = text; l.who = ty.value === "line" ? $("#wh", d).value.trim() || "？" : undefined; delete l.check;
        const yo = $("#yo", d)?.value.trim(); if (yo && yo !== y0) { l.yomi = [[text, yo.replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 96)).replace(/[^ぁ-ゖー]/g, ""), 1]]; l.yomiOf = text; }
        done();
      };
      if (b) $("#jo", d).onclick = () => { const p = s.lines[b - 1]; p.text += $("#tx", d).value.trim(); if (l.refs) p.refs = [...(p.refs || []), ...l.refs]; s.lines.splice(b, 1); done(); };
      // 空のまま閉じた行は残さない
      d.addEventListener("close", async () => { const k = s.lines.indexOf(l); if (!l.text && k >= 0) { s.lines.splice(k, 1); await save(); draw(); } }, { once: true });
      $("#ad", d).onclick = async () => {
        const text = $("#tx", d).value.replace(/\s*\n\s*/g, "").trim(); if (!text) return toast("先にこの行の文を入れてください");
        if (ty.value !== "scene") { l.type = ty.value; l.text = text; l.who = ty.value === "line" ? $("#wh", d).value.trim() || "？" : undefined; }
        s.lines.splice(b + 1, 0, { id: uid(), type: "line", who: l.who || "", text: "" }); await save(); draw(); lineSheet(a, b + 1);
      };
      $("#rm", d).onclick = () => { s.lines.splice(b, 1); done(); };
    });
  }
  function names() {
    const rs = roleCounts();
    sheet(`<h2>役名・題名</h2><label class="f">題名<input id="tt" value="${esc(script.title)}"></label><p class="lab">役名（同じ名前にすると、ひとつにまとまります）</p>${rs.map(([r, n], k) => `<label class="f">${esc(r)}（${n}）<input data-k="${k}" value="${esc(r)}"></label>`).join("")}<button class="big" id="ok" style="margin:18px 0">保存</button><button class="txt" id="rm">この台本を消す</button>`, d => {
      $("#ok", d).onclick = async () => {
        script.title = $("#tt", d).value.trim() || script.title;
        const m = new Map(); d.querySelectorAll("[data-k]").forEach(x => m.set(rs[+x.dataset.k][0], x.value.trim() || rs[+x.dataset.k][0]));
        const names = rs.map(r => r[0]), only = new Map();
        // すでにある役名に変えたときは「まとめた」とみなし、あとで戻せるようにする
        for (const [r, t] of m) if (r !== t) names.includes(t) && m.get(t) === t ? setVariant(script, [t, r], t) : only.set(r, t);
        if (only.size) {
          const f = w => only.get(w) || w, g = w => [...new Set(parts(w).map(f))].join("・");
          renameRoles(script, only);
          (script.variants || []).forEach(v => { v.pair = v.pair.map(f); v.to = f(v.to); v.had = v.had.map(f); for (const i in v.was) v.was[i] = g(v.was[i]); });
          if (script.variants) script.variants = script.variants.filter(v => v.pair[0] !== v.pair[1]);
        } await save(); d.close(); draw();
      };
      $("#rm", d).onclick = async () => { if (!confirm(`「${script.title}」と稽古の記録を消します。元に戻せません。`)) return; await db.del("scripts", id); await db.del("crops", id); await db.del("records", id); script = null; d.close(); go(""); };
    });
  }
}

/* ---------- 画面の切り替え ---------- */
const go = h => { if (location.hash === "#" + h || (!h && !location.hash)) route(); else location.hash = h; };
let quitPlay = null;
function route() {
  $("#sheet").open && $("#sheet").close(); 
  const [k, id] = location.hash.slice(1).split("/");
  window.scrollTo(0, 0);
  if (k === "s") openScript(id); else if (k === "e") editor(id); else library();
}
window.addEventListener("hashchange", route);
window.addEventListener("popstate", () => { if (inPlay) { inPlay = false; app.dispatchEvent(new Event("leave")); route(); } });
route(); sessionStorage.removeItem("serifu:retry");
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
