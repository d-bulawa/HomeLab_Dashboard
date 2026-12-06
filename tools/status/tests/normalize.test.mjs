// Payload → model tests. The payloads follow the services' documentation (not yet checked against running instances).
import { test } from "node:test";
globalThis.location ??= new URL("https://dashboard.example/");   // sources.js resolves addresses against the page origin
import assert from "node:assert/strict";
import { normalizeKuma, normalizeSpeed, normalizeWud, normalizeDns, summarize, toMbps } from "../js/data/normalize.js";
import { createMockTransport, MOCK_CONFIG } from "../js/data/mock.js";
import { loadAll } from "../js/data/sources.js";

test("Kuma: last heartbeat decides the status, worst first, uptime from <id>_24", () => {
  const page = { publicGroupList: [{ name: "Net", monitorList: [{ id: 1, name: "B" }, { id: 2, name: "A" }, { id: 3, name: "C" }] }] };
  const beats = { heartbeatList: { 1: [{ status: 1, time: "t", ping: 10.4 }], 2: [{ status: 1, time: "t" }, { status: 0, time: "t2" }], 3: [{ status: 2, time: "t", ping: 900 }] }, uptimeList: { "1_24": 0.9991 } };
  const { monitors } = normalizeKuma(page, beats);
  assert.deepEqual(monitors.map((m) => [m.name, m.status]), [["A", "down"], ["C", "slow"], ["B", "up"]]);
  assert.equal(monitors.find((m) => m.name === "B").ping, 10);
  assert.equal(monitors.find((m) => m.name === "B").uptime, 0.9991);
  assert.equal(monitors.find((m) => m.name === "A").uptime, null);
});

test("Kuma: a monitor without heartbeats is unknown; 40 beats at most", () => {
  const page = { publicGroupList: [{ name: "x", monitorList: [{ id: 1, name: "A" }, { id: 2, name: "B" }] }] };
  const many = Array.from({ length: 90 }, () => ({ status: 1, time: "t" }));
  const { monitors } = normalizeKuma(page, { heartbeatList: { 2: many }, uptimeList: {} });
  assert.equal(monitors.find((m) => m.name === "A").status, "unknown");
  assert.equal(monitors.find((m) => m.name === "B").beats.length, 40);
});

test("speed: bits preferred, bytes×8 otherwise, history oldest first", () => {
  assert.equal(toMbps({ download_bits: 250_000_000 }, "download"), 250);
  assert.equal(toMbps({ download: 31_250_000 }, "download"), 250);
  const s = normalizeSpeed({ data: { created_at: "2026-12-06T10:00:00Z", download_bits: 200e6, upload_bits: 40e6, ping: 12.34 } },
    { data: [{ created_at: "2026-12-06T10:00:00Z", download_bits: 200e6 }, { created_at: "2026-12-05T10:00:00Z", download_bits: 100e6 }] });
  assert.deepEqual(s.latest, { at: "2026-12-06T10:00:00Z", down: 200, up: 40, ping: 12.3 });
  assert.deepEqual(s.history.map((r) => r.down), [100, 200]);
  assert.equal(normalizeSpeed(null, { data: [] }).latest, null);
});

test("WUD: outdated containers first", () => {
  const w = normalizeWud([
    { name: "b", image: { name: "x/b", tag: { value: "1" } }, updateAvailable: false },
    { name: "a", image: { name: "x/a", tag: { value: "1" } }, updateAvailable: true, result: { tag: "2" } },
  ]);
  assert.equal(w.outdated, 1);
  assert.deepEqual(w.containers.map((c) => [c.name, c.current, c.latest]), [["a", "1", "2"], ["b", "1", null]]);
  assert.deepEqual(normalizeWud(null), { containers: [], outdated: 0 });
});

test("DNS: share and milliseconds", () => {
  assert.deepEqual(normalizeDns({ num_dns_queries: 200, num_blocked_filtering: 50, avg_processing_time: 0.0125 }), { queries: 200, blocked: 50, blockedShare: 0.25, avgMs: 13 });
  assert.equal(normalizeDns({}).blockedShare, 0);
});

test("mock server through the real sources: default, down, empty, offline", async () => {
  const run = (state) => loadAll(MOCK_CONFIG, { transport: createMockTransport({ state }).transport, timeoutMs: Infinity });
  const ok = await run("");
  assert.deepEqual(Object.values(ok).map((r) => r.state), ["ok", "ok", "ok", "ok"]);
  assert.equal(summarize(ok).down.length, 0);
  assert.equal(summarize(ok).slow.length, 1);
  assert.ok(summarize(ok).updates > 0);
  assert.equal(summarize(await run("down")).down.length, 1);
  const empty = await run("empty");
  assert.equal(empty.kuma.data.monitors.length, 0);
  assert.equal(empty.speed.data.latest, null);
  assert.equal(empty.dns.data.queries, 0);
  const off = await run("offline");
  assert.deepEqual(Object.values(off).map((r) => r.state), ["offline", "offline", "offline", "offline"]);
});

test("unconfigured sources and https pages", async () => {
  const r = await loadAll({ kuma: { url: "" }, speed: { url: "", key: "" }, wud: { url: "" }, dns: { url: "" } }, { transport: async () => { throw new Error("no call expected"); } });
  assert.deepEqual(Object.values(r).map((x) => x.state), ["unconfigured", "unconfigured", "unconfigured", "unconfigured"]);
});
