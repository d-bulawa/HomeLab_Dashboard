// Pure device detection (no DOM access; pass navigator-like values). iPadOS in desktop mode
// reports "Macintosh", so a Mac user agent with more than one touch point is an iPad.

export function isAppleMobile({ userAgent = "", platform = "", maxTouchPoints = 0 } = {}) {
  if (/iPhone|iPad|iPod/i.test(userAgent) || /iPhone|iPad|iPod/i.test(platform)) return true;
  return /Macintosh/i.test(userAgent) && maxTouchPoints > 1;
}

/** Komga's OPDS catalog addresses for reading apps (Panels, Chunky, KOReader). */
export function opdsUrls(base) {
  const b = String(base || "").replace(/\/+$/, "");
  return b ? { v1: `${b}/opds/v1.2/catalog`, v2: `${b}/opds/v2/catalog` } : null;
}
