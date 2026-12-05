// Week plan (#/plan): Monday to Sunday, one row per day with the planned dishes. A dish is a
// recipe with its servings or free text ("Leftovers"). Add with the picker (search, favorites
// and often planned first, or the typed text), change servings, move to another day, remove.
// "Add Week to Shopping List" adds the ingredients of every planned recipe not added yet.
// The shown week is kept for the session (app.planWeek). Also: the "Add to Week Plan"
// dialog of the recipe page.

import { h, icon, iconButton, clear, nextId, announce, CATEGORY_ICON } from "./dom.js";
import { openPopover, closePopover, menuKeys, toast } from "./popover.js";
import { openDialog } from "./dialogs.js";
import { yieldLabel } from "./card.js";
import { t, tn, num, locale, getLang } from "../i18n.js";
import { isoDay, addDays, weekStart, weekDays, weekNumber, entriesByDay, toShop, planCounts, parseDay } from "../model/plan.js";
import { itemsFromRecipe, addItems } from "../model/shopping.js";
import { newId, gradientFor } from "../model/recipe.js";
import { matchesQuery } from "../model/search.js";

const today = () => isoDay(new Date());
const dayName = (day, opts = { weekday: "long" }) => new Intl.DateTimeFormat(locale(), opts).format(parseDay(day));
export const dayLabel = (day) => {
  const d = parseDay(day);
  return `${new Intl.DateTimeFormat(locale(), { weekday: "short" }).format(d)}, ${new Intl.DateTimeFormat(locale(), { day: "numeric", month: "short" }).format(d)}`;
};

/** Plan a recipe (or text) for a day. */
export function planEntry(app, { date, recipeId = null, title = "", servings = null }) {
  const r = recipeId ? app.ctl.recipe(recipeId) : null;
  const name = r?.title || title;
  app.ctl.edit({ code: "Planned {title} for {date}", vars: { title: name, date } }, (d) => {
    const id = newId("p");
    d.plan[id] = { id, date, recipeId, title: r ? "" : title, servings: r ? servings || r.yield.amount : null, note: "", shopped: false, added: new Date().toISOString(), by: app.userName };
  });
}

/** Adds plan entries' ingredients to the shopping list and marks them as shopped. */
export function shopEntries(app, entries, label) {
  if (!entries.length) return;
  const res = app.ctl.edit(label, (d) => {
    let added = 0, merged = 0;
    for (const e of entries) {
      const r = d.recipes[e.recipeId];
      if (!r) continue;
      const out = addItems(d.shopping, itemsFromRecipe(r, e.servings || r.yield.amount), { newId, by: app.userName });
      added += out.added; merged += out.merged;
      if (d.plan[e.id]) d.plan[e.id].shopped = true;
    }
    return { added, merged };
  });
  if (res) toast(shoppingToast(res));
}
export const shoppingToast = ({ added, merged }) => [tn(added, "{n} item added to the shopping list.", "{n} items added to the shopping list."), merged ? tn(merged, "{n} added to an item already on the list.", "{n} added to items already on the list.") : ""].filter(Boolean).join(" ");

