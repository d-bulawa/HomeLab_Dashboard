// Automatic hit detection on a rectified target image (model/warp.js): only SUGGESTIONS that the shooter
// confirms or discards in the UI, never a result on its own. Pure functions on Float32Array grey values (0…1,
// NaN = no data), so the tests can measure it against synthetic targets with known hits (tests/synth.mjs).
//
// How it works (no library; plain arrays are fast enough for ~800×800 px):
// 1. Zones: black aiming mark (a disc, or a ring with paper inside on BDS targets) and paper. Each pixel is
//    compared with the local mean of its own zone only (box mean with integral images over about 4 hole
//    diameters), which also takes out shadows and uneven light. The deviation counts in BOTH directions: real
//    photos (Dennis, 2026-12-10) show white holes on paper (white backing) as well as dark ones (dark board).
// 2. Ring lines and the edges of the black are thin printed circles: they are masked, and a hole that crosses a
//    line is bridged across it (foreground on both sides → foreground on the line). The printed ring numbers on
//    the four axes are masked too (type.numbers = false turns that off); a hole right on a number is missed.
// 3. Threshold per zone from robust statistics (median + k × MAD), components (8-connected), area compared with
//    the expected hole area π (gauge/2)²: too small = noise, much larger = several overlapping holes, split with
//    k-means into round(area / hole area) hits.
// 4. Confidence per hit from contrast, size and roundness; the whole result is "unsure" (the UI asks the
//    shooter to check) when hits are doubtful, the contrast is low or the count differs from the shots fired.
// With a reference photo of the empty target (rectified the same way) the difference image is used instead.

import { ringsOf, outerRadius } from "./target.js";

const median = (arr) => { const s = [...arr].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : 0; };

/** Box mean per zone with integral images; mask[i] 0/1 says which pixels take part. */
function zoneMean(val, mask, w, h, rad) {
  const W = w + 1;
  const sum = new Float64Array(W * (h + 1)), cnt = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++) {
    let rs = 0, rc = 0;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (mask[i]) { rs += val[i]; rc += 1; }
      sum[(y + 1) * W + x + 1] = sum[y * W + x + 1] + rs;
      cnt[(y + 1) * W + x + 1] = cnt[y * W + x + 1] + rc;
    }
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - rad), y1 = Math.min(h, y + rad + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - rad), x1 = Math.min(w, x + rad + 1);
      const s = sum[y1 * W + x1] - sum[y0 * W + x1] - sum[y1 * W + x0] + sum[y0 * W + x0];
      const c = cnt[y1 * W + x1] - cnt[y0 * W + x1] - cnt[y1 * W + x0] + cnt[y0 * W + x0];
      out[y * w + x] = c > 0 ? s / c : NaN;
    }
  }
  return out;
}

