// Persistent settings in localStorage (all keys start with lb-). Credentials live here too, never in
// config.json or the repo: lb-url, lb-auth ("key" | "password"), lb-key, lb-user, lb-pass.

const PREFIX = "lb-";

export function get(key, fallback = null) {
  try { const v = localStorage.getItem(PREFIX + key); return v == null ? fallback : v; } catch { return fallback; }
}
export function set(key, value) {
  try { if (value == null || value === "") localStorage.removeItem(PREFIX + key); else localStorage.setItem(PREFIX + key, String(value)); } catch { /* private mode */ }
}
export function getJson(key, fallback) {
  try { const v = JSON.parse(localStorage.getItem(PREFIX + key)); return v == null ? fallback : v; } catch { return fallback; }
}
export function setJson(key, value) {
  try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); } catch { /* private mode */ }
}

/** Map stored under one key, capped to the newest max entries (per-book reader modes). */
export function remember(key, id, value, max = 500) {
  const m = getJson(key, {});
  delete m[id];
  if (value != null) m[id] = value;
  const keys = Object.keys(m);
  for (const k of keys.slice(0, Math.max(0, keys.length - max))) delete m[k];
  setJson(key, m);
}
export const recall = (key, id) => getJson(key, {})[id];

export const READER_DEFAULTS = { fit: "screen", layout: "auto", dir: "ltr", coverAlone: true, autoHide: true };
export const TEXT_DEFAULTS = { size: 100, leading: 1.6, paper: "auto" };
export const readerPrefs = () => ({ ...READER_DEFAULTS, ...getJson("reader", {}) });
export const textPrefs = () => ({ ...TEXT_DEFAULTS, ...getJson("text", {}) });
