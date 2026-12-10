// Plan pictures for the editor: an image file as it is, or one page of a PDF rendered to a PNG with the
// pdf.js that Mace PDF vendors (tools/pdf-editor/vendor/pdfjs, loaded only when a PDF is opened).
// The picture is uploaded to the backend; nothing is kept under tools/ or in localStorage.

const PDFJS = new URL("../../../pdf-editor/vendor/pdfjs/", import.meta.url).href;
let pdfjs = null;
function lib() {
  if (!pdfjs) {
    pdfjs = import(`${PDFJS}pdf.min.mjs`).then((m) => { m.GlobalWorkerOptions.workerSrc = `${PDFJS}pdf.worker.min.mjs`; return m; });
  }
  return pdfjs;
}

export const MAX_SIDE = 4096;   // pixels; a 1:50 A2 plan at about 2 px per point

export const isPdf = (file) => file.type === "application/pdf" || /\.pdf$/i.test(file.name);

export async function openPdf(file) {
  const m = await lib();
  const doc = await m.getDocument({ data: new Uint8Array(await file.arrayBuffer()), standardFontDataUrl: `${PDFJS}standard_fonts/`, wasmUrl: `${PDFJS}wasm/`, isEvalSupported: false, enableXfa: false }).promise;
  return { pages: doc.numPages, doc };
}

/** Render page n (1-based) → { blob, width, height, renderScale (px per PDF point) } */
export async function renderPdfPage(doc, n) {
  const page = await doc.getPage(n);
  const v1 = page.getViewport({ scale: 1 });
  const renderScale = Math.min(3, MAX_SIDE / Math.max(v1.width, v1.height));
  const vp = page.getViewport({ scale: renderScale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(vp.width); canvas.height = Math.round(vp.height);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff"; // lint-ok paper behind the drawing
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  const blob = await new Promise((r) => canvas.toBlob(r, "image/png"));
  return { blob, width: canvas.width, height: canvas.height, renderScale };
}

/** Size of an image file (for the plan transform). */
export function imageSize(blob) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const u = URL.createObjectURL(blob);
    img.onload = () => { resolve({ width: img.naturalWidth, height: img.naturalHeight }); URL.revokeObjectURL(u); };
    img.onerror = () => { reject(new Error("Not an image")); URL.revokeObjectURL(u); };
    img.src = u;
  });
}
