// Target geometry and scoring (stage 4). Pure functions on millimetres: x to the right, y UP, origin = target
// centre. Ring diameters come from the target type JSON (tools/guns/targets/*.json, sources quoted there).
//
// Scoring (ISSF Annex "Rules for Paper Target Scoring", Ed. 2022, Rule 5.2.1): a hit takes the higher value
// when any part of the bullet hole (gauge = the hole's diameter, e.g. 9.65 mm for 25 m centre fire) touches the
// higher ring. So ring s counts when  distance(centre of hole) − gauge/2 ≤ radius of ring s.
//
// Tenths (decimal value): NOT taken from a rule (unverified): inside its ring band the value grows linearly
// from s.0 at the outer edge to (s+1).0 at the inner edge; inside the 10 the width of the 9 band is used, capped
// at 10.9. With equal ring widths this is the usual "11 − distance / ring width" scale.

/** Sorted rings: [{ value, r }] from the innermost (highest) outwards. */
export function ringsOf(type) {
  return [...type.rings].map((x) => ({ value: x.value, r: x.d / 2 })).sort((a, b) => a.r - b.r);
}
export const outerRadius = (type) => Math.max(...type.rings.map((x) => x.d), type.black?.d || 0) / 2;

/**
 * Score of one hit at (x, y) mm with a gauge (hole) diameter in mm.
 * → { ring (0 = miss), decimal (0.0 for a miss), inner (inner ten), dist (mm from centre to hole centre) }
 */
export function scoreHit(type, { x, y }, gauge) {
  const rings = ringsOf(type);
  const dist = Math.hypot(x, y);
  const edge = dist - gauge / 2;                              // nearest point of the hole to the centre
  const hit = rings.find((g) => edge <= g.r + 1e-9);
  if (!hit) return { ring: 0, decimal: 0, inner: false, dist };
  if (type.tenths === false) return { ring: hit.value, decimal: hit.value, inner: false, dist };   // zone targets (speed, plates): no tenths
  const i = rings.indexOf(hit);
  const inner = type.innerTen != null && hit.value === rings[0].value && edge <= type.innerTen / 2 + 1e-9;
  let decimal;
  if (i === 0) {
    const w = rings[1] ? rings[1].r - rings[0].r : rings[0].r;
    decimal = Math.min(hit.value + 0.9, hit.value + (hit.r - edge) / w);
  } else {
    const inR = rings[i - 1].r;
    decimal = hit.value + (hit.r - edge) / (hit.r - inR);
    decimal = Math.min(decimal, hit.value + 0.9);
  }
  return { ring: hit.value, decimal: Math.floor(decimal * 10 + 1e-9) / 10, inner, dist };
}

/** Sums for a list of hits: { rings, decimal, inner, count }. */
export function scoreAll(type, hits, gauge) {
  let rings = 0, decimal = 0, inner = 0;
  for (const h of hits) { const s = scoreHit(type, h, gauge); rings += s.ring; decimal += s.decimal; if (s.inner) inner += 1; }
  return { rings, decimal: Math.round(decimal * 10) / 10, inner, count: hits.length };
}

// ── group (Trefferbild) ──
/** Mean point of impact. */
export function groupCenter(hits) {
  if (!hits.length) return null;
  return { x: hits.reduce((a, h) => a + h.x, 0) / hits.length, y: hits.reduce((a, h) => a + h.y, 0) / hits.length };
}
/** Largest centre-to-centre distance of two hits (extreme spread), 0 for fewer than two. */
export function extremeSpread(hits) {
  let m = 0;
  for (let i = 0; i < hits.length; i++) for (let j = i + 1; j < hits.length; j++) m = Math.max(m, Math.hypot(hits[i].x - hits[j].x, hits[i].y - hits[j].y));
  return m;
}
/** Mean distance of the hits from the group centre (mean radius). */
export function meanRadius(hits) {
  const c = groupCenter(hits);
  return c ? hits.reduce((a, h) => a + Math.hypot(h.x - c.x, h.y - c.y), 0) / hits.length : 0;
}

