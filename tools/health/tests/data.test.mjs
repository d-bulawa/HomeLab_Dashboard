// Garmin payload → model, heatmap, and the mock through the real client. Payload shapes follow the
// python-garminconnect examples (not yet checked against a real account).
import { test } from "node:test";
import assert from "node:assert/strict";
globalThis.location ??= new URL("https://dashboard.example/");   // net.js resolves addresses against the page origin
import { normalizeActivity, normalizeActivities, normalizeBadges, normalizeRecords, normalizeDaily, typeOf, weekStreak, totals } from "../js/data/normalize.js";
import { zonesOf, heat, ZONES } from "../js/data/muscles.js";
import { createMockTransport, MOCK_CONFIG } from "../js/data/mock.js";
import { createClient, loadAll } from "../js/data/api.js";

const NOW = new Date(2026, 11, 6, 20, 0).getTime();   // Sunday evening

test("typeOf: known keys, substrings, fallback", () => {
  assert.equal(typeOf("trail_running"), "run");
  assert.equal(typeOf("indoor_cycling"), "ride");
  assert.equal(typeOf("open_water_swimming"), "swim");
  assert.equal(typeOf("strength_training"), "strength");
  assert.equal(typeOf("ultra_run_fancy"), "run");
  assert.equal(typeOf("golf"), "other");
});

test("activity: units, local time, zones from type", () => {
  const a = normalizeActivity({ activityId: 7, activityName: " Isar ", startTimeLocal: "2026-12-05 07:12:00", activityType: { typeKey: "running" }, duration: 2712.4, distance: 7420.5, calories: 512, averageHR: 148.6, activityTrainingLoad: 61.2 });
  assert.deepEqual([a.id, a.name, a.type, a.start, a.minutes, a.km, a.kcal, a.avgHr], ["7", "Isar", "run", "2026-12-05T07:12:00", 45, 7.42, 512, 149]);
  assert.equal(a.zones.calves, 1);
});

test("strength: zones from exercise sets (rest sets ignored, grams → kg), normalised to 1", () => {
  const set = (category, reps, g) => ({ setType: "ACTIVE", repetitionCount: reps, weight: g, exercises: [{ category, probability: 90 }, { category: "PLANK", probability: 5 }] });
  const a = normalizeActivity({ activityId: 1, startTimeLocal: "2026-12-01 18:00:00", activityType: { typeKey: "strength_training" }, duration: 3000,
    exerciseSets: [set("CURL", 12, 14000), { setType: "REST", exercises: [] }, set("CURL", 10, 16000), set("BENCH_PRESS", 8, 60000)] });
  assert.equal(a.sets.length, 3);
  assert.deepEqual(a.sets[0], { cat: "CURL", reps: 12, kg: 14 });
  assert.equal(a.zones.biceps, 1);
  assert.ok(a.zones.chest > 0 && a.zones.chest < 1);
  assert.equal(zonesOf({ type: "strength", sets: [] }).chest, 0.4);   // no sets: generic full body
});

test("activities: newest first, broken entries dropped", () => {
  const list = normalizeActivities([
    { activityId: 1, startTimeLocal: "2026-12-01 07:00:00", activityType: { typeKey: "running" }, duration: 600 },
    { activityId: 2, startTimeLocal: "2026-12-03 07:00:00", activityType: { typeKey: "running" }, duration: 600 },
    { activityName: "no id", startTimeLocal: "2026-12-03 07:00:00" },
    { activityId: 3 },
  ]);
  assert.deepEqual(list.map((a) => a.id), ["2", "1"]);
});

