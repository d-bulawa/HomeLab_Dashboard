import { test } from "node:test";
import assert from "node:assert/strict";
globalThis.location = { origin: "http://localhost:3000", protocol: "http:" };
const { kindOf, displayState, tapAction, isCritical, roomForArea, groupByArea, defaultIcon, ICONS } = await import("../js/ha/entities.js");
const { createHaClient, normalizeRegistry } = await import("../js/ha/client.js");
const { createMockHa, mockDevices } = await import("../js/ha/mock.js");
const { SAMPLE_HOUSE } = await import("../js/model/sample-house.js");
const { normalizeHouse } = await import("../js/model/house.js");

test("kindOf and icons", () => {
  assert.equal(kindOf("light.x"), "light");
  assert.equal(kindOf("switch.x", { device_class: "outlet" }), "plug");
  assert.equal(kindOf("binary_sensor.x", { device_class: "window" }), "window");
  assert.equal(kindOf("binary_sensor.x", { device_class: "occupancy" }), "presence");
  assert.equal(kindOf("cover.x", { device_class: "garage" }), "garage");
  assert.equal(kindOf("sensor.x", { device_class: "temperature" }), "temperature");
  assert.equal(kindOf("vacuum.x"), "generic");
  for (const k of ["light", "energy", "leak", "tracker", "button", "whatever"]) assert.ok(ICONS.includes(defaultIcon(k)));
});

test("critical entities never act on a tap", () => {
  assert.ok(isCritical("lock.front"));
  assert.ok(isCritical("alarm_control_panel.home"));
  assert.ok(isCritical("cover.g", { device_class: "garage" }));
  assert.ok(!isCritical("cover.blind"));
  assert.equal(tapAction("lock.front", { attributes: {} }), null);
  assert.deepEqual(tapAction("light.a", { attributes: {} }), { domain: "light", service: "toggle" });
  assert.deepEqual(tapAction("switch.a", { attributes: { device_class: "outlet" } }), { domain: "switch", service: "toggle" });
  assert.deepEqual(tapAction("scene.a", {}), { domain: "scene", service: "turn_on" });
  assert.equal(tapAction("sensor.t", { attributes: { device_class: "temperature" } }), null);
});

test("displayState", () => {
  assert.equal(displayState("light.a", null).problem, "missing");
  assert.equal(displayState("light.a", { state: "unavailable" }).problem, "unavailable");
  assert.equal(displayState("sensor.t", { state: "unknown", attributes: { device_class: "temperature" } }).problem, "unknown");
  assert.equal(displayState("sensor.t", { state: "21.44", attributes: { device_class: "temperature", unit_of_measurement: "°C" } }).text, "21.4 °C");
  assert.deepEqual(displayState("light.a", { state: "on", attributes: { brightness: 128 } }), { on: true, text: "50 %", problem: null, alert: false });
  assert.equal(displayState("light.a", { state: "off", attributes: {} }).on, false);
  assert.equal(displayState("cover.b", { state: "open", attributes: { current_position: 40 } }).text, "40 %");
  assert.equal(displayState("binary_sensor.s", { state: "on", attributes: { device_class: "smoke" } }).alert, true);
  assert.equal(displayState("binary_sensor.w", { state: "on", attributes: { device_class: "window" } }).alert, false);
  assert.equal(displayState("alarm_control_panel.h", { state: "triggered", attributes: {} }).alert, true);
  assert.equal(displayState("climate.c", { state: "heat", attributes: { current_temperature: 21 } }).text, "21.0 °");
});

test("rooms for areas and grouping", () => {
  const house = normalizeHouse(SAMPLE_HOUSE);
  assert.equal(roomForArea(house, "Living Room").room.id, "living");
  assert.equal(roomForArea(house, "kids_room").room.id, "kids");
  assert.equal(roomForArea(house, "Garden"), null);
  const ents = [{ id: "light.b", name: "B", area: "k" }, { id: "light.a", name: "A", area: "k" }, { id: "sensor.x", name: "Xylo", area: null }];
  const g = groupByArea(ents, [{ id: "k", name: "Kitchen" }, { id: "e", name: "Empty" }]);
  assert.deepEqual(g.map((x) => x.area?.name ?? null), ["Kitchen", null]);
  assert.deepEqual(g[0].items.map((x) => x.name), ["A", "B"]);
  assert.equal(groupByArea(ents, [{ id: "k", name: "Kitchen" }], "xyl")[0].items[0].id, "sensor.x");
});

