// Tab "Overview": week figures on top, recent workouts on the left, the body heatmap on the right.
// Clicking a zone (on the figure or in the list below it) highlights the workouts of the period that trained it.
import { h, clear, seg, icon } from "./dom.js";
import { activityCard, kpi, empty, stateBody } from "./common.js";
import { bodyMap, legend, LEVEL_LABEL } from "./body.js";
import { t, tn, num, fmtMinutes } from "../i18n.js";
import { heat, ZONES, ZONE_LABEL } from "../data/muscles.js";
import { totals, weekStart } from "../data/normalize.js";
import * as S from "../settings.js";

const PAGE = 8;
const DAY = 86400000;
/** A workout counts for a zone when the zone carries at least this share of it (zones are 0..1, top zone 1). */
export const ZONE_HIT = 0.3;
// Selected zone survives redraws (data refresh, tab switch) for this page visit.
let picked = null;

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
  const recent = recentList(activities, ctx);
  const panel = heatPanel(activities, ctx, (zone, days) => recent.mark(zone, days));
  return h("div", { class: "hl-overview" }, kpis, recent.host, panel);
}

function recentList(activities, ctx) {
  const host = h("section", { class: "hl-recent", "aria-labelledby": "hl-recent-h" });
  let shown = PAGE;
  let zone = null, days = 28;
  const hits = () => {
    if (!zone) return null;
    const from = ctx.now() - days * DAY;
    return new Set(activities.filter((a) => new Date(a.start).getTime() >= from && (a.zones?.[zone] || 0) >= ZONE_HIT).map((a) => a.id));
  };
  function draw() {
    const pins = new Set(S.getPins().map((p) => p.id));
    const hit = hits();
    // show every matching workout, even past the current page
    const last = hit ? activities.reduce((n, a, i) => (hit.has(a.id) ? i + 1 : n), 0) : 0;
    const count = Math.max(shown, last);
    clear(host,
      h("h2", { id: "hl-recent-h", class: "hl-h2", text: t("Recent Workouts") }),
      hit ? h("div", { class: "hl-filter", role: "status" },
        h("span", { text: tn(hit.size, "{n} workout trained {zone}", "{n} workouts trained {zone}", { zone: t(ZONE_LABEL[zone]) }) }),
        h("button", { type: "button", class: "m-circle hl-filterx", "aria-label": t("Clear Highlight"), title: t("Clear Highlight"), onclick: () => ctx.pickZone?.(null) }, icon("close", { cls: "" }))) : null,
      activities.length
        ? h("div", { class: "hl-actlist", dataset: hit ? { zone } : {} }, activities.slice(0, count).map((a) => {
          const card = activityCard(a, { pinned: pins.has(a.id), onPin: ctx.togglePin, zone });
          if (hit) card.setAttribute(hit.has(a.id) ? "data-hit" : "data-dim", "");
          return card;
        }))
        : h("div", { class: "m-card hl-panel" }, empty(t("No workouts in the last six weeks."))),
      activities.length > count ? h("button", { type: "button", class: "m-btn hl-more", "data-variant": "ghost", text: t("Show More"), onclick: () => { shown = count + PAGE; draw(); } }) : null);
  }
  draw();
  return {
    host,
    mark(z, d) {
      const changed = z !== zone;
      zone = z; days = d;
      draw();
      // stacked layout (heatmap above the list): bring the first match into view
      const first = host.querySelector(".hl-act[data-hit]");
      if (changed && first && matchMedia("(max-width: 1080px)").matches) first.scrollIntoView({ behavior: "smooth", block: "center" });
    },
  };
}

function heatPanel(activities, ctx, onPick) {
  const host = h("section", { class: "m-card hl-heat", "aria-labelledby": "hl-heat-h" });
  const weeks = Number(S.get("weeks", "4")) || 4;
  function draw(w) {
    const result = heat(activities, { now: ctx.now(), days: w * 7 });
    const list = h("ul", { class: "hl-zones" });
    const rows = {};
    const ordered = ZONES.slice().sort((a, b) => result.zones[b].score - result.zones[a].score);
    for (const z of ordered) {
      const lv = result.zones[z].level;
      rows[z] = h("li", { dataset: { zone: z } },
        h("button", { type: "button", class: "hl-zonebtn", "aria-pressed": String(picked === z), onclick: () => pick(picked === z ? null : z) },
          h("i", { dataset: { level: String(lv) }, "aria-hidden": "true" }), h("span", { text: t(ZONE_LABEL[z]) }), h("em", { text: t(LEVEL_LABEL[lv]) })));
      list.append(rows[z]);
    }
    const onZone = (z) => { for (const [k, li] of Object.entries(rows)) li.toggleAttribute("data-on", k === z); };
    let map = null;
    function pick(z) {
      picked = z;
      for (const [k, li] of Object.entries(rows)) li.firstChild.setAttribute("aria-pressed", String(k === z));
      map?.select(z);
      onPick(z, w * 7);
    }
    ctx.pickZone = pick;
    if (picked && !result.max) picked = null;
    map = result.max ? bodyMap(result, { onZone, onPick: (z) => pick(picked === z ? null : z), selected: picked }) : null;
    const rested = ordered.filter((z) => result.zones[z].level === 0).map((z) => t(ZONE_LABEL[z]));
    clear(host,
      h("div", { class: "hl-heathead" },
        h("h2", { id: "hl-heat-h", class: "hl-h2", text: t("Trained Zones") }),
        seg([[2, t("2 Wk")], [4, t("4 Wk")], [6, t("6 Wk")]], w, (v) => { S.set("weeks", v); draw(v); onPick(picked, v * 7); }, t("Period"))),
      map || empty(t("No workouts in this period.")),
      result.max ? h("p", { class: "hl-note hl-zonehint", text: t("Tap a zone to highlight its workouts.") }) : null,
      legend(),
      result.max ? list : null,
      rested.length && result.max ? h("p", { class: "hl-note", text: t("Not trained in this period: {zones}", { zones: rested.join(", ") }) }) : null);
  }
  draw(weeks);
  queueMicrotask(() => onPick(picked, weeks * 7));
  return host;
}
