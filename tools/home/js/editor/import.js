// Wall proposals from vector plans (pure, unit tested): DXF (LINE, LWPOLYLINE, POLYLINE/VERTEX) and SVG
// (line, polyline, polygon, rect, path with M/L/H/V/Z; transforms are not applied). Architects draw a wall
// as two parallel lines: pairs of parallel, overlapping lines 5–60 cm apart become one wall on their centre
// line with that thickness; other long lines become thin walls. The editor shows the proposal dashed and
// only adds it when Dennis confirms.

import { dist, sub, len, dot, cross } from "../model/geometry.js";

// ── DXF ──────────────────────────────────────────────────────────────────────────────────────────────

/** DXF text → { segments: [[a, b]…] in drawing units, unitsToMetres } */
export function parseDXF(text) {
  const lines = String(text).split(/\r?\n/);
  const pairs = [];
  for (let i = 0; i + 1 < lines.length; i += 2) pairs.push([lines[i].trim(), lines[i + 1].trim()]);
  // $INSUNITS: 1 inch, 2 feet, 4 mm, 5 cm, 6 m (0/unknown: guess from the size later)
  let units = 0;
  const iu = pairs.findIndex(([c, v]) => c === "9" && v === "$INSUNITS");
  if (iu >= 0 && pairs[iu + 1]?.[0] === "70") units = Number(pairs[iu + 1][1]);
  const segs = [];
  const chain = (pts, closed) => { for (let k = 0; k + 1 < pts.length; k++) segs.push([pts[k], pts[k + 1]]); if (closed && pts.length > 2) segs.push([pts[pts.length - 1], pts[0]]); };
  let cur = null, poly = null;   // poly: an old-style POLYLINE collecting VERTEX entities until SEQEND
  const finish = () => {
    if (!cur) return;
    if (cur.type === "LINE" && cur.x1 != null && cur.x2 != null) segs.push([[cur.x1, cur.y1], [cur.x2, cur.y2]]);
    else if (cur.type === "LWPOLYLINE") chain(cur.pts, cur.closed);
    else if (cur.type === "VERTEX" && poly && cur.x != null) poly.pts.push([cur.x, cur.y]);
    cur = null;
  };
  for (const [c, v] of pairs) {
    if (c === "0") {
      finish();
      if (v === "VERTEX" && poly) cur = { type: "VERTEX" };
      else if (v === "SEQEND" && poly) { chain(poly.pts, poly.closed); poly = null; }
      else if (v === "POLYLINE") { poly = { pts: [], closed: false }; cur = { type: "POLYHEAD" }; }
      else cur = { type: v, pts: [], closed: false };
      continue;
    }
    if (!cur) continue;
    const n = Number(v), neg = n === 0 ? 0 : -n;
    // DXF y points up, the plan's y points down
    if (cur.type === "LINE") { if (c === "10") cur.x1 = n; else if (c === "20") cur.y1 = neg; else if (c === "11") cur.x2 = n; else if (c === "21") cur.y2 = neg; }
    else if (cur.type === "LWPOLYLINE") { if (c === "10") cur.pts.push([n, 0]); else if (c === "20" && cur.pts.length) cur.pts[cur.pts.length - 1][1] = neg; else if (c === "70") cur.closed = (n & 1) === 1; }
    else if (cur.type === "VERTEX") { if (c === "10") cur.x = n; else if (c === "20") cur.y = neg; }
    else if (cur.type === "POLYHEAD" && c === "70") poly.closed = (n & 1) === 1;
  }
  finish();
  const toM = { 1: 0.0254, 2: 0.3048, 4: 0.001, 5: 0.01, 6: 1 }[units] || 0;
  return { segments: segs, unitsToMetres: toM || guessUnits(segs) };
}

/** No unit given: a house is 5–40 m wide, pick the unit that makes the drawing that size. */
export function guessUnits(segs) {
  const xs = segs.flat().map((p) => p[0]), ys = segs.flat().map((p) => p[1]);
  const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) || 1;
  for (const f of [1, 0.01, 0.001]) if (span * f >= 3 && span * f <= 80) return f;
  return 0.001;
}

// ── SVG ──────────────────────────────────────────────────────────────────────────────────────────────

