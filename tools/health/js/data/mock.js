// A fake health-api for ?mock=1 and the Pages demo: a fetch-compatible transport that answers the same
// endpoints with Garmin-shaped payloads, so api.js and normalize.js run unchanged. Sample data only,
// seeded by calendar day (stable within a day, about six weeks of training).
// ?state=empty (account without activities) | loading (never answers) | offline (backend unreachable) | login (no Garmin session).

import { makePlan } from "../coach/plan.js";

export const MOCK_BASE = "/mock";
export const MOCK_CONFIG = { url: MOCK_BASE, key: "" };

function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const pad = (n) => String(n).padStart(2, "0");
const garminLocal = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
const dayNo = (d) => Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);

const set = (category, reps, kg) => ({ setType: "ACTIVE", repetitionCount: reps, weight: kg * 1000, exercises: [{ category, name: null, probability: 96 }] });
const rest = () => ({ setType: "REST", repetitionCount: null, weight: null, exercises: [] });
const block = (cat, n, reps, kg) => Array.from({ length: n }, () => [set(cat, reps, kg), rest()]).flat();
const UPPER = [...block("BENCH_PRESS", 4, 8, 60), ...block("ROW", 4, 10, 50), ...block("SHOULDER_PRESS", 3, 10, 30), ...block("CURL", 3, 12, 14), ...block("TRICEPS_EXTENSION", 3, 12, 20), ...block("PLANK", 2, 1, 0)];
const LOWER = [...block("SQUAT", 4, 8, 80), ...block("DEADLIFT", 3, 6, 90), ...block("LUNGE", 3, 10, 20), ...block("CALF_RAISE", 3, 15, 40), ...block("CRUNCH", 3, 20, 0)];

// Monday = 0 … Sunday = 6: what a typical week looks like. Alternatives by week parity.
const PLAN = {
  0: ["strength_training", "Gym: Upper", 55, UPPER],
  1: ["running", "Isar Easy Run", 42, null, 7.4],
  2: ["lap_swimming", "Pool Laps", 40, null, 1.6],
  3: ["running", "Track Intervals", 48, null, 8.1],
  4: ["strength_training", "Gym: Lower", 50, LOWER],
  5: ["running", "Long Run", 78, null, 13.2],
  6: ["yoga", "Evening Yoga", 30, null],
};
const ALT = { 5: ["road_biking", "Lake Ride", 115, null, 46.5], 2: ["hiking", "Hill Hike", 150, null, 9.8] };

export function activities(now = new Date()) {
  const out = [];
  for (let back = 41; back >= 0; back--) {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - back);
    const n = dayNo(d), r = rng(n * 2654435761);
    const wd = (d.getDay() + 6) % 7;
    const odd = Math.floor(n / 7) % 2 === 1;
    let p = (odd && ALT[wd]) || PLAN[wd];
    if (r() < 0.18) continue;                       // skipped day
    if (wd === 6 && r() < 0.5) continue;            // yoga only every other Sunday or so
    const hour = wd >= 5 ? 9 : wd === 0 || wd === 4 ? 18 : 7;
    d.setHours(hour, Math.floor(r() * 50), 0, 0);
    if (d > now) continue;                          // not later today
    const [typeKey, name, min, sets, km] = p;
    const minutes = Math.round(min * (0.88 + r() * 0.24));
    const dist = km ? Math.round(km * (minutes / min) * 1000) : null;
    out.push({
      activityId: 18000000000 + n,
      activityName: name,
      startTimeLocal: garminLocal(d),
      activityType: { typeKey },
      duration: minutes * 60 + Math.floor(r() * 60),
      distance: dist,
      calories: Math.round(minutes * (typeKey === "yoga" ? 3.2 : typeKey.includes("strength") ? 6 : 10.5)),
      averageHR: Math.round((typeKey === "yoga" ? 92 : typeKey.includes("strength") ? 118 : 142) + r() * 12),
      activityTrainingLoad: Math.round(minutes * (typeKey === "yoga" ? 0.4 : 1.4) + r() * 10),
      ...(sets ? { exerciseSets: sets } : {}),
    });
  }
  return out.reverse();                             // Garmin lists newest first
}

