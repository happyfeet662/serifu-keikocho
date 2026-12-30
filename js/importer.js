import { analyze, SCALES, rate } from "./layout.js";
import { pageLines, finishLines, looksBroken } from "./pdftext.js";
import { build } from "./structure.js";

const V = p => new URL("../vendor/" + p, import.meta.url).href;
let pdfjs;
async function needPdf() {
  if (!pdfjs) { pdfjs = await import(V("pdfjs/pdf.min.mjs")); pdfjs.GlobalWorkerOptions.workerSrc = V("pdfjs/pdf.worker.min.mjs"); }
  return pdfjs;
}
const needTess = () => window.Tesseract ? Promise.resolve() : new Promise((ok, ng) => { const s = document.createElement("script"); s.src = V("tesseract/tesseract.min.js"); s.onload = ok; s.onerror = () => ng(new Error("文字認識を読み込めませんでした。通信を確認してください。")); document.head.append(s); });

function pool() {
  const phone = matchMedia("(pointer:coarse)").matches, max = phone ? 2 : Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 4) - 2));
  const sets = {};
  return {
    async run(lang, psm, jobs, each) {
      await needTess();
      const ws = sets[lang] ||= [];
      while (ws.length < Math.min(max, Math.max(1, jobs.length))) ws.push(await Tesseract.createWorker(lang, 1, { workerPath: V("tesseract/worker.min.js"), corePath: V("tesseract"), langPath: V("tesseract/lang") }));
      let i = 0;
      await Promise.all(ws.map(async w => { await w.setParameters({ tessedit_pageseg_mode: psm }); while (i < jobs.length) { const k = i++; jobs[k].out = await jobs[k].fn(w); each?.(); } }));
      return jobs.map(j => j.out);
    },
    end() { for (const ws of Object.values(sets)) ws.forEach(w => w.terminate()); },
  };
}

const canvas = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
function cut(src, [x0, y0, x1, y1], size, target) {
  const m = Math.round(size * 0.6), s = target / size, c = canvas(Math.round((x1 - x0 + 2 * m) * s), Math.round((y1 - y0 + 2 * m) * s)), g = c.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = "high";
  g.drawImage(src, x0, y0, x1 - x0, y1 - y0, m * s, m * s, (x1 - x0) * s, (y1 - y0) * s);
  return c;
}

async function ocrPage(cv, pageNo, pl, crops, tick) {
  const g = cv.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, cv.width, cv.height).data;
  const gray = new Uint8Array(cv.width * cv.height);
  for (let i = 0, j = 0; i < gray.length; i++, j += 4) gray[i] = (g[j] * 77 + g[j + 1] * 150 + g[j + 2] * 29) >> 8;
  const a = analyze(gray, cv.width, cv.height);
  if (a.blank) return [];
  const lang = a.vertical ? "jpn_vert" : "jpn";
  if (a.irregular) { // 写真など、列がきれいに切り出せないとき
    const [d] = await pl.run(lang, a.vertical ? "5" : "6", [{ fn: async w => (await w.recognize(cv)).data }]);
    return d.text.split("\n").filter(t => t.trim()).map(text => ({ text, conf: Math.min(70, d.confidence), page: pageNo }));
  }
  let done = 0;
  return pl.run(lang, a.vertical ? "5" : "7", a.lines.map(l => ({ fn: async w => {
    let best = null;
    for (const s of SCALES) {
      const { data } = await w.recognize(cut(cv, l.box, a.size, s)), t = data.text.trim().replace(/\n/g, ""), q = rate(t, data.confidence, l.cells);
      if (!best || q.score > best.q.score) best = { t, c: data.confidence, q };
      if (q.good) break;
    }
    if (l.cells <= 2 && best.q.diff > 0) best.t = best.t.replace(/[^！？!?。、…」』]/g, "") || "」"; // 記号だけの短い列は誤読しやすい
    const ref = crops.push(cut(cv, l.box, a.size, 20).toDataURL("image/jpeg", 0.6)) - 1;
    return { text: best.t, conf: best.c, off: best.q.diff > 0, indent: l.indent, short: l.short, page: pageNo, ref };
  } })), () => tick(++done / a.lines.length));
}

// files: PDF 1つ、または画像（複数可）
export async function importFiles(files, onProgress) {
  const crops = [], pl = pool(), pdf = files.find(f => f.type === "application/pdf" || /\.pdf$/i.test(f.name));
  try {
    if (pdf) {
      const P = await needPdf();
      let doc;
      try { doc = await P.getDocument({ data: new Uint8Array(await pdf.arrayBuffer()), cMapUrl: V("pdfjs/cmaps/"), cMapPacked: true, standardFontDataUrl: V("pdfjs/standard_fonts/") }).promise; }
      catch (e) { throw new Error(e?.name === "PasswordException" ? "パスワードつきのPDFです。パスワードを外してから読み込んでください。" : "PDFを開けませんでした。ファイルが壊れていないか確認してください。"); }
      const n = doc.numPages, pages = [], scan = [];
      for (let i = 1; i <= n; i++) {
        onProgress(`${i} / ${n} ページ`, i / n);
        const p = await doc.getPage(i), pg = pageLines(await p.getTextContent(), i, p.getViewport({ scale: 1 }).height);
        pages.push(pg);
        if ((pg.chars || 0) < 10 || looksBroken([pg])) scan.push(i);
      }
      const total = pages.reduce((a, p) => a + (p.chars || 0), 0);
      if (total > 60 && !looksBroken(pages) && scan.length < n * 0.5) return { ...build(finishLines(pages)), crops, ocr: false };
      const lines = [];
      for (let i = 1; i <= n; i++) {
        const label = `画像の台本なので文字を読み取っています　${i} / ${n} ページ`;
        onProgress(label, (i - 1) / n);
        const p = await doc.getPage(i), v1 = p.getViewport({ scale: 1 }), vp = p.getViewport({ scale: Math.min(3.2, 2500 / Math.max(v1.width, v1.height)) });
        const c = canvas(Math.round(vp.width), Math.round(vp.height));
        await p.render({ canvasContext: c.getContext("2d", { willReadFrequently: true }), viewport: vp }).promise;
        lines.push(...await ocrPage(c, i, pl, crops, f => onProgress(label, (i - 1 + f) / n)));
        c.width = 0; p.cleanup();
      }
      return { ...build(lines, { ocr: true }), crops, ocr: true };
    }
    const lines = [];
    for (const [i, f] of files.entries()) {
      const label = `写真を読み取っています　${i + 1} / ${files.length} 枚`; onProgress(label, i / files.length);
      const bmp = await createImageBitmap(f), s = Math.min(1, 2600 / Math.max(bmp.width, bmp.height)), c = canvas(Math.round(bmp.width * s), Math.round(bmp.height * s));
      c.getContext("2d", { willReadFrequently: true }).drawImage(bmp, 0, 0, c.width, c.height);
      lines.push(...await ocrPage(c, i + 1, pl, crops, x => onProgress(label, (i + x) / files.length)));
    }
    return { ...build(lines, { ocr: true }), crops, ocr: true };
  } finally { pl.end(); }
}
