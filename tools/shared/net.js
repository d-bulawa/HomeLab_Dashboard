// Shared by the tools (family, music-player, meals).
// Turns a configured server address into absolute http(s) and ws(s) bases.
// Accepts a full URL ("http://192.168.178.100:8095") or a path on this origin
// ("/ma", for a reverse proxy in front of the dashboard).

export function serviceBase(url) {
  const raw = String(url || "").trim().replace(/\/+$/, "");
  if (!raw) return null;
  let u;
  try { u = new URL(raw, location.origin); } catch { return null; }
  const http = u.href.replace(/\/+$/, "");
  return {
    http,
    ws: http.replace(/^http/, "ws"),
    // An https page may not open http/ws connections (mixed content).
    blocked: location.protocol === "https:" && u.protocol === "http:",
  };
}
