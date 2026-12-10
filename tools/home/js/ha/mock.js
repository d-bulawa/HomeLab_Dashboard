// A fake Home Assistant for ?mock=1, the demo and the tests. It is a transport for ha/client.js: an object
// that behaves like a WebSocket and answers the same messages a real HA answers (see client.js), so the
// mock exercises the real client code. Sample entities fit the sample house; mockDevices() places them.
//
// Failure modes (query ?ha=…): offline (never connects), auth (rejects the token), slow (answers late).
// One entity is unavailable (sensor.attic_temperature), one placement points to an entity HA does not
// know (light.removed_lamp), and switch.broken_plug rejects every service call.

import { rgbToHs } from "./entities.js";

const now = () => new Date().toISOString();

/** Sample entities: [entity_id, state, attributes, area_id] */
const SAMPLE = [
  ["light.living_ceiling", "on", { friendly_name: "Living Room Ceiling", brightness: 180, supported_color_modes: ["brightness"] }, "living_room"],
  ["light.living_floor_lamp", "off", { friendly_name: "Floor Lamp", supported_color_modes: ["hs"], hs_color: [30, 70], brightness: 0 }, "living_room"],
  ["media_player.living_tv", "playing", { friendly_name: "TV", volume_level: 0.3, media_title: "Evening News", device_class: "tv" }, "living_room"],
  ["sensor.living_temperature", "21.4", { friendly_name: "Living Room Temperature", device_class: "temperature", unit_of_measurement: "°C" }, "living_room"],
  ["climate.living_thermostat", "heat", { friendly_name: "Living Room Thermostat", current_temperature: 21.4, temperature: 21.5, min_temp: 7, max_temp: 30, hvac_modes: ["off", "heat"] }, "living_room"],
  ["cover.living_blind", "open", { friendly_name: "Living Room Blind", current_position: 70, supported_features: 15 }, "living_room"],
  ["binary_sensor.living_window", "off", { friendly_name: "Living Room Window", device_class: "window" }, "living_room"],
  ["light.kitchen_ceiling", "off", { friendly_name: "Kitchen Ceiling", supported_color_modes: ["onoff"] }, "kitchen"],
  ["switch.coffee_machine", "off", { friendly_name: "Coffee Machine", device_class: "outlet" }, "kitchen"],
  ["sensor.kitchen_temperature", "22.8", { friendly_name: "Kitchen Temperature", device_class: "temperature", unit_of_measurement: "°C" }, "kitchen"],
  ["binary_sensor.kitchen_window", "on", { friendly_name: "Kitchen Window", device_class: "window" }, "kitchen"],
  ["light.office_desk", "on", { friendly_name: "Desk Lamp", brightness: 255, supported_color_modes: ["brightness"] }, "office"],
  ["switch.office_pc", "on", { friendly_name: "PC", device_class: "outlet" }, "office"],
  ["sensor.office_pc_power", "86", { friendly_name: "PC Power", device_class: "power", unit_of_measurement: "W" }, "office"],
  ["switch.printer_3d", "off", { friendly_name: "3D Printer", device_class: "outlet" }, "office"],
  ["light.hall_gf", "off", { friendly_name: "Hall Light", supported_color_modes: ["onoff"] }, "hall"],
  ["binary_sensor.front_door", "off", { friendly_name: "Front Door", device_class: "door" }, "hall"],
  ["lock.front_door", "locked", { friendly_name: "Front Door Lock" }, "hall"],
  ["alarm_control_panel.home", "disarmed", { friendly_name: "Alarm", code_arm_required: false }, "hall"],
  ["binary_sensor.hall_presence", "on", { friendly_name: "Hall Presence", device_class: "occupancy" }, "hall"],
  ["sensor.utility_humidity", "61", { friendly_name: "Utility Room Humidity", device_class: "humidity", unit_of_measurement: "%" }, "utility_room"],
  ["switch.broken_plug", "off", { friendly_name: "Washer Plug", device_class: "outlet" }, "utility_room"],
  ["light.bedroom", "off", { friendly_name: "Bedroom Light", supported_color_modes: ["color_temp"], min_color_temp_kelvin: 2200, max_color_temp_kelvin: 6500 }, "bedroom"],
  ["sensor.bedroom_temperature", "19.2", { friendly_name: "Bedroom Temperature", device_class: "temperature", unit_of_measurement: "°C" }, "bedroom"],
  ["binary_sensor.bedroom_window", "on", { friendly_name: "Bedroom Window", device_class: "window" }, "bedroom"],
  ["light.kids_room", "on", { friendly_name: "Kids Room Light", brightness: 90, supported_color_modes: ["brightness"] }, "kids_room"],
  ["sensor.kids_temperature", "20.6", { friendly_name: "Kids Room Temperature", device_class: "temperature", unit_of_measurement: "°C" }, "kids_room"],
  ["cover.kids_blind", "closed", { friendly_name: "Kids Room Blind", current_position: 0, supported_features: 15 }, "kids_room"],
  ["light.bathroom", "off", { friendly_name: "Bathroom Light", supported_color_modes: ["onoff"] }, "bathroom"],
  ["sensor.bathroom_humidity", "72", { friendly_name: "Bathroom Humidity", device_class: "humidity", unit_of_measurement: "%" }, "bathroom"],
  ["light.hall_uf", "off", { friendly_name: "Upstairs Hall Light", supported_color_modes: ["onoff"] }, "upstairs_hall"],
  ["binary_sensor.hall_uf_presence", "off", { friendly_name: "Upstairs Presence", device_class: "motion" }, "upstairs_hall"],
  ["media_player.guest_speaker", "idle", { friendly_name: "Speaker", volume_level: 0.5 }, "guest_room"],
  ["sensor.attic_temperature", "unavailable", { friendly_name: "Attic Temperature", device_class: "temperature", unit_of_measurement: "°C" }, "attic"],
  ["scene.movie_night", "2026-12-01T20:00:00+00:00", { friendly_name: "Movie Night" }, "living_room"],
  ["scene.all_off", "2026-12-01T23:00:00+00:00", { friendly_name: "Good Night" }, null],
  ["cover.garage_door", "closed", { friendly_name: "Garage Door", device_class: "garage", current_position: 0, supported_features: 11 }, "utility_room"],
  ["device_tracker.router", "home", { friendly_name: "Router", source_type: "router" }, "utility_room"],
];

