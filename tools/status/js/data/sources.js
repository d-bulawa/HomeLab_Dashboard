// The four data sources. Every request goes through one transport (fetch-compatible), so the mock
// (data/mock.js) runs exactly this code. A source answers { state, data? }:
//   ok · unconfigured · insecure (https page, http address) · offline · auth · error
// Browsers only call other origins when the service allows it (CORS) or sits behind a reverse proxy on
// this origin: give a path such as "/status/kuma" instead of a full address in that case.

import { serviceBase } from "../../../shared/net.js";
import { normalizeKuma, normalizeSpeed, normalizeWud, normalizeDns } from "./normalize.js";

export class SourceError extends Error {
  constructor(kind, message) { super(message || kind); this.kind = kind; }
}

async function getJson(base, path, { headers = {}, transport = fetch, timeoutMs = 8000 } = {}) {
  const ctl = typeof AbortController === "function" ? new AbortController() : null;
  const timer = Number.isFinite(timeoutMs) && ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null;
  let res;
  try {
    res = await transport(base.http + path, { headers: { Accept: "application/json", "X-Requested-With": "XMLHttpRequest", ...headers }, credentials: "omit", signal: ctl?.signal });
  } catch (e) {
    throw new SourceError("offline", e?.message);
  } finally { if (timer) clearTimeout(timer); }
  if (res.status === 401 || res.status === 403) throw new SourceError("auth");
  if (res.status === 404) throw new SourceError("notfound");
  if (!res.ok) throw new SourceError("error", `HTTP ${res.status}`);
  try { return await res.json(); } catch { throw new SourceError("error", "Invalid JSON"); }
}

const basic = (u, p) => `Basic ${btoa(unescape(encodeURIComponent(`${u}:${p}`)))}`;

export const FETCHERS = {
  async kuma(cfg, opts) {
    const base = baseOf(cfg.url);
    const slug = encodeURIComponent(cfg.slug || "home");
    const [page, beats] = await Promise.all([getJson(base, `/api/status-page/${slug}`, opts), getJson(base, `/api/status-page/heartbeat/${slug}`, opts)]);
    return normalizeKuma(page, beats);
  },
  async speed(cfg, opts) {
    const base = baseOf(cfg.url);
    if (!cfg.key) throw new SourceError("unconfigured");
    const headers = { Authorization: `Bearer ${cfg.key}` };
    const [latest, list] = await Promise.all([
      getJson(base, "/api/v1/results/latest", { ...opts, headers }).catch((e) => { if (e.kind === "notfound") return null; throw e; }),
      getJson(base, "/api/v1/results?per_page=30", { ...opts, headers }),
    ]);
    return normalizeSpeed(latest, list);
  },
  async wud(cfg, opts) { return normalizeWud(await getJson(baseOf(cfg.url), "/api/containers", opts)); },
  async dns(cfg, opts) {
    const headers = cfg.user ? { Authorization: basic(cfg.user, cfg.pass || "") } : {};
    return normalizeDns(await getJson(baseOf(cfg.url), "/control/stats", { ...opts, headers }));
  },
};

function baseOf(url) {
  const base = serviceBase(url);
  if (!base) throw new SourceError("unconfigured");
  if (base.blocked) throw new SourceError("insecure");
  return base;
}

/** Load all sources in parallel; one failing source never blocks the others. */
export async function loadAll(config, { transport, timeoutMs } = {}) {
  const out = {};
  await Promise.all(Object.keys(FETCHERS).map(async (id) => {
    try {
      out[id] = { state: "ok", data: await FETCHERS[id](config[id] || {}, { transport, timeoutMs }) };
    } catch (e) {
      const kind = e instanceof SourceError ? e.kind : "error";
      out[id] = { state: kind === "notfound" ? "error" : kind, message: e?.message };
    }
  }));
  return out;
}
