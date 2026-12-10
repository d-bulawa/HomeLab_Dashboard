// Room summaries (pure, tested): which placed devices are in which room (by their point on the plan),
// and per room the lights on, temperature, humidity, open windows and doors, presence and alarms. The
// viewer uses them for the room popover, the light glow, the temperature colours, the status chips and
// the list view. Entity ids and attributes as in ha/entities.js (unverified against a real HA).

import { livingFloors, roomAt } from "./house.js";
import { pointInPolygon } from "./geometry.js";
import { kindOf, displayState } from "../ha/entities.js";

/** Temperature bands for the colour areas: no red, the warm end is the deep accent. */
export function tempLevel(c) {
  if (c == null || !Number.isFinite(c)) return null;
  if (c < 18) return "cold";
  if (c < 20) return "cool";
  if (c < 23.5) return "ok";
  if (c < 26) return "warm";
  return "hot";
}

const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/**
 * summaries(house, states) → { rooms: [{ key, floor, room, devices, lights, lightsOn, temp, humidity,
 *   windowsOpen, doorsOpen, presence, alerts, level }], unplaced: [device], windowsOpen, lightsOn }
 * states: Map entity_id → { state, attributes } (empty when HA is not connected).
 */
export function summaries(house, states = new Map()) {
  const rooms = [];
  const byKey = new Map();
  for (const f of livingFloors(house)) {
    for (const r of f.rooms) {
      const x = { key: `${f.id}:${r.id}`, floor: f, room: r, devices: [], lights: [], lightsOn: [], temps: [], hums: [], windowsOpen: 0, doorsOpen: 0, presence: false, alerts: 0 };
      rooms.push(x); byKey.set(x.key, x);
    }
  }
  const unplaced = [];
  for (const d of house.devices) {
    const f = house.floors.find((x) => x.id === d.floor);
    const r = f && !f.shell ? roomAt(f, d.at, pointInPolygon) : null;
    const x = r ? byKey.get(`${f.id}:${r.id}`) : null;
    if (!x) { unplaced.push(d); continue; }
    x.devices.push(d);
    const e = states.get(d.entity);
    if (!e) continue;
    const k = kindOf(d.entity, e.attributes), s = e.state;
    const st = displayState(d.entity, e);
    if (st.alert) x.alerts++;
    if (k === "light") { x.lights.push(d.entity); if (s === "on") x.lightsOn.push(d.entity); }
    else if (k === "temperature" && Number.isFinite(Number(s)) && s !== "") x.temps.push(Number(s));
    else if (k === "climate" && Number.isFinite(Number(e.attributes?.current_temperature))) x.temps.push(Number(e.attributes.current_temperature));
    else if (k === "humidity" && Number.isFinite(Number(s)) && s !== "") x.hums.push(Number(s));
    else if (k === "window" && s === "on") x.windowsOpen++;
    else if (k === "door" && (s === "on" || s === "open")) x.doorsOpen++;
    else if ((k === "presence" || k === "motion") && s === "on") x.presence = true;
  }
  for (const x of rooms) {
    // a thermostat and a sensor in one room: the sensor's value counts once each, the mean is shown
    x.temp = avg(x.temps); x.humidity = avg(x.hums); x.level = tempLevel(x.temp);
    delete x.temps; delete x.hums;
  }
  return {
    rooms, unplaced,
    windowsOpen: rooms.reduce((a, x) => a + x.windowsOpen, 0),
    lightsOn: rooms.reduce((a, x) => a + x.lightsOn.length, 0),
  };
}
