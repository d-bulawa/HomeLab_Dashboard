// House data model (pure, unit tested). One document per house:
// {
//   v: 1, name,
//   floors: [{ id, name, elevation (m above ground, top of the floor), height (floor to floor), shell (only
//              the outer walls as context, e.g. a floor of the house that is not ours: no rooms, no devices;
//              its furniture is what stands outside, e.g. a tree or a carport),
//              wallHeight, walls: [{ id, a: [x, y], b: [x, y], thickness, height? }],
//              openings: [{ id, wall, kind: "door" | "window" | "passage", offset, width, height, sill }],
//              rooms: [{ id, name, polygon: [[x, y], …], tint (0 none, 1–7 chart colour), floor? wood|boards|tile|stone,
//                        wallColor? "#rrggbb" (paint of the room's side of its walls), floorColor? "#rrggbb" }],
//              furniture?: [{ id, kind (FURNITURE), at: [x, y] (centre), w, d, h (m), rot (deg), z (m above the
//                             floor), color? "#rrggbb", accent? "#rrggbb", label? }],
//              roof?: { kind: "gable", axis: "x" | "y", rise, overhang, eave? (m above the floor, default
//                       wallHeight), box? [x0, y0, x1, y1] (eave rectangle, default the walls' bounds),
//                       parts?: [{ kind: gable|hip|flat, axis, box, eave (m above ground), rise, overhang }] },
//              slopes?: [{ a: [x, y], b: [x, y], knee (m), pitch (deg) }] sloped ceilings under a roof: the
//                       ceiling is knee high on the line a–b and rises at pitch into the room next to it
//                       (only beside the segment a–b); see ceilingAt.
//              plan?: { file, name, width, height (px), scale (m/px), origin: [x, y] (plan metres of the
//                       picture's top-left corner), rotation (rad), opacity, ratio?, renderScale? } }],
//   devices: [{ id, entity, floor, at: [x, y], z (m above the floor), icon, label }],
//   storage: [{ id, floor, at, z, name, kind, items: [{ id, name, category, qty, note? }] }]   (model/storage.js)
//   files: { [id]: { id, name, type } }   (plan pictures stored in the backend)
// }
// Plan metres, x right, y down. Openings: offset = centre in metres from the wall's point a.

import { normalizeStorage } from "./storage.js";
import { wallFrame, clampOpening, bounds, labelPoint, area, pointInPolygon } from "./geometry.js";

export const MODEL_VERSION = 1;
const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
const pt = (p) => (Array.isArray(p) && p.length >= 2 ? [num(p[0], 0), num(p[1], 0)] : null);
let seq = 0;
export const newId = (prefix) => `${prefix}${Date.now().toString(36)}${(seq++).toString(36)}`;

export const OPENING_DEFAULTS = {
  door: { width: 0.9, height: 2.05, sill: 0 },
  window: { width: 1.2, height: 1.3, sill: 0.9 },
  passage: { width: 1.0, height: 2.1, sill: 0 },
};

/** Defaults, types and dangling references fixed; never throws on user data. */
/** Floor coverings a room can have (3D texture and colour from --plan-wood|tile|stone). */
export const FLOORINGS = ["wood", "boards", "tile", "stone"];   // boards: long floorboards without end joints

/** Furniture kinds drawn by view/furniture.js (simple shapes from code, like the Andon reference). */
export const FURNITURE = ["box", "desk", "table", "chair", "sofa", "bed", "shelf", "cabinet", "drawers", "wardrobe", "monitor", "rug", "radiator", "plant", "printer", "stairs", "railing", "plaster", "floorlamp", "panel", "toilet", "basin", "tree", "carport", "bin", "paving", "lawn", "archdoor", "fence", "loftbed", "cubeshelf"];
const hex = (v) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : null);
function normalizeFurniture(list) {
  return (Array.isArray(list) ? list : []).map((x, i) => {
    const at = pt(x?.at);
    if (!at || !FURNITURE.includes(x?.kind)) return null;
    const o = { id: String(x?.id || `fu${i + 1}`), kind: x.kind, at,
      w: Math.max(0.02, Math.min(12, num(x?.w, 0.6))), d: Math.max(0.01, Math.min(12, num(x?.d, 0.6))), h: Math.max(0.005, Math.min(12, num(x?.h, 0.75))),
      rot: num(x?.rot, 0), z: Math.max(0, Math.min(4, num(x?.z, 0))) };
    if (hex(x?.color)) o.color = hex(x.color);
    if (hex(x?.accent)) o.accent = hex(x.accent);
    if (Number.isFinite(Number(x?.glass))) o.glass = Math.max(0, Math.min(o.h, Number(x.glass)));   // cabinet: glass part on top (m)
    if ([-1, 1, 2].includes(Number(x?.rail))) o.rail = Number(x.rail);   // stairs: handrail on local −x (-1), +x (1) or both (2)
    if (x?.label) o.label = String(x.label);
    return o;
  }).filter(Boolean);
}