/** k-means on pixel coordinates (farthest-point start): splits one blob of overlapping holes into k centres. */
function splitBlob(px, k) {
  const C = [px[0]];
  while (C.length < k) {
    let best = null, bd = -1;
    for (const p of px) { const d = Math.min(...C.map((c) => (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2)); if (d > bd) { bd = d; best = p; } }
    C.push(best);
  }
  let cs = C.map((c) => [...c]);
  for (let it = 0; it < 12; it++) {
    const acc = cs.map(() => [0, 0, 0]);
    for (const p of px) {
      let bi = 0, bd = Infinity;
      cs.forEach((c, i) => { const d = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2; if (d < bd) { bd = d; bi = i; } });
      acc[bi][0] += p[0]; acc[bi][1] += p[1]; acc[bi][2] += 1;
    }
    cs = acc.map((a, i) => (a[2] ? [a[0] / a[2], a[1] / a[2], a[2]] : cs[i]));
  }
  return cs;
}

/**
 * img: Float32Array (w = h = fr.size) in the frame fr (model/warp.js frame()). type: target type JSON. gauge: mm.
 * options: reference (Float32Array, empty target rectified the same way), expected (shots fired), k (threshold).
 * → { hits: [{ x, y, conf }], unsure, reasons: ["low-contrast"|"doubtful"|"count"|"none"], noise }
 */
export function detectHits(img, fr, type, gauge, { reference = null, expected = null, k = 5 } = {}) {
  const n = fr.size, ppm = fr.ppm;
  const N = n * n;
  const rings = ringsOf(type);
  const blackR = type.black ? type.black.d / 2 : 0;
  const blackIn = type.black?.inner ? type.black.inner / 2 : 0;   // BDS targets: black ring with paper inside
  const lines = [...rings.map((g) => g.r), ...(type.innerTen ? [type.innerTen / 2] : []), ...(blackR ? [blackR] : []), ...(blackIn ? [blackIn] : [])];
  // printed ring numbers sit on the four axes in the middle of each ring band: masked like the lines
  const digits = type.numbers === false ? [] : rings.slice(1).map((g, i) => ({ m: (g.r + rings[i].r) / 2, w: (g.r - rings[i].r) * 0.32 }));
  const onDigit = (x, y) => digits.some(({ m, w }) => (Math.abs(Math.abs(x) - m) < w && Math.abs(y) < w * 0.8) || (Math.abs(Math.abs(y) - m) < w && Math.abs(x) < w * 0.8));
  const band = Math.max(0.3, 1.2 / ppm);                     // half width of a printed line in mm
  const limit = outerRadius(type) + gauge;                  // hits further out are not on the scoring area
  const zone = new Uint8Array(N);                            // 0 no data, 1 white, 2 black
  const onLine = new Uint8Array(N);
  const rr = new Float32Array(N);
  for (let py = 0; py < n; py++) for (let px = 0; px < n; px++) {
    const i = py * n + px;
    const x = (px + 0.5) / ppm - fr.half, y = fr.half - (py + 0.5) / ppm;
    const r = Math.hypot(x, y);
    rr[i] = r;
    if (Number.isNaN(img[i]) || (reference && Number.isNaN(reference[i]))) continue;
    zone[i] = r < blackR && r >= blackIn ? 2 : 1;
    if (lines.some((L) => Math.abs(r - L) <= band)) onLine[i] = 1;
    else if (onDigit(x, y)) onLine[i] = 3;                    // 3 = digit: masked, but never bridged
  }

  // the edge of the photo (no data next door) is no evidence: keep 3 px away from it
  {
    const valid = zoneMean(zone.map((z) => (z ? 1 : 0)), new Uint8Array(N).fill(1), n, n, 3);
    for (let i = 0; i < N; i++) if (zone[i] && valid[i] < 0.999) onLine[i] = 4;
  }

  // deviation: positive where a hole is likely. Pass 1 takes the local mean over everything; pass 2 leaves the
  // pass-1 candidates (grown by half a hole) out of the mean, so a bright hole does not lift the mean of the
  // black around it and draw a dark halo.
  const rad = Math.max(3, Math.round(2 * gauge * ppm));
  const diff = reference ? new Float32Array(N) : null;
  if (reference) for (let i = 0; i < N; i++) diff[i] = zone[i] ? Math.abs(img[i] - reference[i]) : 0;
  function deviation(skip) {
    const dev = new Float32Array(N);
    const use = (i, z) => (z ? zone[i] === z : zone[i]) && !onLine[i] && !(skip && skip[i]);
    if (reference) {
      const base = zoneMean(diff, zone.map((z, i) => (use(i, 0) ? 1 : 0)), n, n, rad);
      for (let i = 0; i < N; i++) dev[i] = zone[i] && !onLine[i] ? diff[i] - (Number.isNaN(base[i]) ? 0 : base[i]) : 0;
    } else {
      for (const z of [1, 2]) {
        const m = zoneMean(img, zone.map((v, i) => (use(i, z) ? 1 : 0)), n, n, rad);
        // both directions: a hole is darker than paper on a dark backing board, lighter on a white one, and
        // lighter than the black in the aiming mark; torn edges give both. The masks keep print out.
        for (let i = 0; i < N; i++) if (zone[i] === z && !onLine[i] && !Number.isNaN(m[i])) dev[i] = Math.abs(m[i] - img[i]);
      }
    }
    return dev;
  }
  let dev = deviation(null);

  // threshold per zone (robust: median + k·MAD over a sample of pixels)
  const thr = { 1: Infinity, 2: Infinity };
  const noise = {};
  for (const z of [1, 2]) {
    const sample = [];
    for (let i = 0; i < N; i += 3) if (zone[i] === z && !onLine[i]) sample.push(dev[i]);
    if (sample.length < 50) continue;
    const med = median(sample);
    const mad = median(sample.map((v) => Math.abs(v - med))) * 1.4826;
    noise[z] = mad;
    thr[z] = med + Math.max(k * mad, 0.06);
  }
  {
    const pre = new Uint8Array(N);
    for (let i = 0; i < N; i++) if (zone[i] && !onLine[i] && dev[i] > thr[zone[i]]) pre[i] = 1;
    const grow = zoneMean(pre, new Uint8Array(N).fill(1), n, n, Math.max(1, Math.round(gauge * ppm / 2)));
    dev = deviation(grow.map((v) => (v > 0 ? 1 : 0)));
  }
  const fg = new Uint8Array(N);
  for (let i = 0; i < N; i++) if (zone[i] && !onLine[i] && dev[i] > thr[zone[i]]) fg[i] = 1;
  // bridge holes across the masked lines: foreground radially inside and outside → foreground
  const step = band * ppm + 1.5;
  for (let py = 0; py < n; py++) for (let px = 0; px < n; px++) {
    const i = py * n + px;
    if (onLine[i] !== 1 || !zone[i]) continue;
    const x = (px + 0.5) / ppm - fr.half, y = fr.half - (py + 0.5) / ppm, r = rr[i] || 1;
    const ux = x / r, uy = -y / r;                            // radial direction in pixel coordinates
    const at = (s) => { const qx = Math.round(px + ux * s), qy = Math.round(py + uy * s); return qx >= 0 && qy >= 0 && qx < n && qy < n ? fg[qy * n + qx] : 0; };
    if (at(step) && at(-step)) fg[i] = 2;
  }

  // components
  const A0 = Math.PI * (gauge / 2) ** 2;                    // expected hole area in mm²
  const seen = new Uint8Array(N);
  const hits = [];
  const stack = [];
  for (let s = 0; s < N; s++) {
    if (!fg[s] || seen[s]) continue;
    const px = [];
    let sdev = 0, ndev = 0;
    seen[s] = 1; stack.push(s);
    while (stack.length) {
      const i = stack.pop();
      const x = i % n, y = (i / n) | 0;
      px.push([x, y]);
      if (fg[i] === 1) { sdev += dev[i] / thr[zone[i]]; ndev += 1; }
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const qx = x + dx, qy = y + dy;
        if (qx < 0 || qy < 0 || qx >= n || qy >= n) continue;
        const q = qy * n + qx;
        if (fg[q] && !seen[q]) { seen[q] = 1; stack.push(q); }
      }
    }
    const area = px.length / ppm ** 2;
    const ratio = area / A0;
    if (ratio < 0.3) continue;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const [x, y] of px) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
    const bw = (maxX - minX + 1) / ppm, bh = (maxY - minY + 1) / ppm;
    if (Math.min(bw, bh) < gauge * 0.35) continue;          // thin streak (crease, line remains, print)
    if (area / Math.hypot(bw, bh) < gauge * 0.3) continue;  // long thin arc: a printed ring line slightly off the model
    const contrast = Math.min(1, Math.max(0, ((ndev ? sdev / ndev : 1) - 1) / 1.5));
    // several holes in one blob: only when it is clearly elongated or very large; a round blob that is just
    // bigger than the gauge is one hole with a torn rim (seen on real .223 and .45 targets)
    const aspect = Math.max(bw, bh) / Math.max(1e-9, Math.min(bw, bh));
    const count = ratio > 1.55 && (aspect > 1.35 || ratio > 3) ? Math.min(8, Math.max(2, Math.round(aspect > 1.35 ? ratio : ratio / 1.5))) : 1;
    const centres = count === 1 ? [[px.reduce((a, p) => a + p[0], 0) / px.length, px.reduce((a, p) => a + p[1], 0) / px.length, px.length]] : splitBlob(px, count);
    const fill = px.length / ((maxX - minX + 1) * (maxY - minY + 1));
    for (const [cx, cy, m] of centres) {
      const p = fr.toMm(cx + 0.5, cy + 0.5);
      if (Math.hypot(p.x, p.y) > limit) continue;
      const each = count === 1 ? ratio : (m / ppm ** 2) / A0;
      const size = Math.max(0, 1 - Math.abs(Math.log(Math.max(each, 0.05))) / Math.log(2.2));
      const shape = count === 1 ? Math.max(0, 1 - Math.abs(fill - 0.785) / 0.45) : 0.6;
      const conf = Math.round((0.4 * contrast + 0.4 * size + 0.2 * shape) * 100) / 100;
      hits.push({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10, conf, merged: count > 1 });
    }
  }
  hits.sort((a, b) => b.conf - a.conf);
  const reasons = [];
  if (!hits.length) reasons.push("none");
  if (hits.some((h) => h.conf < 0.5)) reasons.push("doubtful");
  const noiseMax = Math.max(noise[1] || 0, noise[2] || 0);
  if (noiseMax > 0.05) reasons.push("low-contrast");
  if (expected != null && hits.length !== expected) reasons.push("count");
  return { hits, unsure: reasons.length > 0, reasons, noise: noiseMax };
}
