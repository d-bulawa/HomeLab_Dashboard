// Persistent settings in localStorage (all keys start with pe-). The backend address and API key
// live here only, never in config.json or the repo: pe-backend-url, pe-backend-key. Also the
// combine options pe-page-size, pe-orientation, pe-margin. Documents are never stored.

const PREFIX = "pe-";

export function get(key, fallback = null) {
  try { const v = localStorage.getItem(PREFIX + key); return v == null ? fallback : v; } catch { return fallback; }
}
export function set(key, value) {
  try { if (value == null || value === "") localStorage.removeItem(PREFIX + key); else localStorage.setItem(PREFIX + key, String(value)); } catch { /* private mode */ }
}

export function combineSettings() {
  return {
    size: get("page-size", "a4"),
    orientation: get("orientation", "auto"),
    margin: get("margin", "none"),
  };
}
