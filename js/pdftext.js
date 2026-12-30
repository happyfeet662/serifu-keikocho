// PDFに埋め込まれた文字（pdf.js の items）を、台本の行に並べ直す
const median = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1] || 0; };

export function pageLines(tc, pageNo, pageHeight) {
  const its = tc.items.filter(i => i.str !== undefined && i.str.trim()).map(i => {
    const [a, b, c, d, e, f] = i.transform, st = tc.styles?.[i.fontName] || {};
    return { s: i.str, n: [...i.str].length, size: Math.hypot(c, d) || Math.hypot(a, b), x: e, y: pageHeight - f, w: i.width, h: i.height, rot: Math.abs(b) > Math.abs(a), v: !!st.vertical };
  });
  if (!its.length) return [];
  const chars = its.reduce((n, i) => n + i.n, 0);
  const sizes = []; its.forEach(i => { for (let k = 0; k < i.n; k++) sizes.push(i.size); });
  const S = median(sizes);
  // 縦書きの判定：縦書きフォント・回転・「1文字ずつ下に並ぶ」
  let down = 0, across = 0;
  its.forEach((i, k) => {
    if (i.v || i.rot) down += i.n; else if (i.n > 2) across += i.n;
    const p = its[k - 1];
    if (p && p.n <= 2 && i.n <= 2) { if (Math.abs(p.x - i.x) < S * 0.5 && i.y > p.y) down++; else if (Math.abs(p.y - i.y) < S * 0.5) across++; }
  });
  const vertical = down > across;
  // 縦書きの紙面で、本文より下にひとつだけある数字はページ番号
  if (vertical) {
    const k = its.findIndex(i => /^[0-9０-９]{1,3}$/.test(i.s.trim()) && Math.abs(+i.s.trim().normalize("NFKC") - pageNo) <= 3 && its.every(o => o === i || o.y < i.y - S * 0.5));
    if (k >= 0) its.splice(k, 1);
  }
  const body = its.filter(i => i.size > S * 0.62); // ルビや行番号を外す
  const pts = body.map(i => {
    const upright = vertical && !i.v && !i.rot;
    // 縦書き：m=列の中心、p=列の中での上端、e=下端
    if (vertical) {
      const m = i.v ? i.x : i.rot ? i.x + i.size * 0.35 : i.x + Math.min(i.w || S, S * 1.2) / 2;
      const p = i.v || i.rot ? i.y : i.y - i.size * 0.86;
      return { ...i, m, p, e: p + (upright ? S : Math.max(i.w, i.h, S * i.n * 0.5)) };
    }
    return { ...i, m: i.y, p: i.x, e: i.x + (i.w || S * i.n) };
  });
  pts.sort((a, b) => (vertical ? b.m - a.m : a.m - b.m));
  const groups = [];
  for (const q of pts) {
    const g = groups[groups.length - 1];
    if (g && Math.abs(q.m - g.m) < S * 0.55) { g.items.push(q); g.m = (g.m * (g.items.length - 1) + q.m) / g.items.length; }
    else groups.push({ m: q.m, items: [q] });
  }
  const out = [];
  for (const g of groups) {
    g.items.sort((a, b) => a.p - b.p);
    let t = "", end = null;
    for (const q of g.items) {
      if (end !== null) { const gap = (q.p - end) / S; if (gap > 0.6) t += "　".repeat(Math.max(1, Math.min(12, Math.round(gap)))); }
      t += q.s; end = Math.max(end ?? 0, q.e);
    }
    // 縦書きの紙面の下に横書きで入ったページ番号
    const pn = t.match(/^(.*?)　*([0-9０-９]{1,3})\s*$/);
    if (pn && g.items.length > 1 && /^[0-9０-９]+\s*$/.test(g.items[g.items.length - 1].s) && Math.abs(+pn[2].normalize("NFKC") - pageNo) <= 3 && (g.items[g.items.length - 1].p - g.items[g.items.length - 2].e) / S > 0.6) {
      t = pn[1]; end = g.items[g.items.length - 2].e;
    }
    out.push({ text: t, start: g.items[0].p, end, m: g.m, page: pageNo, size: S });
  }
  out.chars = chars; out.vertical = vertical;
  return out;
}

// 全ページ分そろってから、字下げと「行末まで届いたか」を決める
export function finishLines(pages) {
  const all = pages.flat();
  const long = all.filter(l => [...l.text].length > 3);
  const top = Math.min(...(long.length ? long : all).map(l => l.start));
  const ends = all.map(l => l.end).sort((a, b) => a - b), bottom = ends[Math.floor(ends.length * 0.97)] || 0;
  return all.map(l => ({ text: l.text, page: l.page, indent: Math.max(0, Math.round((l.start - top) / l.size)), short: bottom - l.end > l.size * 2.2 }));
}
export function looksBroken(pages) {
  const t = pages.flat().map(l => l.text).join("");
  if (!t) return true;
  const jp = (t.match(/[\u3041-\u30ff\u4e00-\u9fff]/g) || []).length, bad = (t.match(/[\ue000-\uf8ff\ufffd\u0000-\u0008]/g) || []).length;
  return jp / t.length < 0.25 || bad / t.length > 0.1;
}
