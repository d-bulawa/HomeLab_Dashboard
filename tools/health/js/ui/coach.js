// Tab "Coach": goal form → rule-based plan (coach/plan.js), export to the calendar "Sport" as .ics,
// optional AI note from the backend (only shown when the backend reports an LLM). A custom goal (free text)
// is planned by the backend's LLM (POST /api/coach/plan); without one the option is disabled.
// Clicking a session opens its exercise guide (ui/session.js).
import { h, clear, icon, seg } from "./dom.js";
import { toast } from "./popover.js";
import { typeLabel } from "./common.js";
import { openSession } from "./session.js";
import { t, tx, num, fmtDay, fmtMinutes, getLang } from "../i18n.js";
import { GOALS, GOAL_LABEL, FOCUS, FOCUS_LABEL, DAY_OPTIONS, WEEK_OPTIONS, PHASE_LABEL, makePlan, baseline, nextMonday, sessionCount, parseYmd, normalizeCustomPlan } from "../coach/plan.js";
import { buildIcs, downloadIcs } from "../coach/ics.js";
import * as S from "../settings.js";

const GOAL_ICON = { "10k": "run", muscle: "strength", weight: "flame", fitness: "heart", custom: "spark" };
// Form input survives redraws (data refresh, tab switch) for this page visit.
let draft = null;

const shorten = (s, max = 60) => { const v = String(s || "").trim().replace(/\s+/g, " "); return v.length > max ? `${v.slice(0, max - 1)}…` : v; };

