// Editor logic: snapping, walls, corners, openings, rooms, floors, history, PDF scale (the plan editor UI is gone since 0.7.0; the ops stay for house files and tests).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../js/editor/ops.js";
import { normalizeHouse } from "../js/model/house.js";

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);
const empty = () => normalizeHouse({ floors: [{ id: "f", name: "F", elevation: 0, height: 2.8, wallHeight: 2.5 }] });

test("snapGrid and snapOrtho", () => {
  assert.deepEqual(E.snapGrid([1.23, 4.56], 0.1).map((v) => +v.toFixed(2)), [1.2, 4.6]);
  assert.deepEqual(E.snapGrid([1.23, 4.56], 0), [1.23, 4.56]);
  assert.deepEqual(E.snapOrtho([0, 0], [5, 0.3]), [5, 0]);          // ~3.4° → horizontal
  assert.deepEqual(E.snapOrtho([0, 0], [0.2, -4]), [0, -4]);        // vertical
  assert.deepEqual(E.snapOrtho([0, 0], [3, 3]), [3, 3]);            // 45° stays
});

test("snapPoint prefers corners, then walls, then ortho + grid", () => {
  let h = empty();
  h = E.addWalls(h, "f", [[0, 0], [5, 0], [5, 4]]).house;
  const f = h.floors[0];
  assert.deepEqual(E.snapPoint([5.1, 0.12], { floor: f }), { p: [5, 0], kind: "corner" });
  assert.equal(E.snapPoint([2.5, 0.08], { floor: f }).kind, "wall");
  const o = E.snapPoint([2.02, 3.17], { floor: f, from: [0, 3], grid: 0.05 });
  assert.equal(o.kind, "ortho"); assert.deepEqual(o.p, [2, 3]);
  assert.deepEqual(E.snapPoint([2.02, 1.97], { floor: f, grid: 0.1 }), { p: [2, 2], kind: "grid" });
});

test("addWalls makes a chain or a closed ring; tiny pieces are skipped", () => {
  const { house, ids } = E.addWalls(empty(), "f", [[0, 0], [4, 0], [4, 3], [0, 3]], { closed: true, thickness: 0.3 });
  assert.equal(ids.length, 4);
  assert.equal(house.floors[0].walls[3].thickness, 0.3);
  assert.deepEqual(house.floors[0].walls[3].b, [0, 0]);
  assert.equal(E.addWalls(empty(), "f", [[0, 0], [0.01, 0]]).ids.length, 0);
});

test("moveCorner keeps joined walls joined and clamps openings", () => {
  let h = E.addWalls(empty(), "f", [[0, 0], [4, 0], [4, 3]]).house;
  const [w1] = h.floors[0].walls;
  h = E.addOpening(h, "f", w1.id, 3.5, "window", { width: 1 }).house;
  h = E.moveCorner(h, "f", [4, 0], [2, 0]);
  const [a, b] = h.floors[0].walls;
  assert.deepEqual(a.b, [2, 0]); assert.deepEqual(b.a, [2, 0]);
  const o = h.floors[0].openings[0];
  assert.ok(o.offset + o.width / 2 <= 2 + 1e-9, "opening stays inside the shortened wall");
});

test("wallAt and addOpening: defaults per kind, clamped", () => {
  let h = E.addWalls(empty(), "f", [[0, 0], [5, 0]], { thickness: 0.3 }).house;
  const f = h.floors[0];
  const hit = E.wallAt(f, [1.2, 0.1]);
  near(hit.t, 1.2);
  assert.equal(E.wallAt(f, [1.2, 2]), null);
  const r = E.addOpening(h, "f", hit.wall.id, 0.1, "door");
  const o = r.house.floors[0].openings[0];
  assert.equal(o.kind, "door"); assert.equal(o.sill, 0); near(o.offset, 0.5);
  h = E.updateOpening(r.house, "f", o.id, { kind: "window" });
  assert.equal(h.floors[0].openings[0].sill, 0.9);
  h = E.deleteWall(h, "f", hit.wall.id);
  assert.equal(h.floors[0].openings.length, 0);
});

test("rooms: add, rename, reject degenerate", () => {
  const { house, id } = E.addRoom(empty(), "f", [[0, 0], [3, 0], [3, 2], [0, 2]], "Kitchen", 5);
  assert.ok(id);
  const h = E.updateRoom(house, "f", id, { name: "Küche" });
  assert.equal(h.floors[0].rooms[0].name, "Küche");
  assert.equal(E.addRoom(empty(), "f", [[0, 0], [1, 0], [2, 0]]).id, null);
  assert.equal(E.deleteRoom(h, "f", id).floors[0].rooms.length, 0);
});

test("floors: add on top, shift aligns everything, delete drops its devices", () => {
  let { house: h, id } = E.addFloor(empty(), "Upper");
  const up = h.floors.find((f) => f.id === id);
  assert.equal(up.elevation, 2.8);
  h = E.addWalls(h, id, [[0, 0], [2, 0]]).house;
  h.devices = [{ id: "d", entity: "light.a", floor: id, at: [1, 1], z: 1 }];
  h = E.shiftFloor(h, id, 0.5, -0.25);
  assert.deepEqual(h.floors.find((f) => f.id === id).walls[0].a, [0.5, -0.25]);
  assert.deepEqual(h.devices[0].at, [1.5, 0.75]);
  h = E.deleteFloor(h, id);
  assert.equal(h.floors.length, 1); assert.equal(h.devices.length, 0);
});

test("history: undo, redo, branch drops the future", () => {
  const H = E.createHistory("a");
  H.push("b"); H.push("c");
  assert.equal(H.undo(), "b"); assert.equal(H.undo(), "a"); assert.equal(H.undo(), "a");
  assert.equal(H.redo(), "b");
  H.push("x");
  assert.equal(H.canRedo, false); assert.equal(H.current, "x");
});

test("scaleFromRatio: a PDF page at 1:50 rendered at 2 px per point", () => {
  // 1 pt = 0.3528 mm on paper; at 1:50 that is 17.64 mm in reality; 2 px per pt → 8.82 mm per px
  near(E.scaleFromRatio(2, 50), 0.00881944, 1e-7);
});

test("devices: add, update, move, delete, deviceAt", async () => {
  const E = await import("../js/editor/ops.js");
  const { normalizeHouse } = await import("../js/model/house.js");
  const { SAMPLE_HOUSE } = await import("../js/model/sample-house.js");
  const base = normalizeHouse(SAMPLE_HOUSE);
  assert.equal(E.addDevice(base, "nope", "light.a", [1, 1]).id, null);
  assert.equal(E.addDevice(base, "gf", "not an id", [1, 1]).id, null);
  const r = E.addDevice(base, "gf", "light.a", [1.23456, 2], { z: 2.4, icon: "light" });
  assert.ok(r.id);
  assert.equal(base.devices.length, 0);
  assert.deepEqual(r.house.devices[0].at, [1.235, 2]);
  const u = E.updateDevice(r.house, r.id, { at: [3, 3], z: -1, label: "Lamp" });
  assert.deepEqual(u.devices[0].at, [3, 3]);
  assert.equal(u.devices[0].z, 0);
  assert.equal(u.devices[0].label, "Lamp");
  assert.equal(E.deviceAt(u, "gf", [3.1, 3], 0.2).id, r.id);
  assert.equal(E.deviceAt(u, "uf", [3.1, 3], 0.2), null);
  assert.equal(E.deleteDevice(u, r.id).devices.length, 0);
  assert.equal(normalizeHouse(E.deleteFloor(u, "gf")).devices.length, 0);
});
