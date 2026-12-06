// Garmin Connect payloads (as the planned backend passes them through from python-garminconnect) → the
// tool's model. Pure, unit tested. Field names are from the library's examples and NOT yet checked against
// a real account: see CLAUDE.md "Endpoints and fields (unverified)".

import { zonesOf } from "./muscles.js";

// Garmin activityType.typeKey → category. Unknown keys fall back by substring, then "other".
const TYPES = {
  running: "run", trail_running: "run", treadmill_running: "run", track_running: "run", indoor_running: "run", virtual_run: "run",
  cycling: "ride", road_biking: "ride", mountain_biking: "ride", gravel_cycling: "ride", indoor_cycling: "ride", virtual_ride: "ride", e_bike_fitness: "ride",
  lap_swimming: "swim", open_water_swimming: "swim", swimming: "swim",
  walking: "walk", casual_walking: "walk", speed_walking: "walk",
  hiking: "hike", mountaineering: "hike",
  indoor_rowing: "row", rowing: "row",
  yoga: "yoga", pilates: "yoga", breathwork: "yoga", mobility: "yoga",
  strength_training: "strength",
  hiit: "cardio", indoor_cardio: "cardio", elliptical: "cardio", stair_climbing: "cardio", fitness_equipment: "cardio",
};
export function typeOf(typeKey) {
  const k = String(typeKey || "").toLowerCase();
  if (TYPES[k]) return TYPES[k];
  for (const [needle, cat] of [["run", "run"], ["cycl", "ride"], ["bik", "ride"], ["swim", "swim"], ["walk", "walk"], ["hik", "hike"], ["row", "row"], ["yoga", "yoga"], ["strength", "strength"]]) if (k.includes(needle)) return cat;
  return "other";
}

/** "2026-12-05 07:12:00" (Garmin local time, no zone) → ISO-like local string the Date parser reads as local. */
export function localTime(s) {
  if (!s) return null;
  const v = String(s).trim().replace(" ", "T");
  return /T\d\d:\d\d/.test(v) ? v.replace(/\.\d+$/, "") : null;
}

const round = (n, d = 0) => (n == null || !Number.isFinite(Number(n)) ? null : Math.round(Number(n) * 10 ** d) / 10 ** d);

/** Exercise sets (only active sets with a known category). Garmin weight is assumed in grams. */
export function normalizeSets(raw) {
  const list = Array.isArray(raw?.exerciseSets) ? raw.exerciseSets : Array.isArray(raw) ? raw : [];
  return list
    .filter((s) => (s.setType || "ACTIVE") === "ACTIVE")
    .map((s) => {
      const ex = (s.exercises || []).slice().sort((a, b) => (b.probability ?? 0) - (a.probability ?? 0))[0] || {};
      return { cat: String(ex.category || "").toUpperCase(), reps: s.repetitionCount ?? null, kg: s.weight != null ? round(s.weight / 1000, 1) : null };
    })
    .filter((s) => s.cat);
}

export function normalizeActivity(a) {
  const type = typeOf(a?.activityType?.typeKey);
  const act = {
    id: String(a.activityId ?? ""),
    name: String(a.activityName || "").trim(),
    type,
    start: localTime(a.startTimeLocal) || (a.startTimeGMT ? new Date(String(a.startTimeGMT).replace(" ", "T") + "Z").toISOString() : null),
    minutes: round((a.duration ?? a.movingDuration ?? 0) / 60) ?? 0,
    km: a.distance ? round(a.distance / 1000, 2) : null,
    kcal: round(a.calories),
    avgHr: round(a.averageHR),
    load: round(a.activityTrainingLoad),
    sets: normalizeSets(a.exerciseSets),   // merged in by the backend for strength sessions
  };
  act.zones = zonesOf(act);
  return act;
}

/** Newest first; entries without id or start are dropped. */
export function normalizeActivities(raw) {
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.activities) ? raw.activities : [];
  return list.map(normalizeActivity).filter((a) => a.id && a.start).sort((a, b) => (a.start < b.start ? 1 : -1));
}

/** Earned and in-progress badges. */
export function normalizeBadges(raw) {
  const one = (b) => ({
    id: String(b.badgeId ?? b.badgeKey ?? b.badgeName),
    name: String(b.badgeName || ""),
    category: b.badgeCategoryId ?? null,
    earned: b.badgeEarnedDate ? localTime(b.badgeEarnedDate) || b.badgeEarnedDate : null,
    times: b.badgeEarnedNumber ?? null,
    points: b.badgePoints ?? null,
    progress: b.badgeProgressValue ?? null,
    target: b.badgeTargetValue ?? null,
  });
  const earned = (raw?.earned || []).map(one).filter((b) => b.name).sort((a, b) => (String(a.earned) < String(b.earned) ? 1 : -1));
  const inProgress = (raw?.inProgress || []).map(one).filter((b) => b.name && b.target);
  return { earned, inProgress };
}

// Personal record typeId → key. Assumed mapping, see CLAUDE.md.
export const RECORD_TYPES = { 1: "km1", 3: "km5", 4: "km10", 7: "longestRun", 8: "longestRide" };
export function normalizeRecords(raw) {
  const out = {};
  for (const r of Array.isArray(raw) ? raw : []) {
    const key = RECORD_TYPES[r.typeId];
    if (!key || r.value == null) continue;
    out[key] = { value: Number(r.value), at: localTime(r.prStartTimeLocalFormatted) || localTime(r.prStartTimeGmtFormatted) || null, activityId: r.activityId != null ? String(r.activityId) : null };
  }
  return out;
}

/** Today's daily summary (get_stats). */
export function normalizeDaily(raw) {
  if (!raw || typeof raw !== "object") return null;
  return {
    steps: raw.totalSteps ?? null,
    stepGoal: raw.dailyStepGoal ?? null,
    restingHr: raw.restingHeartRate ?? null,
    bodyBattery: raw.bodyBatteryMostRecentValue ?? null,
    stress: raw.averageStressLevel ?? null,
  };
}

/** Sums of a list of activities. */
export function totals(list) {
  return list.reduce((s, a) => ({ count: s.count + 1, minutes: s.minutes + (a.minutes || 0), km: s.km + (a.km || 0), kcal: s.kcal + (a.kcal || 0) }), { count: 0, minutes: 0, km: 0, kcal: 0 });
}

/** Monday 00:00 (local) of the week containing d. */
export function weekStart(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}

/** Consecutive weeks (ending with the current or the last full week) with at least `min` activities. */
export function weekStreak(list, { now = Date.now(), min = 3 } = {}) {
  const counts = new Map();
  for (const a of list) { const k = weekStart(a.start).getTime(); counts.set(k, (counts.get(k) || 0) + 1); }
  let w = weekStart(now), n = 0;
  if ((counts.get(w.getTime()) || 0) < min) w.setDate(w.getDate() - 7);   // the current week may still fill up
  while ((counts.get(w.getTime()) || 0) >= min) { n++; w.setDate(w.getDate() - 7); }
  return n;
}
