// Persistent settings in localStorage (all keys start with hm-). View preferences now; the HA address and
// token (stage 3) and the backend address/token live here too, never in config.json or the repo.

const PREFIX = "hm-";

export function get(key, fallback = null) {
  try { const v = localStorage.getItem(PREFIX + key); return v == null ? fallback : v; } catch { return fallback; }
}
export function set(key, value) {
  try { if (value == null || value === "") localStorage.removeItem(PREFIX + key); else localStorage.setItem(PREFIX + key, String(value)); } catch { /* private mode */ }
}
