// Rule-based training plan generator: offline and deterministic (same input → same plan). Pure, unit tested.
// Text is stored as L(text, vars) (English) and translated when shown or exported, so a stored plan follows the
// interface language. The optional AI refinement (backend) only adds a note on top of this plan.

export const L = (s, vars) => (vars ? { s, vars } : { s });

export const GOALS = ["10k", "muscle", "weight", "fitness"];
export const GOAL_LABEL = { "10k": L("Run a 10K"), muscle: L("Build Muscle"), weight: L("Lose Weight"), fitness: L("Stay Fit") };
export const FOCUS = ["arms", "chest", "back", "shoulders", "legs", "core"];
export const FOCUS_LABEL = { arms: L("Arms"), chest: L("Chest"), back: L("Back"), shoulders: L("Shoulders"), legs: L("Legs"), core: L("Core") };
export const DAY_OPTIONS = [2, 3, 4, 5];
export const WEEK_OPTIONS = [4, 8, 12];

// Exercises per focus (names are UI text).
const EXERCISES = {
  arms: [L("Biceps Curl"), L("Hammer Curl"), L("Triceps Dips"), L("Overhead Triceps Extension")],
  chest: [L("Bench Press"), L("Incline Dumbbell Press"), L("Push-Ups")],
  back: [L("Pull-Ups"), L("Bent-Over Row"), L("Lat Pulldown")],
  shoulders: [L("Shoulder Press"), L("Lateral Raise"), L("Face Pull")],
  legs: [L("Squat"), L("Romanian Deadlift"), L("Lunges"), L("Calf Raises")],
  core: [L("Plank"), L("Hanging Leg Raise"), L("Russian Twist")],
};
const FULL_BODY = [L("Squat"), L("Push-Ups"), L("Bent-Over Row"), L("Romanian Deadlift"), L("Plank")];
const RUNNER_STRENGTH = [L("Lunges"), L("Romanian Deadlift"), L("Calf Raises"), L("Plank"), L("Russian Twist")];

// Weekday offsets from Monday per number of training days; the last one is the long/key session.
const SLOTS = { 2: [1, 5], 3: [0, 2, 5], 4: [0, 1, 3, 5], 5: [0, 1, 3, 4, 6] };

const DAY = 86400000;
const pad = (n) => String(n).padStart(2, "0");
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseYmd = (s) => { const [y, m, d] = String(s).split("-").map(Number); return new Date(y, m - 1, d); };
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const r1 = (v) => Math.round(v * 2) / 2;          // half kilometres

/** Next Monday after `now` (today if it is Monday) as YYYY-MM-DD. */
export function nextMonday(now = new Date()) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + ((8 - d.getDay()) % 7));
  return ymd(d);
}

/** What the recent activities say about the current level (last four weeks). */
export function baseline(activities = [], now = Date.now()) {
  const recent = activities.filter((a) => now - new Date(a.start).getTime() <= 28 * DAY);
  const runs = recent.filter((a) => a.type === "run" && a.km);
  return {
    longRunKm: runs.length ? Math.max(...runs.map((a) => a.km)) : 0,
    weeklyRunKm: Math.round(runs.reduce((s, a) => s + a.km, 0) / 4),
    strengthPerWeek: Math.round((recent.filter((a) => a.type === "strength").length / 4) * 10) / 10,
    sessionsPerWeek: Math.round((recent.length / 4) * 10) / 10,
  };
}

/** Phase of week i (0-based) of n: every 4th week is lighter, the last one tapers (10K) or tests. */
export function phaseOf(i, n) {
  if (i === n - 1) return "final";
  if (i % 4 === 3) return "recovery";
  if (i < Math.ceil(n / 3)) return "base";
  return "build";
}
export const PHASE_LABEL = { base: L("Base"), build: L("Build"), recovery: L("Recovery"), final: L("Peak") };

// Progress 0..1 over the non-recovery weeks.
const progress = (i, n) => (n <= 1 ? 1 : i / (n - 1));

function strengthDose(phase) {
  if (phase === "recovery") return { sets: 2, reps: 10, note: L("Light weights, focus on clean form.") };
  if (phase === "base") return { sets: 3, reps: 12, note: L("Pick a weight that leaves two reps in reserve.") };
  if (phase === "build") return { sets: 4, reps: 10, note: L("Add weight once every set feels easy.") };
  return { sets: 4, reps: 8, note: L("Heaviest week: add weight once every set feels easy.") };
}
const exercisesFor = (names, dose) => names.map((name) => ({ name, sets: dose.sets, reps: dose.reps }));