test("normalizeRegistry takes the device's area", () => {
  const r = normalizeRegistry([{ area_id: "a", name: "A" }], { entities: [{ ei: "light.x", di: "d1" }, { ei: "light.y", ai: "a", en: "Why", hb: true }] }, [{ id: "d1", area_id: "a" }]);
  assert.equal(r.entityArea.get("light.x"), "a");
  assert.equal(r.names.get("light.y"), "Why");
  assert.ok(r.hidden.has("light.y"));
});

const until = (fn, ms = 2000) => new Promise((res, rej) => {
  const t0 = Date.now();
  const tick = () => { if (fn()) return res(); if (Date.now() - t0 > ms) return rej(new Error("timeout")); setTimeout(tick, 5); };
  tick();
});

test("client against the mock: states, call, rejection, registry", async () => {
  const ha = createMockHa({ delay: 1 });
  let changed = [];
  const c = createHaClient({ url: "http://ha.local:8123", token: "t", transport: ha.transport, onStates: (ids) => changed.push(...ids) });
  c.connect();
  await until(() => c.status === "ready");
  assert.equal(c.states.get("light.living_ceiling").state, "on");
  assert.equal(c.user.is_admin, false);
  changed = [];
  await c.call("light", "toggle", {}, "light.kitchen_ceiling");
  await until(() => c.states.get("light.kitchen_ceiling").state === "on");
  assert.ok(changed.includes("light.kitchen_ceiling"));
  await assert.rejects(c.call("switch", "toggle", {}, "switch.broken_plug"), (e) => e.code === "home_assistant_error");
  assert.equal(c.states.get("switch.broken_plug").state, "off");
  const reg = await c.registry();
  assert.equal(reg.entityArea.get("light.kitchen_ceiling"), "kitchen");
  ha.setState("cover.kids_blind", "open", { current_position: 30 });
  await until(() => c.states.get("cover.kids_blind").attributes.current_position === 30);
  c.close();
});

test("client: auth error, offline with retry, unconfigured, insecure", async () => {
  const st = [];
  const a = createHaClient({ url: "http://ha", token: "bad", transport: createMockHa({ mode: "auth", delay: 1 }).transport, onStatus: (s) => st.push(s) });
  a.connect();
  await until(() => a.status === "auth");
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(a.status, "auth");
  const b = createHaClient({ url: "http://ha", token: "t", transport: createMockHa({ mode: "offline", delay: 1 }).transport, retryMs: [5] });
  b.connect();
  await until(() => b.status === "offline");
  b.close();
  const c = createHaClient({ url: "", token: "t" }); c.connect(); assert.equal(c.status, "unconfigured");
  globalThis.location = { origin: "https://x", protocol: "https:" };
  const d = createHaClient({ url: "http://ha", token: "t" }); d.connect(); assert.equal(d.status, "insecure");
  globalThis.location = { origin: "http://localhost:3000", protocol: "http:" };
});

test("client reconnects after a drop and resubscribes", async () => {
  const ha = createMockHa({ delay: 1 });
  const c = createHaClient({ url: "http://ha", token: "t", transport: ha.transport, retryMs: [5] });
  c.connect();
  await until(() => c.status === "ready");
  ha.dropAll();
  assert.equal(c.status, "offline");
  await until(() => c.status === "ready");
  ha.setState("light.bathroom", "on");
  await until(() => c.states.get("light.bathroom").state === "on");
  c.close();
});

test("mock placements are valid on the sample house", () => {
  const house = normalizeHouse({ ...SAMPLE_HOUSE, devices: mockDevices() });
  assert.equal(house.devices.length, mockDevices().length);
});

