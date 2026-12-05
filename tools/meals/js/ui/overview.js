// Overview: toolbar (group by, filters, active filter chips), recipe cards in sections.
// The header's tabs follow the sections (scrollspy). Search comes from the header.

import { h, icon, clear, nextId } from "./dom.js";
import { openPopover, closePopover } from "./popover.js";
import { recipeCard } from "./card.js";
import { t, tn, getLang } from "../i18n.js";
import { groupRecipes, vocabulary, CATEGORY_LABELS, GROUP_BY, TIME_BUCKETS } from "../model/recipe.js";
import { filterRecipes, activeFilterCount } from "../model/search.js";
import { plainText } from "../model/match.js";
import { emptyFilters } from "../state.js";

const MAX_TIMES = [[30, "Under 30 Min"], [60, "Up to 1 Hour"], [120, "Up to 2 Hours"]];
const NONE = { category: "No Category", cuisine: "No Cuisine Given", main: "No Main Ingredient Given" };

export function groupLabel(by, key) {
  if (by === "category") return key ? t(CATEGORY_LABELS[key] || key) : t(NONE.category);
  if (by === "time") return t(TIME_BUCKETS.find(([k]) => k === key)?.[1] || "No Time Given");
  return key || t(NONE[by]);
}
// Where the list was left (per page load): going back from a recipe returns there, as long
// as search, filters and grouping are the same.
let left = null;
const viewKey = (s) => JSON.stringify([s.filters, s.groupBy]);

const slug = (s) => String(s || "none").toLowerCase().normalize("NFD").replace(/[^\w]+/g, "-");