test("badges, records, daily", () => {
  const b = normalizeBadges({ earned: [{ badgeId: 1, badgeName: "A", badgeEarnedDate: "2026-01-01T08:00:00.0" }, { badgeId: 2, badgeName: "B", badgeEarnedDate: "2026-06-01 08:00:00" }], inProgress: [{ badgeId: 3, badgeName: "C", badgeProgressValue: 4, badgeTargetValue: 10 }, { badgeId: 4, badgeName: "D" }] });
  assert.deepEqual(b.earned.map((x) => x.name), ["B", "A"]);
  assert.deepEqual(b.inProgress.map((x) => [x.name, x.progress, x.target]), [["C", 4, 10]]);
  const r = normalizeRecords([{ typeId: 3, value: 1468, activityId: 9 }, { typeId: 99, value: 1 }]);
  assert.deepEqual(Object.keys(r), ["km5"]);
  assert.equal(r.km5.value, 1468);
  assert.equal(normalizeDaily({ totalSteps: 10, restingHeartRate: 50 }).steps, 10);
  assert.equal(normalizeDaily(null), null);
});

test("heat: recent and long sessions weigh more; levels 0..4; outside the period ignored", () => {
  const day = 86400000;
  const acts = [
    { start: new Date(NOW - 1 * day).toISOString(), minutes: 60, zones: { quads: 1, calves: 0.2 } },
    { start: new Date(NOW - 20 * day).toISOString(), minutes: 60, zones: { chest: 1 } },
    { start: new Date(NOW - 40 * day).toISOString(), minutes: 600, zones: { biceps: 1 } },
  ];
  const h2 = heat(acts, { now: NOW, days: 28 });
  assert.equal(h2.zones.quads.level, 4);
  assert.ok(h2.zones.chest.level >= 1 && h2.zones.chest.level < 4);
  assert.equal(h2.zones.biceps.level, 0);
  assert.equal(h2.zones.calves.level, 1);
  assert.deepEqual(Object.keys(h2.zones), ZONES);
  assert.equal(heat([], { now: NOW }).max, 0);
});

test("weekStreak and totals", () => {
  const at = (y, m, d) => new Date(y, m, d, 8).toISOString();
  const three = (y, m, d) => [0, 1, 2].map((k) => ({ start: at(y, m, d + k), minutes: 30, km: 5 }));
  const list = [...three(2026, 10, 23), ...three(2026, 10, 30), ...three(2026, 11, 1), { start: at(2026, 11, 3), minutes: 10 }];
  // Weeks of 23 Nov and 30 Nov have ≥3 (30 Nov week: 30 Nov, 1–3 Dec); the current week (from 30 Nov) counts once.
  assert.equal(weekStreak(list, { now: NOW }), 2);
  assert.deepEqual(totals(list.slice(0, 2)), { count: 2, minutes: 60, km: 10, kcal: 0 });
});

test("mock through the real client: ok, empty, offline, login", async () => {
  const run = async (state) => loadAll(createClient(MOCK_CONFIG, { transport: createMockTransport({ state, now: NOW }).transport, timeoutMs: Infinity }), { now: NOW });
  const ok = await run("");
  assert.equal(ok.state, "ok");
  assert.ok(ok.data.activities.length > 20);
  assert.ok(ok.data.activities.some((a) => a.type === "strength" && a.sets.length));
  assert.equal(ok.data.llm, true);
  assert.ok(ok.data.badges.earned.length && ok.data.records.km5);
  assert.ok(heat(ok.data.activities, { now: NOW, days: 28 }).max > 0);
  const empty = await run("empty");
  assert.equal(empty.state, "ok");
  assert.equal(empty.data.activities.length, 0);
  assert.equal((await run("offline")).state, "offline");
  assert.equal((await run("login")).state, "login");
  const refine = await createClient(MOCK_CONFIG, { transport: createMockTransport({ now: NOW }).transport }).refine({ lang: "de" });
  assert.match(refine.note, /Beispielantwort/);
});

test("client: unconfigured and mixed content", async () => {
  assert.equal((await loadAll(createClient({ url: "" }))).state, "unconfigured");
  assert.equal((await loadAll(createClient({ url: "http://192.168.178.20:8790" }))).state, "insecure");   // page is https here
});
