// 一度開けば電波のない場所でも使えるようにする
const VERSION = "v10";
const SHELL = ["./", "index.html", "style.css", "manifest.webmanifest", "icon-192.png", "js/main.js", "js/ui.js", "js/db.js", "js/practice.js", "js/importer.js", "js/layout.js", "js/pdftext.js", "js/structure.js", "js/kana.js", "js/variants.js", "js/level.js", "js/yomi.js", "js/yomi-worker.js"];
const DICT = ["kuromoji.js", ...["base", "cc", "check", "tid", "tid_map", "tid_pos", "unk", "unk_char", "unk_compat", "unk_invoke", "unk_map", "unk_pos"].map(n => `dict/${n}.dat.gz`)].map(n => "vendor/kuromoji/" + n);
self.addEventListener("install", e => e.waitUntil(caches.open("app-" + VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("app-") && k !== "app-" + VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()).then(() => { caches.open("vendor").then(async c => { for (const u of DICT) if (!(await c.match(u))) await c.add(u).catch(() => {}); }); })));
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  if (u.pathname.includes("/vendor/")) return e.respondWith(caches.open("vendor").then(async c => (await c.match(e.request)) || fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; })));
  // 新しい版と古い版のファイルが混ざらないよう必ず確かめる。電波が弱いときは待たずに保存分を出す
  const key = "app-" + VERSION, saved = () => caches.open(key).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || (e.request.mode === "navigate" ? caches.match("index.html") : undefined));
  const net = fetch(e.request, { cache: "no-cache" }).then(r => { if (r.ok) { const x = r.clone(); caches.open(key).then(c => c.put(e.request, x)); } return r; });
  const slow = new Promise(ok => setTimeout(ok, 3000)).then(saved).then(r => r || net);
  e.respondWith(Promise.race([net.catch(() => saved().then(r => r || Response.error())), slow.catch(() => Response.error())]));
});
