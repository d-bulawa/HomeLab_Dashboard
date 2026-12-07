// Content placed on pages (pure): text boxes, images (also signatures and stamps) and "cover"
// boxes that hide existing text and write a replacement. { id, type: "text"|"image"|"cover",
// pageKey, rect (view space, pt), text, size, color, stamp (bool), imageId, ratio }.

import { newKey } from "./pages.js";

/** Ink colours for text and stamps (document content, not interface colours). */
export const INKS = {
  black: [0.07, 0.07, 0.08],
  blue: [0.08, 0.22, 0.55],
  gray: [0.38, 0.4, 0.44],
  green: [0.05, 0.42, 0.25],
};

export function newText(pageKey, cx, cy, { text = "Text", size = 14, stamp = false, color = "black" } = {}) {
  const w = Math.max(60, Math.min(320, text.length * size * 0.6 + (stamp ? 24 : 8)));
  const h = size * 1.4 + (stamp ? 16 : 4);
  return { id: newKey("i"), type: "text", pageKey, rect: { x: cx - w / 2, y: cy - h / 2, w, h }, text, size, color, stamp };
}

/** Image box with the image's aspect ratio, at most maxW wide. */
export function newImage(pageKey, cx, cy, imageId, imgW, imgH, maxW = 180) {
  const ratio = imgW / imgH || 1;
  const w = Math.min(maxW, imgW), h = w / ratio;
  return { id: newKey("i"), type: "image", pageKey, rect: { x: cx - w / 2, y: cy - h / 2, w, h }, imageId, ratio };
}

/** Box that covers a piece of existing text (view rect) and writes `text` instead. */
export function newCover(pageKey, rect, text, size) {
  const pad = Math.max(1, size * 0.15);
  return { id: newKey("i"), type: "cover", pageKey, rect: { x: rect.x - pad, y: rect.y - pad, w: rect.w + 2 * pad, h: rect.h + 2 * pad }, text, size, color: "black" };
}

export function moveRect(r, dx, dy) { return { ...r, x: r.x + dx, y: r.y + dy }; }

/** Resize from the bottom-right corner; keepRatio for images. */
export function resizeRect(r, dw, dh, { keepRatio = 0, min = 8 } = {}) {
  let w = Math.max(min, r.w + dw);
  let h = Math.max(min, r.h + dh);
  if (keepRatio) h = w / keepRatio;
  return { ...r, w, h };
}
