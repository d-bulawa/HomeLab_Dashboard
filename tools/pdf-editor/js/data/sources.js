// Files the user adds, and the source PDFs the working document points at.
//   files:   id → { id, name, size, kind, sub, blob, status: "ready"|"error"|"busy", error, pageCount, srcId }
//   sources: id → { id, name, blob, pageCount, info (inspectPdf) }   (blob, not bytes: Files stay on disk)
//   images:  id → { id, bytes, type: "png"|"jpeg", w, h, url }        (placed images, signatures)
// Images and text files become a PDF source when the document is combined, per page settings.

import { classify } from "../model/classify.js";
import { jpegOrientation } from "../model/exif.js";
import { newKey } from "../model/pages.js";
import { loadPdfLib } from "../pdf/lib.js";
import { inspectPdf } from "../pdf/inspect.js";
import { imageToPdf, textToPdf } from "../pdf/make.js";

const MAX_IMAGE_SIDE = 6000;              // larger photos are scaled down before embedding

export function createRegistry() {
  return { files: new Map(), sources: new Map(), images: new Map(), converted: new Map() };
}

export async function bytesOf(blob) { return new Uint8Array(await blob.arrayBuffer()); }

/** Registers a PDF (Blob) as a source; throws err.code "encrypted" | "broken". */
export async function addPdfSource(reg, blob, name) {
  const lib = await loadPdfLib();
  const info = await inspectPdf(lib, await bytesOf(blob));
  if (!info.pageCount) throw Object.assign(new Error("No pages"), { code: "broken" });
  const src = { id: newKey("s"), name, blob, pageCount: info.pageCount, info };
  reg.sources.set(src.id, src);
  return src;
}

/** Reads a dropped/chosen file. Office files go through backend.officeToPdf when it is online. */
export async function ingest(reg, file, { backendOnline, backend }) {
  const entry = { id: newKey("u"), name: file.name || "file", size: file.size, blob: file, status: "busy", kind: null };
  reg.files.set(entry.id, entry);
  try {
    const head = await bytesOf(file.slice(0, 4096));
    const c = classify(entry.name, head);
    entry.kind = c.kind; entry.sub = c.sub;
    if (c.kind === "pdf") {
      const src = await addPdfSource(reg, file, entry.name);
      entry.srcId = src.id; entry.pageCount = src.pageCount;
    } else if (c.kind === "office") {
      if (!backendOnline) throw Object.assign(new Error("needs backend"), { code: "backend" });
      const pdf = await backend.officeToPdf(file);
      const src = await addPdfSource(reg, new Blob([pdf], { type: "application/pdf" }), entry.name.replace(/\.[^.]+$/, "") + ".pdf");
      entry.srcId = src.id; entry.pageCount = src.pageCount;
    } else if (c.kind === "image") {
      // decode once now, so a broken image is reported here and not when combining
      const bmp = await createImageBitmap(file).catch(() => { throw Object.assign(new Error("bad image"), { code: "broken" }); });
      bmp.close();
      entry.pageCount = 1;
    } else if (c.kind === "text") {
      entry.pageCount = null;
    } else throw Object.assign(new Error("unsupported"), { code: "unsupported" });
    entry.status = "ready";
  } catch (e) {
    entry.status = "error";
    entry.error = e.code || "broken";
    entry.detail = e.message;
  }
  return entry;
}

/** Source id for a ready file with the given combine settings (images/text are converted once per setting). */
export async function sourceFor(reg, entry, settings) {
  if (entry.srcId) return entry.srcId;
  const key = `${entry.id}|${settings.size}|${settings.orientation}|${settings.margin}`;
  if (reg.converted.has(key)) return reg.converted.get(key);
  const lib = await loadPdfLib();
  let bytes, notes = 0;
  if (entry.kind === "image") {
    const img = await prepareImage(entry.blob, entry.sub, { photo: true });
    bytes = await imageToPdf(lib, img, settings, entry.name);
  } else {
    const res = await textToPdf(lib, await entry.blob.text(), settings, entry.name);
    bytes = res.bytes; notes = res.replaced;
  }
  const src = await addPdfSource(reg, new Blob([bytes], { type: "application/pdf" }), entry.name);
  src.replaced = notes;
  reg.converted.set(key, src.id);
  entry.pageCount = src.pageCount;
  return src.id;
}

/**
 * Image file → { bytes, type, w, h } that pdf-lib can embed, upright.
 * PNG and upright JPEG are used as they are; other formats, rotated JPEGs (EXIF) and very large
 * images are redrawn on a canvas (photo: JPEG on white; otherwise PNG to keep transparency).
 */
export async function prepareImage(blob, sub, { photo = false } = {}) {
  const bytes = await bytesOf(blob);
  const bmp = await createImageBitmap(blob);            // applies the EXIF orientation
  const w = bmp.width, h = bmp.height;
  const upright = sub !== "jpeg" || jpegOrientation(bytes) === 1;
  const fits = Math.max(w, h) <= MAX_IMAGE_SIDE;
  if ((sub === "png" || sub === "jpeg") && upright && fits) { bmp.close(); return { bytes, type: sub, w, h }; }
  const s = Math.min(1, MAX_IMAGE_SIDE / Math.max(w, h));
  const cw = Math.round(w * s), ch = Math.round(h * s);
  const canvas = document.createElement("canvas");
  canvas.width = cw; canvas.height = ch;
  const ctx = canvas.getContext("2d");
  const asJpeg = photo && sub !== "png" && sub !== "gif";
  if (asJpeg) { ctx.fillStyle = "white"; ctx.fillRect(0, 0, cw, ch); }
  ctx.drawImage(bmp, 0, 0, cw, ch);
  bmp.close();
  const type = asJpeg ? "jpeg" : "png";
  const out = await new Promise((r) => canvas.toBlob(r, asJpeg ? "image/jpeg" : "image/png", 0.92));
  canvas.width = 0;
  return { bytes: await bytesOf(out), type, w: cw, h: ch };
}

/** Registers an image for placing on a page (signature, stamp image, logo). */
export async function addImage(reg, blob, sub) {
  const img = await prepareImage(blob, sub || (blob.type === "image/png" ? "png" : blob.type === "image/jpeg" ? "jpeg" : "other"));
  const id = newKey("m");
  const url = URL.createObjectURL(new Blob([img.bytes], { type: img.type === "png" ? "image/png" : "image/jpeg" }));
  const entry = { id, ...img, url };
  reg.images.set(id, entry);
  return entry;
}
