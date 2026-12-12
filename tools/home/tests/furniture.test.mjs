import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeHouse, FURNITURE } from "../js/model/house.js";
import { SAMPLE_HOUSE } from "../js/model/sample-house.js";

test("furniture and room colours survive normalizing; bad entries are dropped", () => {
  const h = normalizeHouse({ floors: [{ id: "f", walls: [], rooms: [{ id: "r", polygon: [[0, 0], [3, 0], [3, 3]], wallColor: "#45484D", floorColor: "red" }],
    furniture: [
      { kind: "desk", at: [1, 1], w: 1.6, d: 0.8, h: 0.75, rot: 180, color: "#C49A64" },
      { kind: "spaceship", at: [1, 1] },
      { kind: "chair" },
      { kind: "cabinet", at: [2, 2], h: 1.9, glass: 9 },
    ] }] });
  const f = h.floors[0];
  assert.equal(f.rooms[0].wallColor, "#45484d");
  assert.equal(f.rooms[0].floorColor, undefined, "only #rrggbb colours");
  assert.equal(f.furniture.length, 2);
  assert.deepEqual(f.furniture[0], { id: "fu1", kind: "desk", at: [1, 1], w: 1.6, d: 0.8, h: 0.75, rot: 180, z: 0, color: "#c49a64" });
  assert.equal(f.furniture[1].glass, 1.9, "glass part at most the cabinet's height");
});

test("a shell floor keeps its outdoor pieces (0.15.0); the sample house is furnished with known kinds", () => {
  const h = normalizeHouse({ floors: [{ id: "s", shell: true, walls: [], furniture: [{ kind: "tree", at: [0, 0], w: 3, h: 6.5 }, { kind: "archdoor", at: [1, 0] }, { kind: "rocket", at: [0, 0] }] }] });
  assert.deepEqual(h.floors[0].furniture.map((f) => f.kind), ["tree", "archdoor"]);
  assert.equal(h.floors[0].furniture[0].h, 6.5);
  const s = normalizeHouse(SAMPLE_HOUSE);
  const all = s.floors.flatMap((f) => f.furniture);
  assert.ok(all.length >= 20);
  assert.ok(all.every((x) => FURNITURE.includes(x.kind)));
  assert.equal(s.floors[0].rooms.find((r) => r.id === "office").wallColor, "#3e4146");
});

test("roof parts: hip and flat bodies under the main roof, bad ones dropped", () => {
  const h = normalizeHouse({ floors: [{ id: "a", walls: [], roof: { kind: "gable", parts: [
    { kind: "hip", axis: "y", box: [0, 0, 4, 6], eave: 4.6, rise: 2.3 }, { kind: "flat", box: [0, 0, 2, 2], eave: 2.75, rise: 1 },
    { kind: "dome", box: [0, 0, 1, 1] }, { kind: "hip", box: [0, 0] }] } }] });
  const parts = h.floors[0].roof.parts;
  assert.equal(parts.length, 2);
  assert.deepEqual(parts[0], { kind: "hip", axis: "y", box: [0, 0, 4, 6], eave: 4.6, rise: 2.3, overhang: 0.3 });
  assert.equal(parts[1].rise, 0);
});
