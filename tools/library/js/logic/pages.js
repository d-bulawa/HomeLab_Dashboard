// Pure page layout logic (no DOM): spreads for the double-page mode, fit sizes, webtoon detection.

/** A page is wide (a double spread scanned as one image) when it is wider than tall. */
export const isWide = (p) => !!p && p.w > 0 && p.h > 0 && p.w > p.h * 1.05;

/**
 * Group page indices (0-based) into spreads in reading order.
 * single: every page alone. double: pairs, the cover (first page) alone when coverAlone,
 * wide pages always alone; a portrait page left without partner before a wide page stays alone.
 */
export function buildSpreads(pages, { double = false, coverAlone = true } = {}) {
  const n = pages.length;
  const out = [];
  if (!double) { for (let i = 0; i < n; i++) out.push([i]); return out; }
  let i = 0;
  if (coverAlone && n) { out.push([0]); i = 1; }
  while (i < n) {
    if (isWide(pages[i]) || i + 1 >= n || isWide(pages[i + 1])) { out.push([i]); i += 1; }
    else { out.push([i, i + 1]); i += 2; }
  }
  return out;
}

/** Index of the spread that contains page index i (0-based). */
export function spreadIndexOf(spreads, i) {
  const k = spreads.findIndex((s) => s.includes(i));
  return k < 0 ? 0 : k;
}

/**
 * Size of an image (or a spread: summed width at equal height) inside a box, aspect preserved.
 * mode "screen": whole page visible (never upscaled more than 3x), "width": fill the width,
 * "height": fill the height. Returns integer pixels.
 */
export function fitSize(w, h, boxW, boxH, mode = "screen") {
  if (!(w > 0 && h > 0 && boxW > 0 && boxH > 0)) return { w: 0, h: 0, scale: 0 };
  let scale;
  if (mode === "width") scale = boxW / w;
  else if (mode === "height") scale = boxH / h;
  else scale = Math.min(boxW / w, boxH / h, 3);
  return { w: Math.round(w * scale), h: Math.round(h * scale), scale };
}

/** Width and height of a spread drawn at a common height (the first page's height). */
export function spreadSize(pages) {
  const ok = pages.filter((p) => p && p.w > 0 && p.h > 0);
  if (!ok.length) return { w: 0, h: 0 };
  const H = ok[0].h;
  return { w: ok.reduce((sum, p) => sum + p.w * (H / p.h), 0), h: H };
}

/** Webtoons are long strips: most pages more than 2.2 times as tall as wide. */
export function looksLikeWebtoon(pages) {
  const ratios = pages.filter((p) => p && p.w > 0 && p.h > 0).map((p) => p.h / p.w).sort((a, b) => a - b);
  if (ratios.length < 2) return false;
  return ratios[Math.floor(ratios.length / 2)] >= 2.2;
}

/** Pages to preload after (and one before) the current spread, 1-based page numbers. */
export function preloadPages(spreads, k, count = 3) {
  const out = [];
  for (let j = k + 1; j < spreads.length && out.length < count; j++) for (const i of spreads[j]) if (out.length < count) out.push(i + 1);
  if (k > 0) out.push(...spreads[k - 1].map((i) => i + 1));
  return out;
}