export function mountPlan(app, root) {
  const { store } = app;
  app.planWeek ||= weekStart(today());
  const head = h("div", { class: "ml-pagehead" });
  const days = h("div", { class: "ml-week" });
  clear(root, h("div", { class: "ml-plan" }, head, days));

  function setWeek(monday) { app.planWeek = monday; render(); announce(t("Week {n}", { n: weekNumber(monday) })); }

  function render() {
    const book = app.ctl.book;
    const monday = app.planWeek;
    const list = weekDays(monday);
    const byDay = entriesByDay(book.plan, list);
    const pending = toShop(book.plan, list, book.recipes);
    const isThis = monday === weekStart(today());
    const range = `${new Intl.DateTimeFormat(locale(), { day: "numeric", month: "short" }).format(parseDay(list[0]))} – ${new Intl.DateTimeFormat(locale(), { day: "numeric", month: "short", year: "numeric" }).format(parseDay(list[6]))}`;
    document.title = `${t("Week Plan")} · Mace ${t("Meals")}`;
    clear(head,
      h("div", { class: "ml-pagetitle" },
        h("h1", { class: "ml-h1" }, t("Week {n}", { n: weekNumber(monday) })),
        h("p", { class: "m-hint" }, range, isThis ? ` · ${t("This Week")}` : "")),
      h("div", { class: "ml-btnrow ml-pageactions" },
        h("div", { class: "ml-weeknav" },
          iconButton("chevronLeft", t("Previous Week"), () => setWeek(addDays(monday, -7)), { size: "sm" }),
          h("button", { type: "button", class: "m-pill", disabled: isThis, onclick: () => setWeek(weekStart(today())) }, t("This Week")),
          iconButton("chevronRight", t("Next Week"), () => setWeek(addDays(monday, 7)), { size: "sm" })),
        h("button", { type: "button", class: "m-btn", disabled: !pending.length, title: pending.length ? null : t("Every planned recipe of this week is on the list."),
          onclick: () => shopEntries(app, pending, { code: "Added Week {n} to the Shopping List", vars: { n: weekNumber(monday) } }) },
          icon("basket"), h("span", {}, pending.length ? t("Add Week to Shopping List ({n})", { n: pending.length }) : t("Week Is on the List")))));
    clear(days, list.map((day) => dayRow(day, byDay.get(day), list)));
  }

  function dayRow(day, entries, week) {
    const isToday = day === today();
    const past = day < today();
    const addBtn = h("button", { type: "button", class: "m-pill ml-dayadd", "aria-haspopup": "dialog", "aria-label": t("Add a Dish for {day}", { day: dayName(day) }), onclick: (e) => openPicker(e.currentTarget, day) }, icon("plus"), h("span", {}, t("Add")));
    return h("section", { class: "m-day", "data-today": isToday ? "" : null, "data-past": past ? "" : null, "aria-label": dayName(day, { weekday: "long", day: "numeric", month: "long" }) },
      h("div", { class: "m-day-head" },
        h("b", {}, dayName(day, { weekday: "short" })),
        h("span", {}, new Intl.DateTimeFormat(locale(), { day: "numeric", month: "short" }).format(parseDay(day))),
        isToday ? h("span", { class: "m-tag", "data-accent": "" }, t("Today")) : null),
      h("ul", { class: "m-day-list" }, entries.map((e) => entryRow(e, week))),
      addBtn);
  }

  function entryRow(e, week) {
    const r = e.recipeId ? app.ctl.recipe(e.recipeId) : null;
    const title = r?.title || e.title || t("Deleted Recipe");
    const thumb = h("span", { class: "m-plan-thumb", "aria-hidden": "true" });
    if (r?.photo) app.ctl.files.get(r.photo).then((u) => { thumb.style.backgroundImage = `url("${u}")`; }).catch(() => {});
    else if (r) { const [a, b] = gradientFor("category", r.category); thumb.style.background = `linear-gradient(150deg, ${a}, ${b})`; thumb.append(icon(CATEGORY_ICON[r.category] || "utensils", { cls: "" })); }
    else thumb.append(icon(e.recipeId ? "x" : "pencil", { cls: "" }));
    return h("li", { class: "m-plan-item", "data-id": e.id, "data-text": r ? null : "" },
      thumb,
      h("div", { class: "m-plan-text" },
        r ? h("a", { href: `#/r/${encodeURIComponent(r.id)}`, lang: r.lang }, title) : h("span", {}, title),
        h("span", { class: "m-plan-meta" },
          r ? `${num(e.servings || r.yield.amount, 2)} ${yieldLabel({ amount: e.servings || r.yield.amount, unit: r.yield.unit })}` : null,
          r && e.shopped ? h("span", { class: "ml-shopped" }, icon("check", { cls: "" }), t("On the List")) : null)),
      iconButton("more", t("More for {title}", { title }), (ev) => entryMenu(ev.currentTarget, e, r, title, week), { size: "xs", haspopup: "menu", cls: "ml-rowmore" }));
  }

  function entryMenu(anchor, e, r, title, week) {
    openPopover({ id: "plan-item", anchor, label: title, role: "menu", width: 260, content: (close) => {
      const item = (ic, text, fn) => h("button", { type: "button", role: "menuitem", class: "m-item ml-menuitem", onclick: () => { close(); fn(); } }, ic ? icon(ic) : null, h("span", { class: "m-item-name" }, text));
      const n = e.servings || r?.yield.amount || 0;
      const setServ = (v) => app.ctl.edit({ code: "Changed Servings of {title} in the Week Plan", vars: { title } }, (d) => { d.plan[e.id].servings = v; d.plan[e.id].shopped = false; });
      const m = h("div", { role: "none" },
        r ? item("chef", t("Open Recipe"), () => { location.hash = `#/r/${encodeURIComponent(r.id)}`; }) : null,
        r ? h("div", { class: "m-row ml-menurow" }, h("span", {}, yieldLabel({ amount: n, unit: r.yield.unit })),
          h("div", { class: "m-stepper ml-ministep" },
            h("button", { type: "button", "aria-label": t("Fewer"), disabled: n <= 1, onclick: () => { close(); setServ(Math.max(1, Math.ceil(n) - 1)); } }, icon("minus", { cls: "" })),
            h("span", { class: "ml-ministepn" }, num(n, 2)),
            h("button", { type: "button", "aria-label": t("More"), onclick: () => { close(); setServ(Math.floor(n) + 1); } }, icon("plus", { cls: "" })))) : null,
        r ? item("basket", e.shopped ? t("Add to Shopping List Again") : t("Add to Shopping List"), () => shopEntries(app, [e], { code: "Added {title} to the Shopping List", vars: { title } })) : null,
        h("div", { class: "m-pop-title" }, t("Move to")),
        week.filter((d) => d !== e.date).map((d) => item(null, dayLabel(d), () => app.ctl.edit({ code: "Moved {title} to {date}", vars: { title, date: d } }, (b) => { b.plan[e.id].date = d; }))),
        item(null, t("Next Week, Same Day"), () => app.ctl.edit({ code: "Moved {title} to {date}", vars: { title, date: addDays(e.date, 7) } }, (b) => { b.plan[e.id].date = addDays(e.date, 7); })),
        h("div", { class: "m-sep" }),
        item("trash", t("Remove from Plan"), () => {
          app.ctl.edit({ code: "Removed {title} from the Week Plan", vars: { title } }, (b) => { delete b.plan[e.id]; });
          toast(t("“{title}” removed. Undo brings it back.", { title }));
        }));
      menuKeys(m);
      return m;
    } });
  }

  function openPicker(anchor, day) {
    openPopover({ id: "plan-pick", anchor, label: t("Add a Dish for {day}", { day: dayName(day) }), width: 340, content: () => recipePicker(app, {
      onPick: (r) => { closePopover(); planEntry(app, { date: day, recipeId: r.id }); },
      onText: (text) => { closePopover(); planEntry(app, { date: day, title: text }); },
    }) });
  }

  function renderKeepFocus() {
    const a = document.activeElement;
    const rowId = a?.closest?.("li[data-id]")?.dataset.id;
    render();
    if (rowId) root.querySelector(`li[data-id="${CSS.escape(rowId)}"] .ml-rowmore`)?.focus({ preventScroll: true });
  }
  const unsub = store.subscribe((c) => { if (c.has("rev")) renderKeepFocus(); });
  render();
  return { destroy: unsub };
}