test("controlsFor and serviceFor", async () => {
  const { controlsFor, serviceFor, hsToHex, hexToRgb, rgbToHs } = await import("../js/ha/entities.js");
  const types = (id, e) => controlsFor(id, e).map((c) => c.type);
  assert.deepEqual(types("light.a", { state: "on", attributes: { supported_color_modes: ["onoff"] } }), ["toggle"]);
  assert.deepEqual(types("light.a", { state: "on", attributes: { supported_color_modes: ["color_temp", "hs"], brightness: 128 } }), ["toggle", "brightness", "colorTemp", "color"]);
  assert.equal(controlsFor("light.a", { state: "off", attributes: { supported_color_modes: ["brightness"], brightness: 200 } })[1].value, 0);
  assert.deepEqual(types("cover.b", { state: "open", attributes: { supported_features: 15, current_position: 40 } }), ["position", "coverButtons"]);
  assert.deepEqual(types("cover.b", { state: "open", attributes: { supported_features: 3 } }), ["coverButtons"]);
  assert.deepEqual(types("climate.c", { state: "heat", attributes: { temperature: 21, hvac_modes: ["off", "heat"] } }), ["target", "hvac"]);
  assert.deepEqual(types("scene.s", { state: "x", attributes: {} }), ["activate"]);
  assert.deepEqual(types("media_player.m", { state: "playing", attributes: { volume_level: 0.4 } }), ["media", "volume"]);
  assert.deepEqual(types("sensor.t", { state: "1", attributes: {} }), []);
  assert.deepEqual(types("light.a", { state: "unavailable", attributes: {} }), []);
  // critical: only hold, or a note when a code is needed
  assert.equal(controlsFor("lock.f", { state: "locked", attributes: {} })[0].actions[0].service, "unlock");
  assert.equal(controlsFor("lock.f", { state: "unlocked", attributes: {} })[0].actions[0].service, "lock");
  assert.deepEqual(types("lock.f", { state: "locked", attributes: { code_format: "^\\d{4}$" } }), ["codeNeeded"]);
  assert.deepEqual(controlsFor("alarm_control_panel.h", { state: "disarmed", attributes: {} })[0].actions.map((a) => a.service), ["alarm_arm_home", "alarm_arm_away"]);
  assert.deepEqual(types("alarm_control_panel.h", { state: "disarmed", attributes: { code_arm_required: true } }), ["codeNeeded"]);
  assert.equal(controlsFor("cover.g", { state: "closed", attributes: { device_class: "garage" } })[0].type, "hold");
  // service calls
  assert.deepEqual(serviceFor("light.a", { type: "brightness" }, 40), { domain: "light", service: "turn_on", data: { brightness_pct: 40 } });
  assert.deepEqual(serviceFor("light.a", { type: "brightness" }, 0), { domain: "light", service: "turn_off", data: {} });
  assert.deepEqual(serviceFor("switch.a", { type: "toggle" }, true), { domain: "switch", service: "turn_on", data: {} });
  assert.deepEqual(serviceFor("light.a", { type: "color" }, "#ff8000").data, { rgb_color: [255, 128, 0] });
  assert.equal(serviceFor("climate.c", { type: "target", min: 7, max: 30, step: 0.5 }, 31).data.temperature, 30);
  assert.equal(serviceFor("climate.c", { type: "target", min: 7, max: 30, step: 0.5 }, 21.3).data.temperature, 21.5);
  assert.deepEqual(serviceFor("media_player.m", { type: "volume" }, 35).data, { volume_level: 0.35 });
  assert.deepEqual(serviceFor("lock.f", { type: "hold" }, "unlock"), { domain: "lock", service: "unlock", data: {} });
  assert.equal(hsToHex([0, 100]), "#ff0000");
  assert.deepEqual(hexToRgb("#00ff80"), [0, 255, 128]);
  assert.deepEqual(rgbToHs([255, 0, 0]), [0, 100]);
});
