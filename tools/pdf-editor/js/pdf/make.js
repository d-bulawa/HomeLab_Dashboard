// Builds one-source PDFs from images and plain text with pdf-lib (no DOM).

import { imageLayout, paperSize, paginate, sanitize } from "../model/text.js";

/** img: { bytes (JPEG or PNG), type: "jpeg"|"png", w, h } (pixels, already upright). */
export async function imageToPdf(lib, img, settings, title = "") {
  const doc = await lib.PDFDocument.create();
  if (title) doc.setTitle(title);
  const embedded = img.type === "png" ? await doc.embedPng(img.bytes) : await doc.embedJpg(img.bytes);
  const L = imageLayout(img.w || embedded.width, img.h || embedded.height, settings);
  const page = doc.addPage(L.page);
  page.drawImage(embedded, { x: L.x, y: L.y, width: L.w, height: L.h });
  return doc.save();
}

/** Plain text in Courier 10 pt with 2 cm margins. → { bytes, replaced } */
export async function textToPdf(lib, text, settings, title = "") {
  const doc = await lib.PDFDocument.create();
  if (title) doc.setTitle(title);
  const font = await doc.embedFont(lib.StandardFonts.Courier);
  const size = 10, lead = 13, margin = 56;
  const orient = settings.orientation === "landscape" ? "landscape" : "portrait";
  const [pw, ph] = paperSize(settings.size === "letter" ? "letter" : "a4", orient);
  const clean = sanitize(text);
  const pages = paginate(clean.text, {
    maxWidth: pw - 2 * margin,
    linesPerPage: Math.floor((ph - 2 * margin) / lead),
    width: (s) => font.widthOfTextAtSize(s, size),
  });
  for (const lines of pages) {
    const page = doc.addPage([pw, ph]);
    lines.forEach((line, i) => {
      if (line) page.drawText(line, { x: margin, y: ph - margin - size - i * lead, size, font });
    });
  }
  return { bytes: await doc.save(), replaced: clean.replaced };
}
