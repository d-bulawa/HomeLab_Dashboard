// What an entity is and how its button looks (pure, unit tested): kind from domain and device_class,
// default icon, the state shown on the button, what a tap does, what needs hold-to-confirm, and the
// assignment of HA areas to the rooms of the plan. Entity ids and attributes follow the HA docs and are
// unverified until a real HA is connected.

export const domainOf = (id) => String(id).split(".")[0];

const SENSOR_KIND = { temperature: "temperature", humidity: "humidity", power: "power", energy: "energy", illuminance: "illuminance", battery: "battery" };
const BINARY_KIND = { door: "door", garage_door: "door", window: "window", opening: "window", motion: "motion", occupancy: "presence", presence: "presence", moisture: "leak", smoke: "smoke", lock: "lock" };

/** Kind of an entity for icon and behaviour. */
export function kindOf(id, attributes = {}) {
  const d = domainOf(id), dc = attributes.device_class;
  switch (d) {
    case "light": return "light";
    case "switch": return dc === "outlet" ? "plug" : "switch";
    case "fan": return "fan";
    case "sensor": return SENSOR_KIND[dc] || "sensor";
    case "binary_sensor": return BINARY_KIND[dc] || "binary";
    case "cover": return dc === "garage" || dc === "gate" ? "garage" : "cover";
    case "climate": return "climate";
    case "lock": return "lock";
    case "alarm_control_panel": return "alarm";
    case "scene": return "scene";
    case "script": return "script";
    case "media_player": return "media";
    case "device_tracker": case "person": return "tracker";
    case "button": case "input_button": return "button";
    case "input_boolean": return "switch";
    default: return "generic";
  }
}

/** Names of the device icons in the icon menu */
export const ICON_NAMES = { light: "Light", plug: "Plug", switch: "Switch", fan: "Fan", temperature: "Temperature", humidity: "Humidity", power: "Power",
  door: "Door", window: "Window", motion: "Motion", presence: "Presence", cover: "Blind", garage: "Garage", climate: "Thermostat", lock: "Lock",
  alarm: "Alarm", scene: "Scene", media: "Media", tv: "TV", computer: "Computer", laptop: "Laptop", phone: "Phone", tablet: "Tablet",
  printer: "Printer", router: "Router", console: "Game Console", server: "Server", sensor: "Sensor", generic: "Other" };
export const ICONS = ["light", "plug", "switch", "fan", "temperature", "humidity", "power", "door", "window", "motion", "presence", "cover", "garage", "climate", "lock", "alarm", "scene", "media", "tv", "computer", "laptop", "phone", "tablet", "printer", "router", "console", "server", "sensor", "generic"];
const KIND_ICON = { energy: "power", illuminance: "sensor", battery: "sensor", leak: "sensor", smoke: "alarm", binary: "sensor", script: "scene", button: "generic", tracker: "phone" };
export const defaultIcon = (kind) => (ICONS.includes(kind) ? kind : KIND_ICON[kind] || "generic");

/** Safety: these never act on a single tap; they need hold-to-confirm. */
export const isCritical = (id, attributes = {}) => ["lock", "alarm", "garage"].includes(kindOf(id, attributes));

/** What a tap does: { domain, service } or null (sensors, trackers: tap opens details). */
export function tapAction(id, entity) {
  const k = kindOf(id, entity?.attributes);
  const d = domainOf(id);
  if (["light", "switch", "plug", "fan"].includes(k)) return { domain: d === "input_boolean" ? "input_boolean" : d, service: "toggle" };
  if (k === "scene") return { domain: "scene", service: "turn_on" };
  if (k === "script") return { domain: "script", service: "turn_on" };
  if (k === "button") return { domain: d, service: "press" };
  return null;
}

const ON = new Set(["on", "open", "opening", "unlocked", "playing", "home", "heat", "cool", "heat_cool", "auto", "dry", "fan_only", "armed_home", "armed_away", "armed_night", "armed_vacation", "triggered", "detected"]);

/**
 * The button's state: { on (true/false/null for sensors), text (value to show or ""), problem
 * ("missing" | "unavailable" | "unknown" | null), alert (a real alarm: smoke, leak, alarm triggered) }.
 * fmt(number, digits) formats numbers in the UI locale.
 */
