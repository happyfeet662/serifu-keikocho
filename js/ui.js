export const $ = (s, r = document) => r.querySelector(s);
export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
let tt; export function toast(m) { const t = $("#toast"); t.textContent = m; t.classList.add("on"); clearTimeout(tt); tt = setTimeout(() => t.classList.remove("on"), 3200); }
export function sheet(html, wire) {
  const d = $("#sheet"); d.innerHTML = html; if (!d.open) d.showModal(); d.scrollTop = 0;
  d.onclick = e => { if (e.target === d || e.target.closest("[data-close]")) d.close(); };
  wire?.(d); return d;
}
export const MODES = [["flip", "めくる"], ["choice", "選ぶ"], ["flick", "フリック"], ["key", "キーボード"], ["voice", "声"]];
export const modeTabs = cur => `<div class="modes" role="group" aria-label="入力のしかた">${MODES.map(([k, n]) => `<button data-mode="${k}" aria-pressed="${k === cur}">${n}</button>`).join("")}</div>`;
