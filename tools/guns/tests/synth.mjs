// Synthetic target photos with known hits for measuring the hit detection (model/detect.js).
// Renders a target type in target space, optionally with shadow, noise, torn holes and a perspective "photo".
import { frame, warp } from "../js/model/warp.js";
import { ringsOf, homography, invertH, photoToTarget } from "../js/model/target.js";

export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const gauss = (r) => Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r());

/**
 * Grey target in the frame (half mm, size px). hits [{x, y}] mm. Paper 0.88, black 0.1, lines 0.2 on white /
 * 0.75 in the black, holes show the backing (0.35 on white, 0.55 in the black: lighter than the black).
 */
export function renderTarget(type, hits, gauge, { half, size, shadow = 0, noise = 0.02, seed = 7, holeWhite = 0.35, holeBlack = 0.55, paper = 0.88, lineW = 0.4, digits = false } = {}) {
  const fr = frame(half, size);
  const r = rng(seed);
  const rings = ringsOf(type).map((g) => g.r);
  const blackR = type.black ? type.black.d / 2 : 0;
  const blackIn = type.black?.inner ? type.black.inner / 2 : 0;
  // printed numbers: a block of strokes on the four axes in the middle of each ring band
  const marks = !digits ? [] : rings.slice(1).flatMap((R, i) => { const m = (R + rings[i]) / 2, hgt = (R - rings[i]) * 0.5; return [[m, 0], [-m, 0], [0, m], [0, -m]].map(([x, y]) => ({ x, y, hw: hgt * 0.3, hh: hgt / 2 })); });
  const holes = hits.map((p) => ({ ...p, rad: (gauge / 2) * (0.9 + 0.1 * r()) }));
  const px1 = 1 / fr.ppm;
  const img = new Float32Array(size * size);
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    const { x, y } = fr.toMm(px + 0.5, py + 0.5);
    const d = Math.hypot(x, y);
    const inBlack = d < blackR && d >= blackIn;
    let v = inBlack ? 0.1 : paper;
    if (blackR) { const c = Math.min(1, Math.max(0, 0.5 + (blackR - d) / px1)) * (blackIn ? Math.min(1, Math.max(0, 0.5 + (d - blackIn) / px1)) : 1); v = paper * (1 - c) + 0.1 * c; }
    for (const k of marks) if (Math.abs(x - k.x) < k.hw && Math.abs(y - k.y) < k.hh && (Math.abs(x - k.x) > k.hw * 0.5 || Math.abs(y - k.y) > k.hh * 0.7)) v = inBlack ? 0.8 : 0.15;
    for (const R of rings) {
      const cov = Math.max(0, Math.min(1, (lineW / 2 + px1 / 2 - Math.abs(d - R)) / px1));
      if (cov > 0) v = v * (1 - cov) + (inBlack ? 0.75 : 0.2) * cov;
    }
    for (const h of holes) {
      const cov = Math.max(0, Math.min(1, (h.rad + px1 / 2 - Math.hypot(x - h.x, y - h.y)) / px1));
      if (cov > 0) v = v * (1 - cov) + (inBlack ? holeBlack : holeWhite) * cov;
    }
    if (shadow) v *= 1 - shadow * ((x + half) / (2 * half)) * (0.6 + 0.4 * ((half - y) / (2 * half)));
    img[py * size + px] = v + noise * gauss(r);
  }
  return { img, fr };
}

/**
 * A perspective photo of the rendered frame: the frame corners land on `corners` (photo px, TL TR BR BL).
 * Returns the photo plus the homography photo px → target mm that a user marking those corners would get.
 */
export function photograph(src, fr, corners, pw, ph, { background = 0.45 } = {}) {
  const n = fr.size;
  const Hpf = homography(corners, [{ x: 0, y: 0 }, { x: n, y: 0 }, { x: n, y: n }, { x: 0, y: n }]);   // photo → frame px
  const photo = new Float32Array(pw * ph);
  const [a, b, c, d, e, f, g, h, i] = Hpf;
  for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) {
    const X = x + 0.5, Y = y + 0.5, w = g * X + h * Y + i;
    const u = (a * X + b * Y + c) / w - 0.5, v = (d * X + e * Y + f) / w - 0.5;
    if (!(u >= 0 && v >= 0 && u < n - 1 && v < n - 1)) { photo[y * pw + x] = background; continue; }
    const u0 = u | 0, v0 = v | 0, fu = u - u0, fv = v - v0, p = v0 * n + u0;
    photo[y * pw + x] = (src[p] * (1 - fu) + src[p + 1] * fu) * (1 - fv) + (src[p + n] * (1 - fu) + src[p + n + 1] * fu) * fv;
  }
  const H = photoToTarget(corners, { mode: "corners", sheet: { w: 2 * fr.half, h: 2 * fr.half, cx: fr.half, cy: fr.half } });
  return { photo, H };
}

/** Rectify a grey photo with H (photo px → mm) into a frame of half mm / size px. */
export function rectify(photo, pw, ph, H, half, size) {
  const fr = frame(half, size);
  return { img: warp(photo, pw, ph, 1, invertH(H), fr, { outside: NaN }), fr };
}

/** Greedy matching of found hits to the truth within `tol` mm → { recall, precision, meanErr, matched }. */
export function match(found, truth, tol) {
  const left = [...truth];
  let err = 0, matched = 0;
  for (const f of found) {
    let bi = -1, bd = Infinity;
    left.forEach((t, i) => { const d = Math.hypot(f.x - t.x, f.y - t.y); if (d < bd) { bd = d; bi = i; } });
    if (bi >= 0 && bd <= tol) { left.splice(bi, 1); err += bd; matched += 1; }
  }
  return { recall: truth.length ? matched / truth.length : 1, precision: found.length ? matched / found.length : 1, meanErr: matched ? err / matched : 0, matched };
}
