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

// ── controls (stage 4) ────────────────────────────────────────────────────────────────────────────────
// Feature bits from HA (CoverEntityFeature, MediaPlayerEntityFeature); unverified against Dennis's devices.
const COVER = { OPEN: 1, CLOSE: 2, SET_POSITION: 4, STOP: 8 };
const MEDIA = { VOLUME_SET: 4, PAUSE: 1, PLAY: 16384, TURN_ON: 128, TURN_OFF: 256 };
const has = (a, bit) => ((Number(a.supported_features) || 0) & bit) === bit;
const COLOR_MODES = ["hs", "xy", "rgb", "rgbw", "rgbww"];

/** hs → #rrggbb (full value), for the colour well */
export function hsToHex([hue, sat] = [0, 0]) {
  const s = sat / 100, f = (n) => { const k = (n + hue / 60) % 6; return Math.round(255 * (1 - s * Math.max(0, Math.min(k, 4 - k, 1)))); };
  return "#" + [f(5), f(3), f(1)].map((v) => v.toString(16).padStart(2, "0")).join("");
}
export const hexToRgb = (hex) => [1, 3, 5].map((i) => parseInt(String(hex).slice(i, i + 2), 16));

/**
 * The controls an entity offers, as plain descriptors (the UI draws them, call() turns a value into a
 * service call): toggle, brightness, colorTemp, color, position, coverButtons, target, hvac, activate,
 * media, volume, hold (critical: hold-to-confirm actions), codeNeeded.
 */
export function controlsFor(id, entity) {
  if (!entity || entity.state === "unavailable") return [];
  const a = entity.attributes || {}, s = entity.state, d = domainOf(id), k = kindOf(id, a);
  const out = [];
  if (k === "light") {
    out.push({ type: "toggle", on: s === "on" });
    const modes = a.supported_color_modes || [];
    if (modes.some((m) => m !== "onoff")) out.push({ type: "brightness", value: s === "on" ? Math.round(((a.brightness ?? 255) / 255) * 100) : 0 });
    if (modes.includes("color_temp")) out.push({ type: "colorTemp", value: a.color_temp_kelvin ?? a.min_color_temp_kelvin ?? 2700, min: a.min_color_temp_kelvin ?? 2000, max: a.max_color_temp_kelvin ?? 6500 });
    if (modes.some((m) => COLOR_MODES.includes(m))) out.push({ type: "color", value: hsToHex(a.hs_color || [30, 0]) });
  } else if (["switch", "plug", "fan"].includes(k) || d === "input_boolean") out.push({ type: "toggle", on: s === "on" });
  else if (k === "cover") {
    if (has(a, COVER.SET_POSITION)) out.push({ type: "position", value: a.current_position ?? (s === "open" ? 100 : 0) });
    out.push({ type: "coverButtons", open: has(a, COVER.OPEN) || !a.supported_features, stop: has(a, COVER.STOP), close: has(a, COVER.CLOSE) || !a.supported_features });
  } else if (k === "climate") {
    if (a.temperature != null) out.push({ type: "target", value: Number(a.temperature), min: a.min_temp ?? 7, max: a.max_temp ?? 30, step: a.target_temp_step ?? 0.5 });
    if (Array.isArray(a.hvac_modes) && a.hvac_modes.length > 1) out.push({ type: "hvac", value: s, modes: a.hvac_modes });
  } else if (k === "scene" || k === "script") out.push({ type: "activate" });
  else if (k === "media") {
    if (s !== "off") out.push({ type: "media", playing: s === "playing" });
    if (a.volume_level != null && s !== "off") out.push({ type: "volume", value: Math.round(a.volume_level * 100) });
    if (s === "off" || has(a, MEDIA.TURN_OFF)) out.push({ type: "toggle", on: s !== "off" });
  } else if (k === "lock") {
    if (a.code_format) out.push({ type: "codeNeeded" });
    else out.push({ type: "hold", actions: s === "locked" ? [{ label: "Hold to Unlock", service: "unlock" }] : [{ label: "Hold to Lock", service: "lock" }] });
  } else if (k === "garage") {
    out.push({ type: "hold", actions: s === "closed" || s === "closing" ? [{ label: "Hold to Open", service: "open_cover" }] : [{ label: "Hold to Close", service: "close_cover" }] });
  } else if (k === "alarm") {
    const armed = s.startsWith("armed") || s === "triggered" || s === "arming" || s === "pending";
    if (armed ? a.code_format : a.code_arm_required) out.push({ type: "codeNeeded" });
    else out.push({ type: "hold", actions: armed ? [{ label: "Hold to Disarm", service: "alarm_disarm" }] : [{ label: "Hold to Arm Home", service: "alarm_arm_home" }, { label: "Hold to Arm Away", service: "alarm_arm_away" }] });
  }
  return out;
}

/** A control value → { domain, service, data } for client.call (target is the entity). */
export function serviceFor(id, control, value) {
  const d = domainOf(id);
  switch (control.type) {
    case "toggle": return d === "media_player" ? { domain: d, service: value ? "turn_on" : "turn_off", data: {} } : { domain: d, service: value ? "turn_on" : "turn_off", data: {} };
    case "brightness": return value > 0 ? { domain: "light", service: "turn_on", data: { brightness_pct: Math.round(value) } } : { domain: "light", service: "turn_off", data: {} };
    case "colorTemp": return { domain: "light", service: "turn_on", data: { color_temp_kelvin: Math.round(value) } };
    case "color": return { domain: "light", service: "turn_on", data: { rgb_color: hexToRgb(value) } };
    case "position": return { domain: "cover", service: "set_cover_position", data: { position: Math.round(value) } };
    case "coverButtons": return { domain: "cover", service: value, data: {} };
    case "target": return { domain: "climate", service: "set_temperature", data: { temperature: Math.min(control.max, Math.max(control.min, Math.round(value / control.step) * control.step)) } };
    case "hvac": return { domain: "climate", service: "set_hvac_mode", data: { hvac_mode: value } };
    case "activate": return { domain: d, service: "turn_on", data: {} };
    case "media": return { domain: "media_player", service: "media_play_pause", data: {} };
    case "volume": return { domain: "media_player", service: "volume_set", data: { volume_level: Math.round(value) / 100 } };
    case "hold": return { domain: d, service: value, data: {} };
    default: return null;
  }
}

/** [r, g, b] → [hue, saturation %] (HA's hs_color) */
export function rgbToHs([r, g, b]) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), c = mx - mn;
  let hue = 0;
  if (c) hue = mx === r ? ((g - b) / c) % 6 : mx === g ? (b - r) / c + 2 : (r - g) / c + 4;
  return [Math.round(((hue * 60) + 360) % 360), mx ? Math.round((c / mx) * 100) : 0];
}