export function coachTab(r, ctx) {
  const activities = r.state === "ok" ? r.data.activities : [];
  const saved = S.getJson("plan", null);
  draft ??= { goal: "10k", focus: [], days: 3, weeks: 8, start: nextMonday(new Date(ctx.now())), time: "18:00", notes: "", text: "", ...(saved?.input || {}) };
  const input = draft;
  const host = h("div", { class: "hl-coach" });
  const formHost = h("section", { class: "m-card hl-panel hl-coachform", "aria-labelledby": "hl-goal-h" });
  const planHost = h("section", { class: "hl-plan", "aria-live": "polite" });
  host.append(formHost, planHost);

  function drawForm() {
    const chip = (key, label, pressed, onclick, ico) => h("button", { type: "button", class: "m-chip", "aria-pressed": String(pressed), onclick }, ico ? icon(ico, { cls: "" }) : null, label);
    const goals = h("div", { class: "hl-chips", role: "group", "aria-labelledby": "hl-goal-h" },
      GOALS.map((g) => chip(g, tx(GOAL_LABEL[g]), input.goal === g, () => { input.goal = g; drawForm(); }, GOAL_ICON[g])),
      h("button", { type: "button", class: "m-chip", "aria-pressed": String(input.goal === "custom"), disabled: !ctx.llm(), title: ctx.llm() ? null : t("Needs the AI coach on the health backend."),
        onclick: () => { input.goal = "custom"; drawForm(); formHost.querySelector(".hl-goaltext")?.focus(); } }, icon(GOAL_ICON.custom, { cls: "" }), t("Custom Goal")));
    if (input.goal === "custom" && !ctx.llm()) input.goal = "10k";
    const goalText = h("textarea", { class: "m-textarea hl-notes hl-goaltext", rows: "3", maxlength: "500", placeholder: t("For example: ski season in February, stronger legs and better endurance"), oninput: (e) => { input.text = e.target.value; } });
    goalText.value = input.text || "";
    const custom = input.goal === "custom"
      ? h("label", { class: "m-field hl-field" }, h("span", { class: "m-label", text: t("Describe Your Goal") }), goalText)
      : !ctx.llm() ? h("p", { class: "hl-note", text: t("Custom goals need the AI coach on the health backend.") }) : null;
    const focus = input.goal === "muscle" ? h("div", { class: "hl-field" },
      h("span", { class: "m-label", id: "hl-focus-l", text: t("Focus (up to two)") }),
      h("div", { class: "hl-chips", role: "group", "aria-labelledby": "hl-focus-l" }, FOCUS.map((f) => chip(f, tx(FOCUS_LABEL[f]), input.focus.includes(f), () => {
        input.focus = input.focus.includes(f) ? input.focus.filter((x) => x !== f) : [...input.focus, f].slice(-2);
        drawForm();
      })))) : null;
    const start = h("input", { class: "m-input", type: "date", value: input.start, onchange: (e) => { input.start = e.target.value || nextMonday(); } });
    const time = h("input", { class: "m-input", type: "time", value: input.time, onchange: (e) => { input.time = e.target.value || "18:00"; } });
    const notes = h("textarea", { class: "m-textarea hl-notes", rows: "2", placeholder: t("For example: knee issues, no gym on Fridays"), oninput: (e) => { input.notes = e.target.value; } });
    notes.value = input.notes || "";
    clear(formHost,
      h("h2", { id: "hl-goal-h", class: "hl-h2", text: t("Your Goal") }),
      goals, custom, focus,
      h("div", { class: "hl-formgrid" },
        h("div", { class: "hl-field" }, h("span", { class: "m-label", text: t("Training Days per Week") }), seg(DAY_OPTIONS.map((d) => [d, String(d)]), input.days, (v) => { input.days = v; }, t("Training Days per Week"))),
        h("div", { class: "hl-field" }, h("span", { class: "m-label", text: t("Duration") }), seg(WEEK_OPTIONS.map((w) => [w, t("{n} Wk", { n: w })]), input.weeks, (v) => { input.weeks = v; }, t("Duration"))),
        h("label", { class: "m-field hl-field" }, h("span", { class: "m-label", text: t("Start") }), start),
        h("label", { class: "m-field hl-field" }, h("span", { class: "m-label", text: t("Time of Day") }), time)),
      ctx.llm() && input.goal !== "custom" ? h("label", { class: "m-field hl-field" }, h("span", { class: "m-label", text: t("Notes for the Coach (optional)") }), notes) : null,
      h("div", { class: "hl-endrow" }, h("button", { type: "button", class: "m-btn hl-create", onclick: (e) => create(e.currentTarget), text: saved ? t("Create New Plan") : t("Create Plan") })));
  }

  async function create(btn) {
    if (input.goal === "muscle" && !input.focus.length) input.focus = ["arms"];
    if (input.goal === "custom") {
      const goal = (input.text || "").trim();
      if (!goal) { formHost.querySelector(".hl-goaltext")?.focus(); toast(t("Describe your goal first.")); return; }
      btn.disabled = true;
      btn.textContent = t("Creating Plan…");
      try {
        const res = await ctx.client().plan({ goal, days: input.days, weeks: input.weeks, start: input.start, time: input.time, baseline: baseline(activities, ctx.now()), lang: getLang() });
        const custom = normalizeCustomPlan(res?.plan, input);
        if (!custom) throw new Error("empty plan");
        S.setJson("plan", { input: { ...input }, custom, note: String(res?.note || "").slice(0, 4000) || null });
      } catch {
        toast(t("The coach could not create a plan right now."), { error: true });
        btn.disabled = false;
        btn.textContent = t("Create Plan");
        return;
      }
    } else S.setJson("plan", { input: { ...input }, note: null });
    drawForm();
    drawPlan();
    planHost.querySelector("h2")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function drawPlan() {
    const st = S.getJson("plan", null);
    if (!st?.input) { clear(planHost, h("div", { class: "m-card hl-panel" }, h("p", { class: "hl-empty", text: t("Pick a goal and create a plan. It adapts to your workouts of the last four weeks.") }))); return; }
    const base = baseline(activities, ctx.now());
    const plan = st.custom || makePlan(st.input, base);
    const exportIcs = () => {
      downloadIcs(buildIcs(plan, { text: tx, calName: "Sport", planId: `mh-${plan.goal}-${plan.start}` }), `mace-health-${plan.start}.ics`);
      toast(t("Calendar file downloaded. Open it and pick the calendar Sport."));
    };
    const refine = async (btn) => {
      btn.disabled = true;
      btn.textContent = t("Asking the Coach…");
      try {
        const res = await ctx.client().refine({ goal: plan.goal, focus: plan.focus, days: plan.days, weeks: plan.weeks.length, notes: st.input.notes || "", baseline: base, lang: getLang(),
          sessions: plan.weeks.flatMap((w) => w.sessions.map((s) => ({ date: s.date, kind: s.kind, title: tx(s.title), minutes: s.minutes, detail: tx(s.detail) }))) });
        S.setJson("plan", { ...st, note: String(res?.note || "").slice(0, 4000) || null });
        drawPlan();
      } catch {
        toast(t("The coach is not reachable right now."), { error: true });
        btn.disabled = false;
        btn.textContent = t("Refine with AI");
      }
    };
    const remove = () => { S.setJson("plan", null); drawForm(); drawPlan(); };
    const refineBtn = ctx.llm() ? h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: (e) => refine(e.currentTarget) }, icon("spark", { cls: "" }), t("Refine with AI")) : null;
    clear(planHost,
      h("div", { class: "hl-planhead" },
        h("div", {},
          h("h2", { class: "hl-h2", text: t("Plan: {goal}", { goal: plan.goal === "custom" ? shorten(st.input.text) : tx(GOAL_LABEL[plan.goal]) + (plan.goal === "muscle" ? ` (${plan.focus.map((f) => tx(FOCUS_LABEL[f])).join(", ")})` : "") }) }),
          h("p", { class: "hl-note", text: t("{weeks} weeks · {n} sessions · from {date}", { weeks: num(plan.weeks.length), n: num(sessionCount(plan)), date: fmtDay(parseYmd(plan.start), { year: true }) }) })),
        h("div", { class: "hl-planactions" },
          h("button", { type: "button", class: "m-btn", onclick: exportIcs }, icon("calendar", { cls: "" }), t("Add to Calendar")),
          refineBtn,
          h("button", { type: "button", class: "m-circle hl-del", "aria-label": t("Delete Plan"), title: t("Delete Plan"), onclick: remove }, icon("trash", { cls: "" })))),
      st.note ? h("aside", { class: "m-notice hl-ainote" }, icon("spark"), h("p", { text: st.note })) : null,
      h("p", { class: "hl-note", text: t("The file imports into Apple Calendar (pick the calendar Sport), Google Calendar or Outlook. Direct sync with iCloud and Garmin comes with the backend.") }),
      h("ol", { class: "hl-weeks" }, plan.weeks.map((w) => h("li", { class: "m-card hl-week", dataset: { phase: w.phase } },
        h("div", { class: "hl-weekhead" }, h("b", { text: t("Week {n}", { n: w.no }) }), h("span", { class: "hl-phase", text: tx(PHASE_LABEL[w.phase]) })),
        h("ul", { class: "hl-sessions" }, w.sessions.map((s) => h("li", {},
          h("button", { type: "button", class: "hl-session", dataset: { kind: s.kind }, "aria-haspopup": "dialog", title: t("Show Instructions"), onclick: (e) => openSession(s, e.currentTarget) },
            h("span", { class: "hl-sday", text: fmtDay(parseYmd(s.date)) }),
            h("span", { class: "hl-acticon", "aria-hidden": "true" }, icon(s.kind)),
            h("span", { class: "hl-stext" },
              h("b", { text: tx(s.title) }),
              h("span", { text: [typeLabel(s.kind), fmtMinutes(s.minutes), tx(s.detail)].filter(Boolean).join(" · ") }),
              s.exercises ? h("span", { class: "hl-ex", text: s.exercises.map((e) => [tx(e.name), e.sets && e.reps ? `${e.sets} × ${e.reps}` : ""].filter(Boolean).join(" ")).join(" · ") }) : null),
            icon("chevron", { cls: "hl-ico hl-schev" })))))))));
  }

  drawForm();
  drawPlan();
  return host;
}