/** Smallest circle that holds every hit centre (Welzl, iterative): { x, y, r }. The "Streukreis". */
export function enclosingCircle(points) {
  const P = points.map((p) => ({ x: p.x, y: p.y }));
  if (!P.length) return null;
  for (let i = P.length - 1; i > 0; i--) { const j = (i * 7919) % (i + 1); [P[i], P[j]] = [P[j], P[i]]; }   // fixed shuffle: stable results
  const inC = (c, p) => Math.hypot(p.x - c.x, p.y - c.y) <= c.r + 1e-7;
  const two = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, r: Math.hypot(a.x - b.x, a.y - b.y) / 2 });
  const three = (a, b, c) => {
    const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
    if (Math.abs(d) < 1e-12) { const pairs = [two(a, b), two(a, c), two(b, c)]; return pairs.sort((p, q) => q.r - p.r)[0]; }
    const ux = ((a.x ** 2 + a.y ** 2) * (b.y - c.y) + (b.x ** 2 + b.y ** 2) * (c.y - a.y) + (c.x ** 2 + c.y ** 2) * (a.y - b.y)) / d;
    const uy = ((a.x ** 2 + a.y ** 2) * (c.x - b.x) + (b.x ** 2 + b.y ** 2) * (a.x - c.x) + (c.x ** 2 + c.y ** 2) * (b.x - a.x)) / d;
    return { x: ux, y: uy, r: Math.hypot(a.x - ux, a.y - uy) };
  };
  let c = { x: P[0].x, y: P[0].y, r: 0 };
  for (let i = 1; i < P.length; i++) {
    if (inC(c, P[i])) continue;
    c = { x: P[i].x, y: P[i].y, r: 0 };
    for (let j = 0; j < i; j++) {
      if (inC(c, P[j])) continue;
      c = two(P[i], P[j]);
      for (let k = 0; k < j; k++) if (!inC(c, P[k])) c = three(P[i], P[j], P[k]);
    }
  }
  return c;
}

/**
 * The whole picture of a group: { center, offset { x, y } (= center, mm from the target centre), spread (extreme
 * spread, centre to centre), circle (enclosing circle of the centres), diameter (outer group size = spread +
 * gauge), meanRadius, hint }. hint: { h: "left"|"right"|null, v: "high"|"low"|null, dx, dy } — only directions
 * where the offset is larger than `tolerance` mm (default: a quarter of the gauge plus a fifth of the mean
 * radius, so scatter alone does not trigger advice).
 */
export function groupStats(hits, gauge, { tolerance } = {}) {
  if (!hits.length) return null;
  const center = groupCenter(hits);
  const spread = extremeSpread(hits);
  const mr = meanRadius(hits);
  const tol = tolerance ?? gauge / 4 + mr / 5;
  const hint = {
    dx: center.x, dy: center.y,
    h: Math.abs(center.x) > tol ? (center.x < 0 ? "left" : "right") : null,
    v: Math.abs(center.y) > tol ? (center.y < 0 ? "low" : "high") : null,
  };
  return { center, offset: { ...center }, spread, diameter: hits.length > 1 ? spread + gauge : gauge, circle: enclosingCircle(hits), meanRadius: mr, hint, count: hits.length };
}

// ── perspective (Entzerrung) ──
/**
 * Homography H (3×3, row-major array of 9, h33 = 1) that maps src[i] → dst[i] for four point pairs { x, y }.
 * Solved as the usual 8×8 linear system (DLT) with Gaussian elimination and partial pivoting.
 */
export function homography(src, dst) {
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i], { x: u, y: v } = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  const n = 8;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (Math.abs(A[p][c]) < 1e-12) throw new Error("The four points must not lie on one line");
    [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      for (let k = c; k < n; k++) A[r][k] -= f * A[c][k];
      b[r] -= f * b[c];
    }
  }
  const h = b.map((v, i) => v / A[i][i]);
  return [...h, 1];
}
export function applyH(H, { x, y }) {
  const w = H[6] * x + H[7] * y + H[8];
  return { x: (H[0] * x + H[1] * y + H[2]) / w, y: (H[3] * x + H[4] * y + H[5]) / w };
}
export function invertH(H) {
  const [a, b, c, d, e, f, g, h, i] = H;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-15) throw new Error("Homography cannot be inverted");
  const inv = [A, -(b * i - c * h), b * f - c * e, B, a * i - c * g, -(a * f - c * d), C, -(a * h - b * g), a * e - b * d].map((v) => v / det);
  return inv.map((v) => v / inv[8]);
}

/**
 * The four photo points the user marked → homography from photo pixels to target millimetres (y up).
 * mode "corners": the sheet corners top-left, top-right, bottom-right, bottom-left; sheet { w, h, cx, cy } in mm
 * (cx/cy = centre of the rings measured from the top-left corner).
 * mode "ring": four points on one ring (top, right, bottom, left of the circle) with its radius in mm.
 */
