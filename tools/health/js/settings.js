// Persistent settings in localStorage (all keys start with hl-). The backend address and its access token
// live here, never in config.json or the repo: hl-api-url, hl-api-key. Also hl-weeks (heatmap period),
// hl-pins (pinned workouts), hl-plan (coach input and AI note).

const PREFIX = "hl-";

export function get(key, fallback = null) {
  try { const v = localStorage.getItem(PREFIX + key); return v == null ? fallback : v; } catch { return fallback; }
}
export function set(key, value) {
  try { if (value == null || value === "") localStorage.removeItem(PREFIX + key); else localStorage.setItem(PREFIX + key, String(value)); } catch { /* private mode */ }
}
export function getJson(key, fallback) {
  try { const v = get(key); return v ? JSON.parse(v) : fallback; } catch { return fallback; }
}
export const setJson = (key, value) => set(key, value == null ? null : JSON.stringify(value));

/** Backend settings: the browser's own entry wins over the default address in config.json. */
export function apiConfig(config = {}) {
  return { url: get("api-url") || config.apiUrl || "", key: get("api-key") || "" };
}

// Pinned workouts: a snapshot each, so a pin survives when the activity leaves the loaded six weeks.
export const getPins = () => getJson("pins", []);
export function togglePin(act) {
  const pins = getPins();
  const i = pins.findIndex((p) => p.id === act.id);
  if (i >= 0) pins.splice(i, 1);
  else pins.unshift({ id: act.id, name: act.name, type: act.type, start: act.start, minutes: act.minutes, km: act.km, kcal: act.kcal, avgHr: act.avgHr });
  setJson("pins", pins);
  return i < 0;
}
