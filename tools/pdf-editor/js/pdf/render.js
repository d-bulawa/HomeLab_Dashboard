// pdf.js (Apache-2.0, vendor/pdfjs) for drawing pages: one document proxy per source, a small
// render queue (2 at a time) and a budget of drawn thumbnails, so long PDFs stay light: pages are
// drawn when they scroll near the view and released again when the budget is exceeded.

let pdfjs = null;
const docs = new Map();             // source id → Promise<PDFDocumentProxy>

const base = new URL("../../vendor/pdfjs/", import.meta.url).href;

export async function loadPdfJs() {
  if (!pdfjs) {
    pdfjs = import("../../vendor/pdfjs/pdf.min.mjs").then((m) => {
      m.GlobalWorkerOptions.workerSrc = `${base}pdf.worker.min.mjs`;
      return m;
    });
  }
  return pdfjs;
}

/** PDFDocumentProxy of a source (blob). */
export function docFor(src) {
  if (!docs.has(src.id)) {
    docs.set(src.id, (async () => {
      const lib = await loadPdfJs();
      const data = new Uint8Array(await src.blob.arrayBuffer());
      return lib.getDocument({ data, standardFontDataUrl: `${base}standard_fonts/`, wasmUrl: `${base}wasm/`, isEvalSupported: false, enableXfa: false }).promise;
    })());
  }
  return docs.get(src.id);
}

export async function closeDoc(id) {
  const p = docs.get(id);
  docs.delete(id);
  try { (await p)?.destroy(); } catch { /* already gone */ }
}

// ── queue ──
const queue = [];
let running = 0;
const MAX_RUNNING = 2;

function pump() {
  while (running < MAX_RUNNING && queue.length) {
    const job = queue.shift();
    if (job.cancelled) continue;
    running++;
    job.run().catch(() => {}).finally(() => { running--; pump(); });
  }
}

/**
 * Draws page `index` of `src` into `canvas`, `cssWidth` CSS pixels wide, with `extraRot` degrees
 * added to the page's own rotation. Returns a handle { cancel(), done: Promise<boolean> }.
 */
export function renderInto(src, index, canvas, { cssWidth, extraRot = 0, maxScale = 2 }) {
  let task = null;
  const job = { cancelled: false };
  const done = new Promise((resolve) => {
    job.run = async () => {
      if (job.cancelled) return resolve(false);
      try {
        const doc = await docFor(src);
        const page = await doc.getPage(index + 1);
        const rotation = (page.rotate + extraRot) % 360;
        const unit = page.getViewport({ scale: 1, rotation });
        const dpr = Math.min(maxScale, window.devicePixelRatio || 1);
        const scale = (cssWidth / unit.width) * dpr;
        const vp = page.getViewport({ scale, rotation });
        if (job.cancelled) return resolve(false);
        const off = document.createElement("canvas");
        off.width = Math.max(1, Math.floor(vp.width));
        off.height = Math.max(1, Math.floor(vp.height));
        task = page.render({ canvas: off, canvasContext: off.getContext("2d"), viewport: vp });
        await task.promise;
        if (job.cancelled) { off.width = 0; return resolve(false); }
        canvas.width = off.width; canvas.height = off.height;
        canvas.getContext("2d").drawImage(off, 0, 0);
        off.width = 0;
        page.cleanup();
        resolve(true);
      } catch { resolve(false); }
    };
  });
  queue.push(job);
  pump();
  return { done, cancel() { job.cancelled = true; try { task?.cancel(); } catch { /* finished */ } } };
}

/** Text runs of a page in view coordinates (pt, top-left origin, after rotation). Horizontal text only. */
export async function textRuns(src, index, extraRot = 0) {
  const lib = await loadPdfJs();
  const doc = await docFor(src);
  const page = await doc.getPage(index + 1);
  const vp = page.getViewport({ scale: 1, rotation: (page.rotate + extraRot) % 360 });
  const content = await page.getTextContent();
  const runs = [];
  for (const it of content.items) {
    if (!it.str || !it.str.trim()) continue;
    const m = lib.Util.transform(vp.transform, it.transform);
    if (Math.abs(m[1]) > 0.01 || Math.abs(m[2]) > 0.01) continue;     // turned text: left out
    const size = Math.hypot(m[2], m[3]) || Math.abs(m[3]);
    runs.push({ str: it.str, size, rect: { x: m[4], y: m[5] - size, w: it.width, h: size * 1.2 } });
  }
  page.cleanup();
  return runs;
}

/** Thumbnail budget: canvases currently holding pixels, oldest first. */
const drawn = new Set();
export const THUMB_BUDGET = 80;
export function noteDrawn(el, release) {
  drawn.delete(el);
  drawn.add(el);
  el._release = release;
  while (drawn.size > THUMB_BUDGET) {
    const [old] = drawn;
    drawn.delete(old);
    old._release?.();
  }
}
export function forget(el) { drawn.delete(el); }
