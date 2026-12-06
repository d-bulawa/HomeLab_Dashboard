// Tab "Achievements": Garmin badges (earned and in progress), pinned workouts, records and totals.
import { h, clear, icon } from "./dom.js";
import { activityCard, kpi, empty, stateBody } from "./common.js";
import { t, num, fmtDate, fmtMinutes, fmtClock } from "../i18n.js";
import { totals, weekStreak } from "../data/normalize.js";
import * as S from "../settings.js";

// Garmin badge category id → icon. Assumed ids, see CLAUDE.md.
const BADGE_ICON = { 1: "run", 2: "ride", 3: "swim", 5: "walk", 7: "strength", 9: "medal" };

export function achievementsTab(r, ctx) {
  const pinsHost = h("section", { class: "hl-pins", "aria-labelledby": "hl-pins-h" });
  const drawPins = () => {
    const pins = S.getPins();
    clear(pinsHost,
      h("h2", { id: "hl-pins-h", class: "hl-h2", text: t("Pinned Workouts") }),
      pins.length
        ? h("div", { class: "hl-actlist hl-actgrid" }, pins.map((p) => activityCard(p, { pinned: true, compact: true, onPin: (a) => { const on = ctx.togglePin(a); drawPins(); return on; } })))
        : h("div", { class: "m-card hl-panel" }, empty(t("Pin a workout in Overview to keep it here."))));
  };
  drawPins();
  if (r.state !== "ok") return h("div", { class: "hl-ach" }, h("section", { class: "m-card hl-panel" }, stateBody(r, ctx)), pinsHost);

  const { badges, records, activities } = r.data;
  const sum = totals(activities);
  const rec = (key, fmt) => (records[key] ? fmt(records[key].value) : "–");
  const stats = h("section", { class: "m-card hl-panel hl-stats", "aria-labelledby": "hl-stats-h" },
    h("h2", { id: "hl-stats-h", class: "hl-h2", text: t("Statistics") }),
    h("div", { class: "m-section-title", text: t("Personal Records") }),
    h("div", { class: "m-kpis" },
      kpi(rec("km1", fmtClock), t("Fastest 1 km")), kpi(rec("km5", fmtClock), t("Fastest 5 km")), kpi(rec("km10", fmtClock), t("Fastest 10 km")),
      kpi(rec("longestRun", (m) => `${num(m / 1000, 1)} km`), t("Longest Run")), kpi(rec("longestRide", (m) => `${num(m / 1000, 1)} km`), t("Longest Ride"))),
    h("div", { class: "m-section-title", text: t("Last Six Weeks") }),
    h("div", { class: "m-kpis" },
      kpi(num(sum.count), t("Workouts")), kpi(fmtMinutes(sum.minutes), t("Time")), kpi(`${num(sum.km, 0)} km`, t("Distance")),
      kpi(num(weekStreak(activities, { now: ctx.now() })), t("Weeks in a Row"), weekStreak(activities, { now: ctx.now() }) >= 3)),
    h("p", { class: "hl-note", text: t("Weeks in a row: weeks with at least three workouts.") }));

  const badgeTile = (b) => h("li", { class: "hl-badge", dataset: { earned: b.earned ? "true" : "false" } },
    h("span", { class: "hl-medal", "aria-hidden": "true" }, icon(BADGE_ICON[b.category] || "medal")),
    h("b", { text: b.name }),
    b.earned
      ? h("span", { text: b.times > 1 ? t("{date} · {n} times", { date: fmtDate(b.earned), n: num(b.times) }) : fmtDate(b.earned) })
      : progress(b));
  const badgeSec = h("section", { class: "m-card hl-panel hl-badges", "aria-labelledby": "hl-badges-h" },
    h("h2", { id: "hl-badges-h", class: "hl-h2", text: t("Badges") }),
    badges.earned.length || badges.inProgress.length ? [
      badges.earned.length ? h("ul", { class: "hl-badgegrid" }, badges.earned.map(badgeTile)) : null,
      badges.inProgress.length ? [h("div", { class: "m-section-title", text: t("In Progress") }), h("ul", { class: "hl-badgegrid" }, badges.inProgress.map(badgeTile))] : null,
    ] : empty(t("No badges yet.")));

  return h("div", { class: "hl-ach" }, badgeSec, stats, pinsHost);
}

function progress(b) {
  const pct = Math.max(0, Math.min(100, (b.progress / b.target) * 100));
  const bar = h("span", { class: "hl-prog", role: "img", "aria-label": t("{value} of {target}", { value: num(b.progress), target: num(b.target) }) }, h("i"));
  bar.style.setProperty("--p", `${pct}%`);
  return h("span", { class: "hl-progwrap" }, bar, h("span", { text: t("{value} of {target}", { value: num(b.progress), target: num(b.target) }) }));
}
