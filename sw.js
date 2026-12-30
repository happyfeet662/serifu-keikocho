// 一度開けば電波のない場所でも使えるようにする
const VERSION = "v5";
const SHELL = ["./", "index.html", "style.css", "manifest.webmanifest", "icon-192.png", "js/main.js", "js/ui.js", "js/db.js", "js/practice.js", "js/importer.js", "js/layout.js", "js/pdftext.js", "js/structure.js", "js/kana.js", "js/variants.js", "js/level.js", "js/yomi.js", "js/yomi-worker.js"];
const DICT = ["kuromoji.js", ...["base", "cc", "check", "tid", "tid_map", "tid_pos", "unk", "unk_char", "unk_compat", "unk_invoke", "unk_map", "unk_pos"].map(n => `dict/${n}.dat.gz`)].map(n => "vendor/kuromoji/" + n);
self.addEventListener("install", e => e.waitUntil(caches.open("app-" + VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("app-") && k !== "app-" + VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()).then(() => { caches.open("vendor").then(async c => { for (const u of DICT) if (!(await c.match(u))) await c.add(u).catch(() => {}); }); })));
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  if (u.pathname.includes("/vendor/")) return e.respondWith(caches.open("vendor").then(async c => (await c.match(e.request)) || fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; })));
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const x = r.clone(); caches.open("app-" + VERSION).then(c => c.put(e.request, x)); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match("index.html"))));
});
