// Plan generator (deterministic, phases, weekdays) and the .ics export.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makePlan, baseline, phaseOf, nextMonday, sessionCount, parseYmd } from "../js/coach/plan.js";
import { buildIcs, fold, escapeText } from "../js/coach/ics.js";

const text = (x) => (typeof x === "string" ? x : Object.entries(x.vars || {}).reduce((s, [k, v]) => s.split(`{${k}}`).join(typeof v === "object" ? v.s : v), x.s));

test("nextMonday", () => {
  assert.equal(nextMonday(new Date(2026, 11, 6)), "2026-12-07");   // Sunday → next day
  assert.equal(nextMonday(new Date(2026, 11, 7)), "2026-12-07");   // Monday → today
});

test("phases: recovery every 4th week, last week final", () => {
  assert.deepEqual(Array.from({ length: 8 }, (_, i) => phaseOf(i, 8)), ["base", "base", "base", "recovery", "build", "build", "build", "final"]);
});

test("10K plan: deterministic, right weekdays, long run grows, race week at the end", () => {
  const input = { goal: "10k", days: 3, weeks: 8, start: "2026-12-07", time: "07:30" };
  const a = makePlan(input, baseline([]));
  assert.deepEqual(a, makePlan(input, baseline([])));
  assert.equal(a.weeks.length, 8);
  assert.equal(sessionCount(a), 24);
  assert.deepEqual(a.weeks[0].sessions.map((s) => parseYmd(s.date).getDay()), [1, 3, 6]);   // Mon, Wed, Sat
  assert.equal(a.weeks[0].sessions[0].time, "07:30");
  const longKm = a.weeks.slice(0, 7).map((w) => Number(w.sessions[2].detail.vars.km));
  assert.ok(longKm[2] > longKm[0]);
  assert.ok(longKm[3] < longKm[2]);                                     // recovery week
  assert.equal(a.weeks[7].sessions[2].title.s, "10K Race or Time Trial");
});

test("10K plan starts from the current long run", () => {
  const acts = [{ type: "run", km: 9, start: new Date(2026, 11, 1).toISOString() }];
  const base = baseline(acts, new Date(2026, 11, 6).getTime());
  assert.equal(base.longRunKm, 9);
  const p = makePlan({ goal: "10k", days: 3, weeks: 8, start: "2026-12-07" }, base);
  assert.equal(p.weeks[0].sessions[2].detail.vars.km, 9);
});

test("muscle plan: focus groups, sets grow, max two focus", () => {
  const p = makePlan({ goal: "muscle", focus: ["arms", "back"], days: 4, weeks: 8, start: "2026-12-07" });
  const first = p.weeks[0].sessions[0];
  assert.equal(first.kind, "strength");
  assert.equal(first.title.vars.group.s, "Arms");
  assert.ok(first.exercises.some((e) => e.name.s === "Biceps Curl"));
  assert.equal(first.exercises[0].sets, 3);
  assert.equal(p.weeks[4].sessions[0].exercises[0].sets, 4);
  assert.equal(p.weeks[3].sessions[0].exercises[0].sets, 2);           // recovery
});

test("mid-week start drops the days before it; every goal and day count works", () => {
  const p = makePlan({ goal: "weight", days: 3, weeks: 4, start: "2026-12-09" });   // Wednesday
  assert.deepEqual(p.weeks[0].sessions.map((s) => s.date), ["2026-12-09", "2026-12-12"]);
  for (const goal of ["10k", "muscle", "weight", "fitness"]) for (const days of [2, 3, 4, 5]) {
    const q = makePlan({ goal, days, weeks: 12, start: "2026-12-07" });
    assert.equal(sessionCount(q), days * 12, `${goal}/${days}`);
    for (const w of q.weeks) for (const s of w.sessions) assert.ok(s.title?.s && s.minutes > 0 && s.detail?.s, `${goal}/${days}`);
  }
});

test("ics: escaping, folding by octets, events with floating local time", () => {
  assert.equal(escapeText("a,b;c\\d\ne"), "a\\,b\\;c\\\\d\\ne");
  const long = "DESCRIPTION:" + "ä".repeat(80);
  const folded = fold(long);
  for (const line of folded.split("\r\n")) assert.ok(new TextEncoder().encode(line).length <= 75);
  assert.equal(folded.split("\r\n").map((l, i) => (i ? l.slice(1) : l)).join(""), long);
  const plan = makePlan({ goal: "10k", days: 2, weeks: 1, start: "2026-12-07", time: "18:15" });
  const ics = buildIcs(plan, { text, now: new Date(Date.UTC(2026, 11, 6, 12)) });
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /X-WR-CALNAME:Sport\r\n/);
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 2);
  assert.match(ics, /DTSTART:20261208T181500\r\n/);                  // Tuesday 18:15, no zone
  assert.match(ics, /DTSTAMP:20261206T120000Z/);
  assert.ok(ics.endsWith("END:VCALENDAR\r\n"));
});
