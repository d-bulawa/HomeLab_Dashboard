// Editing operations on the house model (pure, unit tested in tests/editor.test.mjs): snapping, walls,
// openings, rooms, endpoint moves, undo/redo history and the drawing-scale helpers for PDF plans.
// Every operation returns a new house (structuredClone), so the history can keep snapshots.

import { dist, sub, add, mul, len, dot, wallFrame, projectOnWall, clampOpening, area } from "../model/geometry.js";
import { OPENING_DEFAULTS, newId } from "../model/house.js";

export const clone = (x) => (typeof structuredClone === "function" ? structuredClone(x) : JSON.parse(JSON.stringify(x)));
const round = (v, step) => Math.round(v / step) * step;
const fix = (v) => Math.round(v * 1000) / 1000;      // millimetres are enough
export const fixPt = (p) => [fix(p[0]), fix(p[1])];

// ── snapping ─────────────────────────────────────────────────────────────────────────────────────────

/** Snap p to the grid (step in metres; 0 = off). */
export const snapGrid = (p, step) => (step > 0 ? [round(p[0], step), round(p[1], step)] : p);

/** From `from`, make the segment to p horizontal or vertical when its angle is within `tolDeg`. */
export function snapOrtho(from, p, tolDeg = 8) {
  const d = sub(p, from);
  const ang = Math.abs(Math.atan2(d[1], d[0]) * 180 / Math.PI) % 90;
  if (Math.min(ang, 90 - ang) > tolDeg) return p;
  return Math.abs(d[0]) >= Math.abs(d[1]) ? [p[0], from[1]] : [from[0], p[1]];
}

/** All wall end points of a floor (for corner snapping). */
export const endpoints = (floor) => floor.walls.flatMap((w) => [w.a, w.b]);

/** Nearest end point within `radius` metres, or null ("pull corners together"). */
export function snapEndpoint(p, points, radius) {
  let best = null, bd = radius;
  for (const q of points) { const d = dist(p, q); if (d <= bd) { bd = d; best = q; } }
  return best ? [...best] : null;
}

/** Nearest point on any wall's centre line within radius (T-junctions), or null. */
export function snapToWall(p, floor, radius) {
  let best = null, bd = radius;
  for (const w of floor.walls) {
    const { length, dir } = wallFrame(w);
    const pr = projectOnWall(w, p);
    if (pr.t < 0 || pr.t > length || Math.abs(pr.d) > bd) continue;
    bd = Math.abs(pr.d);
    best = add(w.a, mul(dir, pr.t));
  }
  return best;
}

/**
 * The editor's snapping pipeline for a new point: end point > wall line > orthogonal (from the previous
 * point) > grid. Returns { p, kind } so the UI can show what it snapped to.
 */
export function snapPoint(raw, { floor, from = null, grid = 0.05, ortho = true, radius = 0.25 }) {
  const e = floor ? snapEndpoint(raw, endpoints(floor), radius) : null;
  if (e) return { p: e, kind: "corner" };
  let p = raw, kind = "free";
  if (from && ortho) { const o = snapOrtho(from, p); if (o !== p) { p = o; kind = "ortho"; } }
  const onWall = floor ? snapToWall(p, floor, radius * 0.6) : null;
  if (onWall && kind !== "ortho") return { p: fixPt(onWall), kind: "wall" };
  if (grid > 0) {
    const g = snapGrid(p, grid);
    // keep the orthogonal axis exact
    p = kind === "ortho" ? (p[0] === from[0] ? [from[0], g[1]] : [g[0], from[1]]) : g;
    if (kind === "free") kind = "grid";
  }
  return { p: fixPt(p), kind };
}

// ── walls ────────────────────────────────────────────────────────────────────────────────────────────

const floorOf = (house, floorId) => house.floors.find((f) => f.id === floorId);

/** Add walls along a chain of points (a polyline); closed adds the last→first wall too. */
export function addWalls(house, floorId, points, { thickness = 0.2, closed = false } = {}) {
  const h = clone(house), f = floorOf(h, floorId);
  const pts = points.map(fixPt);
  const ids = [];
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    if (dist(a, b) < 0.02) continue;
    const id = newId("w");
    f.walls.push({ id, a, b, thickness, height: null });
    ids.push(id);
  }
  return { house: h, ids };
}

