import { test } from "node:test";
import assert from "node:assert/strict";
import { summaries, tempLevel } from "../js/model/rooms.js";
import { normalizeHouse } from "../js/model/house.js";
import { SAMPLE_HOUSE } from "../js/model/sample-house.js";

const dev = (id, entity, floor, at) => ({ id, entity, floor, at, z: 1 });
const S = (entries) => new Map(entries.map(([id, state, attributes = {}]) => [id, { state, attributes }]));

test("temperature bands", () => {
  assert.equal(tempLevel(null), null);
  assert.equal(tempLevel(16), "cold");
  assert.equal(tempLevel(19), "cool");
  assert.equal(tempLevel(21.5), "ok");
  assert.equal(tempLevel(24), "warm");
  assert.equal(tempLevel(28), "hot");
});

test("devices land in rooms by position; facts per room", () => {
  const house = normalizeHouse({ ...SAMPLE_HOUSE, devices: [
    dev("a", "light.l1", "gf", [3, 2]), dev("b", "light.l2", "gf", [4, 3]),
    dev("c", "sensor.t", "gf", [1, 1]), dev("d", "climate.c", "gf", [2, 2]),
    dev("e", "binary_sensor.w", "gf", [1, 4]), dev("f", "binary_sensor.p", "gf", [5, 1]),
    dev("g", "light.k", "gf", [8, 2]), dev("h", "sensor.h", "uf", [9, 2]),
    dev("x", "light.out", "gf", [20, 20]),
  ] });
  const st = S([
    ["light.l1", "on"], ["light.l2", "off"], ["sensor.t", "21", { device_class: "temperature" }],
    ["climate.c", "heat", { current_temperature: 22 }], ["binary_sensor.w", "on", { device_class: "window" }],
    ["binary_sensor.p", "on", { device_class: "occupancy" }], ["light.k", "on"], ["sensor.h", "70", { device_class: "humidity" }],
  ]);
  const s = summaries(house, st);
  const living = s.rooms.find((x) => x.key === "gf:living");
  assert.equal(living.devices.length, 6);
  assert.deepEqual(living.lightsOn, ["light.l1"]);
  assert.equal(living.lights.length, 2);
  assert.equal(living.temp, 21.5);
  assert.equal(living.level, "ok");
  assert.equal(living.windowsOpen, 1);
  assert.equal(living.presence, true);
  assert.equal(s.rooms.find((x) => x.key === "uf:bath").humidity, 70);
  assert.equal(s.windowsOpen, 1);
  assert.equal(s.lightsOn, 2);
  assert.deepEqual(s.unplaced.map((d) => d.id), ["x"]);
  // without HA: devices still in their rooms, no facts
  const none = summaries(house);
  assert.equal(none.rooms.find((x) => x.key === "gf:living").devices.length, 6);
  assert.equal(none.lightsOn, 0);
});

test("sloped ceilings: knee on the line, rising into the room, only beside the segment", async () => {
  const { ceilingAt } = await import("../js/model/house.js");
  const h = normalizeHouse({ floors: [{ id: "f", wallHeight: 2.5, walls: [{ a: [0, 0], b: [6, 0] }],
    rooms: [{ id: "r", polygon: [[0, 0], [6, 0], [6, 4], [0, 4]] }],
    slopes: [{ a: [0, 0], b: [4, 0], knee: 1, pitch: 45 }], roof: { kind: "gable", eave: 1, box: [0, 0, 6, 4] } }] });
  const f = h.floors[0];
  assert.equal(f.slopes.length, 1);
  assert.equal(f.slopes[0].side, -1);                       // the room lies south (y down) of a→b
  assert.ok(Math.abs(ceilingAt(f, 2, 0) - 1) < 1e-9);
  assert.ok(Math.abs(ceilingAt(f, 2, 0.5) - 1.5) < 1e-9);
  assert.equal(ceilingAt(f, 2, 3), 2.5);                    // capped by the wall height
  assert.equal(ceilingAt(f, 2, -0.3), 1);                   // outside the line: knee height
  assert.equal(ceilingAt(f, 5, 0.5), 2.5);                  // beside the segment: no slope (a dormer)
  assert.deepEqual(f.roof.box, [0, 0, 6, 4]);
  assert.equal(f.roof.eave, 1);
  // the same line drawn the other way round rises into the same room
  const g = normalizeHouse({ floors: [{ id: "g", wallHeight: 2.5, rooms: [{ id: "r", polygon: [[0, 0], [6, 0], [6, 4], [0, 4]] }],
    slopes: [{ a: [4, 0], b: [0, 0], knee: 1, pitch: 45 }] }] }).floors[0];
  assert.ok(Math.abs(ceilingAt(g, 2, 0.5) - 1.5) < 1e-9);
});
