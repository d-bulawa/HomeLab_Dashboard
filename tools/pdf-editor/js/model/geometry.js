// Coordinates (pure). The editor works in "view" space: the page as shown, after its rotation,
// in PDF points, origin top-left, y down. PDF user space has its origin bottom-left (plus the
// MediaBox offset x0/y0) and does not know the rotation. page = { w, h, x0, y0, rot } where w/h
// are the unrotated MediaBox size and rot the total rotation (0, 90, 180, 270, clockwise as shown).

export const norm = (r) => ((((r || 0) % 360) + 360) % 360);

/** Size of the page as shown. */
export function viewSize(page) {
  const r = norm(page.rot);
  return r === 90 || r === 270 ? { w: page.h, h: page.w } : { w: page.w, h: page.h };
}

/** View point (u, v) → PDF user-space point. */
export function toPdfPoint(page, u, v) {
  const { w, h } = page;
  const x0 = page.x0 || 0, y0 = page.y0 || 0;
  switch (norm(page.rot)) {
    case 90: return { x: x0 + v, y: y0 + u };
    case 180: return { x: x0 + w - u, y: y0 + v };
    case 270: return { x: x0 + w - v, y: y0 + h - u };
    default: return { x: x0 + u, y: y0 + h - v };
  }
}

/** PDF user-space point → view point. */
export function toViewPoint(page, x, y) {
  const { w, h } = page;
  const px = x - (page.x0 || 0), py = y - (page.y0 || 0);
  switch (norm(page.rot)) {
    case 90: return { u: py, v: px };
    case 180: return { u: w - px, v: py };
    case 270: return { u: h - py, v: w - px };
    default: return { u: px, v: h - py };
  }
}

/** View rect { x, y, w, h } → PDF rect { x, y, width, height } (axis-aligned in user space). */
export function toPdfRect(page, r) {
  const a = toPdfPoint(page, r.x, r.y);
  const b = toPdfPoint(page, r.x + r.w, r.y + r.h);
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
}

/** PDF rect { x, y, width, height } → view rect { x, y, w, h }. */
export function toViewRect(page, r) {
  const a = toViewPoint(page, r.x, r.y);
  const b = toViewPoint(page, r.x + r.width, r.y + r.height);
  return { x: Math.min(a.u, b.u), y: Math.min(a.v, b.v), w: Math.abs(a.u - b.u), h: Math.abs(a.v - b.v) };
}

/**
 * Where to draw upright content (text, image) for a view box: the PDF point of the box's
 * bottom-left corner as shown, and the rotation (degrees, counter-clockwise in PDF space)
 * that makes it appear upright on a rotated page.
 */
export function uprightAnchor(page, r) {
  const p = toPdfPoint(page, r.x, r.y + r.h);
  return { x: p.x, y: p.y, rotate: norm(page.rot) };
}

/** Keeps a view rect inside the page (moves it back; shrinks only if it is larger than the page). */
export function clampRect(r, size, min = 6) {
  const w = Math.max(min, Math.min(r.w, size.w));
  const h = Math.max(min, Math.min(r.h, size.h));
  return { x: Math.max(0, Math.min(r.x, size.w - w)), y: Math.max(0, Math.min(r.y, size.h - h)), w, h };
}