// ── session builders per goal ───────────────────────────────────────────────
function tenK(i, n, days, base) {
  const phase = phaseOf(i, n), p = progress(i, n);
  const startLong = clamp(base.longRunKm || 5, 4, 10);
  let long = r1(startLong + (12 - startLong) * p);
  if (phase === "recovery") long = r1(long * 0.8);
  const easyMin = Math.round(30 + 15 * p) - (phase === "recovery" ? 5 : 0);
  const reps = p < 0.34 ? L("6 × 400 m at 5K pace, 90 s jog between") : p < 0.67 ? L("5 × 800 m at 10K pace, 2 min jog between") : L("4 × 1 km at 10K pace, 2 min jog between");
  const quality = i % 2 === 0
    ? { kind: "run", title: L("Intervals"), minutes: 45, detail: L("15 min warm-up, {reps}, 10 min cool-down", { reps }) }
    : { kind: "run", title: L("Tempo Run"), minutes: 40, detail: L("10 min easy, {min} min at comfortably hard pace, 10 min easy", { min: Math.round(12 + 10 * p) }) };
  const easy = { kind: "run", title: L("Easy Run"), minutes: easyMin, detail: L("{min} min relaxed, heart rate zone 2", { min: easyMin }) };
  const dose = strengthDose(phase);
  const strength = { kind: "strength", title: L("Strength for Runners"), minutes: 35, detail: L("Legs and core, {sets} × {reps}", { sets: dose.sets, reps: dose.reps }), exercises: exercisesFor(RUNNER_STRENGTH, dose) };
  const recovery = { kind: "run", title: L("Recovery Run"), minutes: 25, detail: L("25 min very easy, or walk if your legs are heavy") };
  const longRun = phase === "final"
    ? { kind: "run", title: L("10K Race or Time Trial"), minutes: 60, detail: L("Warm up 15 min, then run 10 km at an even pace") }
    : { kind: "run", title: L("Long Run"), minutes: Math.round(long * 6.5), detail: L("{km} km easy, finish relaxed", { km: long }) };
  if (phase === "final") { quality.detail = L("15 min warm-up, 3 × 1 km at 10K pace, 10 min cool-down"); quality.title = L("Intervals"); }
  const byDays = { 2: [easy, longRun], 3: [easy, quality, longRun], 4: [quality, easy, strength, longRun], 5: [quality, easy, strength, recovery, longRun] };
  return byDays[days];
}

function muscle(i, n, days, focus) {
  const phase = phaseOf(i, n), dose = strengthDose(phase);
  const groups = focus.length ? focus : ["arms"];
  const a = groups[0], b = groups[1] || groups[0];
  const focusA = { kind: "strength", title: L("Focus: {group}", { group: FOCUS_LABEL[a] }), minutes: 50, detail: dose.note, exercises: exercisesFor([...EXERCISES[a], ...(a === "legs" ? [] : [L("Squat")])], dose) };
  const focusB = { kind: "strength", title: L("Focus: {group}", { group: FOCUS_LABEL[b] }), minutes: 50, detail: dose.note, exercises: exercisesFor([...EXERCISES[b], ...(b === "back" ? [] : [L("Bent-Over Row")])], dose) };
  const full = { kind: "strength", title: L("Full Body"), minutes: 45, detail: dose.note, exercises: exercisesFor(FULL_BODY, dose) };
  const cardio = { kind: "cardio", title: L("Easy Cardio"), minutes: 30, detail: L("30 min bike, rowing or brisk walk to recover") };
  const byDays = { 2: [focusA, full], 3: [focusA, full, focusB], 4: [focusA, focusB, cardio, full], 5: [focusA, focusB, cardio, focusA, full] };
  return byDays[days];
}

function weight(i, n, days) {
  const phase = phaseOf(i, n), p = progress(i, n), dose = strengthDose(phase);
  const z2 = Math.round(30 + 20 * p) - (phase === "recovery" ? 10 : 0);
  const cardio = { kind: "cardio", title: L("Zone 2 Cardio"), minutes: z2, detail: L("{min} min in heart rate zone 2: brisk walk, bike or easy run", { min: z2 }) };
  const full = { kind: "strength", title: L("Full Body"), minutes: 45, detail: dose.note, exercises: exercisesFor(FULL_BODY, dose) };
  const hiit = i >= 2 && phase !== "recovery"
    ? { kind: "cardio", title: L("HIIT"), minutes: 25, detail: L("8 × 30 s hard, 90 s easy, plus warm-up and cool-down") }
    : { ...cardio };
  const longWalk = { kind: "cardio", title: L("Long Walk or Hike"), minutes: Math.round(60 + 30 * p), detail: L("Steady pace, you can still talk") };
  const byDays = { 2: [full, cardio], 3: [full, cardio, longWalk], 4: [full, cardio, hiit, longWalk], 5: [full, cardio, hiit, full, longWalk] };
  return byDays[days];
}

function fitness(i, n, days) {
  const phase = phaseOf(i, n), dose = strengthDose(phase);
  const easy = { kind: "run", title: L("Easy Run"), minutes: 35, detail: L("{min} min relaxed, heart rate zone 2", { min: 35 }) };
  const full = { kind: "strength", title: L("Full Body"), minutes: 45, detail: dose.note, exercises: exercisesFor(FULL_BODY, dose) };
  const mobility = { kind: "mobility", title: L("Mobility and Yoga"), minutes: 30, detail: L("Hips, hamstrings and upper back, slow and controlled") };
  const intervals = { kind: "cardio", title: L("Intervals"), minutes: 30, detail: L("6 × 1 min hard, 2 min easy, on bike, rower or running") };
  const long = { kind: "cardio", title: L("Long Endurance Session"), minutes: 75, detail: L("Ride, hike or run at an easy pace") };
  const byDays = { 2: [full, long], 3: [full, easy, long], 4: [full, intervals, mobility, long], 5: [full, easy, intervals, mobility, long] };
  return byDays[days];
}