const boxOf = (b) => (Array.isArray(b) && b.length === 4 && b.every((v) => Number.isFinite(Number(v))) ? b.map(Number) : null);
// more roof bodies under the main roof (a hipped roof on a lower wing, a flat roof on an annex); eave in
// metres above the ground, box required
function roofParts(list) {
  return (Array.isArray(list) ? list : []).map((p) => {
    const box = boxOf(p?.box);
    if (!box || !["gable", "hip", "flat"].includes(p?.kind)) return null;
    return { kind: p.kind, axis: p.axis === "y" ? "y" : "x", box, eave: num(p.eave, 3), rise: p.kind === "flat" ? 0 : Math.max(0.1, num(p.rise, 1.5)), overhang: Math.max(0, num(p.overhang, 0.3)) };
  }).filter(Boolean);
}

export function normalizeHouse(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const floors = (Array.isArray(src.floors) ? src.floors : []).map((f, i) => normalizeFloor(f, i));
  const floorIds = new Set(floors.map((f) => f.id));
  const devices = (Array.isArray(src.devices) ? src.devices : [])
    .map((d, i) => ({
      id: String(d?.id || `d${i + 1}`), entity: String(d?.entity || ""), floor: String(d?.floor || ""),
      at: pt(d?.at) || [0, 0], z: num(d?.z, 1.2), icon: d?.icon ? String(d.icon) : "", label: d?.label ? String(d.label) : "",
    }))
    .filter((d) => d.entity && floorIds.has(d.floor));
  const files = {};
  for (const [id, f] of Object.entries(src.files && typeof src.files === "object" ? src.files : {})) {
    if (/^[a-f0-9]{32}$/.test(id) || /^m[\w-]+$/.test(id)) files[id] = { id, name: String(f?.name || "plan"), type: String(f?.type || "") };
  }
  return { schema: 1, v: MODEL_VERSION, name: String(src.name || "Home"), floors: floors.sort((a, b) => a.elevation - b.elevation), devices, storage: normalizeStorage(src.storage, floorIds), files };
}

