// Tab "Overview": week figures on top, recent workouts on the left, the body heatmap on the right.
import { h, clear, seg } from "./dom.js";
import { activityCard, kpi, empty, stateBody } from "./common.js";
import { bodyMap, legend, LEVEL_LABEL } from "./body.js";
import { t, num, fmtMinutes } from "../i18n.js";
import { heat, ZONES, ZONE_LABEL } from "../data/muscles.js";
import { totals, weekStart } from "../data/normalize.js";
import * as S from "../settings.js";

const PAGE = 8;

export function overviewTab(r, ctx) {
  if (r.state !== "ok") return h("section", { class: "m-card hl-panel" }, stateBody(r, ctx));
  const { activities, daily } = r.data;
  const now = ctx.now();
  const week = totals(activities.filter((a) => new Date(a.start) >= weekStart(now)));
  const kpis = h("section", { class: "m-kpis hl-kpis", "aria-label": t("This Week") },
    kpi(num(week.count), t("Workouts This Week")),
    kpi(fmtMinutes(week.minutes), t("Time This Week")),
    kpi(`${num(week.km, 1)} km`, t("Distance This Week")),
    daily?.steps != null ? kpi(num(daily.steps), t("Steps Today"), daily.stepGoal && daily.steps >= daily.stepGoal) : null,
    daily?.restingHr != null ? kpi(`${num(daily.restingHr)} bpm`, t("Resting HR")) : null,
    daily?.bodyBattery != null ? kpi(num(daily.bodyBattery), t("Body Battery")) : null);
  return h("div", { class: "hl-overview" }, kpis, recentList(activities, ctx), heatPanel(activities, ctx));
}

function recentList(activities, ctx) {
  const host = h("section", { class: "hl-recent", "aria-labelledby": "hl-recent-h" });
  let shown = PAGE;
  function draw() {
    const pins = new Set(S.getPins().map((p) => p.id));
    clear(host,
      h("h2", { id: "hl-recent-h", class: "hl-h2", text: t("Recent Workouts") }),
      activities.length
        ? h("div", { class: "hl-actlist" }, activities.slice(0, shown).map((a) => activityCard(a, { pinned: pins.has(a.id), onPin: ctx.togglePin })))
        : h("div", { class: "m-card hl-panel" }, empty(t("No workouts in the last six weeks."))),
      activities.length > shown ? h("button", { type: "button", class: "m-btn hl-more", "data-variant": "ghost", text: t("Show More"), onclick: () => { shown += PAGE; draw(); } }) : null);
  }
  draw();
  return host;
}

function heatPanel(activities, ctx) {
  const host = h("section", { class: "m-card hl-heat", "aria-labelledby": "hl-heat-h" });
  const weeks = Number(S.get("weeks", "4")) || 4;
  function draw(w) {
    const result = heat(activities, { now: ctx.now(), days: w * 7 });
    const list = h("ul", { class: "hl-zones" });
    const rows = {};
    const ordered = ZONES.slice().sort((a, b) => result.zones[b].score - result.zones[a].score);
    for (const z of ordered) {
      const lv = result.zones[z].level;
      rows[z] = h("li", { dataset: { zone: z } }, h("i", { dataset: { level: String(lv) }, "aria-hidden": "true" }), h("span", { text: t(ZONE_LABEL[z]) }), h("em", { text: t(LEVEL_LABEL[lv]) }));
      list.append(rows[z]);
    }
    const onZone = (z) => { for (const [k, li] of Object.entries(rows)) li.toggleAttribute("data-on", k === z); };
    const rested = ordered.filter((z) => result.zones[z].level === 0).map((z) => t(ZONE_LABEL[z]));
    clear(host,
      h("div", { class: "hl-heathead" },
        h("h2", { id: "hl-heat-h", class: "hl-h2", text: t("Trained Zones") }),
        seg([[2, t("2 Wk")], [4, t("4 Wk")], [6, t("6 Wk")]], w, (v) => { S.set("weeks", v); draw(v); }, t("Period"))),
      result.max ? bodyMap(result, { onZone }) : empty(t("No workouts in this period.")),
      legend(),
      result.max ? list : null,
      rested.length && result.max ? h("p", { class: "hl-note", text: t("Not trained in this period: {zones}", { zones: rested.join(", ") }) }) : null);
  }
  draw(weeks);
  return host;
}
