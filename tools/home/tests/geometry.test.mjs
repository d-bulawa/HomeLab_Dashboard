// Pure geometry and the house model: wall cutting, openings, room polygons, calibration, projection.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as G from "../js/model/geometry.js";
import { normalizeHouse, floorVisibility, floorBounds, houseBounds, roomAt, roomOutsidePoint } from "../js/model/house.js";
import { SAMPLE_HOUSE } from "../js/model/sample-house.js";

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);
const nearPt = (a, b, eps = 1e-6) => { near(a[0], b[0], eps); near(a[1], b[1], eps); };

test("wallFrame: length, direction, normal", () => {
  const f = G.wallFrame({ a: [1, 1], b: [4, 5] });
  near(f.length, 5);
  nearPt(f.dir, [0.6, 0.8]);
  nearPt(f.normal, [-0.8, 0.6]);
  nearPt(G.pointAt({ a: [1, 1], b: [4, 5] }, 2.5), [2.5, 3]);
});

test("projectOnWall: distance along and across, inside flag", () => {
  const w = { a: [0, 0], b: [10, 0] };
  const p = G.projectOnWall(w, [3, 2]);
  near(p.t, 3); near(p.d, 2); assert.equal(p.inside, true);
  assert.equal(G.projectOnWall(w, [12, 0]).inside, false);
});

test("clampOpening keeps the opening inside the wall", () => {
  assert.deepEqual(G.clampOpening(5, 0.2, 1, 0.05), { offset: 0.55, width: 1 });
  assert.deepEqual(G.clampOpening(5, 4.9, 1, 0.05), { offset: 4.45, width: 1 });
  const narrow = G.clampOpening(1, 0.5, 2, 0.05);
  near(narrow.width, 0.9); near(narrow.offset, 0.5);
  assert.equal(G.clampOpening(0.2, 0.1, 1), null);
});

test("cutWall: no openings is one box", () => {
  assert.deepEqual(G.cutWall(4, 2.5, []), [{ from: 0, to: 4, bottom: 0, top: 2.5 }]);
});

test("cutWall: a door leaves pieces left, right and a lintel", () => {
  const boxes = G.cutWall(4, 2.5, [{ offset: 2, width: 1, sill: 0, height: 2 }]);
  assert.deepEqual(boxes, [
    { from: 0, to: 1.5, bottom: 0, top: 2.5 },
    { from: 1.5, to: 2.5, bottom: 2, top: 2.5 },
    { from: 2.5, to: 4, bottom: 0, top: 2.5 },
  ]);
});

test("cutWall: a window leaves a parapet and a lintel", () => {
  const boxes = G.cutWall(3, 2.5, [{ offset: 1.5, width: 1, sill: 0.9, height: 1.2 }]);
  const mid = boxes.filter((b) => b.from === 1 && b.to === 2);
  assert.deepEqual(mid.map((b) => [b.bottom, b.top]), [[0, 0.9], [2.1, 2.5]]);
  // total wall volume (per metre of thickness) = full wall minus the hole
  const vol = boxes.reduce((s, b) => s + (b.to - b.from) * (b.top - b.bottom), 0);
  near(vol, 3 * 2.5 - 1 * 1.2);
});

test("cutWall: overlapping openings merge; an opening taller than the wall removes it fully", () => {
  const boxes = G.cutWall(5, 2.5, [{ offset: 2, width: 2, sill: 0, height: 2 }, { offset: 3, width: 2, sill: 0, height: 2 }]);
  const vol = boxes.reduce((s, b) => s + (b.to - b.from) * (b.top - b.bottom), 0);
  near(vol, 5 * 2.5 - 3 * 2);
  const gone = G.cutWall(2, 2.5, [{ offset: 1, width: 1, sill: 0, height: 3 }]);
  assert.ok(gone.every((b) => b.to <= 0.5 || b.from >= 1.5));
});