const AREAS = [
  ["living_room", "Living Room"], ["kitchen", "Kitchen"], ["office", "Office"], ["hall", "Hall"], ["utility_room", "Utility Room"],
  ["bedroom", "Bedroom"], ["kids_room", "Kids Room"], ["bathroom", "Bathroom"], ["upstairs_hall", "Upstairs Hall"],
  ["guest_room", "Guest Room"], ["attic", "Attic"],
];

/** Placements on the sample house: [entity, floor, x, y, z, icon?, label?] */
const PLACED = [
  ["light.living_ceiling", "gf", 3.2, 2.6, 2.4], ["light.living_floor_lamp", "gf", 0.7, 4.8, 1.5],
  ["media_player.living_tv", "gf", 3.2, 0.4, 1.1, "tv"], ["sensor.living_temperature", "gf", 6.2, 3.6, 1.5],
  ["climate.living_thermostat", "gf", 1.2, 0.4, 0.5], ["cover.living_blind", "gf", 3.2, 0.25, 2.2],
  ["binary_sensor.living_window", "gf", 0.25, 2.5, 1.6],
  ["light.kitchen_ceiling", "gf", 8.7, 2.2, 2.4], ["switch.coffee_machine", "gf", 10.4, 1.2, 1.0],
  ["sensor.kitchen_temperature", "gf", 10.5, 3.6, 1.5], ["binary_sensor.kitchen_window", "gf", 8.75, 0.25, 1.6],
  ["light.office_desk", "gf", 1.4, 7.2, 1.0], ["switch.office_pc", "gf", 0.6, 8.3, 0.6, "computer"],
  ["sensor.office_pc_power", "gf", 1.4, 8.4, 0.8], ["switch.printer_3d", "gf", 3.4, 8.4, 0.9, "printer", "3D Printer"],
  ["light.hall_gf", "gf", 5.25, 7.2, 2.4], ["binary_sensor.front_door", "gf", 5.75, 8.7, 2.1], ["lock.front_door", "gf", 5.2, 8.7, 1.1],
  ["alarm_control_panel.home", "gf", 4.4, 8.6, 1.5], ["binary_sensor.hall_presence", "gf", 9.5, 5.5, 2.4],
  ["sensor.utility_humidity", "gf", 9.8, 7.8, 1.5], ["switch.broken_plug", "gf", 10.5, 8.5, 0.9],
  ["device_tracker.router", "gf", 9, 8.6, 1.2, "router"], ["cover.garage_door", "gf", 10.6, 6.9, 1.4],
  ["light.bedroom", "uf", 2.5, 3.2, 2.4], ["sensor.bedroom_temperature", "uf", 4.6, 5, 1.5], ["binary_sensor.bedroom_window", "uf", 0.25, 6, 1.6],
  ["light.kids_room", "uf", 6.7, 2.2, 2.4], ["sensor.kids_temperature", "uf", 8.1, 3.8, 1.5], ["cover.kids_blind", "uf", 6.7, 0.25, 2.2],
  ["light.bathroom", "uf", 9.7, 2.2, 2.4], ["sensor.bathroom_humidity", "uf", 10.6, 3.8, 1.5],
  ["light.hall_uf", "uf", 8, 5.5, 2.4], ["binary_sensor.hall_uf_presence", "uf", 5.5, 5.5, 2.4],
  ["media_player.guest_speaker", "uf", 3, 8.4, 0.9],
  ["sensor.attic_temperature", "at", 5.5, 4.5, 1.0], ["light.removed_lamp", "uf", 8.5, 7.8, 2.3, "light", "Old Lamp"],
];

