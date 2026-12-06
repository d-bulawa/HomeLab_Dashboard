// A fake home server for ?mock=1 and the Pages demo: a fetch-compatible transport that answers the same
// endpoints as the real services (Uptime Kuma status page, Speedtest Tracker v1, What's Up Docker,
// AdGuard Home), so sources.js and normalize.js run unchanged. Deterministic sample data (seeded).
// ?state=empty (nothing set up yet) | loading (never answers) | offline (nothing reachable) | down (a service is down).

// A path on this origin (not an http:// address), so the https Pages demo is not blocked as mixed content.
export const MOCK_BASE = "/mock";
const SLUG = "home";

function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const MONITORS = [
  ["Smart Home", 1, "Home Assistant"], ["Smart Home", 2, "Music Assistant"],
  ["Network", 3, "FRITZ!Box 7690"], ["Network", 4, "AdGuard Home"], ["Network", 5, "Tailscale"],
  ["NAS", 6, "Synology DSM"], ["NAS", 7, "Paperless-ngx"], ["NAS", 8, "Immich"], ["NAS", 9, "Vaultwarden"],
  ["Toolbox", 10, "Mace Family API"], ["Toolbox", 11, "Mace Meals API"],
];

function kuma(state, now) {
  if (state === "empty") return { page: { publicGroupList: [] }, beats: { heartbeatList: {}, uptimeList: {} } };
  const groups = new Map();
  const heartbeatList = {}, uptimeList = {};
  for (const [g, id, name] of MONITORS) {
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push({ id, name });
    const r = rng(id * 7919);
    const list = [];
    for (let i = 0; i < 40; i++) {
      let status = r() < 0.03 ? 2 : 1;
      if (name === "Music Assistant" && i >= 37) status = 2;                    // slow right now
      if (state === "down" && name === "Paperless-ngx" && i >= 36) status = 0;   // down right now
      list.push({ status, time: new Date(now - (39 - i) * 5 * 60000).toISOString(), ping: status === 0 ? null : Math.round(8 + r() * 40 + (name === "Music Assistant" && i >= 37 ? 600 : 0)) });
    }
    heartbeatList[id] = list;
    uptimeList[`${id}_24`] = name === "Music Assistant" ? 0.9871 : name === "Paperless-ngx" && state === "down" ? 0.9124 : 0.9985 + r() * 0.0015;
  }
  return { page: { publicGroupList: [...groups].map(([name, monitorList]) => ({ name, monitorList })) }, beats: { heartbeatList, uptimeList } };
}

function speed(state, now) {
  if (state === "empty") return { latest: null, list: { data: [] } };
  const r = rng(4242);
  const rows = [];
  for (let i = 0; i < 28; i++) {
    const down = 215 + r() * 40 - (i === 11 ? 90 : 0), up = 38 + r() * 6, bitsD = Math.round(down * 1e6), bitsU = Math.round(up * 1e6);
    rows.push({ id: i + 1, ping: Math.round((11 + r() * 8) * 10) / 10, download: Math.round(bitsD / 8), upload: Math.round(bitsU / 8), download_bits: bitsD, upload_bits: bitsU, status: "completed", created_at: new Date(now - (27 - i) * 6 * 3600000 - 12 * 60000).toISOString() });
  }
  return { latest: { data: rows[rows.length - 1] }, list: { data: rows.slice().reverse() } };
}

function wud(state) {
  if (state === "empty") return [];
  const c = (name, image, tag, next) => ({ name, image: { name: image, tag: { value: tag } }, updateAvailable: !!next, result: next ? { tag: next } : undefined });
  return [
    c("homepage", "gethomepage/homepage", "v1.5.0", "v1.6.1"), c("paperless-ngx", "paperless-ngx/paperless-ngx", "2.14.7", "2.15.0"),
    c("immich_server", "immich-app/immich-server", "v1.130.3", "v1.131.0"), c("uptime-kuma", "louislam/uptime-kuma", "2.0.2"),
    c("vaultwarden", "vaultwarden/server", "1.34.1"), c("adguardhome", "adguard/adguardhome", "v0.107.62"), c("family-api", "mace/family-api", "0.16.5"),
    c("meals-api", "mace/meals-api", "0.4.3"), c("dockerproxy", "tecnativa/docker-socket-proxy", "0.3.0"), c("syncthing", "syncthing/syncthing", "1.29.7"),
  ];
}

function dns(state) {
  if (state === "empty") return { num_dns_queries: 0, num_blocked_filtering: 0, avg_processing_time: 0 };
  return { num_dns_queries: 28463, num_blocked_filtering: 6120, avg_processing_time: 0.0123 };
}

/** { base, transport } – transport(url, init) → Promise<Response>. */
export function createMockTransport({ state = "" } = {}) {
  const transport = async (url) => {
    if (state === "loading") return new Promise(() => {});
    if (state === "offline") throw new TypeError("Failed to fetch");
    const now = Date.now();
    const path = new URL(url).pathname.replace(/^\/mock/, "");
    const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    if (path === `/api/status-page/${SLUG}`) return json(kuma(state, now).page);
    if (path === `/api/status-page/heartbeat/${SLUG}`) return json(kuma(state, now).beats);
    if (path === "/api/v1/results/latest") { const s = speed(state, now); return s.latest ? json(s.latest) : json({ message: "Not found" }, 404); }
    if (path === "/api/v1/results") return json(speed(state, now).list);
    if (path === "/api/containers") return json(wud(state));
    if (path === "/control/stats") return json(dns(state));
    return json({ message: "Not found" }, 404);
  };
  return { base: MOCK_BASE, transport };
}

/** Source settings that make every source "configured" for the mock. */
export const MOCK_CONFIG = {
  kuma: { url: MOCK_BASE, slug: SLUG }, speed: { url: MOCK_BASE, key: "mock" }, wud: { url: MOCK_BASE }, dns: { url: MOCK_BASE, user: "mock", pass: "mock" },
};