test("polygons: area, centroid, point inside, bounds", () => {
  const sq = [[0, 0], [4, 0], [4, 2], [0, 2]];
  near(G.area(sq), 8);
  nearPt(G.centroid(sq), [2, 1]);
  assert.equal(G.pointInPolygon([1, 1], sq), true);
  assert.equal(G.pointInPolygon([5, 1], sq), false);
  assert.deepEqual(G.bounds(sq), { minX: 0, minY: 0, maxX: 4, maxY: 2, w: 4, h: 2, cx: 2, cy: 1 });
});

test("labelPoint stays inside an L-shaped room", () => {
  const L = [[0, 0], [6, 0], [6, 1], [1, 1], [1, 6], [0, 6]];
  assert.equal(G.pointInPolygon(G.centroid(L), L), false);   // the centroid lies outside
  assert.equal(G.pointInPolygon(G.labelPoint(L), L), true);
});

test("calibrate and image ↔ plan conversion", () => {
  const s = G.calibrate([100, 100], [300, 100], 5);
  near(s, 0.025);
  assert.equal(G.calibrate([1, 1], [1, 1], 5), null);
  assert.equal(G.calibrate([0, 0], [10, 0], 0), null);
  const t = { scale: s, origin: [100, 100] };
  nearPt(G.imageToPlan([300, 140], t), [5, 1]);
  nearPt(G.planToImage([5, 1], t), [300, 140]);
  const r = { scale: 0.01, origin: [0, 0], rotation: Math.PI / 2 };
  nearPt(G.planToImage(G.imageToPlan([30, 40], r), r), [30, 40]);
});

test("project: identity view-projection maps NDC to pixels", () => {
  const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const c = G.project([0, 0, 0], I, 800, 600);
  near(c.x, 400); near(c.y, 300); assert.equal(c.visible, true);
  const tl = G.project([-1, 1, 0], I, 800, 600);
  near(tl.x, 0); near(tl.y, 0);
  assert.equal(G.project([2, 0, 0], I, 800, 600).visible, false);
});

test("project: perspective divide and points behind the camera", () => {
  // simple perspective: w = -z (camera looks down -z), x' = x, y' = y
  const P = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, -1, 0, 0, 0, 0];
  const p = G.project([1, 0, -2], P, 200, 200);
  near(p.x, 150);
  assert.equal(G.project([0, 0, 1], P, 200, 200).visible, false);
});

test("fitView centres the bounds", () => {
  const v = G.fitView({ minX: 0, minY: 0, maxX: 10, maxY: 5, w: 10, h: 5, cx: 5, cy: 2.5 }, 220, 220, 10);
  near(v.scale, 20); near(v.ox + 5 * v.scale, 110); near(v.oy + 2.5 * v.scale, 110);
});

test("normalizeHouse: defaults, dangling references and clamped openings", () => {
  const h = normalizeHouse({
    floors: [{ id: "a", walls: [{ id: "w", a: [0, 0], b: [3, 0] }, { id: "z", a: [1, 1], b: [1, 1] }],
      openings: [{ wall: "w", kind: "window", offset: 2.9, width: 1 }, { wall: "nope", offset: 1 }],
      rooms: [{ name: "X", polygon: [[0, 0], [1, 0]] }, { name: "Y", polygon: [[0, 0], [3, 0], [3, 2], [0, 2]] }] }],
    devices: [{ entity: "light.x", floor: "a", at: [1, 1] }, { entity: "light.y", floor: "gone" }, { floor: "a" }],
  });
  const f = h.floors[0];
  assert.equal(f.walls.length, 1);                 // zero-length wall dropped
  assert.equal(f.openings.length, 1);              // opening on a missing wall dropped
  near(f.openings[0].offset, 2.45);                // clamped inside the 3 m wall
  assert.equal(f.openings[0].sill, 0.9);           // window default
  assert.deepEqual(f.rooms.map((r) => r.name), ["Y"]);
  assert.deepEqual(h.devices.map((d) => d.entity), ["light.x"]);
  assert.equal(h.devices[0].z, 1.2);
  assert.deepEqual(normalizeHouse(null), { schema: 1, v: 1, name: "Home", floors: [], devices: [], storage: [], files: {} });
});