/** Device placements for the sample house (house.devices). */
export const mockDevices = () => PLACED.map(([entity, floor, x, y, z, icon, label], i) =>
  ({ id: `md${i + 1}`, entity, floor, at: [x, y], z, icon: icon || "", label: label || "" }));

/** n extra lights on the ground floor for the performance check (?devices=100): all in one view. */
export function stressDevices(n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    out.push({ id: `sd${i}`, entity: `light.stress_${i}`, floor: "gf", at: [0.6 + (i * 1.37) % 9.8, 0.6 + (i * 0.73) % 7.8], z: 0.5 + (i % 5) * 0.4, icon: "", label: "" });
  }
  return out;
}

function initialStates(extra) {
  const m = new Map();
  for (const [id, s, a] of SAMPLE) m.set(id, { s, a: { ...a }, lc: now(), lu: now() });
  for (let i = 0; i < extra; i++) m.set(`light.stress_${i}`, { s: i % 3 ? "off" : "on", a: { friendly_name: `Test Light ${i + 1}`, supported_color_modes: ["onoff"] }, lc: now(), lu: now() });
  return m;
}

const OPEN_POS = { open: 100, closed: 0 };

/**
 * createMockHa({ mode, stress, delay }) → { transport(url), states, setState(id, state, attrs), calls }
 * transport is what client.js expects: url → WebSocket-like object.
 */
