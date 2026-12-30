// 画像（グレースケール）から縦書きの「列」や横書きの「行」を切り出す
const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };

function otsu(g) {
  const hist = new Float64Array(256);
  for (let i = 0; i < g.length; i += 3) hist[g[i]]++;
  let total = 0, sum = 0;
  for (let i = 0; i < 256; i++) { total += hist[i]; sum += i * hist[i]; }
  let wb = 0, sb = 0, best = 0, th = 128;
  for (let i = 0; i < 256; i++) {
    wb += hist[i]; if (!wb) continue;
    const wf = total - wb; if (!wf) break;
    sb += i * hist[i];
    const d = sb / wb - (sum - sb) / wf, v = wb * wf * d * d;
    if (v > best) { best = v; th = i; }
  }
  return th;
}

// proj[i] > min が続く範囲を [開始, 終了) の配列で返す
function runs(proj, min, a = 0, b = proj.length) {
  const out = []; let s = -1;
  for (let i = a; i < b; i++) {
    if (proj[i] > min) { if (s < 0) s = i; }
    else if (s >= 0) { out.push([s, i]); s = -1; }
  }
  if (s >= 0) out.push([s, b]);
  return out;
}

function project(bin, w, h, axis, box) {
  const [x0, y0, x1, y1] = box;
  const p = new Uint32Array(axis === "x" ? w : h);
  for (let y = y0; y < y1; y++) for (let x = x0, i = y * w + x0; x < x1; x++, i++) if (bin[i]) p[axis === "x" ? x : y]++;
  return p;
}

// 文字の列（縦書き）/ 行（横書き）を求める。swap=true のとき x と y を入れ替えて考える
export function analyze(gray, w, h, forceVertical = null) {
  const th = Math.min(200, otsu(gray));
  const bin = new Uint8Array(w * h);
  let ink = 0;
  for (let i = 0; i < bin.length; i++) if (gray[i] <= th) { bin[i] = 1; ink++; }
  if (ink < 40) return { blank: true, lines: [], vertical: true };
  const full = [0, 0, w, h];
  const px = project(bin, w, h, "x", full), py = project(bin, w, h, "y", full);
  const gaps = p => { const r = runs(p, 0); if (r.length < 2) return 0; let e = 0; for (let i = 1; i < r.length; i++) e += r[i][0] - r[i - 1][1]; return e / (r[r.length - 1][1] - r[0][0]); };
  const vertical = forceVertical ?? gaps(px) >= gaps(py);
  // 以降は縦書き前提の名前（列=main、列の中の進む向き=cross）で書く
  const colAxis = vertical ? "x" : "y", runAxis = vertical ? "y" : "x";
  const mainLen = vertical ? w : h, crossLen = vertical ? h : w;
  const boxOf = (a0, a1, b0, b1) => vertical ? [a0, b0, a1, b1] : [b0, a0, b1, a1];

  const widthOf = rs => { const ws = rs.map(r => r[1] - r[0]).filter(v => v > 6); return ws.length ? median(ws.filter(v => v >= median(ws) * 0.6)) : 0; };
  let W = widthOf(runs(vertical ? px : py, 0));
  if (!W) return { blank: true, lines: [], vertical };

  // 端にぽつんとある細い帯（行番号・ページ番号・柱）を外す
  let b0 = 0, b1 = crossLen;
  const joined = [];
  for (const r of runs(vertical ? py : px, 0)) {
    const l = joined[joined.length - 1];
    if (l && r[0] - l[1] < W * 0.9) l[1] = r[1]; else joined.push([...r]);
  }
  const main = joined.reduce((m, r) => (r[1] - r[0] > m[1] - m[0] ? r : m), joined[0]);
  if (main[1] - main[0] > W * 4) {
    for (const r of joined) {
      if (r[1] - r[0] > W * 1.1) continue;
      if (r[1] <= main[0]) b0 = Math.max(b0, r[1]);
      if (r[0] >= main[1]) b1 = Math.min(b1, r[0]);
    }
  }
  const pc = project(bin, w, h, colAxis, boxOf(0, mainLen, b0, b1));
  let cols = runs(pc, 0);
  W = widthOf(cols) || W;
  // 「ハ」や「川」のように割れた列をつなぐ
  const merged = [];
  for (const c of cols) {
    const l = merged[merged.length - 1];
    if (l && c[0] - l[1] < W * 0.25 && c[1] - l[0] < W * 1.35) l[1] = c[1]; else merged.push([...c]);
  }
  const lines = [];
  for (const [a0, a1] of merged) {
    const pr = project(bin, w, h, runAxis, boxOf(a0, a1, b0, b1));
    const rr = runs(pr, 0, b0, b1);
    if (!rr.length) continue;
    const s = rr[0][0], e = rr[rr.length - 1][1];
    if (e - s < W * 0.25 && a1 - a0 < W * 0.25) continue; // ごみ
    lines.push({ a0, a1, s, e, w: a1 - a0 });
  }
  // ルビ：細くて、すぐ隣に太い列があるもの
  const kept = lines.filter((l, i) => {
    if (l.w > W * 0.62) return true;
    const n = vertical ? lines[i - 1] : lines[i + 1];
    if (!n || n.w < W * 0.75) return true;
    const gap = vertical ? l.a0 - n.a1 : n.a0 - l.a1;
    return gap > W * 0.35;
  });
  if (vertical) kept.reverse();
  const irregular = kept.length > 0 && kept.filter(l => l.w > W * 1.8).length > kept.length * 0.25;
  // 字送り（1マスの長さ）を、同じ模様が繰り返す間隔から求める
  let pitch = W * 1.03, score = -1;
  const long = kept.filter(l => l.e - l.s > W * 6).slice(0, 12)
    .map(l => project(bin, w, h, runAxis, boxOf(l.a0, l.a1, b0, b1)).slice(l.s, l.e));
  for (let d = Math.floor(W * 0.9); d <= W * 1.45 && long.length; d++) {
    // 5マス先まで見て小数の精度を出す
    for (let f = -2; f <= 2; f++) {
      const dd = d + f / 5; let c = 0, n = 0;
      for (const q of long) for (const k of [1, 2, 3, 4, 5]) {
        const o = Math.round(dd * k);
        for (let i = 0; i + o < q.length; i++) { c += Math.min(q[i], q[i + o]); n += Math.max(q[i], q[i + o]); }
      }
      if (n && c / n > score) { score = c / n; pitch = dd; }
    }
  }
  const top = Math.min(...kept.map(l => l.s)), bottom = Math.max(...kept.map(l => l.e));
  return {
    vertical, size: W, pitch, irregular,
    lines: kept.map(l => {
      const c0 = Math.floor((l.s - top) / pitch + 0.12), c1 = Math.ceil((l.e - top) / pitch - 0.12);
      return { box: boxOf(l.a0, l.a1, l.s, l.e), indent: c0, cells: Math.max(1, c1 - c0), short: bottom - l.e > pitch * 1.6 };
    }),
  };
}

// 同じ列を何通りかの大きさで読み、マス数と合うものを選ぶ
export const SCALES = [32, 44, 26, 38];
export function rate(text, conf, cells) {
  const n = [...text.replace(/\s/g, "").replace(/[0-9A-Za-z]{2,}/g, "x")].length;
  const diff = Math.abs(n - cells);
  return { score: conf - Math.min(diff, 4) * 10, good: conf >= 78 && diff === 0, diff };
}