/** Search field + list of recipes (favorites and often planned first) + "Add as Text". */
export function recipePicker(app, { onPick, onText }) {
  const id = nextId("ml-pick");
  const input = h("input", { id, class: "m-input", type: "text", enterkeyhint: "done", autocomplete: "off", placeholder: t("Search Recipes or Type a Dish"), "data-autofocus": "" });
  const list = h("div", { class: "ml-picklist", role: "listbox", "aria-label": t("Recipes") });
  const counts = planCounts(app.ctl.book.plan);
  const coll = new Intl.Collator(getLang());
  const all = Object.values(app.ctl.book.recipes).filter((r) => r.title)
    .sort((a, b) => Number(b.favorite) - Number(a.favorite) || (counts.get(b.id) || 0) - (counts.get(a.id) || 0) || coll.compare(a.title, b.title));
  function render() {
    const q = input.value.trim();
    const hits = (q ? all.filter((r) => matchesQuery(r, q)) : all).slice(0, 40);
    clear(list,
      hits.map((r) => h("button", { type: "button", role: "option", class: "m-item ml-menuitem", onclick: () => onPick(r) },
        r.favorite ? icon("heart", { cls: "m-ico ml-favico" }) : icon(CATEGORY_ICON[r.category] || "utensils"),
        h("span", { class: "m-item-name", lang: r.lang }, r.title),
        counts.get(r.id) ? h("span", { class: "m-item-state" }, tn(counts.get(r.id), "{n}×", "{n}×")) : null)),
      q ? h("button", { type: "button", role: "option", class: "m-item ml-menuitem ml-picktext", onclick: () => onText(q) }, icon("pencil"), h("span", { class: "m-item-name" }, t("Add as Text: “{text}”", { text: q }))) : null,
      !hits.length && !q ? h("p", { class: "m-pop-empty" }, t("No recipes yet. Type a dish to plan it as text.")) : null);
  }
  input.addEventListener("input", render);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); const first = list.querySelector("button"); if (first) first.click(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); list.querySelector("button")?.focus(); }
  });
  list.addEventListener("keydown", (e) => {
    const items = [...list.querySelectorAll("button")];
    const i = items.indexOf(document.activeElement);
    if (e.key === "ArrowDown") { e.preventDefault(); items[Math.min(i + 1, items.length - 1)]?.focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); if (i <= 0) input.focus(); else items[i - 1].focus(); }
  });
  render();
  return h("div", { class: "ml-picker" }, h("label", { class: "ml-sr", for: id }, t("Search Recipes or Type a Dish")), input, list);
}