function normalizeFloor(f, i) {
  const height = Math.max(1, num(f?.height, 2.8));
  const wallHeight = Math.max(0.3, Math.min(height, num(f?.wallHeight, 2.5)));
  const walls = (Array.isArray(f?.walls) ? f.walls : [])
    .map((w, j) => ({ id: String(w?.id || `w${j + 1}`), a: pt(w?.a), b: pt(w?.b), thickness: Math.max(0.05, num(w?.thickness, 0.2)), height: w?.height == null ? null : Math.max(0.1, num(w.height, wallHeight)) }))
    .filter((w) => w.a && w.b && wallFrame(w).length > 0.01);
  const wallById = new Map(walls.map((w) => [w.id, w]));
  const openings = (Array.isArray(f?.openings) ? f.openings : [])
    .map((o, j) => {
      const kind = ["door", "window", "passage"].includes(o?.kind) ? o.kind : "door";
      const def = OPENING_DEFAULTS[kind];
      const wall = wallById.get(String(o?.wall));
      if (!wall) return null;
      const L = wallFrame(wall).length;
      const c = clampOpening(L, num(o?.offset, L / 2), Math.max(0.2, num(o?.width, def.width)));
      if (!c) return null;
      const sill = Math.max(0, num(o?.sill, def.sill));
      return { id: String(o?.id || `o${j + 1}`), wall: wall.id, kind, offset: c.offset, width: c.width, sill, height: Math.max(0.2, num(o?.height, def.height)) };
    })
    .filter(Boolean);
  const rooms = (Array.isArray(f?.rooms) ? f.rooms : [])
    .map((r, j) => ({ id: String(r?.id || `r${j + 1}`), name: String(r?.name || ""), polygon: (Array.isArray(r?.polygon) ? r.polygon : []).map(pt).filter(Boolean), tint: Math.max(0, Math.min(7, Math.round(num(r?.tint, 0)))), ...(FLOORINGS.includes(r?.floor) ? { floor: r.floor } : {}),
      ...(hex(r?.wallColor) ? { wallColor: hex(r.wallColor) } : {}), ...(hex(r?.floorColor) ? { floorColor: hex(r.floorColor) } : {}) }))
    .filter((r) => r.polygon.length >= 3 && area(r.polygon) > 0.05);
  const roof = f?.roof && f.roof.kind === "gable"
    ? { kind: "gable", axis: f.roof.axis === "y" ? "y" : "x", rise: Math.max(0.2, num(f.roof.rise, 2.5)), overhang: Math.max(0, num(f.roof.overhang, 0.3)),
        eave: f.roof.eave == null ? null : Math.max(0, num(f.roof.eave, wallHeight)),
        box: boxOf(f.roof.box), parts: roofParts(f.roof.parts) }
    : null;
  const slopes = f?.shell === true ? [] : normalizeSlopes(f?.slopes, rooms);
  const pl = f?.plan;
  const plan = pl && typeof pl === "object" && pl.file
    ? { file: String(pl.file), name: String(pl.name || ""), width: num(pl.width, 0), height: num(pl.height, 0), scale: Math.max(1e-5, num(pl.scale, 0.01)),
        origin: pt(pl.origin) || [0, 0], rotation: num(pl.rotation, 0), opacity: Math.max(0.05, Math.min(1, num(pl.opacity, 0.6))),
        ratio: pl.ratio == null ? null : num(pl.ratio, null), renderScale: pl.renderScale == null ? null : num(pl.renderScale, null) }
    : null;
  return { id: String(f?.id || `f${i + 1}`), name: String(f?.name || `Floor ${i + 1}`), elevation: num(f?.elevation, i * height), height, wallHeight, shell: f?.shell === true, walls, openings, rooms, roof, slopes, plan, furniture: normalizeFurniture(f?.furniture) };
}

// a slope rises towards the side of its line that lies in a room (side 1: left of a→b in plan, -1: right)
function normalizeSlopes(list, rooms) {
  return (Array.isArray(list) ? list : []).map((s) => {
    const a = pt(s?.a), b = pt(s?.b);
    if (!a || !b) return null;
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 0.05) return null;
    const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], left = [u[1], -u[0]];
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const inRoom = (k) => rooms.some((r) => pointInPolygon([mid[0] + left[0] * k, mid[1] + left[1] * k], r.polygon));
    return { a, b, knee: Math.max(0.2, num(s?.knee, 1)), pitch: Math.max(5, Math.min(80, num(s?.pitch, 45))), side: inRoom(0.3) || !inRoom(-0.3) ? 1 : -1 };
  }).filter(Boolean);
}

/** Ceiling height (m above the floor) at plan point [x, y]: wallHeight, lowered by the floor's slopes. */
export function ceilingAt(floor, x, y) {
  let h = floor.wallHeight;
  for (const s of floor.slopes || []) {
    const L = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]), ux = (s.b[0] - s.a[0]) / L, uy = (s.b[1] - s.a[1]) / L;
    const rx = x - s.a[0], ry = y - s.a[1], t = rx * ux + ry * uy;
    if (t < -0.01 || t > L + 0.01) continue;
    const d = (rx * uy - ry * ux) * s.side;               // distance into the room (left normal = [uy, -ux])
    h = Math.min(h, s.knee + Math.max(0, d) * Math.tan((s.pitch * Math.PI) / 180));
  }
  return h;
}

/** Floors one can pick and place devices on (not the shell floors). */
export const livingFloors = (house) => house.floors.filter((f) => !f.shell);

export const wallHeightOf = (floor, wall) => wall.height ?? floor.wallHeight;
export const openingsOf = (floor, wallId) => floor.openings.filter((o) => o.wall === wallId);