export function updateWall(house, floorId, wallId, patch) {
  const h = clone(house), f = floorOf(h, floorId), w = f.walls.find((x) => x.id === wallId);
  if (!w) return house;
  Object.assign(w, patch);
  // keep its openings inside the (maybe shorter) wall
  const L = wallFrame(w).length;
  f.openings = f.openings.flatMap((o) => {
    if (o.wall !== wallId) return [o];
    const c = clampOpening(L, o.offset, o.width);
    return c ? [{ ...o, ...c }] : [];
  });
  return h;
}

export function deleteWall(house, floorId, wallId) {
  const h = clone(house), f = floorOf(h, floorId);
  f.walls = f.walls.filter((w) => w.id !== wallId);
  f.openings = f.openings.filter((o) => o.wall !== wallId);
  return h;
}

/** Move a corner: every wall end at `from` (within eps) goes to `to`, so joined walls stay joined. */
export function moveCorner(house, floorId, from, to, eps = 0.01) {
  let h = clone(house);
  const f = floorOf(h, floorId);
  const moved = [];
  for (const w of f.walls) {
    let hit = false;
    if (dist(w.a, from) <= eps) { w.a = fixPt(to); hit = true; }
    if (dist(w.b, from) <= eps) { w.b = fixPt(to); hit = true; }
    if (hit) moved.push(w.id);
  }
  f.walls = f.walls.filter((w) => dist(w.a, w.b) >= 0.02 || !moved.includes(w.id));
  for (const id of moved) if (f.walls.some((w) => w.id === id)) h = updateWall(h, floorId, id, {});
  return h;
}

// ── openings ─────────────────────────────────────────────────────────────────────────────────────────

/** The wall nearest to p within radius: { wall, t, d } or null. */
export function wallAt(floor, p, radius = 0.4) {
  let best = null;
  for (const w of floor.walls) {
    const { length } = wallFrame(w);
    const pr = projectOnWall(w, p);
    if (pr.t < -0.05 || pr.t > length + 0.05) continue;
    const d = Math.abs(pr.d);
    if (d <= Math.max(radius, w.thickness / 2) && (!best || d < best.d)) best = { wall: w, t: Math.max(0, Math.min(length, pr.t)), d };
  }
  return best;
}

/** Put a door, window or passage on a wall at distance t from its point a (clamped into the wall). */
export function addOpening(house, floorId, wallId, t, kind = "door", over = {}) {
  const h = clone(house), f = floorOf(h, floorId), w = f.walls.find((x) => x.id === wallId);
  if (!w) return { house, id: null };
  const def = { ...OPENING_DEFAULTS[kind], ...over };
  const c = clampOpening(wallFrame(w).length, t, def.width);
  if (!c) return { house, id: null };
  const id = newId("o");
  f.openings.push({ id, wall: wallId, kind, offset: fix(c.offset), width: fix(c.width), sill: def.sill, height: def.height });
  return { house: h, id };
}

export function updateOpening(house, floorId, id, patch) {
  const h = clone(house), f = floorOf(h, floorId), o = f.openings.find((x) => x.id === id);
  if (!o) return house;
  Object.assign(o, patch);
  if (patch.kind && !("sill" in patch)) Object.assign(o, { sill: OPENING_DEFAULTS[o.kind].sill, height: OPENING_DEFAULTS[o.kind].height });
  const w = f.walls.find((x) => x.id === o.wall);
  const c = clampOpening(wallFrame(w).length, o.offset, o.width);
  if (c) Object.assign(o, c);
  return h;
}

export function deleteOpening(house, floorId, id) {
  const h = clone(house), f = floorOf(h, floorId);
  f.openings = f.openings.filter((o) => o.id !== id);
  return h;
}

// ── rooms ────────────────────────────────────────────────────────────────────────────────────────────

export function addRoom(house, floorId, polygon, name = "", tint = 0) {
  const h = clone(house), f = floorOf(h, floorId);
  const poly = polygon.map(fixPt);
  if (poly.length < 3 || area(poly) < 0.1) return { house, id: null };
  const id = newId("r");
  f.rooms.push({ id, name, polygon: poly, tint });
  return { house: h, id };
}
export function updateRoom(house, floorId, id, patch) {
  const h = clone(house), r = floorOf(h, floorId).rooms.find((x) => x.id === id);
  if (r) Object.assign(r, patch);
  return h;
}
export function deleteRoom(house, floorId, id) {
  const h = clone(house), f = floorOf(h, floorId);
  f.rooms = f.rooms.filter((r) => r.id !== id);
  return h;
}