/** Recipe page: choose a day (this week and next) and the servings. */
export function openAddToPlan(app, r, servings) {
  const days = weekDays(weekStart(today())).concat(weekDays(addDays(weekStart(today()), 7))).filter((d) => d >= today());
  let chosen = days[0], n = servings || r.yield.amount;
  const counts = entriesByDay(app.ctl.book.plan, days);
  const grid = h("div", { class: "ml-daypick", role: "radiogroup", "aria-label": t("Day") });
  const renderDays = () => clear(grid, days.map((d) => h("button", { type: "button", role: "radio", class: "m-chip", "aria-checked": String(d === chosen), "aria-pressed": String(d === chosen),
    onclick: () => { chosen = d; renderDays(); grid.querySelector('[aria-checked="true"]')?.focus(); } },
    d === today() ? t("Today") : dayLabel(d), counts.get(d).length ? h("span", { class: "ml-daycount", "aria-label": tn(counts.get(d).length, "{n} dish planned", "{n} dishes planned") }, String(counts.get(d).length)) : null)));
  const nLabel = h("span", { class: "ml-ministepn" });
  const renderN = () => { nLabel.textContent = `${num(n, 2)} ${yieldLabel({ amount: n, unit: r.yield.unit })}`; };
  renderDays(); renderN();
  openDialog({
    title: t("Add to Week Plan"),
    content: (close) => [
      h("div", { class: "ml-dialogbody" },
        h("p", { class: "ml-dlgrecipe", lang: r.lang }, r.title),
        h("div", { class: "m-label" }, t("Day")), grid,
        h("div", { class: "m-row ml-servrow" }, h("span", { class: "m-label" }, t("Servings")),
          h("div", { class: "m-stepper" },
            h("button", { type: "button", "aria-label": t("Fewer"), onclick: () => { n = Math.max(1, Math.ceil(n) - 1); renderN(); } }, icon("minus", { cls: "" })),
            nLabel,
            h("button", { type: "button", "aria-label": t("More"), onclick: () => { n = Math.floor(n) + 1; renderN(); } }, icon("plus", { cls: "" }))))),
      h("div", { class: "ml-dialogbar" },
        h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: () => close() }, t("Cancel")),
        h("button", { type: "button", class: "m-btn", "data-autofocus": "", onclick: () => {
          close();
          planEntry(app, { date: chosen, recipeId: r.id, servings: n });
          toast(t("Planned for {day}.", { day: chosen === today() ? t("Today") : dayLabel(chosen) }));
        } }, icon("calendar"), t("Add to Plan"))),
    ],
  });
}