/** Bounds of one floor (walls and rooms) in plan metres. */
export function floorBounds(floor) {
  const pts = [...floor.walls.flatMap((w) => [w.a, w.b]), ...floor.rooms.flatMap((r) => r.polygon)];
  return bounds(pts);
}
export function houseBounds(house, floorIds = null) {
  const pts = [];
  for (const f of house.floors) {
    if (floorIds && !floorIds.includes(f.id)) continue;
    const b = floorBounds(f);
    if (b.w || b.h) pts.push([b.minX, b.minY], [b.maxX, b.maxY]);
  }
  return bounds(pts);
}

export const roomLabelPoint = (room) => labelPoint(room.polygon);

/** Where a room's name sits (Dennis, 0.7.4): outside the floor, all around it, so it never drowns among
 * the device buttons. The ray from the floor's centre through the room's label point is followed to the
 * floor's bounding box and then `margin` metres further out; a room in the very middle goes below.
 * Returns { at: [x, y] outside, room: [x, y] the point inside the room (end of the leader line) }. */
export function roomOutsidePoint(polygon, box, margin = 1) {
  const room = labelPoint(polygon);
  const hx = Math.max(box.w / 2, 0.01), hy = Math.max(box.h / 2, 0.01);
  let ux = (room[0] - box.cx) / hx, uy = (room[1] - box.cy) / hy;
  if (Math.hypot(ux, uy) < 0.05) { ux = 0; uy = 1; }
  const k = 1 / Math.max(Math.abs(ux), Math.abs(uy));            // onto the box edge
  const ex = box.cx + ux * k * hx, ey = box.cy + uy * k * hy;
  const len = Math.hypot(ux * hx, uy * hy) || 1;
  return { at: [ex + (ux * hx / len) * margin, ey + (uy * hy / len) * margin], room };
}

/** The room of a floor that contains plan point p (smallest one when rooms overlap), or null. */
export function roomAt(floor, p, pointIn) {
  let best = null, bestA = Infinity;
  for (const r of floor.rooms) if (pointIn(p, r.polygon)) { const a = area(r.polygon); if (a < bestA) { bestA = a; best = r; } }
  return best;
}

/**
 * Which floors are drawn, and how, for a floor selection.
 * sel = "all" → every floor solid. sel = floor id → that floor solid, floors below as context (ghost),
 * floors above hidden unless showAbove (then ghost). A shell floor below stays solid: it is the base the
 * chosen floor stands on. Returns Map floorId → "solid" | "ghost" | "hidden".
 */
export function floorVisibility(house, sel, { showAbove = false } = {}) {
  const out = new Map();
  if (sel === "all" || !house.floors.some((f) => f.id === sel)) { for (const f of house.floors) out.set(f.id, "solid"); return out; }
  const cur = house.floors.find((f) => f.id === sel);
  for (const f of house.floors) {
    if (f.id === sel) out.set(f.id, "solid");
    else if (f.elevation < cur.elevation) out.set(f.id, f.shell ? "solid" : "ghost");
    else out.set(f.id, showAbove ? "ghost" : "hidden");
  }
  return out;
}

/**
 * The closed outline of a floor from walls that form one loop (a shell floor: only outer walls), as a
 * polygon, or null when the walls are not one simple loop. Used for the floor slab in 3D.
 */
export function wallLoop(floor) {
  const walls = floor?.walls || [];
  if (walls.length < 3) return null;
  const k = (p) => `${Math.round(p[0] * 100)},${Math.round(p[1] * 100)}`;
  const at = new Map();
  for (const w of walls) for (const p of [w.a, w.b]) { const key = k(p); if (!at.has(key)) at.set(key, []); at.get(key).push(w); }
  if ([...at.values()].some((l) => l.length !== 2)) return null;
  const poly = [walls[0].a];
  let cur = walls[0], end = walls[0].b;
  const used = new Set([cur]);
  while (k(end) !== k(poly[0])) {
    poly.push(end);
    const next = at.get(k(end)).find((w) => w !== cur);
    if (!next || used.has(next)) return null;
    used.add(next); cur = next;
    end = k(next.a) === k(end) ? next.b : next.a;
  }
  return used.size === walls.length ? poly : null;
}