export function mountOverview(app, root) {
  const { store } = app;
  const bar = h("div", { class: "ml-toolbar m-toolbar" });
  const chips = h("div", { class: "ml-activechips", "aria-live": "polite" });
  const list = h("div", { class: "ml-groups" });
  clear(root, h("div", { class: "ml-overview" }, bar, chips, list));

  function renderBar() {
    const s = store.get();
    const n = activeFilterCount(s.filters);
    const seg = h("div", { class: "m-seg ml-groupby", role: "group", "aria-label": t("Group By") },
      Object.entries(GROUP_BY).map(([k, label]) => h("button", { type: "button", "aria-pressed": String(s.groupBy === k), onclick: () => store.set({ groupBy: k }) }, t(label))));
    const groupSel = h("select", { class: "m-select ml-groupsel", "aria-label": t("Group By"), onchange: (e) => store.set({ groupBy: e.target.value }) },
      Object.entries(GROUP_BY).map(([k, label]) => h("option", { value: k, selected: s.groupBy === k }, t(label))));
    const filterBtn = h("button", { type: "button", class: "m-chip ml-filterbtn", "aria-haspopup": "dialog", "aria-expanded": "false", "aria-pressed": String(n > 0),
      onclick: (e) => openFilters(e.currentTarget) }, icon("filter"), t("Filters"), n ? h("span", { class: "ml-count" }, String(n)) : null);
    const fav = h("button", { type: "button", class: "m-chip", "aria-pressed": String(s.filters.favorites), onclick: () => setFilter({ favorites: !store.get().filters.favorites }) }, icon("heart"), t("Favorites"));
    clear(bar, h("span", { class: "m-label ml-barlabel" }, t("Group By")), seg, groupSel, h("span", { class: "ml-flex" }), fav, filterBtn);
  }

  function renderChips() {
    const f = store.get().filters;
    const out = [];
    const chip = (text, clearFn) => h("button", { type: "button", class: "m-chip", "data-removable": "", "aria-pressed": "true", "aria-label": t("Remove Filter: {name}", { name: text }), onclick: clearFn }, text);
    if (f.query) out.push(chip(t("Search: {q}", { q: f.query }), () => app.setQuery("")));
    if (f.maxTime) out.push(chip(t(MAX_TIMES.find(([m]) => m === f.maxTime)?.[1] || ""), () => setFilter({ maxTime: null })));
    for (const c of f.cuisines) out.push(chip(c, () => setFilter({ cuisines: f.cuisines.filter((x) => x !== c) })));
    for (const tg of f.tags) out.push(chip(`#${tg}`, () => setFilter({ tags: f.tags.filter((x) => x !== tg) })));
    const have = f.have.filter(Boolean);
    if (have.length) out.push(chip(t("With: {list}", { list: have.join(", ") }), () => setFilter({ have: [] })));
    if (out.length > 1) out.push(h("button", { type: "button", class: "m-pill ml-clearall", onclick: () => { store.set({ filters: emptyFilters() }); app.header?.setSearch(""); } }, t("Clear All")));
    clear(chips, out);
  }

  function setFilter(patch) { store.set({ filters: { ...store.get().filters, ...patch } }); }

  function openFilters(anchor) {
    const vocab = vocabulary(Object.values(app.ctl.book.recipes));
    openPopover({
      id: "filters", anchor, label: t("Filters"), width: 360,
      content: () => {
        const box = h("div", { class: "ml-filters" });
        const draw = () => {
          const f = store.get().filters;
          const toggle = (arr, v) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);
          const haveId = nextId("ml-have");
          const haveIn = h("input", { id: haveId, class: "m-input", type: "text", value: f.have.join(", "), placeholder: getLang() === "de" ? "Tomate, Feta, Ei" : "tomato, feta, egg", autocomplete: "off" });
          haveIn.addEventListener("change", () => setFilter({ have: haveIn.value.split(/[,;]/).map((x) => x.trim()).filter(Boolean) }));
          haveIn.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); haveIn.dispatchEvent(new Event("change")); } });
          clear(box,
            h("div", { class: "m-pop-title" }, t("Cooking Time")),
            h("div", { class: "ml-chipwrap" }, MAX_TIMES.map(([m, label]) => h("button", { type: "button", class: "m-chip", "aria-pressed": String(f.maxTime === m), onclick: () => { setFilter({ maxTime: f.maxTime === m ? null : m }); draw(); } }, t(label)))),
            vocab.cuisines.length ? [h("div", { class: "m-pop-title" }, t("Cuisine")),
              h("div", { class: "ml-chipwrap" }, vocab.cuisines.map((c) => h("button", { type: "button", class: "m-chip", "aria-pressed": String(f.cuisines.includes(c)), onclick: () => { setFilter({ cuisines: toggle(f.cuisines, c) }); draw(); } }, c)))] : null,
            vocab.tags.length ? [h("div", { class: "m-pop-title" }, t("Tags")),
              h("div", { class: "ml-chipwrap" }, vocab.tags.map((tg) => h("button", { type: "button", class: "m-chip", "aria-pressed": String(f.tags.includes(tg)), onclick: () => { setFilter({ tags: toggle(f.tags, tg) }); draw(); } }, `#${tg}`)))] : null,
            h("div", { class: "m-pop-title" }, h("label", { for: haveId }, t("With These Ingredients"))),
            h("div", { class: "ml-havebox" }, haveIn,
              h("div", { class: "m-seg", role: "group", "aria-label": t("Match") },
                [["any", "Any of Them"], ["all", "All of Them"]].map(([k, label]) => h("button", { type: "button", "aria-pressed": String(f.haveMode === k), onclick: () => { setFilter({ haveMode: k, have: haveIn.value.split(/[,;]/).map((x) => x.trim()).filter(Boolean) }); draw(); } }, t(label)))),
              h("p", { class: "m-hint" }, t("Separate with commas. “Any” sorts by how many are used."))),
            h("div", { class: "ml-popbar" },
              h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: () => { store.set({ filters: { ...emptyFilters(), query: store.get().filters.query } }); draw(); } }, t("Reset Filters")),
              h("button", { type: "button", class: "m-btn", onclick: () => { haveIn.dispatchEvent(new Event("change")); closePopover(); } }, t("Show Recipes"))));
        };
        draw();
        return box;
      },
    });
  }

  let observer = null;
  function renderList() {
    const s = store.get();
    const recipes = Object.values(app.ctl.book.recipes);
    const stepWords = (r) => r.steps.map((st) => plainText(st.text));
    const hits = filterRecipes(recipes, s.filters, stepWords);
    const wanted = s.filters.have.filter(Boolean).length;
    const uses = new Map(hits.map((x) => [x.recipe.id, x.uses]));
    const collator = new Intl.Collator(getLang());
    // with "any" ingredients the best matches come first in one list
    const groups = wanted && s.filters.haveMode === "any"
      ? [{ key: "__have", items: hits.map((x) => x.recipe) }]
      : groupRecipes(hits.map((x) => x.recipe), s.groupBy, collator);
    observer?.disconnect();
    if (!hits.length) {
      clear(list, h("div", { class: "m-card ml-state" }, h("div", { class: "m-empty" },
        h("span", { class: "ml-emptyicon", "aria-hidden": "true" }, icon("search")),
        h("h2", { class: "m-dialog-title" }, t("No Matching Recipes")),
        h("p", { class: "m-hint" }, t("Try fewer filters or another word.")),
        h("button", { type: "button", class: "m-btn", onclick: () => { store.set({ filters: emptyFilters() }); app.header?.setSearch(""); } }, t("Clear All")))));
      app.setSections([]);
      return;
    }
    const sections = groups.map((g) => {
      const id = `ml-g-${slug(g.key)}`;
      const label = g.key === "__have" ? t("Best Matches") : groupLabel(s.groupBy, g.key);
      return { id, label, el: h("section", { class: "ml-group", id, "aria-labelledby": `${id}-h` },
        h("h2", { class: "m-heading ml-grouphead", id: `${id}-h` }, label, h("span", { class: "ml-groupcount" }, tn(g.items.length, "{n} Recipe", "{n} Recipes"))),
        h("div", { class: "ml-grid" }, g.items.map((r) => recipeCard(app, r, { groupBy: s.groupBy, uses: uses.get(r.id), wanted })))) };
    });
    clear(list, sections.map((x) => x.el));
    app.setSections(sections.map(({ id, label }) => ({ id, label })));
    // scrollspy: the section nearest the top under the header is the current tab
    observer = new IntersectionObserver(() => spy(), { rootMargin: "-120px 0px -55% 0px", threshold: [0, 1] });
    sections.forEach((x) => observer.observe(x.el));
    spy();
  }
  function spy() {
    const top = (document.querySelector(".ml-header")?.offsetHeight || 80) + 24;
    let cur = null;
    for (const el of list.querySelectorAll(".ml-group")) { if (el.getBoundingClientRect().top - top <= 1) cur = el.id; }
    app.header?.setCurrentSection(cur || list.querySelector(".ml-group")?.id || null);
  }
  let y = 0;
  const onScroll = () => { y = window.scrollY; spy(); };
  window.addEventListener("scroll", onScroll, { passive: true });

  const unsub = store.subscribe((c) => {
    if (c.has("filters") || c.has("groupBy")) { renderBar(); renderChips(); }
    if (c.has("filters") || c.has("groupBy") || c.has("rev")) renderList();
  });
  renderBar(); renderChips(); renderList();
  if (left && left.key === viewKey(store.get())) {
    window.scrollTo({ top: left.y });
    y = window.scrollY;
    spy();
  }
  return {
    destroy() {
      left = { y, key: viewKey(store.get()) };
      unsub(); observer?.disconnect(); window.removeEventListener("scroll", onScroll); app.setSections([]);
    },
  };
}
