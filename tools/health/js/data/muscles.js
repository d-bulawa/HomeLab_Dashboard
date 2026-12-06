// Muscle zones of the body heatmap and how activities load them. Pure, unit tested.
// Endurance activities map by activity type; strength sessions by the exercise categories Garmin
// records per set (get_activity_exercise_sets). Weights are a rough share of the effort (0..1), not physiology.

export const ZONES = ["shoulders", "chest", "biceps", "triceps", "forearms", "core", "upperBack", "lowerBack", "glutes", "quads", "hamstrings", "calves"];

// English labels (translated where they are shown).
export const ZONE_LABEL = {
  shoulders: "Shoulders", chest: "Chest", biceps: "Biceps", triceps: "Triceps", forearms: "Forearms", core: "Core",
  upperBack: "Upper Back", lowerBack: "Lower Back", glutes: "Glutes", quads: "Quads", hamstrings: "Hamstrings", calves: "Calves",
};

// Activity category (see normalize.js typeOf) → zone weights.
export const TYPE_ZONES = {
  run: { calves: 1, quads: 0.8, hamstrings: 0.6, glutes: 0.6, core: 0.3 },
  ride: { quads: 1, glutes: 0.5, calves: 0.4, hamstrings: 0.3 },
  swim: { shoulders: 1, upperBack: 0.8, triceps: 0.5, chest: 0.4, core: 0.4 },
  walk: { calves: 0.5, quads: 0.4, glutes: 0.3 },
  hike: { quads: 0.8, glutes: 0.7, calves: 0.7, hamstrings: 0.4, core: 0.2 },
  row: { upperBack: 1, quads: 0.6, biceps: 0.4, lowerBack: 0.4, forearms: 0.3, core: 0.3 },
  yoga: { core: 0.5, lowerBack: 0.4, hamstrings: 0.4, shoulders: 0.3 },
  cardio: { quads: 0.6, core: 0.5, glutes: 0.4, calves: 0.4, shoulders: 0.3, chest: 0.2 },
  strength: { chest: 0.4, upperBack: 0.4, shoulders: 0.4, quads: 0.4, glutes: 0.4, core: 0.4, biceps: 0.3, triceps: 0.3, hamstrings: 0.3 },
  other: {},
};

// Garmin exercise categories (exerciseSets[].exercises[].category) → zone weights. Unverified naming, see CLAUDE.md.
export const EXERCISE_ZONES = {
  BENCH_PRESS: { chest: 1, triceps: 0.6, shoulders: 0.4 },
  PUSH_UP: { chest: 0.8, triceps: 0.5, shoulders: 0.4, core: 0.2 },
  FLYE: { chest: 1, shoulders: 0.3 },
  CURL: { biceps: 1, forearms: 0.4 },
  TRICEPS_EXTENSION: { triceps: 1 },
  SHOULDER_PRESS: { shoulders: 1, triceps: 0.5 },
  LATERAL_RAISE: { shoulders: 1 },
  ROW: { upperBack: 1, biceps: 0.5, forearms: 0.3 },
  PULL_UP: { upperBack: 1, biceps: 0.6, forearms: 0.4 },
  SQUAT: { quads: 1, glutes: 0.8, hamstrings: 0.4, core: 0.3 },
  DEADLIFT: { hamstrings: 1, glutes: 1, lowerBack: 0.8, forearms: 0.3 },
  LUNGE: { quads: 1, glutes: 0.8, hamstrings: 0.3 },
  HIP_RAISE: { glutes: 1, hamstrings: 0.6 },
  CALF_RAISE: { calves: 1 },
  PLANK: { core: 1, shoulders: 0.3 },
  CRUNCH: { core: 1 },
  SIT_UP: { core: 1 },
  HYPEREXTENSION: { lowerBack: 1, glutes: 0.4 },
  SHRUG: { upperBack: 0.8, forearms: 0.3 },
};

/** Zone weights of one normalized activity (strength: from its sets if there are any). */
export function zonesOf(act) {
  const sets = (act.sets || []).filter((s) => EXERCISE_ZONES[s.cat]);
  if (act.type !== "strength" || !sets.length) return { ...(TYPE_ZONES[act.type] || {}) };
  const sum = {};
  for (const s of sets) for (const [z, w] of Object.entries(EXERCISE_ZONES[s.cat])) sum[z] = (sum[z] || 0) + w;
  const max = Math.max(...Object.values(sum));
  for (const z of Object.keys(sum)) sum[z] = Math.round((sum[z] / max) * 100) / 100;
  return sum;
}

const DAY = 86400000;
export const HALF_LIFE_DAYS = 14;

/**
 * Training load per zone over the last `days` days: minutes × weight, halved every HALF_LIFE_DAYS.
 * level 0 = untouched, 1..4 relative to the most trained zone.
 */
export function heat(activities, { now = Date.now(), days = 28 } = {}) {
  const from = now - days * DAY;
  const score = Object.fromEntries(ZONES.map((z) => [z, 0]));
  for (const a of activities) {
    const at = new Date(a.start).getTime();
    if (!(at >= from && at <= now)) continue;
    const decay = Math.pow(0.5, (now - at) / DAY / HALF_LIFE_DAYS);
    for (const [z, w] of Object.entries(a.zones || zonesOf(a))) if (z in score) score[z] += (a.minutes || 0) * w * decay;
  }
  const max = Math.max(0, ...Object.values(score));
  const zones = {};
  for (const z of ZONES) {
    const s = score[z];
    zones[z] = { score: Math.round(s), level: s <= 0 || !max ? 0 : Math.min(4, 1 + Math.floor((s / max) * 4 - 1e-9)) };
  }
  return { zones, max: Math.round(max) };
}
