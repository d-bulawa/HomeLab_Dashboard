// Cooking mode (#/r/<id>/cook): one step at a time in large type, full screen. Ingredient
// words in the step show their amount for the servings chosen on the recipe page; the
// ingredient checklist (side panel, a sheet on phones) ticks off what is ready. Timers from
// the step's time or from times in its text (timers.js keeps them running on every page).
// The screen stays on (Wake Lock, taken again when the tab comes back). Arrow keys, Space
// and swipes move between steps; Esc goes back to the recipe.

import { h, icon, iconButton, clear, announce } from "./dom.js";
import { t, num, getLang } from "../i18n.js";
import { yieldLabel } from "./card.js";
import { displayAmount, convertTemps } from "../model/quantity.js";
import { segmentStep, plainText } from "../model/match.js";
import { ingredientGroups, formatMinutes } from "../model/recipe.js";
import { durationsIn } from "../model/durations.js";
import { nameFor } from "../model/plural.js";

export function mountCook(app, root, id) {
  const { store } = app;
  const r = app.ctl.recipe(id);
  if (!r) { location.replace("#/"); return { destroy() {} }; }
  let at = Math.min(app.cookStep?.[id] || 0, Math.max(0, r.steps.length - 1));
  const checked = new Set(app.cookChecked?.[id] || []);
  let showIngredients = !window.matchMedia("(max-width: 900px)").matches;
  let lock = null;

  const servings = () => store.get().servings[r.id] ?? r.yield.amount;
  const factor = () => servings() / r.yield.amount;
  const amountOf = (ing) => displayAmount(ing, { factor: factor(), system: store.get().units, lang: getLang() });
  const remember = () => { (app.cookStep ||= {})[id] = at; (app.cookChecked ||= {})[id] = [...checked]; };

  // ── wake lock ──
  const wakeSupported = "wakeLock" in navigator;
  async function keepAwake() {
    if (!wakeSupported || document.visibilityState !== "visible") return;
    try { lock = await navigator.wakeLock.request("screen"); lock.addEventListener?.("release", () => { lock = null; renderAwake(); }); } catch { lock = null; }
    renderAwake();
  }
  const onVisible = () => { if (document.visibilityState === "visible" && !lock) keepAwake(); };
  document.addEventListener("visibilitychange", onVisible);
  const awake = h("span", { class: "m-tag ml-awake" });
  function renderAwake() {
    clear(awake, icon("sun", { cls: "" }), lock ? t("Screen Stays On") : t("Screen May Turn Off"));
    awake.title = !wakeSupported ? t("Keeping the screen on needs an https address for this page.") : lock ? "" : t("Keeping the screen on was refused. It is tried again when you come back to this tab.");
    if (lock) awake.setAttribute("data-accent", ""); else awake.removeAttribute("data-accent");
  }

  // ── layout ──
  const stepBox = h("div", { class: "m-cook-step", "aria-live": "polite" });
  const dots = h("div", { class: "m-cook-dots", role: "tablist", "aria-label": t("Steps") });
  const prev = h("button", { type: "button", class: "m-btn ml-cookprev", "data-variant": "ghost", onclick: () => go(at - 1) }, icon("chevronLeft"), h("span", {}, t("Back")));
  const next = h("button", { type: "button", class: "m-btn ml-cooknext", onclick: () => (at < r.steps.length - 1 ? go(at + 1) : finish()) });
  const ingPanel = h("aside", { class: "m-card ml-cookings", "aria-labelledby": "ml-cookings-h" });
  const ingBtn = h("button", { type: "button", class: "m-pill ml-ingtoggle", "aria-expanded": "false", onclick: () => { showIngredients = !showIngredients; renderPanel(); } }, icon("list"), t("Ingredients"));

  clear(root, h("div", { class: "m-cook ml-cook", lang: getLang() },
    h("div", { class: "m-cook-bar" },
      iconButton("x", t("Close Cooking Mode"), () => { location.hash = `#/r/${encodeURIComponent(r.id)}`; }, { size: "sm", cls: "ml-cookclose" }),
      h("div", { class: "ml-cooktitle" }, h("b", { lang: r.lang }, r.title || t("Untitled Recipe")),
        h("span", {}, `${num(servings(), 2)} ${yieldLabel({ amount: servings(), unit: r.yield.unit })}`)),
      awake, ingBtn),
    h("div", { class: "ml-cookmain" },
      h("section", { class: "ml-cookcol", "aria-label": t("Steps") }, dots, stepBox,
        h("div", { class: "m-cook-nav" }, prev, next)),
      ingPanel)));

  function renderDots() {
    clear(dots, r.steps.map((st, i) => h("button", { type: "button", role: "tab", class: "m-cook-dot", "aria-selected": String(i === at), "aria-label": t("Step {n}", { n: i + 1 }), title: st.title || t("Step {n}", { n: i + 1 }), onclick: () => go(i) })));
  }

  function stepParts(st) {
    const byId = new Map(r.ingredients.map((i) => [i.id, i]));
    const out = [];
    for (const seg of segmentStep(st.text, r.ingredients, { lang: r.lang, noLink: st.noLink })) {
      const ing = seg.ref && byId.get(seg.ref);
      if (ing) {
        const d = amountOf(ing);
        out.push(h("span", { class: "m-cook-ing", "data-done": checked.has(ing.id) ? "" : null }, seg.text, d.qty || (d.fixed && d.text) ? h("small", {}, d.text) : null));
      } else {
        for (const part of convertTemps(seg.text, store.get().units)) out.push(part.temp ? h("span", { class: "ml-temp", title: t("Original: {amount}", { amount: part.original }) }, part.text) : part.text);
      }
    }
    return out;
  }

  function renderStep() {
    remember();
    if (!r.steps.length) {
      clear(stepBox, h("p", { class: "m-hint" }, t("This recipe has no steps yet.")));
      prev.hidden = true; next.hidden = true; return;
    }
    const st = r.steps[at];
    const label = st.title || "";
    const timers = [];
    if (st.minutes) timers.push({ minutes: st.minutes, text: formatMinutes(st.minutes, getLang()) });
    for (const d of durationsIn(plainText(st.text))) if (!timers.some((x) => x.minutes === d.minutes)) timers.push({ minutes: d.minutes, text: formatMinutes(d.minutes, getLang()) });
    const used = new Set();
    for (const seg of segmentStep(st.text, r.ingredients, { lang: r.lang, noLink: st.noLink })) if (seg.ref) used.add(seg.ref);
    clear(stepBox,
      h("div", { class: "m-cook-no" }, t("Step {n} of {total}", { n: at + 1, total: r.steps.length })),
      label ? h("h2", { class: "m-cook-title", lang: r.lang }, label) : null,
      h("p", { class: "m-cook-text", lang: r.lang }, stepParts(st)),
      timers.length ? h("div", { class: "ml-btnrow ml-cooktimers" }, timers.map((x) => h("button", { type: "button", class: "m-pill", onclick: () => app.timers.start(`${t("Step {n}", { n: at + 1 })}${label ? ` · ${label}` : ""}`, x.minutes) }, icon("timer"), t("Timer {time}", { time: x.text })))) : null,
      used.size ? h("ul", { class: "m-cook-uses", "aria-label": t("Ingredients in This Step") }, [...used].map((iid) => {
        const ing = r.ingredients.find((x) => x.id === iid);
        return ing ? h("li", {}, h("b", {}, amountOf(ing).text), " ", h("span", { lang: r.lang }, nameFor(ing, { factor: factor(), lang: r.lang }))) : null;
      })) : null);
    prev.disabled = at === 0;
    clear(next, h("span", {}, at < r.steps.length - 1 ? t("Next Step") : t("Done Cooking")), icon(at < r.steps.length - 1 ? "chevronRight" : "check"));
    for (const [i, d] of [...dots.children].entries()) d.setAttribute("aria-selected", String(i === at));
  }

  function renderPanel() {
    ingBtn.setAttribute("aria-expanded", String(showIngredients));
    ingPanel.hidden = !showIngredients;
    root.querySelector(".ml-cook").toggleAttribute("data-ings", showIngredients);
    clear(ingPanel,
      h("div", { class: "ml-cookingshead" }, h("h2", { class: "m-section-title", id: "ml-cookings-h" }, t("Ingredients")),
        iconButton("x", t("Hide Ingredients"), () => { showIngredients = false; renderPanel(); ingBtn.focus(); }, { size: "xs", cls: "ml-cookingsx" })),
      h("p", { class: "m-hint" }, t("Tick off what is ready.")),
      ingredientGroups(r).map((g) => [
        g.name ? h("h3", { class: "m-ing-group", lang: r.lang }, g.name) : null,
        h("ul", { class: "m-checklist" }, g.items.map((ing) => {
          const on = checked.has(ing.id);
          const d = amountOf(ing);
          return h("li", {}, h("button", { type: "button", class: "m-checkrow", role: "checkbox", "aria-checked": String(on), onclick: () => { if (on) checked.delete(ing.id); else checked.add(ing.id); renderPanel(); renderStep(); } },
            h("span", { class: "m-check", "aria-hidden": "true" }, icon("check", { cls: "" })),
            h("span", { class: "m-checkrow-qty" }, d.text),
            h("span", { class: "m-checkrow-name", lang: r.lang }, nameFor(ing, { factor: factor(), lang: r.lang }), ing.note ? h("span", { class: "m-ing-note" }, `, ${ing.note}`) : null)));
        })),
      ]));
  }

  function go(i) {
    if (i < 0 || i >= r.steps.length || i === at) return;
    at = i;
    renderStep();
    announce(t("Step {n} of {total}", { n: at + 1, total: r.steps.length }));
  }
  function finish() {
    if (app.timers.running()) { announce(t("Timers keep running.")); }
    location.hash = `#/r/${encodeURIComponent(r.id)}`;
  }

  // keys and swipes
  const onKey = (e) => {
    if (e.target.closest?.("input, textarea, select, .ml-modal, .m-popover")) return;
    if (e.key === "ArrowRight" || e.key === "PageDown" || (e.key === " " && !e.target.closest?.("button"))) { e.preventDefault(); go(at + 1); }
    else if (e.key === "ArrowLeft" || e.key === "PageUp") { e.preventDefault(); go(at - 1); }
    else if (e.key === "Escape") { e.preventDefault(); location.hash = `#/r/${encodeURIComponent(r.id)}`; }
  };
  document.addEventListener("keydown", onKey);
  let touch = null;
  stepBox.addEventListener("pointerdown", (e) => { if (e.pointerType !== "mouse") touch = { x: e.clientX, y: e.clientY }; });
  stepBox.addEventListener("pointerup", (e) => {
    if (!touch) return;
    const dx = e.clientX - touch.x, dy = e.clientY - touch.y;
    touch = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) go(at + (dx < 0 ? 1 : -1));
  });
  stepBox.addEventListener("pointercancel", () => { touch = null; });

  document.title = `${r.title} · ${t("Cooking Mode")}`;
  renderAwake(); renderDots(); renderStep(); renderPanel();
  keepAwake();
  const unsub = store.subscribe((c) => { if (c.has("units")) { renderStep(); renderPanel(); } });
  return {
    destroy() {
      unsub();
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("visibilitychange", onVisible);
      lock?.release?.().catch(() => {});
    },
  };
}