// ── devices (placements of HA entities) ─────────────────────────────────────────────────────────────

/** A device on a floor: entity id, point on the plan, height above the floor (m), icon and label overrides. */
export function addDevice(house, floorId, entity, at, { z = 1.2, icon = "", label = "" } = {}) {
  if (!floorOf(house, floorId) || !/^[a-z_]+\.[\w-]+$/.test(String(entity))) return { house, id: null };
  const h = clone(house);
  const id = newId("d");
  h.devices = [...(h.devices || []), { id, entity, floor: floorId, at: [fix(at[0]), fix(at[1])], z: fix(Math.max(0, z)), icon, label }];
  return { house: h, id };
}

export function updateDevice(house, id, patch) {
  const h = clone(house);
  h.devices = (h.devices || []).map((d) => {
    if (d.id !== id) return d;
    const n = { ...d, ...patch };
    if (patch.at) n.at = [fix(patch.at[0]), fix(patch.at[1])];
    if (patch.z != null) n.z = fix(Math.max(0, Number(patch.z) || 0));
    return n;
  });
  return h;
}

export function deleteDevice(house, id) {
  const h = clone(house);
  h.devices = (h.devices || []).filter((d) => d.id !== id);
  return h;
}

/** The device nearest to p within r on a floor, or null. */
export function deviceAt(house, floorId, p, r) {
  let best = null;
  for (const d of house.devices || []) {
    if (d.floor !== floorId) continue;
    const e = dist(d.at, p);
    if (e <= r && (!best || e < best.e)) best = { d, e };
  }
  return best?.d || null;
}

// ── floors ───────────────────────────────────────────────────────────────────────────────────────────

export function addFloor(house, name) {
  const h = clone(house);
  const top = h.floors[h.floors.length - 1];
  const id = newId("f");
  h.floors.push({ id, name, elevation: top ? fix(top.elevation + top.height) : 0, height: top?.height ?? 2.8, wallHeight: top?.wallHeight ?? 2.5, walls: [], openings: [], rooms: [], roof: null, plan: null });
  return { house: h, id };
}
export function updateFloor(house, floorId, patch) {
  const h = clone(house), f = floorOf(h, floorId);
  Object.assign(f, patch);
  h.floors.sort((a, b) => a.elevation - b.elevation);
  return h;
}
export function deleteFloor(house, floorId) {
  const h = clone(house);
  h.floors = h.floors.filter((f) => f.id !== floorId);
  h.devices = (h.devices || []).filter((d) => d.floor !== floorId);
  return h;
}

/** Move everything on a floor by (dx, dy) metres (align floors on top of each other). */
export function shiftFloor(house, floorId, dx, dy) {
  const h = clone(house), f = floorOf(h, floorId);
  const mv = (p) => fixPt([p[0] + dx, p[1] + dy]);
  for (const w of f.walls) { w.a = mv(w.a); w.b = mv(w.b); }
  for (const r of f.rooms) r.polygon = r.polygon.map(mv);
  if (f.plan) f.plan.origin = mv(f.plan.origin || [0, 0]);
  for (const d of h.devices || []) if (d.floor === floorId) d.at = mv(d.at);
  return h;
}

// ── plan picture: scale ──────────────────────────────────────────────────────────────────────────────

/** Metres per image pixel for a PDF page rendered at renderScale (pixels per PDF point) and drawn 1:ratio. */
export const scaleFromRatio = (renderScale, ratio) => (0.0254 / 72 / renderScale) * ratio;

// ── history ──────────────────────────────────────────────────────────────────────────────────────────

/** Undo/redo over house snapshots. push() after every finished edit; limit keeps memory small. */
export function createHistory(initial, limit = 100) {
  let past = [], cur = initial, future = [];
  return {
    get current() { return cur; },
    push(next) { if (next === cur) return cur; past.push(cur); if (past.length > limit) past.shift(); cur = next; future = []; return cur; },
    undo() { if (!past.length) return cur; future.push(cur); cur = past.pop(); return cur; },
    redo() { if (!future.length) return cur; past.push(cur); cur = future.pop(); return cur; },
    reset(h) { past = []; future = []; cur = h; return cur; },
    get canUndo() { return past.length > 0; },
    get canRedo() { return future.length > 0; },
  };
}

export { len, dot };