export function displayState(id, entity, fmt = (n, d) => n.toFixed(d)) {
  if (!entity) return { on: null, text: "", problem: "missing", alert: false };
  const s = entity.state, a = entity.attributes || {};
  if (s === "unavailable") return { on: null, text: "", problem: "unavailable", alert: false };
  const k = kindOf(id, a);
  const unit = a.unit_of_measurement ? ` ${a.unit_of_measurement}` : "";
  if (["temperature", "humidity", "power", "energy", "illuminance", "battery", "sensor"].includes(k)) {
    if (s === "unknown") return { on: null, text: "", problem: "unknown", alert: false };
    const n = Number(s);
    return { on: null, text: Number.isFinite(n) ? `${fmt(n, k === "temperature" ? 1 : 0)}${unit}` : String(s), problem: null, alert: false };
  }
  if (s === "unknown") return { on: null, text: "", problem: "unknown", alert: false };
  if (k === "climate") {
    const cur = a.current_temperature;
    return { on: s !== "off", text: cur != null ? `${fmt(Number(cur), 1)} °` : "", problem: null, alert: false };
  }
  if (k === "cover" || k === "garage") {
    const pos = a.current_position;
    return { on: s === "open" || s === "opening" || (pos != null && pos > 0), text: pos != null ? `${pos} %` : "", problem: null, alert: false };
  }
  if (k === "light" && s === "on" && a.brightness != null) return { on: true, text: `${Math.round((a.brightness / 255) * 100)} %`, problem: null, alert: false };
  return { on: ON.has(s), text: "", problem: null, alert: (k === "smoke" || k === "leak") ? s === "on" : (k === "alarm" && s === "triggered") };
}

/** A readable name: the registry's name, else friendly_name, else the object id. */
export const entityName = (id, entity, names) => names?.get(id) || entity?.attributes?.friendly_name || String(id).split(".")[1]?.replace(/_/g, " ") || id;

const norm = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]/g, "");

/**
 * The room of the plan that matches an HA area by name ("Wohnzimmer" ↔ "Wohnzimmer", "Living Room" ↔
 * "living_room"): { floor, room } or null. Exact match first, then one name containing the other.
 */
export function roomForArea(house, areaName) {
  const a = norm(areaName);
  if (!a) return null;
  const rooms = house.floors.filter((f) => !f.shell).flatMap((f) => f.rooms.map((r) => ({ floor: f, room: r, n: norm(r.name) }))).filter((x) => x.n);
  return rooms.find((x) => x.n === a) || rooms.find((x) => x.n.includes(a) || a.includes(x.n)) || null;
}

/**
 * Entities grouped by area for the list in the editor, filtered by a search text, sorted by name.
 * entities: [{ id, name, area }], areas: [{ id, name }] → [{ area: {id, name} | null, items: [...] }]
 */
export function groupByArea(entities, areas, query = "") {
  const q = norm(query);
  const hit = (e) => !q || norm(e.name).includes(q) || norm(e.id).includes(q);
  const out = [];
  for (const area of [...areas].sort((x, y) => x.name.localeCompare(y.name))) {
    const items = entities.filter((e) => e.area === area.id && hit(e)).sort((x, y) => x.name.localeCompare(y.name));
    if (items.length) out.push({ area, items });
  }
  const rest = entities.filter((e) => (!e.area || !areas.some((a) => a.id === e.area)) && hit(e)).sort((x, y) => x.name.localeCompare(y.name));
  if (rest.length) out.push({ area: null, items: rest });
  return out;
}

/** Domains worth placing on a plan (the list hides the rest: automations, updates, zones, …). */
export const PLACEABLE = new Set(["light", "switch", "fan", "sensor", "binary_sensor", "cover", "climate", "lock", "alarm_control_panel", "scene", "script", "media_player", "device_tracker", "button", "input_boolean", "vacuum", "camera", "humidifier", "water_heater", "valve"]);

export const WORDS = {
  on: "On", off: "Off", open: "Open", opening: "Opening", closed: "Closed", closing: "Closing", locked: "Locked", unlocked: "Unlocked",
  locking: "Locking", unlocking: "Unlocking", jammed: "Jammed", playing: "Playing", paused: "Paused", idle: "Idle", standby: "Standby",
  home: "Home", not_home: "Away", heat: "Heating", cool: "Cooling", heat_cool: "Heat and Cool", auto: "Auto", dry: "Dry", fan_only: "Fan Only",
  disarmed: "Disarmed", armed_home: "Armed Home", armed_away: "Armed Away", armed_night: "Armed Night", armed_vacation: "Armed Vacation",
  arming: "Arming", pending: "Pending", triggered: "Triggered", unavailable: "Unavailable", unknown: "Unknown",
};
export const BINARY_WORDS = { door: ["Open", "Closed"], window: ["Open", "Closed"], motion: ["Detected", "Clear"], presence: ["Detected", "Clear"], leak: ["Wet", "Dry"], smoke: ["Smoke", "Clear"], lock: ["Unlocked", "Locked"] };

/** The state as an English word for labels (translated by the caller); "" for values and scenes. */
export function stateWord(id, entity) {
  if (!entity) return "Unknown Entity";
  const k = kindOf(id, entity.attributes);
  if (k === "scene" || k === "script" || k === "button") return "";
  const b = BINARY_WORDS[k];
  if (b && domainOf(id) === "binary_sensor" && (entity.state === "on" || entity.state === "off")) return b[entity.state === "on" ? 0 : 1];
  return WORDS[entity.state] || "";
}
