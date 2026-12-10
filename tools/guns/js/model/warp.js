// Rectification (Entzerrung) of a target photo into "target space": a square image whose pixels map linearly to
// millimetres around the target centre (y up). Pure functions on typed arrays, no canvas, so the tests can run
// them in Node. The UI draws the photo into a canvas, takes its ImageData and calls warp() with it.

/** Square frame of `size` px covering −half…+half mm in x and y. */
export function frame(half, size) {
  const ppm = size / (2 * half);
  return {
    half, size, ppm,
    toPx: (x, y) => ({ px: (x + half) * ppm, py: (half - y) * ppm }),
    toMm: (px, py) => ({ x: px / ppm - half, y: half - py / ppm }),
  };
}

/**
 * Bilinear resampling. src: typed array of sw×sh×channels; Hmp: homography target mm → photo px (the inverse of
 * photoToTarget). Pixels that fall outside the photo get `outside` (per channel; NaN for Float32 marks "no data").
 */
export function warp(src, sw, sh, channels, Hmp, fr, { out, outside = 0 } = {}) {
  const n = fr.size;
  const dst = out || (src instanceof Float32Array ? new Float32Array(n * n * channels) : new Uint8ClampedArray(n * n * channels));
  const [a, b, c, d, e, f, g, h, i] = Hmp;
  for (let py = 0; py < n; py++) {
    const y = fr.half - (py + 0.5) / fr.ppm;
    for (let px = 0; px < n; px++) {
      const x = (px + 0.5) / fr.ppm - fr.half;
      const w = g * x + h * y + i;
      const u = (a * x + b * y + c) / w - 0.5, v = (d * x + e * y + f) / w - 0.5;
      const o = (py * n + px) * channels;
      if (!(u >= 0 && v >= 0 && u < sw - 1 && v < sh - 1)) { for (let k = 0; k < channels; k++) dst[o + k] = outside; continue; }
      const u0 = u | 0, v0 = v | 0, fu = u - u0, fv = v - v0;
      const p00 = (v0 * sw + u0) * channels, p10 = p00 + channels, p01 = p00 + sw * channels, p11 = p01 + channels;
      for (let k = 0; k < channels; k++) {
        dst[o + k] = (src[p00 + k] * (1 - fu) + src[p10 + k] * fu) * (1 - fv) + (src[p01 + k] * (1 - fu) + src[p11 + k] * fu) * fv;
      }
    }
  }
  return dst;
}

/** RGBA (0…255) → luminance 0…1 as Float32Array; fully transparent pixels become NaN (no data). */
export function toGray(rgba, w, h) {
  const g = new Float32Array(w * h);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = rgba[j + 3] < 8 ? NaN : (0.2126 * rgba[j] + 0.7152 * rgba[j + 1] + 0.0722 * rgba[j + 2]) / 255;
  return g;
}