export function photoToTarget(points, { mode, sheet, radius }) {
  let dst;
  if (mode === "corners") dst = [{ x: -sheet.cx, y: sheet.cy }, { x: sheet.w - sheet.cx, y: sheet.cy }, { x: sheet.w - sheet.cx, y: sheet.cy - sheet.h }, { x: -sheet.cx, y: sheet.cy - sheet.h }];
  else dst = [{ x: 0, y: radius }, { x: radius, y: 0 }, { x: 0, y: -radius }, { x: -radius, y: 0 }];
  return homography(points, dst);
}

/** Centre + one point on a ring of known radius (a frontal photo, no perspective): a similarity as homography. */
export function centerToTarget(center, edge, radius) {
  const s = radius / Math.hypot(edge.x - center.x, edge.y - center.y);
  // photo y grows downwards, target y upwards
  return [s, 0, -s * center.x, 0, -s, s * center.y, 0, 0, 1];
}

/** Where to correct: words for the hint of groupStats (used by the UI and the tests). */
export function hintKey(hint) {
  if (!hint || (!hint.h && !hint.v)) return "centered";
  return [hint.v, hint.h].filter(Boolean).join("-");      // "high", "low-left", …
}

// ── helpers for the UI ──
/**
 * Gauge (hole diameter) for a target type and a gun caliber: the rule's gauge when the type names one for that
 * kind of cartridge, otherwise the nominal bullet diameter (NOT a scoring rule: marked "bullet", unverified).
 * → { mm, from: "rule" | "bullet" | "default", key }
 */
const BULLET = [[/\b9\s*mm|9x19|9×19|\.38|\.357|\.380/i, 9.0], [/\.223|5[.,]56/i, 5.7], [/\.22\b|\.22 ?l/i, 5.6], [/\.45/i, 11.5], [/4[.,]5|\.177/i, 4.5]];
export function defaultGauge(type, caliber = "") {
  const g = type?.gauges || {};
  const c = String(caliber);
  const kind = /4[.,]5|\.177|air|luft/i.test(c) ? "air" : /\.22\b|\.22 ?l|rimfire|kk/i.test(c) && !/\.223/.test(c) ? "rimfire" : c ? "centrefire" : "";
  if (kind && g[kind]) return { mm: g[kind], from: "rule", key: kind };
  const b = BULLET.find(([re]) => re.test(c));
  if (b) return { mm: b[1], from: "bullet", key: "" };
  const first = Object.entries(g)[0];
  return first ? { mm: first[1], from: "rule", key: first[0] } : { mm: 9, from: "default", key: "" };
}

/** Per series (hit.s, 0-based) totals: [{ s, count, rings, decimal }] in series order. */
export function seriesSums(type, hits, gauge) {
  const by = new Map();
  for (const h of hits) {
    const x = by.get(h.s || 0) || { s: h.s || 0, count: 0, rings: 0, decimal: 0 };
    const sc = scoreHit(type, h, gauge);
    x.count += 1; x.rings += sc.ring; x.decimal = Math.round((x.decimal + sc.decimal) * 10) / 10;
    by.set(x.s, x);
  }
  return [...by.values()].sort((a, b) => a.s - b.s);
}

/** Heat map: counts of hits in square cells of `cell` mm → [{ x, y (cell centre), n }] and the maximum. */
export function heatGrid(hits, cell) {
  const m = new Map();
  for (const h of hits) {
    const i = Math.floor(h.x / cell), j = Math.floor(h.y / cell), k = `${i},${j}`;
    const c = m.get(k) || { x: (i + 0.5) * cell, y: (j + 0.5) * cell, n: 0 };
    c.n += 1; m.set(k, c);
  }
  const cells = [...m.values()];
  return { cells, max: Math.max(0, ...cells.map((c) => c.n)) };
}

/** The radius that 4-point "ring" marking uses: the edge of the black if there is one, else the outer ring. */
export function markRings(type) {
  const list = ringsOf(type).map((g) => ({ value: g.value, r: g.r, label: "ring" }));
  if (type.black) list.push({ value: null, r: type.black.d / 2, label: "black" });
  if (type.black?.inner) list.push({ value: null, r: type.black.inner / 2, label: "black-inner" });
  return list.sort((a, b) => b.r - a.r);
}
