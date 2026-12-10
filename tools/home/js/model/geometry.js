// Pure plan geometry (no DOM, no three.js), unit tested in tests/geometry.test.mjs.
// Plan coordinates are metres: x to the right, y downwards (as on paper). In 3D, plan x is world x,
// plan y is world z and the height above ground is world y (see view/scene3d.js toWorld()).

export const EPS = 1e-9;

export const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
export const mul = (a, k) => [a[0] * k, a[1] * k];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
export const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
export const len = (a) => Math.hypot(a[0], a[1]);
export const dist = (a, b) => len(sub(a, b));

/** Length and unit direction of a wall. */
export function wallFrame(wall) {
  const d = sub(wall.b, wall.a);
  const L = len(d);
  const u = L > EPS ? [d[0] / L, d[1] / L] : [1, 0];
  return { length: L, dir: u, normal: [-u[1], u[0]], angle: Math.atan2(d[1], d[0]) };
}

/** Point on the wall's centre line at distance t from a. */
export const pointAt = (wall, t) => { const { dir } = wallFrame(wall); return add(wall.a, mul(dir, t)); };

/** Projection of point p on the wall line: { t (distance from a, unclamped), d (signed distance), inside }. */
export function projectOnWall(wall, p) {
  const { length, dir, normal } = wallFrame(wall);
  const v = sub(p, wall.a);
  const t = dot(v, dir);
  return { t, d: dot(v, normal), inside: t >= -EPS && t <= length + EPS };
}

/**
 * Clamp an opening on its wall: keeps the centre offset so the opening (width) lies fully inside the
 * wall, leaving `margin` metres to each end. Returns { offset, width } or null if the wall is too short.
 */
export function clampOpening(wallLength, offset, width, margin = 0.05) {
  const w = Math.min(width, wallLength - 2 * margin);
  if (w <= 0.1) return null;
  const half = w / 2;
  return { offset: Math.max(margin + half, Math.min(wallLength - margin - half, offset)), width: w };
}

/**
 * Cut a wall into solid boxes around its openings. Every box is { from, to, bottom, top } with from/to in
 * metres along the wall (from a) and bottom/top in metres above the floor. Openings may overlap or reach
 * beyond the wall: they are clamped and merged where they overlap.
 * opening: { offset (centre, metres from a), width, sill (bottom, 0 for doors), height (of the hole) }
 */
export function cutWall(length, height, openings = []) {
  const holes = openings
    .map((o) => {
      const from = Math.max(0, o.offset - o.width / 2), to = Math.min(length, o.offset + o.width / 2);
      const bottom = Math.max(0, o.sill || 0), top = Math.min(height, bottom + (o.height || 0));
      return { from, to, bottom, top };
    })
    .filter((o) => o.to - o.from > EPS && o.top - o.bottom > EPS)
    .sort((a, b) => a.from - b.from);
  // x breakpoints; between two breakpoints the set of holes is constant
  const xs = [...new Set([0, length, ...holes.flatMap((o) => [o.from, o.to])])].sort((a, b) => a - b);
  const boxes = [];
  for (let i = 0; i < xs.length - 1; i++) {
    const from = xs[i], to = xs[i + 1];
    if (to - from < EPS) continue;
    const mid = (from + to) / 2;
    // vertical intervals cut out here, merged
    const cuts = holes.filter((o) => o.from <= mid && o.to >= mid).map((o) => [o.bottom, o.top]).sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const c of cuts) {
      const last = merged[merged.length - 1];
      if (last && c[0] <= last[1] + EPS) last[1] = Math.max(last[1], c[1]); else merged.push([...c]);
    }
    let y = 0;
    for (const [b, t] of merged) { if (b - y > EPS) boxes.push({ from, to, bottom: y, top: b }); y = Math.max(y, t); }
    if (height - y > EPS) boxes.push({ from, to, bottom: y, top: height });
  }
  // merge horizontally adjacent boxes with the same vertical extent (fewer meshes)
  const out = [];
  for (const b of boxes.sort((p, q) => p.bottom - q.bottom || p.top - q.top || p.from - q.from)) {
    const last = out.find((o) => Math.abs(o.bottom - b.bottom) < EPS && Math.abs(o.top - b.top) < EPS && Math.abs(o.to - b.from) < EPS);
    if (last) last.to = b.to; else out.push({ ...b });
  }
  return out.sort((p, q) => p.from - q.from || p.bottom - q.bottom);
}

/** Signed area (positive = counter-clockwise in a y-up system, i.e. clockwise on screen with y down). */
export function signedArea(poly) {
  let s = 0;
  for (let i = 0, n = poly.length; i < n; i++) s += cross(poly[i], poly[(i + 1) % n]);
  return s / 2;
}
export const area = (poly) => Math.abs(signedArea(poly));