/**
 * input: { goal, focus[], days 2..5, weeks, start "YYYY-MM-DD", time "HH:MM" }, base from baseline().
 * → { goal, focus, days, weeks: [{ no, phase, sessions: [{ date, time, kind, title, minutes, detail, exercises? }] }] }
 */
export function makePlan(input, base = baseline()) {
  const goal = GOALS.includes(input.goal) ? input.goal : "fitness";
  const days = DAY_OPTIONS.includes(Number(input.days)) ? Number(input.days) : 3;
  const n = clamp(Number(input.weeks) || 8, 1, 16);
  const focus = (input.focus || []).filter((f) => FOCUS.includes(f));
  const start = parseYmd(input.start || nextMonday());
  const monday = new Date(start);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const time = /^\d\d:\d\d$/.test(input.time || "") ? input.time : "18:00";
  const weeks = [];
  for (let i = 0; i < n; i++) {
    const list = goal === "10k" ? tenK(i, n, days, base) : goal === "muscle" ? muscle(i, n, days, focus) : goal === "weight" ? weight(i, n, days) : fitness(i, n, days);
    const sessions = [];
    SLOTS[days].forEach((off, k) => {
      const d = new Date(monday);
      d.setDate(d.getDate() + i * 7 + off);
      if (d < start) return;                                           // start mid-week: skip what is already over
      sessions.push({ date: ymd(d), time, ...structuredCloneSafe(list[k]) });
    });
    weeks.push({ no: i + 1, phase: phaseOf(i, n), sessions });
  }
  return { goal, focus, days, start: ymd(start), weeks };
}

const structuredCloneSafe = (x) => JSON.parse(JSON.stringify(x));

export const sessionCount = (plan) => plan.weeks.reduce((s, w) => s + w.sessions.length, 0);

// ── plans from the AI coach (custom goals) ─────────────────────────────────
const KINDS = ["run", "ride", "swim", "walk", "hike", "row", "yoga", "strength", "cardio", "mobility", "other"];
const PHASES = Object.keys(PHASE_LABEL);
const text = (x, max = 300) => (x && typeof x === "object" && typeof x.s === "string" ? x : String(x ?? "").trim().slice(0, max));

/**
 * Check and clean a plan the backend's LLM produced for a free-text goal, so the page never renders
 * unchecked data: known kinds and phases only, dates as YYYY-MM-DD, sane numbers, capped lengths.
 * Returns null when nothing usable is left. Missing dates are filled from the start date and weekday slots.
 */
export function normalizeCustomPlan(raw, input) {
  const weeksIn = Array.isArray(raw?.weeks) ? raw.weeks.slice(0, 16) : [];
  const start = parseYmd(input.start || nextMonday());
  const monday = new Date(start);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const time = /^\d\d:\d\d$/.test(input.time || "") ? input.time : "18:00";
  const weeks = weeksIn.map((w, i) => {
    const list = (Array.isArray(w?.sessions) ? w.sessions : []).slice(0, 7);
    const slots = SLOTS[clamp(list.length, 2, 5)] || [0, 1, 2, 3, 4, 5, 6];
    const sessions = list.map((s, k) => {
      let date = /^\d{4}-\d\d-\d\d$/.test(s?.date || "") ? s.date : null;
      if (!date) { const d = new Date(monday); d.setDate(d.getDate() + i * 7 + (slots[k] ?? k)); date = ymd(d); }
      const exercises = (Array.isArray(s?.exercises) ? s.exercises : []).slice(0, 10).map((e) => ({
        name: text(e?.name, 80), sets: clamp(Math.round(Number(e?.sets) || 0), 0, 10) || null, reps: Number.isFinite(Number(e?.reps)) ? clamp(Math.round(Number(e.reps)), 0, 100) || null : String(e?.reps ?? "").trim().slice(0, 12) || null,
        ...(Array.isArray(e?.steps) ? { steps: e.steps.slice(0, 5).map((x) => String(x).slice(0, 200)) } : {}),
      })).filter((e) => e.name && (typeof e.name !== "string" || e.name.length));
      return {
        date, time,
        kind: KINDS.includes(s?.kind) ? s.kind : "other",
        title: text(s?.title, 80) || L("Workout"),
        minutes: clamp(Math.round(Number(s?.minutes) || 30), 5, 300),
        detail: text(s?.detail),
        ...(exercises.length ? { exercises } : {}),
      };
    }).filter((s) => s.date >= ymd(start));
    return { no: i + 1, phase: PHASES.includes(w?.phase) ? w.phase : phaseOf(i, weeksIn.length), sessions };
  }).filter((w) => w.sessions.length);
  return weeks.length ? { goal: "custom", focus: [], days: Number(input.days) || 3, start: ymd(start), weeks } : null;
}