export function createMockHa({ mode = "", stress = 0, delay = 30 } = {}) {
  const states = initialStates(stress);
  const calls = [];
  const subs = new Set();        // live sockets with a subscribe_entities id
  const wait = mode === "slow" ? 1200 : delay;

  function emit(id, change) {
    for (const s of subs) s.event(s.subId, { c: { [id]: { "+": change } } });
  }
  function setState(id, s, attrs = {}) {
    const cur = states.get(id);
    if (!cur) return;
    const changed = cur.s !== s;
    cur.s = s; Object.assign(cur.a, attrs); cur.lu = now(); if (changed) cur.lc = cur.lu;
    emit(id, { s, a: attrs, ...(changed ? { lc: cur.lc } : { lu: cur.lu }) });
  }

  function service(domain, service, data, target) {
    const ids = [].concat(target?.entity_id || data?.entity_id || []);
    for (const id of ids) {
      if (id === "switch.broken_plug") throw { code: "home_assistant_error", message: "Device did not respond" };
      if (!states.has(id)) throw { code: "not_found", message: `Entity ${id} not found` };
    }
    for (const id of ids) {
      const e = states.get(id);
      const on = (v) => setState(id, v ? "on" : "off", v && domain === "light" && e.a.supported_color_modes?.some((m) => m !== "onoff") && !e.a.brightness ? { brightness: 255 } : {});
      if (service === "toggle") on(e.s !== "on");
      else if (service === "turn_on" && domain === "scene") setState(id, now());
      else if (service === "turn_on" && domain === "light") {
        const a = {};
        if (data.brightness_pct != null) a.brightness = Math.round(data.brightness_pct * 2.55);
        if (data.hs_color) a.hs_color = data.hs_color;
        if (data.rgb_color) a.hs_color = rgbToHs(data.rgb_color);
        if (data.color_temp_kelvin) a.color_temp_kelvin = data.color_temp_kelvin;
        if (!e.a.brightness && a.brightness == null && e.a.supported_color_modes?.some((m) => m !== "onoff")) a.brightness = 255;
        setState(id, "on", a);
      } else if (service === "turn_on") on(true);
      else if (service === "turn_off") on(false);
      else if (domain === "cover" && service === "set_cover_position") setState(id, data.position > 0 ? "open" : "closed", { current_position: data.position });
      else if (domain === "cover" && (service === "open_cover" || service === "close_cover")) { const s = service === "open_cover" ? "open" : "closed"; setState(id, s, { current_position: OPEN_POS[s] }); }
      else if (domain === "cover" && service === "stop_cover") setState(id, e.s);
      else if (domain === "climate" && service === "set_temperature") setState(id, e.s, { temperature: data.temperature });
      else if (domain === "climate" && service === "set_hvac_mode") setState(id, data.hvac_mode);
      else if (domain === "lock") setState(id, service === "unlock" ? "unlocked" : "locked");
      else if (domain === "alarm_control_panel") setState(id, service === "alarm_disarm" ? "disarmed" : service.replace("alarm_arm_", "armed_"));
      else if (domain === "media_player" && service === "media_play_pause") setState(id, e.s === "playing" ? "paused" : "playing");
      else if (domain === "media_player" && service === "volume_set") setState(id, e.s, { volume_level: data.volume_level });
      else if (domain === "media_player" && (service === "turn_off" || service === "turn_on")) setState(id, service === "turn_off" ? "off" : "idle");
      else if (domain === "script") { /* nothing visible */ }
      else throw { code: "service_not_found", message: `Service ${domain}.${service} not found` };
    }
  }

  function answer(msg) {
    switch (msg.type) {
      case "subscribe_entities": return null;
      case "auth/current_user": return { id: "u1", name: "Demo", is_admin: false };
      case "config/area_registry/list": return AREAS.map(([area_id, name]) => ({ area_id, name }));
      case "config/entity_registry/list_for_display":
        return { entities: [...states.keys()].map((ei) => ({ ei, ai: SAMPLE.find((x) => x[0] === ei)?.[3] || (ei.startsWith("light.stress_") ? "living_room" : undefined) })) };
      case "config/device_registry/list": return [];
      case "call_service": calls.push({ domain: msg.domain, service: msg.service, data: msg.service_data, target: msg.target }); service(msg.domain, msg.service, msg.service_data || {}, msg.target); return { context: { id: String(calls.length) } };
      default: throw { code: "unknown_command", message: "Unknown command." };
    }
  }

  function transport() {
    const sock = { readyState: 0, onmessage: null, onclose: null, onerror: null, subId: null };
    const deliver = (obj) => setTimeout(() => { if (sock.readyState === 1) sock.onmessage?.({ data: JSON.stringify(obj) }); }, wait);
    sock.event = (id, event) => deliver({ id, type: "event", event });
    sock.send = (raw) => {
      const msg = JSON.parse(raw);
      if (msg.type === "auth") {
        if (mode === "auth") { deliver({ type: "auth_invalid", message: "Invalid access token or password" }); setTimeout(() => sock.close(), wait + 5); return; }
        return deliver({ type: "auth_ok", ha_version: "2026.12.0" });
      }
      try {
        const result = answer(msg);
        deliver({ id: msg.id, type: "result", success: true, result });
        if (msg.type === "subscribe_entities") {
          sock.subId = msg.id; subs.add(sock);
          const a = {};
          for (const [id, e] of states) a[id] = { s: e.s, a: e.a, lc: e.lc, lu: e.lu };
          sock.event(msg.id, { a });
        }
      } catch (err) {
        deliver({ id: msg.id, type: "result", success: false, error: { code: err.code || "error", message: err.message || String(err) } });
      }
    };
    sock.close = () => {
      if (sock.readyState === 3) return;
      sock.readyState = 3; subs.delete(sock);
      setTimeout(() => sock.onclose?.({ code: 1000 }), 0);
    };
    setTimeout(() => {
      if (mode === "offline") { sock.readyState = 3; sock.onerror?.({}); sock.onclose?.({ code: 1006 }); return; }
      sock.readyState = 1;
      deliver({ type: "auth_required", ha_version: "2026.12.0" });
    }, wait);
    return sock;
  }

  return { transport, states, setState, calls, dropAll() { for (const s of [...subs]) { s.readyState = 3; subs.delete(s); s.onclose?.({ code: 1006 }); } } };
}
