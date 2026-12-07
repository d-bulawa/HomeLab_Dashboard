// Pieces used on several tabs: activity type labels, the activity card, KPI box and the
// non-ok states of the backend (loading, not set up, offline, …).
import { h, icon } from "./dom.js";
import { t, num, fmtDay, fmtTime, fmtMinutes, fmtClock } from "../i18n.js";
import { ZONE_LABEL } from "../data/muscles.js";

export const TYPE_LABEL = {
  run: () => t("Run"), ride: () => t("Ride"), swim: () => t("Swim"), walk: () => t("Walk"), hike: () => t("Hike"), row: () => t("Rowing"),
  yoga: () => t("Yoga"), strength: () => t("Strength"), cardio: () => t("Cardio"), mobility: () => t("Mobility"), other: () => t("Workout"),
};
export const typeLabel = (type) => (TYPE_LABEL[type] || TYPE_LABEL.other)();

export const kpi = (value, label, hot) => h("div", { class: "m-kpi", "data-hot": hot ? "" : null }, h("b", { text: value }), h("span", { text: label }));
export const empty = (text) => h("p", { class: "hl-empty", text });

/** Pace for runs ("5:12 /km"), speed for rides ("24.3 km/h"). */
export function paceOf(a) {
  if (!a.km || !a.minutes) return null;
  if (a.type === "run" || a.type === "walk" || a.type === "hike") return `${fmtClock((a.minutes * 60) / a.km)} /km`;
  if (a.type === "ride") return `${num(a.km / (a.minutes / 60), 1)} km/h`;
  if (a.type === "swim") return `${fmtClock((a.minutes * 60) / (a.km * 10))} /100 m`;
  return null;
}

/** Top zones of an activity as small tags. */
// Top zones of a workout as tags; a highlighted zone (picked on the heatmap) is always listed and marked.
function zoneTags(a, max = 3, zone = null) {
  let top = Object.entries(a.zones || {}).filter(([, w]) => w >= 0.5).sort((x, y) => y[1] - x[1]).slice(0, max).map(([z]) => z);
  if (zone && (a.zones?.[zone] || 0) >= 0.3 && !top.includes(zone)) top = [...top.slice(0, max - 1), zone];
  return top.length ? h("div", { class: "hl-tags" }, top.map((z) => h("span", { class: "m-tag", dataset: z === zone ? { on: "" } : {}, text: t(ZONE_LABEL[z]) }))) : null;
}

/** One workout as a card; onPin(act) toggles the pin (omitted: no pin button). */
export function activityCard(a, { pinned = false, onPin, compact = false, zone = null } = {}) {
  const facts = [
    h("span", {}, icon("clock"), fmtMinutes(a.minutes)),
    a.km ? h("span", {}, icon("route"), `${num(a.km, a.km < 10 ? 2 : 1)} km`) : null,
    a.avgHr ? h("span", {}, icon("heart"), `${num(a.avgHr)} bpm`) : null,
    a.kcal ? h("span", {}, icon("flame"), `${num(a.kcal)} kcal`) : null,
  ];
  const pace = paceOf(a);
  const pin = onPin ? h("button", { type: "button", class: "m-circle hl-pin", "aria-pressed": String(pinned), "aria-label": pinned ? t("Unpin Workout") : t("Pin Workout"), title: pinned ? t("Unpin Workout") : t("Pin Workout"), onclick: (e) => { e.currentTarget.setAttribute("aria-pressed", String(onPin(a))); } }, icon("pin", { cls: "" })) : null;
  return h("article", { class: `m-card hl-act${compact ? " hl-act-compact" : ""}`, dataset: { type: a.type } },
    h("div", { class: "hl-acthead" },
      h("span", { class: "hl-acticon", "aria-hidden": "true" }, icon(a.type)),
      h("div", { class: "hl-acttitles" },
        h("h3", { class: "hl-actname", text: a.name || typeLabel(a.type) }),
        h("span", { class: "hl-actmeta", text: `${typeLabel(a.type)} · ${fmtDay(a.start)}, ${fmtTime(a.start)}` })),
      pin),
    h("div", { class: "hl-facts" }, facts, pace ? h("span", { class: "hl-pace", text: pace }) : null),
    compact ? null : zoneTags(a, 3, zone));
}

/** Body of a non-ok state; ctx.openSetup opens the profile with the connection form. */
export function stateBody(r, ctx) {
  if (r.state === "loading") return h("div", { class: "hl-skels", "aria-busy": "true" }, [92, 64, 80, 70].map((w) => h("span", { class: "m-skel hl-skel", style: { width: `${w}%` } })));
  if (r.state === "unconfigured") return h("div", { class: "hl-setup" },
    h("p", { class: "m-notice", text: t("Not connected yet. Mace Health reads your Garmin data through a small backend on the NAS.") }),
    h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: ctx.openSetup, text: t("Set Up") }));
  const msg = {
    offline: [t("Can't reach the health backend. Check the address, the network and CORS."), "error"],
    auth: [t("The backend refused the access token."), "warn"],
    login: [t("The backend has no Garmin session. Sign in to Garmin Connect on the backend again."), "warn"],
    insecure: [t("This page uses https, the backend address uses http. Use an https address or a reverse proxy path."), "warn"],
  }[r.state] || [t("The backend answered with something unexpected."), "error"];
  return h("div", { class: "hl-setup" }, h("p", { class: "m-notice", dataset: { level: msg[1] }, text: msg[0] }),
    h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: ctx.openSetup, text: t("Check Connection") }));
}