test("sample house: valid, rooms inside the footprint, every opening kept", () => {
  const h = normalizeHouse(SAMPLE_HOUSE);
  assert.equal(h.floors.length, 3);
  for (const [i, f] of h.floors.entries()) {
    assert.equal(f.openings.length, SAMPLE_HOUSE.floors[i].openings.length, f.id);
    const b = floorBounds(f);
    for (const r of f.rooms) for (const [x, y] of r.polygon) assert.ok(x >= b.minX && x <= b.maxX && y >= b.minY && y <= b.maxY);
  }
  const gf = h.floors[0];
  assert.equal(roomAt(gf, [8, 2], G.pointInPolygon).name, "Kitchen");
  assert.equal(roomAt(gf, [5, 8], G.pointInPolygon).name, "Hall");
  assert.equal(roomAt(gf, [20, 20], G.pointInPolygon), null);
  near(houseBounds(h).w, 11);
});

test("floorVisibility: all, one floor, upper floors as ghost", () => {
  const h = normalizeHouse(SAMPLE_HOUSE);
  assert.deepEqual([...floorVisibility(h, "all").values()], ["solid", "solid", "solid"]);
  assert.deepEqual(Object.fromEntries(floorVisibility(h, "uf")), { gf: "ghost", uf: "solid", at: "hidden" });
  assert.deepEqual(Object.fromEntries(floorVisibility(h, "uf", { showAbove: true })), { gf: "ghost", uf: "solid", at: "ghost" });
  assert.deepEqual([...floorVisibility(h, "nope").values()], ["solid", "solid", "solid"]);
  // a shell floor (not lived in) below the chosen floor stays solid as its base
  const s = normalizeHouse({ ...SAMPLE_HOUSE, floors: SAMPLE_HOUSE.floors.map((f) => (f.id === "gf" ? { ...f, shell: true } : f)) });
  assert.equal(s.floors[0].shell, true);
  assert.deepEqual(Object.fromEntries(floorVisibility(s, "at")), { gf: "solid", uf: "ghost", at: "solid" });
});

test("wallLoop: outline of a shell floor, null for inner walls", async () => {
  const { wallLoop } = await import("../js/model/house.js");
  const sq = [{ a: [0, 0], b: [4, 0] }, { a: [4, 3], b: [4, 0] }, { a: [4, 3], b: [0, 3] }, { a: [0, 3], b: [0, 0] }];
  assert.deepEqual(wallLoop({ walls: sq }), [[0, 0], [4, 0], [4, 3], [0, 3]]);
  assert.equal(wallLoop({ walls: [...sq, { a: [2, 0], b: [2, 3] }] }), null);
  assert.equal(wallLoop({ walls: sq.slice(0, 3) }), null);
});

test("roomOutsidePoint: names go outside the floor along the ray from its centre", () => {
  const box = { cx: 5, cy: 4, w: 10, h: 8, minX: 0, maxX: 10, minY: 0, maxY: 8 };
  const r = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const west = roomOutsidePoint(r(0, 2, 2, 6), box, 1);                 // room on the west side
  assert.deepEqual(west.room, [1, 4]);
  assert.ok(Math.abs(west.at[0] - -1) < 1e-9 && Math.abs(west.at[1] - 4) < 1e-9, JSON.stringify(west.at));
  const south = roomOutsidePoint(r(3, 6, 7, 8), box, 1);                // room on the south side
  assert.ok(Math.abs(south.at[1] - 9) < 1e-9 && Math.abs(south.at[0] - 5) < 1e-9, JSON.stringify(south.at));
  const mid = roomOutsidePoint(r(4, 3, 6, 5), box, 1);                  // in the middle: below the floor
  assert.ok(mid.at[1] > 8 && Math.abs(mid.at[0] - 5) < 1e-9, JSON.stringify(mid.at));
  const ne = roomOutsidePoint(r(8, 0, 10, 2), box, 1).at;               // corner room: outside both edges' line
  assert.ok(ne[0] > 10 || ne[1] < 0, JSON.stringify(ne));
});
