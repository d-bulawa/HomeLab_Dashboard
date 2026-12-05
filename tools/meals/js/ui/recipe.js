// Recipe page: photo, title, facts, favorite and rating; ingredients with the servings
// stepper (instant scaling, reset, original amount on tap, aria-live announcement); steps
// with highlighted ingredients (hover: tooltip, tap: popover with the scaled amount) and
// oven temperatures in the chosen unit system; notes, nutrition. Phones get a sticky
// servings strip. Recipe text keeps its own language (lang attribute). Actions: cooking
// mode, add the ingredients (current servings) to the shopping list, add to the week plan.

import { h, icon, iconButton, clear, announce, nextId } from "./dom.js";
import { openPopover, menuKeys } from "./popover.js";
import { confirmInline } from "./dialogs.js";
import { heroOf, favButton, yieldLabel } from "./card.js";
import { t, num, getLang } from "../i18n.js";
import { displayAmount, convertTemps, parseNumber } from "../model/quantity.js";
import { segmentStep } from "../model/match.js";
import { nameFor } from "../model/plural.js";
import { ingredientGroups, totalMinutes, formatMinutes, LEVELS, CATEGORY_LABELS } from "../model/recipe.js";

export function mountRecipe(app, root, id) {
  const { store } = app;
  let openRef = null;

  const servingsOf = (r) => store.get().servings[r.id] ?? r.yield.amount;
  function setServings(r, v) {
    v = Math.max(0.25, Math.min(999, Math.round(v * 4) / 4));
    const next = { ...store.get().servings };
    if (v === r.yield.amount) delete next[r.id]; else next[r.id] = v;
    store.set({ servings: next });
    announce(t("Amounts for {n} {unit}", { n: num(v, 2), unit: yieldLabel({ amount: v, unit: r.yield.unit }) }));
  }

  function stepper(r, { cls = "" } = {}) {
    const n = servingsOf(r);
    const changed = n !== r.yield.amount;
    const inputId = nextId("ml-serv");
    const input = h("input", { id: inputId, type: "text", inputmode: "decimal", value: num(n, 2), "aria-label": t("Servings: {unit}", { unit: yieldLabel(r.yield) }), autocomplete: "off" });
    const commit = () => { const v = parseNumber(input.value); if (v && v > 0) setServings(r, v); else input.value = num(servingsOf(r), 2); };
    input.addEventListener("change", commit);
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); commit(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); setServings(r, Math.floor(servingsOf(r)) + 1); }
      else if (e.key === "ArrowDown") { e.preventDefault(); setServings(r, Math.max(1, Math.ceil(servingsOf(r)) - 1)); }
    });
    input.addEventListener("focus", () => input.select());
    const down = Math.ceil(n) - 1;
    return h("div", { class: `m-servings ${cls}`.trim() },
      h("div", { class: "m-stepper", "data-changed": changed ? "" : null },
        h("button", { type: "button", "aria-label": t("Fewer"), title: t("Fewer"), disabled: down < 1 && n <= 1, onclick: () => setServings(r, down >= 1 ? down : n / 2) }, icon("minus", { cls: "" })),
        input,
        h("button", { type: "button", "aria-label": t("More"), title: t("More"), onclick: () => setServings(r, Math.floor(n) + 1) }, icon("plus", { cls: "" }))),
      h("label", { for: inputId, class: "ml-servlabel" }, yieldLabel({ amount: n, unit: r.yield.unit })),
      changed ? h("button", { type: "button", class: "m-pill ml-reset", onclick: () => setServings(r, r.yield.amount), title: t("Back to {n} as in the Recipe", { n: num(r.yield.amount) }) }, icon("reset"), t("Reset")) : null);
  }

  function ingredients(r) {
    const s = store.get();
    const factor = servingsOf(r) / r.yield.amount;
    const opts = { factor, system: s.units, lang: getLang() };
    return ingredientGroups(r).map((g) => [
      g.name ? h("h3", { class: "m-ing-group", lang: r.lang }, g.name) : null,
      h("ul", { class: "m-ing" }, g.items.map((ing) => {
        const d = displayAmount(ing, opts);
        const changed = d.scaled || d.converted;
        // the name follows the amount shown: "1 Zwiebel", "3 Zwiebeln" (also when showing the original)
        const name = document.createTextNode(nameFor(ing, { factor, lang: r.lang }));
        const qty = changed
          ? h("button", { type: "button", class: "m-qty", "data-scaled": "", title: t("Original: {amount}", { amount: d.original }), "aria-label": t("{amount}, original: {original}", { amount: d.text, original: d.original }),
            onclick: (e) => { const b = e.currentTarget; const orig = b.dataset.orig === "1"; b.dataset.orig = orig ? "0" : "1"; b.textContent = orig ? d.text : d.original; name.nodeValue = nameFor(ing, { factor: orig ? factor : 1, lang: r.lang }); } }, d.text)
          : h("span", { class: "m-qty", "data-fixed": d.fixed ? "" : null }, d.text);
        return h("li", { "data-ing": ing.id }, qty,
          h("span", { class: "ml-ingname", lang: r.lang }, name,
            ing.note ? h("span", { class: "m-ing-note" }, `, ${ing.note}`) : null,
            ing.optional ? h("span", { class: "m-opt" }, t("Optional")) : null));
      })),
    ]);
  }

  function stepText(r, st) {
    const s = store.get();
    const factor = servingsOf(r) / r.yield.amount;
    const byId = new Map(r.ingredients.map((i) => [i.id, i]));
    const segs = segmentStep(st.text, r.ingredients, { lang: r.lang, noLink: st.noLink });
    const out = [];
    for (const seg of segs) {
      const ing = seg.ref && byId.get(seg.ref);
      if (ing) {
        const d = displayAmount(ing, { factor, system: s.units, lang: getLang() });
        const tip = [d.text, nameFor(ing, { factor, lang: r.lang })].filter(Boolean).join(" ");
        out.push(h("button", { type: "button", class: "m-ing-ref", "aria-expanded": "false", "data-ing": ing.id, title: tip, "aria-label": `${seg.text} (${tip})`,
          onclick: (e) => showRef(e.currentTarget, ing, d, factor) }, seg.text));
      } else {
        for (const part of convertTemps(seg.text, s.units)) {
          out.push(part.temp ? h("span", { class: "ml-temp", title: t("Original: {amount}", { amount: part.original }) }, part.text) : part.text);
        }
      }
    }
    return out;
  }

  function showRef(btn, ing, d, factor = 1) {
    const again = openRef?.btn === btn;
    closeRef();
    if (again) return;
    const pop = h("span", { class: "m-ing-pop", role: "tooltip", id: nextId("ml-ref") },
      h("b", {}, d.text || "–"), h("span", { lang: btn.closest("[lang]")?.lang }, [nameFor(ing, { factor, lang: btn.closest("[lang]")?.lang }), ing.note].filter(Boolean).join(", ")),
      d.scaled || d.converted ? h("span", { class: "ml-popsub" }, t("Original: {amount}", { amount: d.original })) : null,
      ing.optional ? h("span", { class: "ml-popsub" }, t("Optional")) : null);
    btn.after(pop);
    btn.setAttribute("aria-expanded", "true");
    btn.setAttribute("aria-describedby", pop.id);
    // below the word, kept inside the step column
    const host = pop.offsetParent?.getBoundingClientRect();
    const b = btn.getBoundingClientRect();
    if (host) {
      const left = Math.max(0, Math.min(b.left - host.left - 20, host.width - pop.offsetWidth));
      pop.style.left = `${left}px`;
      pop.style.top = `${b.bottom - host.top + 6}px`;
    }
    openRef = { btn, pop };
    // also mark the line in the ingredient list
    root.querySelector(`.m-ing li[data-ing="${CSS.escape(ing.id)}"]`)?.setAttribute("data-hl", "");
  }
  function closeRef() {
    if (!openRef) return;
    openRef.pop.remove();
    openRef.btn.setAttribute("aria-expanded", "false");
    openRef.btn.removeAttribute("aria-describedby");
    root.querySelectorAll(".m-ing li[data-hl]").forEach((li) => li.removeAttribute("data-hl"));
    openRef = null;
  }
  const onDocDown = (e) => { if (openRef && !openRef.btn.contains(e.target) && !openRef.pop.contains(e.target)) closeRef(); };
  const onKey = (e) => { if (e.key === "Escape" && openRef) { const b = openRef.btn; closeRef(); b.focus(); } };
  document.addEventListener("pointerdown", onDocDown, true);
  document.addEventListener("keydown", onKey);

  // nutrition as written in the recipe, a compact row in the header (not recalculated)
  function nutrition(r) {
    if (!r.nutrition) return null;
    const vals = [["kcal", "kcal", ""], ["protein", "Protein", " g"], ["carbs", "Carbs", " g"], ["fat", "Fat", " g"]].filter(([k]) => r.nutrition[k] != null);
    if (!vals.length) return null;
    return h("div", { class: "ml-nutrition", lang: getLang() },
      h("span", { class: "ml-nutrihead", title: t("As written in the recipe; not recalculated.") }, t("Nutrition per Serving")),
      h("div", { class: "m-kpis" }, vals.map(([k, label, u]) => h("div", { class: "m-kpi" }, h("b", {}, `${num(r.nutrition[k], 0)}${u}`), h("span", {}, t(label))))));
  }

  function stars(r) {
    return h("div", { class: "ml-stars", role: "group", "aria-label": t("Rating") },
      [1, 2, 3, 4, 5].map((n) => h("button", { type: "button", class: "ml-star", "aria-pressed": String(r.rating >= n), "aria-label": t("{n} of 5 Stars", { n }), title: t("{n} of 5 Stars", { n }),
        onclick: () => app.rate(r.id, r.rating === n ? 0 : n) }, icon("star", { cls: "" }))));
  }

  function openMore(anchor, r) {
    openPopover({
      id: "recipe-more", anchor, label: t("More"), role: "menu", width: 250,
      content: (close) => {
        const del = h("button", { type: "button", role: "menuitem", class: "m-item ml-menuitem" }, icon("trash"), h("span", { class: "m-item-name" }, t("Delete Recipe")));
        del.addEventListener("click", () => confirmInline(del, {
          text: t("Delete “{title}”? It stays in the backups, and Undo brings it back.", { title: r.title }),
          confirm: t("Delete"),
          onConfirm: () => { close(); app.deleteRecipe(r.id); },
        }));
        const m = h("div", { role: "none" },
          h("button", { type: "button", role: "menuitem", class: "m-item ml-menuitem", onclick: () => { close(); app.addToPlan(r.id, servingsOf(r)); } }, icon("calendar"), h("span", { class: "m-item-name" }, t("Add to Week Plan"))),
          h("button", { type: "button", role: "menuitem", class: "m-item ml-menuitem", onclick: () => { close(); app.addToShopping(r.id, servingsOf(r)); } }, icon("basket"), h("span", { class: "m-item-name" }, t("Add to Shopping List"))),
          h("div", { class: "m-sep" }),
          h("button", { type: "button", role: "menuitem", class: "m-item ml-menuitem", onclick: () => { close(); app.duplicate(r.id); } }, icon("copy"), h("span", { class: "m-item-name" }, t("Duplicate"))),
          del);
        menuKeys(m);
        return m;
      },
    });
  }

  function render() {
    closeRef();
    const r = app.ctl.recipe(id);
    if (!r) {
      clear(root, h("div", { class: "m-card ml-state" }, h("div", { class: "m-empty" },
        h("h2", { class: "m-dialog-title" }, t("Recipe Not Found")),
        h("p", { class: "m-hint" }, t("It may have been deleted.")),
        h("a", { class: "m-btn", href: "#/" }, icon("arrowLeft"), t("All Recipes")))));
      document.title = `Mace ${t("Meals")}`;
      return;
    }
    document.title = `${r.title} · Mace ${t("Meals")}`;
    const lang = getLang();
    const changed = servingsOf(r) !== r.yield.amount;
    const facts = [
      r.time.prep ? [t("Prep"), formatMinutes(r.time.prep, lang)] : null,
      r.time.cook ? [t("Cook"), formatMinutes(r.time.cook, lang)] : null,
      totalMinutes(r) ? [t("Total"), formatMinutes(totalMinutes(r), lang)] : null,
      [t("Difficulty"), r.level ? t(LEVELS[r.level]) : "–"],
    ].filter(Boolean);
    const hero = heroOf(app, r, { cls: "ml-pagehero", title: false });
    hero.append(favButton(app, r));
    const isUrl = /^https?:\/\//i.test(r.source);
    const tags = [r.category ? t(CATEGORY_LABELS[r.category] || r.category) : null, r.cuisine || null].filter(Boolean);

    clear(root, h("article", { class: "ml-recipe", lang: r.lang },
      h("div", { class: "ml-rtop", lang: getLang() },
        h("a", { class: "m-pill ml-back", href: "#/", "aria-label": t("All Recipes") }, icon("arrowLeft"), h("span", {}, t("All Recipes"))),
        h("span", { class: "ml-flex" }),
        iconButton("calendar", t("Add to Week Plan"), () => app.addToPlan(r.id, servingsOf(r)), { size: "sm", cls: "ml-planit", haspopup: "dialog" }),
        h("a", { class: "m-btn ml-editbtn", "data-variant": "ghost", href: `#/r/${encodeURIComponent(r.id)}/edit` }, icon("pencil"), h("span", {}, t("Edit"))),
        r.steps.length ? h("a", { class: "m-btn ml-cookbtn", href: `#/r/${encodeURIComponent(r.id)}/cook` }, icon("chef"), h("span", {}, t("Start Cooking"))) : null,
        iconButton("more", t("More: Week Plan, Shopping List, Duplicate, Delete"), (e) => openMore(e.currentTarget, r), { size: "sm", haspopup: "menu", expanded: false })),
      h("header", { class: "ml-rhead" },
        hero,
        h("div", { class: "ml-rinfo" },
          h("h1", { class: "ml-rtitle" }, r.title || t("Untitled Recipe")),
          r.description ? h("p", { class: "ml-rdesc" }, r.description) : null,
          h("div", { class: "ml-taglist", lang: getLang() }, tags.map((x) => h("span", { class: "m-tag", "data-accent": "" }, x)), r.tags.map((x) => h("span", { class: "m-tag", lang: r.lang }, `#${x}`)), stars(r)),
          h("div", { class: "m-kpis ml-facts", lang: getLang() }, facts.map(([k, v]) => h("div", { class: "m-kpi" }, h("b", {}, v), h("span", {}, k)))),
          nutrition(r),
          r.source ? h("div", { class: "ml-source", lang: getLang() }, `${t("Source")}: `, isUrl ? h("a", { href: r.source, target: "_blank", rel: "noopener noreferrer" }, r.source.replace(/^https?:\/\/(www\.)?/, "").replace(/\/.*$/, ""), icon("external")) : h("span", { lang: r.lang }, r.source)) : null)),
      h("div", { class: "ml-rbody" },
        h("section", { class: "m-card ml-ingcard", "aria-labelledby": "ml-ing-h" },
          h("div", { class: "ml-inghead", lang: getLang() },
            h("h2", { class: "m-section-title", id: "ml-ing-h" }, t("Ingredients")),
            stepper(r)),
          changed ? h("p", { class: "m-hint ml-timehint", lang: getLang() }, icon("info"), t("Times stay as written. Larger amounts can take longer.")) : null,
          ingredients(r),
          r.ingredients.length ? h("div", { class: "ml-ingfoot", lang: getLang() },
            h("button", { type: "button", class: "m-pill", onclick: () => app.addToShopping(r.id, servingsOf(r)) }, icon("basket"),
              changed ? t("Add to Shopping List ({n})", { n: `${num(servingsOf(r), 2)} ${yieldLabel({ amount: servingsOf(r), unit: r.yield.unit })}` }) : t("Add to Shopping List"))) : null),
        h("div", { class: "ml-rmain" },
          h("section", { class: "m-card ml-stepcard", "aria-labelledby": "ml-steps-h" },
          h("h2", { class: "m-section-title", id: "ml-steps-h", lang: getLang() }, t("Steps")),
          r.steps.length ? h("ol", { class: "m-steps" }, r.steps.map((st, i) => h("li", { class: "m-step" },
            h("span", { class: "m-step-no", "aria-hidden": "true" }, String(i + 1)),
            h("div", { class: "ml-stepmain" },
              st.title || st.minutes ? h("h3", {}, h("span", { class: "ml-sr" }, `${t("Step {n}", { n: i + 1 })}: `), st.title || null,
                st.minutes ? h("span", { class: "m-time", lang: getLang() }, icon("clock", { cls: "" }), formatMinutes(st.minutes, getLang())) : null) : h("span", { class: "ml-sr" }, t("Step {n}", { n: i + 1 })),
              h("p", {}, stepText(r, st)))))) : h("p", { class: "m-hint" }, t("No Steps Yet."))),
          r.notes ? h("section", { class: "m-card ml-notes" }, h("h2", { class: "m-section-title", lang: getLang() }, t("Notes")), h("p", {}, r.notes)) : null)),
      h("div", { class: "m-strip ml-strip", role: "region", "aria-label": t("Servings"), lang: getLang() }, stepper(r, { cls: "ml-stripstep" }))));
  }

  // keep focus on the stepper input or button across re-renders
  function renderKeepFocus() {
    const a = document.activeElement;
    const inStrip = a?.closest?.(".ml-strip");
    const which = a?.closest?.(".m-stepper") ? [...a.closest(".m-stepper").children].indexOf(a) : -1;
    render();
    if (which >= 0) {
      const st = root.querySelector(inStrip ? ".ml-strip .m-stepper" : ".ml-inghead .m-stepper");
      st?.children[which]?.focus({ preventScroll: true });
    }
  }

  const unsub = store.subscribe((c) => { if (c.has("rev") || c.has("servings") || c.has("units")) renderKeepFocus(); });
  render();
  window.scrollTo({ top: 0 });
  return {
    destroy() { unsub(); closeRef(); document.removeEventListener("pointerdown", onDocDown, true); document.removeEventListener("keydown", onKey); },
  };
}