function badges(now) {
  const ago = (days) => garminLocal(new Date(now.getTime() - days * 86400000));
  const b = (badgeId, badgeName, badgeCategoryId, days, badgePoints, badgeEarnedNumber = 1) => ({ badgeId, badgeName, badgeCategoryId, badgeEarnedDate: ago(days), badgePoints, badgeEarnedNumber });
  const p = (badgeId, badgeName, badgeCategoryId, badgeProgressValue, badgeTargetValue) => ({ badgeId, badgeName, badgeCategoryId, badgeProgressValue, badgeTargetValue, badgeEarnedDate: null });
  return {
    earned: [
      b(101, "First 5K", 1, 300, 4), b(102, "10K Club", 1, 120, 8), b(103, "Early Riser", 9, 9, 2, 14), b(104, "Weekend Warrior", 9, 2, 2, 6),
      b(105, "100 km Month", 1, 37, 8, 3), b(106, "Strength Starter", 7, 210, 2), b(107, "Pool Regular", 3, 18, 4), b(108, "Step Goal Streak", 5, 5, 4, 2),
    ],
    inProgress: [p(201, "500 km Year", 1, 412, 500), p(202, "Century Ride", 2, 68, 100), p(203, "Consistency Champ", 9, 9, 12)],
  };
}

function records(now) {
  const at = (days) => garminLocal(new Date(now.getTime() - days * 86400000));
  return [
    { typeId: 1, value: 262.4, activityId: 17999999001, prStartTimeLocalFormatted: at(33) },
    { typeId: 3, value: 1468.0, activityId: 17999999002, prStartTimeLocalFormatted: at(61) },
    { typeId: 4, value: 3104.0, activityId: 17999999003, prStartTimeLocalFormatted: at(120) },
    { typeId: 7, value: 16420.0, activityId: 17999999004, prStartTimeLocalFormatted: at(26) },
    { typeId: 8, value: 72350.0, activityId: 17999999005, prStartTimeLocalFormatted: at(90) },
  ];
}

const daily = () => ({ totalSteps: 8432, dailyStepGoal: 10000, restingHeartRate: 52, bodyBatteryMostRecentValue: 68, averageStressLevel: 27 });

// Canned answer of the optional AI refinement (the real one comes from an LLM in the backend).
const NOTES = {
  en: "Sample answer: the plan fits your goal. Keep the easy sessions really easy, and move a session rather than skip it when the week gets busy.",
  de: "Beispielantwort: Der Plan passt zum Ziel. Die lockeren Einheiten wirklich locker halten und eine Einheit lieber verschieben als ausfallen lassen, wenn die Woche voll wird.",
};

const NOTES_PLAN = {
  en: "Sample answer for \"{goal}\": this demo builds the plan from rules. With the backend, an AI writes it for your exact goal.",
  de: "Beispielantwort für \"{goal}\": Diese Demo baut den Plan nach Regeln. Mit dem Backend schreibt ihn eine KI für genau dieses Ziel.",
};

const json = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

export function createMockTransport({ state = "", now: fixed } = {}) {
  const transport = async (url, init = {}) => {
    if (state === "loading") return new Promise(() => {});
    if (state === "offline") throw new TypeError("Failed to fetch");
    const now = fixed ? new Date(fixed) : new Date();
    const u = new URL(url, "http://mock.local");
    const path = u.pathname.replace(/^.*?\/api\//, "/api/");
    await new Promise((r) => setTimeout(r, 120));
    if (path === "/api/status") return json({ garmin: state === "login" ? "login" : "ok", llm: true, version: "mock" });
    if (state === "login") return json({ error: "garmin login required" }, 409);
    if (path === "/api/activities") return json(state === "empty" ? [] : activities(now));
    if (path === "/api/badges") return json(state === "empty" ? { earned: [], inProgress: [] } : badges(now));
    if (path === "/api/records") return json(state === "empty" ? [] : records(now));
    if (path === "/api/daily") return json(state === "empty" ? {} : daily());
    if (path === "/api/coach/refine" && init.method === "POST") {
      const body = JSON.parse(init.body || "{}");
      return json({ note: NOTES[body.lang] || NOTES.en });
    }
    if (path === "/api/coach/plan" && init.method === "POST") {
      // Stand-in for the LLM: a rule-based plan that roughly matches the text, plus a canned note.
      const body = JSON.parse(init.body || "{}");
      const txt = String(body.goal || "").toLowerCase();
      const goal = /run|lauf|10 ?k|marathon/.test(txt) ? "10k" : /muscle|muskel|arm|bizeps|biceps|strength|kraft/.test(txt) ? "muscle" : /weight|abnehm|kilo/.test(txt) ? "weight" : "fitness";
      const plan = makePlan({ goal, focus: /bizeps|biceps|arm/.test(txt) ? ["arms"] : [], days: body.days, weeks: body.weeks, start: body.start, time: body.time });
      return json({ plan, note: (NOTES_PLAN[body.lang] || NOTES_PLAN.en).replace("{goal}", String(body.goal || "").slice(0, 120)) });
    }
    return json({ error: "not found" }, 404);
  };
  return { transport };
}