/** Even-odd point-in-polygon test. */
export function pointInPolygon(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function centroid(poly) {
  const A = signedArea(poly);
  if (Math.abs(A) < EPS) {
    const n = poly.length || 1;
    return [poly.reduce((s, p) => s + p[0], 0) / n, poly.reduce((s, p) => s + p[1], 0) / n];
  }
  let cx = 0, cy = 0;
  for (let i = 0, n = poly.length; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n], f = cross(a, b);
    cx += (a[0] + b[0]) * f; cy += (a[1] + b[1]) * f;
  }
  return [cx / (6 * A), cy / (6 * A)];
}

export function bounds(points) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of points) { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); }
  if (minX === Infinity) return { minX: 0, minY: 0, maxX: 0, maxY: 0, w: 0, h: 0, cx: 0, cy: 0 };
  return { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2 };
}

function segDist(p, a, b) {
  const ab = sub(b, a), L2 = dot(ab, ab);
  const t = L2 < EPS ? 0 : Math.max(0, Math.min(1, dot(sub(p, a), ab) / L2));
  return dist(p, add(a, mul(ab, t)));
}
function edgeDist(p, poly) {
  let d = Infinity;
  for (let i = 0; i < poly.length; i++) d = Math.min(d, segDist(p, poly[i], poly[(i + 1) % poly.length]));
  return d;
}

/**
 * Where a room's name goes: the centroid when it lies well inside, otherwise the interior point farthest
 * from the edges (grid search, good enough for rooms; L-shaped rooms put their centroid outside).
 */
export function labelPoint(poly) {
  if (poly.length < 3) return centroid(poly);
  const c = centroid(poly);
  const b = bounds(poly);
  const size = Math.min(b.w, b.h);
  if (pointInPolygon(c, poly) && edgeDist(c, poly) >= size * 0.25) return c;
  let best = c, bestD = pointInPolygon(c, poly) ? edgeDist(c, poly) : -1;
  const steps = 24;
  for (let i = 1; i < steps; i++) for (let j = 1; j < steps; j++) {
    const p = [b.minX + (b.w * i) / steps, b.minY + (b.h * j) / steps];
    if (!pointInPolygon(p, poly)) continue;
    const d = edgeDist(p, poly);
    if (d > bestD + EPS) { bestD = d; best = p; }
  }
  return best;
}

// ── Calibration (editor) ─────────────────────────────────────────────────────────────────────────────

/** Metres per image pixel from two picked points and the real distance between them. */
export function calibrate(p1, p2, metres) {
  const px = dist(p1, p2);
  if (!(px > EPS) || !(metres > 0)) return null;
  return metres / px;
}

/** Image pixel → plan metres, with scale (m/px) and origin (pixel that is plan 0/0) and optional rotation. */
export function imageToPlan(p, { scale, origin = [0, 0], rotation = 0 }) {
  const v = mul(sub(p, origin), scale);
  if (!rotation) return v;
  const c = Math.cos(rotation), s = Math.sin(rotation);
  return [v[0] * c - v[1] * s, v[0] * s + v[1] * c];
}
export function planToImage(p, { scale, origin = [0, 0], rotation = 0 }) {
  let v = p;
  if (rotation) { const c = Math.cos(-rotation), s = Math.sin(-rotation); v = [p[0] * c - p[1] * s, p[0] * s + p[1] * c]; }
  return add(mul(v, 1 / scale), origin);
}

// ── Projection (overlays) ────────────────────────────────────────────────────────────────────────────

/**
 * Project a world point with a column-major 4×4 view-projection matrix (three.js Matrix4.elements) to
 * CSS pixels. Returns { x, y, depth (NDC z, -1 near … 1 far), visible (inside the frustum) }.
 */
export function project([x, y, z], m, width, height) {
  const cx = m[0] * x + m[4] * y + m[8] * z + m[12];
  const cy = m[1] * x + m[5] * y + m[9] * z + m[13];
  const cz = m[2] * x + m[6] * y + m[10] * z + m[14];
  const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
  if (cw <= EPS) return { x: NaN, y: NaN, depth: Infinity, visible: false };
  const nx = cx / cw, ny = cy / cw, nz = cz / cw;
  return {
    x: (nx + 1) / 2 * width,
    y: (1 - ny) / 2 * height,
    depth: nz,
    visible: nx >= -1 && nx <= 1 && ny >= -1 && ny <= 1 && nz >= -1 && nz <= 1,
  };
}

/** 2D fallback view: plan metres → SVG pixels for a viewBox fit (scale px/m, offset). */
export function fitView(b, width, height, pad = 24) {
  const s = Math.max(1e-3, Math.min((width - 2 * pad) / Math.max(b.w, 1e-3), (height - 2 * pad) / Math.max(b.h, 1e-3)));
  return { scale: s, ox: width / 2 - b.cx * s, oy: height / 2 - b.cy * s };
}