const attr = (tag, name) => { const m = new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`, "i").exec(tag); return m ? m[1] : null; };
const nums = (s) => (String(s || "").match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi) || []).map(Number);

/** SVG text → { segments } in SVG user units (the editor asks for the scale). */
export function parseSVG(text) {
  const src = String(text).replace(/<!--[\s\S]*?-->/g, "");
  const segs = [];
  const chain = (pts, closed) => { for (let i = 0; i + 1 < pts.length; i++) segs.push([pts[i], pts[i + 1]]); if (closed && pts.length > 2) segs.push([pts[pts.length - 1], pts[0]]); };
  for (const m of src.matchAll(/<(line|polyline|polygon|rect|path)\b[^>]*>/gi)) {
    const tag = m[0], kind = m[1].toLowerCase();
    if (kind === "line") segs.push([[+attr(tag, "x1") || 0, +attr(tag, "y1") || 0], [+attr(tag, "x2") || 0, +attr(tag, "y2") || 0]]);
    else if (kind === "polyline" || kind === "polygon") {
      const n = nums(attr(tag, "points"));
      const pts = []; for (let i = 0; i + 1 < n.length; i += 2) pts.push([n[i], n[i + 1]]);
      chain(pts, kind === "polygon");
    } else if (kind === "rect") {
      const x = +attr(tag, "x") || 0, y = +attr(tag, "y") || 0, w = +attr(tag, "width") || 0, h = +attr(tag, "height") || 0;
      if (w > 0 && h > 0) chain([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], true);
    } else segs.push(...pathSegments(attr(tag, "d")));
  }
  return { segments: segs };
}

/** Straight parts of an SVG path (M, L, H, V, Z, absolute and relative); curves are skipped. */
export function pathSegments(d) {
  const out = [];
  const toks = String(d || "").match(/[a-df-z]|-?\d*\.?\d+(?:e[-+]?\d+)?/gi) || [];
  let i = 0, cmd = "", cur = [0, 0], start = [0, 0];
  const num = () => Number(toks[i++]);
  const isNum = () => i < toks.length && !/^[a-df-z]$/i.test(toks[i]);
  while (i < toks.length) {
    if (!isNum()) cmd = toks[i++];
    const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase();
    if (C === "Z") { if (dist(cur, start) > 1e-9) out.push([cur, start]); cur = start; continue; }
    if (!isNum()) continue;
    if (C === "M") { const x = num(), y = num(); cur = rel ? [cur[0] + x, cur[1] + y] : [x, y]; start = cur; cmd = rel ? "l" : "L"; }
    else if (C === "L") { const x = num(), y = num(); const n = rel ? [cur[0] + x, cur[1] + y] : [x, y]; out.push([cur, n]); cur = n; }
    else if (C === "H") { const x = num(); const n = [rel ? cur[0] + x : x, cur[1]]; out.push([cur, n]); cur = n; }
    else if (C === "V") { const y = num(); const n = [cur[0], rel ? cur[1] + y : y]; out.push([cur, n]); cur = n; }
    else {
      // curves and arcs: jump to their end point without a wall
      const take = { C: 6, S: 4, Q: 4, T: 2, A: 7 }[C] || 2;
      const v = []; for (let k = 0; k < take && isNum(); k++) v.push(num());
      if (v.length >= 2) cur = rel ? [cur[0] + v[v.length - 2], cur[1] + v[v.length - 1]] : [v[v.length - 2], v[v.length - 1]];
    }
  }
  return out;
}

// ── segments → wall proposals ────────────────────────────────────────────────────────────────────────

/**
 * segments (drawing units) × scale (metres per unit) → [{ a, b, thickness }] in metres.
 * Pairs parallel lines (angle < 2°, 5–60 cm apart, overlapping ≥ 50 % of the shorter) into one wall;
 * lines shorter than minLength are dropped (hatching, text, symbols).
 */
export function proposeWalls(segments, scale, { minLength = 0.4, minThick = 0.05, maxThick = 0.6, single = 0.12 } = {}) {
  const segs = segments
    .map(([a, b]) => [[a[0] * scale, a[1] * scale], [b[0] * scale, b[1] * scale]])
    .filter(([a, b]) => dist(a, b) >= minLength);
  // dedupe identical lines (drawn twice in many plans)
  const key = ([a, b]) => [a, b].map((p) => p.map((v) => Math.round(v * 100)).join(",")).sort().join("|");
  const uniq = [...new Map(segs.map((s) => [key(s), s])).values()].slice(0, 4000);
  const used = new Set(), walls = [];
  for (let i = 0; i < uniq.length; i++) {
    if (used.has(i)) continue;
    const [a, b] = uniq[i];
    const d = sub(b, a), L = len(d), u = [d[0] / L, d[1] / L], n = [-u[1], u[0]];
    let best = null;
    for (let j = i + 1; j < uniq.length; j++) {
      if (used.has(j)) continue;
      const [c, e] = uniq[j];
      const d2 = sub(e, c), L2 = len(d2);
      if (Math.abs(cross(u, [d2[0] / L2, d2[1] / L2])) > Math.sin(2 * Math.PI / 180)) continue;
      const off = dot(sub(c, a), n);
      if (Math.abs(off) < minThick || Math.abs(off) > maxThick) continue;
      // overlap along u
      const t1 = dot(sub(c, a), u), t2 = dot(sub(e, a), u);
      const lo = Math.max(0, Math.min(t1, t2)), hi = Math.min(L, Math.max(t1, t2));
      if (hi - lo < 0.5 * Math.min(L, L2)) continue;
      if (!best || Math.abs(off) < Math.abs(best.off)) best = { j, off, lo, hi };
    }
    if (best) {
      used.add(i); used.add(best.j);
      const mid = (t) => [a[0] + u[0] * t + n[0] * best.off / 2, a[1] + u[1] * t + n[1] * best.off / 2];
      walls.push({ a: mid(best.lo), b: mid(best.hi), thickness: Math.round(Math.abs(best.off) * 100) / 100 });
    }
  }
  for (let i = 0; i < uniq.length; i++) if (!used.has(i)) walls.push({ a: uniq[i][0], b: uniq[i][1], thickness: single });
  return walls.map((w) => ({ ...w, a: w.a.map((v) => Math.round(v * 1000) / 1000), b: w.b.map((v) => Math.round(v * 1000) / 1000) }));
}

/** Move proposals so their bounding box starts at (x0, y0) (the drawing's origin is arbitrary). */
export function placeAt(walls, x0 = 0, y0 = 0) {
  if (!walls.length) return walls;
  const minX = Math.min(...walls.flatMap((w) => [w.a[0], w.b[0]])), minY = Math.min(...walls.flatMap((w) => [w.a[1], w.b[1]]));
  const mv = (p) => [Math.round((p[0] - minX + x0) * 1000) / 1000, Math.round((p[1] - minY + y0) * 1000) / 1000];
  return walls.map((w) => ({ ...w, a: mv(w.a), b: mv(w.b) }));
}
