// API payloads → the small models the UI draws. Pure functions, unit tested (tests/normalize.test.mjs).
// The payload shapes follow the services' documentation; they have NOT been checked against running
// instances yet (the NAS does not exist): verify each at go-live, see CLAUDE.md "Verification".

/** Uptime Kuma heartbeat status codes: 0 down, 1 up, 2 pending (retrying, shown as slow), 3 maintenance. */
const KUMA_STATUS = { 0: "down", 1: "up", 2: "slow", 3: "paused" };
const BEATS = 40;
const RANK = { down: 0, slow: 1, unknown: 2, paused: 3, up: 4 };

/**
 * Uptime Kuma public status page: GET /api/status-page/<slug> (publicGroupList) and
 * GET /api/status-page/heartbeat/<slug> (heartbeatList by monitor id, uptimeList "<id>_24").
 * → { monitors: [{ id, name, group, status, ping, uptime, beats: [{ s, at }] }] } sorted worst first.
 */
export function normalizeKuma(page, heartbeat) {
  const lists = heartbeat?.heartbeatList || {};
  const uptimes = heartbeat?.uptimeList || {};
  const monitors = [];
  for (const g of page?.publicGroupList || []) {
    for (const m of g.monitorList || []) {
      const beats = (lists[m.id] || []).slice(-BEATS).map((b) => ({ s: KUMA_STATUS[b.status] || "unknown", at: b.time, ping: b.ping ?? null }));
      const last = beats[beats.length - 1];
      const up = uptimes[`${m.id}_24`];
      monitors.push({
        id: String(m.id), name: m.name, group: g.name || "",
        status: last ? last.s : "unknown",
        ping: last && last.ping != null ? Math.round(last.ping) : null,
        uptime: typeof up === "number" ? up : null,
        beats,
      });
    }
  }
  monitors.sort((a, b) => RANK[a.status] - RANK[b.status] || a.name.localeCompare(b.name));
  return { monitors };
}

/** Bits per second → Mbit/s, one decimal. Prefers `<key>_bits`, otherwise treats `<key>` as bytes per second. */
export function toMbps(r, key) {
  const bits = r[`${key}_bits`] != null ? Number(r[`${key}_bits`]) : Number(r[key]) * 8;
  return Number.isFinite(bits) ? Math.round(bits / 1e5) / 10 : null;
}

/** Speedtest Tracker API v1: GET /api/v1/results/latest ({ data }) and GET /api/v1/results ({ data: [] }). */
export function normalizeSpeed(latest, list) {
  const one = (r) => ({ at: r.created_at || r.updated_at, down: toMbps(r, "download"), up: toMbps(r, "upload"), ping: r.ping != null ? Math.round(Number(r.ping) * 10) / 10 : null });
  const rows = (list?.data || []).map(one).filter((r) => r.at && r.down != null).sort((a, b) => new Date(a.at) - new Date(b.at));
  const last = latest?.data ? one(latest.data) : rows[rows.length - 1] || null;
  return { latest: last && last.down != null ? last : null, history: rows };
}

/** What's Up Docker: GET /api/containers → array of containers. */
export function normalizeWud(list) {
  const containers = (Array.isArray(list) ? list : []).map((c) => ({
    name: c.name, image: c.image?.name || "", current: c.image?.tag?.value || "",
    latest: c.result?.tag || null, outdated: !!c.updateAvailable,
  })).sort((a, b) => Number(b.outdated) - Number(a.outdated) || a.name.localeCompare(b.name));
  return { containers, outdated: containers.filter((c) => c.outdated).length };
}

/** AdGuard Home: GET /control/stats (avg_processing_time in seconds). */
export function normalizeDns(s) {
  const queries = Number(s?.num_dns_queries || 0), blocked = Number(s?.num_blocked_filtering || 0);
  return { queries, blocked, blockedShare: queries ? blocked / queries : 0, avgMs: Math.round(Number(s?.avg_processing_time || 0) * 1000) };
}

/** Overall verdict from all sources: { down, slow, missing, updates }. */
export function summarize(results) {
  const monitors = results.kuma?.state === "ok" ? results.kuma.data.monitors : [];
  return {
    down: monitors.filter((m) => m.status === "down"),
    slow: monitors.filter((m) => m.status === "slow"),
    missing: Object.values(results).filter((r) => r.state === "offline" || r.state === "auth" || r.state === "error" || r.state === "insecure").length,
    updates: results.wud?.state === "ok" ? results.wud.data.outdated : 0,
  };
}
