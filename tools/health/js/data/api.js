// Client of the planned backend container "health-api" (python-garminconnect behind a small HTTP API; not
// built yet, contract in CLAUDE.md). Every request goes through one transport (fetch-compatible), so the
// mock (data/mock.js) runs exactly this code. loadAll answers { state, data? }:
//   ok · unconfigured · insecure (https page, http address) · offline · auth · login (backend has no Garmin
//   session) · error
// The browser only holds the backend address and an optional access token (hl-api-url, hl-api-key);
// the Garmin login lives in the backend.

import { serviceBase } from "../../../shared/net.js";
import { normalizeActivities, normalizeBadges, normalizeRecords, normalizeDaily } from "./normalize.js";

export class ApiError extends Error {
  constructor(kind, message) { super(message || kind); this.kind = kind; }
}

export const HISTORY_DAYS = 42;

const ymd = (d) => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; };

export function createClient(cfg, { transport = fetch, timeoutMs = 10000 } = {}) {
  const base = serviceBase(cfg.url);
  async function call(path, { method = "GET", body } = {}) {
    if (!base) throw new ApiError("unconfigured");
    if (base.blocked) throw new ApiError("insecure");
    const ctl = typeof AbortController === "function" ? new AbortController() : null;
    const timer = Number.isFinite(timeoutMs) && ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null;
    const headers = { Accept: "application/json", "X-Requested-With": "XMLHttpRequest" };
    if (cfg.key) headers.Authorization = `Bearer ${cfg.key}`;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    let res;
    try {
      res = await transport(base.http + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), credentials: "omit", signal: ctl?.signal });
    } catch (e) {
      throw new ApiError("offline", e?.message);
    } finally { if (timer) clearTimeout(timer); }
    if (res.status === 401 || res.status === 403) throw new ApiError("auth");
    if (res.status === 409) throw new ApiError("login");          // backend up, Garmin session missing or expired
    if (!res.ok) throw new ApiError("error", `HTTP ${res.status}`);
    try { return await res.json(); } catch { throw new ApiError("error", "Invalid JSON"); }
  }
  return {
    status: () => call("/api/status"),
    activities: (now = Date.now()) => call(`/api/activities?start=${ymd(now - HISTORY_DAYS * 86400000)}&end=${ymd(now)}`),
    badges: () => call("/api/badges"),
    records: () => call("/api/records"),
    daily: (now = Date.now()) => call(`/api/daily?date=${ymd(now)}`),
    refine: (body) => call("/api/coach/refine", { method: "POST", body }),
    plan: (body) => call("/api/coach/plan", { method: "POST", body }),
  };
}

/**
 * Load everything the three tabs need. Activities decide the state; badges, records and the daily summary
 * are optional (a failing one is just missing).
 */
export async function loadAll(client, { now = Date.now() } = {}) {
  try {
    const [status, acts, badges, records, daily] = await Promise.all([
      client.status(),
      client.activities(now),
      client.badges().catch(() => null),
      client.records().catch(() => null),
      client.daily(now).catch(() => null),
    ]);
    if (status?.garmin === "login") throw new ApiError("login");
    return {
      state: "ok",
      data: {
        llm: status?.llm === true,
        activities: normalizeActivities(acts),
        badges: normalizeBadges(badges || {}),
        records: normalizeRecords(records || []),
        daily: normalizeDaily(daily),
      },
    };
  } catch (e) {
    return { state: e instanceof ApiError ? e.kind : "error", message: e?.message };
  }
}
