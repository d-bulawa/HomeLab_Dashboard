// Persistent settings in localStorage (all keys start with st-). Addresses and credentials live here,
// never in config.json or the repo: st-kuma-url, st-kuma-slug, st-speed-url, st-speed-key, st-wud-url,
// st-dns-url, st-dns-user, st-dns-pass.

const PREFIX = "st-";

export function get(key, fallback = null) {
  try { const v = localStorage.getItem(PREFIX + key); return v == null ? fallback : v; } catch { return fallback; }
}
export function set(key, value) {
  try { if (value == null || value === "") localStorage.removeItem(PREFIX + key); else localStorage.setItem(PREFIX + key, String(value)); } catch { /* private mode */ }
}

/** Source settings: what the browser stored wins over the defaults in config.json (addresses only). */
export function sourceConfig(config = {}) {
  return {
    kuma: { url: get("kuma-url") || config.kumaUrl || "", slug: get("kuma-slug") || config.kumaSlug || "home" },
    speed: { url: get("speed-url") || config.speedUrl || "", key: get("speed-key") || "" },
    wud: { url: get("wud-url") || config.wudUrl || "" },
    dns: { url: get("dns-url") || config.dnsUrl || "", user: get("dns-user") || "", pass: get("dns-pass") || "" },
  };
}
