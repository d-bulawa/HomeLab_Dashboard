// Statistics view: key figures and charts for the people in focus (the focus bar's
// "My Family", "Other Family" or "Everyone"). Plain HTML/CSS charts: thin bars with a
// rounded data end, values as direct labels, a hover tooltip and a table view per chart.

import { h, icon, clear } from "./dom.js";
import { t, tn, getLang } from "../i18n.js";
import { focusSet, familyNames } from "../model/focus.js";
import { displayName, genderOf, isDeceased } from "../model/model.js";
import { age, isDate, today, yearOf } from "../model/dates.js";
import { translateText } from "../model/glossary.js";
import { layoutTree } from "../view/layout.js";

const TOP = 8;

export function mountStats(app, root) {
  const { store } = app;
  const body = h("div", { class: "fam-statsbody" });
  const status = h("p", { class: "m-hint fam-liststatus", "aria-live": "polite" });
  const tip = h("div", { class: "fam-tip fam-stattip", role: "tooltip", hidden: true });
  clear(root, h("section", { class: "m-card fam-statscard", "aria-label": t("Statistics") },
    h("div", { class: "fam-statstop" }, h("h2", { class: "fam-statstitle" }, t("Statistics")), status),
    h("div", { class: "fam-statsscroll" }, body), tip));
  let pyramidMode = "living";
  const tables = new Set(); // chart ids shown as a table

  // hover / focus tooltip for any [data-tip] element
  const showTip = (el) => {
    tip.textContent = el.dataset.tip; tip.hidden = false;
    const r = el.getBoundingClientRect(), box = root.getBoundingClientRect();
    tip.style.left = `${Math.min(box.width - 220, Math.max(8, r.left - box.left + r.width / 2 - 60))}px`;
    tip.style.top = `${r.top - box.top - 34}px`;
  };
  const hideTip = () => { tip.hidden = true; };
  body.addEventListener("pointerover", (e) => { const el = e.target.closest("[data-tip]"); if (el) showTip(el); else hideTip(); });
  body.addEventListener("pointerleave", hideTip);
  body.addEventListener("focusin", (e) => { const el = e.target.closest("[data-tip]"); if (el) showTip(el); });
  body.addEventListener("focusout", hideTip);
  body.addEventListener("scroll", hideTip, true);

  function people() {
    const s = store.get();
    const tree = app.ctl.tree;
    const center = s.focusId && tree.people[s.focusId] ? s.focusId : tree.meta.homeId;
    const focus = focusSet(app.ctl.ix, center, { scope: s.scope, ext: s.ext, family: s.family });
    const ids = focus ? [...focus] : Object.keys(tree.people);
    return { ids: ids.filter((id) => tree.people[id]), focus };
  }

  function render() {
    const tree = app.ctl?.tree;
    if (!tree || !Object.keys(tree.people).length) { clear(body); return; }
    const lang = getLang();
    const { ids, focus } = people();
    const ps = ids.map((id) => tree.people[id]);
    const total = Object.keys(tree.people).length;
    status.textContent = focus ? t("{n} of {total} People in Focus", { n: ids.length, total }) : tn(ids.length, "{n} Person", "{n} People");
    const now = today();
    const ageOf = (p) => (isDate(p.birth?.date) ? age(p.birth.date, isDeceased(p) ? (isDate(p.death?.date) ? p.death.date : null) : now) : null);

    // key figures
    const living = ps.filter((p) => !isDeceased(p));
    const lifespans = ps.filter(isDeceased).map(ageOf).filter(Boolean).map((a) => a.years);
    const L = layoutTree(tree, { visible: new Set(ids), homeId: tree.meta.homeId });
    const gens = new Set([...L.nodes.values()].map((n) => n.gen)).size;
    const oldest = living.map((p) => ({ p, a: ageOf(p) })).filter((x) => x.a).sort((a, b) => b.a.years - a.a.years)[0];
    const avg = (xs) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
    const tiles = h("div", { class: "fam-kpis" },
      kpi(t("People"), ids.length),
      kpi(t("Living"), living.length),
      kpi(t("Deceased"), ps.length - living.length),
      kpi(t("Generations"), gens),
      kpi(t("Average Lifespan"), avg(lifespans) != null ? t("{n} Years", { n: avg(lifespans) }) : "–", lifespans.length ? tn(lifespans.length, "from {n} person", "from {n} people") : t("No Dates Yet")),
      kpi(t("Oldest Living"), oldest ? t("{n} Years", { n: oldest.a.years }) : "–", oldest ? displayName(oldest.p) : ""));

    // age pyramid
    const BANDS = Array.from({ length: 10 }, (_, i) => i * 10); // 0-9 … 90+
    const band = (y) => Math.min(9, Math.floor(y / 10));
    const pool = pyramidMode === "living" ? living : pyramidMode === "deceased" ? ps.filter(isDeceased) : ps;
    const pyr = BANDS.map(() => ({ male: 0, female: 0 }));
    let other = 0, noDate = 0;
    for (const p of pool) {
      const a = ageOf(p);
      if (!a) { noDate++; continue; }
      const g = genderOf(p);
      if (g === "male" || g === "female") pyr[band(a.years)][g]++; else other++;
    }
    const bandLabel = (i) => (i === 9 ? "90+" : `${i * 10}–${i * 10 + 9}`);
    const pyrMax = Math.max(1, ...pyr.flatMap((x) => [x.male, x.female]));
    const pyrRows = pyr.map((x, i) => ({ i, ...x })).reverse();
    const notes = [other ? tn(other, "{n} Person with Diverse or No Gender Not Shown", "{n} People with Diverse or No Gender Not Shown") : "",
      noDate ? tn(noDate, "{n} Person without Birth Date Not Shown", "{n} People without Birth Date Not Shown") : ""].filter(Boolean);
    const modeSeg = h("div", { class: "m-seg fam-statseg", role: "group", "aria-label": t("Age Pyramid") },
      [["living", t("Living")], ["deceased", t("Deceased")], ["all", t("Everyone")]].map(([v, l]) => h("button", { type: "button", "aria-pressed": String(pyramidMode === v), onclick: () => { pyramidMode = v; render(); } }, l)));
    const pyramid = chartCard("pyramid", t("Age Pyramid"),
      pyramidMode === "living" ? t("Current Age of the Living") : pyramidMode === "deceased" ? t("Age at Death") : t("Age Reached: Today or at Death"),
      h("div", { class: "fam-pyramid" },
        h("div", { class: "fam-legend" }, legendItem("male", t("Male")), legendItem("female", t("Female"))),
        pyrRows.map((r) => h("div", { class: "fam-pyrrow" },
          h("div", { class: "fam-pyrside fam-left" }, h("span", { class: "fam-val" }, r.male || ""),
            h("span", { class: "fam-bar", "data-series": "male", style: `width:${(r.male / pyrMax) * 100}%`, tabindex: r.male ? "0" : null, "data-tip": `${t("Male")}, ${bandLabel(r.i)}: ${r.male}` })),
          h("div", { class: "fam-pyrlabel" }, bandLabel(r.i)),
          h("div", { class: "fam-pyrside" },
            h("span", { class: "fam-bar", "data-series": "female", style: `width:${(r.female / pyrMax) * 100}%`, tabindex: r.female ? "0" : null, "data-tip": `${t("Female")}, ${bandLabel(r.i)}: ${r.female}` }),
            h("span", { class: "fam-val" }, r.female || "")))),
        notes.length ? h("p", { class: "m-hint fam-statnote" }, notes.join(" · ")) : null),
      { head: modeSeg, table: [[t("Age"), t("Male"), t("Female")], ...pyrRows.map((r) => [bandLabel(r.i), r.male, r.female])] });

    // occupations: the same job in either language counts once
    const occ = countBy(ps.map((p) => p.occupation).filter(Boolean), (v) => translateText(v, "en", "occupation").toLowerCase(),
      (v) => translateText(translateText(v, "en", "occupation"), lang, "occupation"));
    const occChart = barCard("occupations", t("Occupations"), occ, ps.filter((p) => !p.occupation).length ? tn(ps.filter((p) => !p.occupation).length, "{n} Person without Occupation", "{n} People without Occupation") : "");

    // births per decade
    const decades = new Map();
    for (const p of ps) { const y = yearOf(p.birth?.date); if (y != null) { const d = Math.floor(y / 10) * 10; decades.set(d, (decades.get(d) || 0) + 1); } }
    const decList = fillDecades(decades).map(([d, n]) => ({ label: decadeLabel(d, lang), n }));
    const births = columnCard("births", t("Births per Decade"), decList, t("Number of People Born"));

    // lifespan by birth decade
    const life = new Map();
    for (const p of ps.filter(isDeceased)) {
      const y = yearOf(p.birth?.date), a = ageOf(p);
      if (y == null || !a) continue;
      const d = Math.floor(y / 10) * 10;
      if (!life.has(d)) life.set(d, []);
      life.get(d).push(a.years);
    }
    const lifeList = [...life].sort((a, b) => a[0] - b[0]).map(([d, xs]) => ({ label: decadeLabel(d, lang), n: avg(xs), note: tn(xs.length, "{n} Person", "{n} People") }));
    const lifeChart = columnCard("lifespan", t("Average Lifespan by Birth Decade"), lifeList, t("Age at Death in Years"));

    // places, families, causes of death
    const placeChart = barCard("places", t("Birthplaces"), countBy(ps.map((p) => p.birth?.place).filter(Boolean), (v) => translateText(v, "en", "place").toLowerCase(), (v) => translateText(v, lang, "place")));
    const fams = familyNames({ people: Object.fromEntries(ids.map((id) => [id, tree.people[id]])) }).map((f) => ({ label: t("{name} Family", { name: f.name }), n: f.count }));
    const famChart = barCard("families", t("Largest Families"), fams, t("By Surname or Birth Name"));
    const causes = countBy(ps.filter(isDeceased).map((p) => p.death?.cause).filter(Boolean), (v) => translateText(v, "en", "cause").toLowerCase(), (v) => translateText(translateText(v, "en", "cause"), lang, "cause"));
    const causeChart = causes.length ? barCard("causes", t("Causes of Death"), causes) : null;

    // every chart card has the same size: one grid, all rows as tall as the tallest
    clear(body, tiles, h("div", { class: "fam-statsgrid" }, pyramid, occChart, births, lifeChart, placeChart, famChart, causeChart));
  }

  // ── pieces ──
  function kpi(label, value, sub = "") {
    return h("div", { class: "m-card fam-kpi" }, h("span", { class: "fam-kpilabel" }, label), h("span", { class: "fam-kpivalue" }, String(value)), sub ? h("span", { class: "m-hint" }, sub) : null);
  }
  function legendItem(series, label) {
    return h("span", { class: "fam-legenditem" }, h("span", { class: "fam-swatch", "data-series": series, "aria-hidden": "true" }), label);
  }
  function chartCard(id, title, sub, chart, { head = null, table = null } = {}) {
    const asTable = tables.has(id) && table;
    const toggle = table ? h("button", { type: "button", class: "m-pill fam-tabletoggle", "aria-pressed": String(!!asTable),
      onclick: () => { if (tables.has(id)) tables.delete(id); else tables.add(id); render(); } }, icon(asTable ? "chart" : "list", { size: 13 }), asTable ? t("Chart") : t("Table")) : null;
    return h("section", { class: "m-card fam-chart", "data-chart": id, "aria-label": title },
      h("div", { class: "fam-charthead" }, h("div", {}, h("h3", { class: "fam-charttitle" }, title), sub ? h("p", { class: "m-hint" }, sub) : null), head, toggle),
      asTable ? dataTable(table) : chart);
  }
  function dataTable(rows) {
    const [head, ...rest] = rows;
    return h("div", { class: "fam-tablewrap" }, h("table", { class: "fam-table" },
      h("thead", {}, h("tr", {}, head.map((x, i) => h("th", { scope: "col", class: i ? "fam-num" : null }, x)))),
      h("tbody", {}, rest.map((r) => h("tr", {}, r.map((x, i) => (i ? h("td", { class: "fam-num" }, String(x)) : h("th", { scope: "row" }, String(x)))))))));
  }
  function barCard(id, title, items, sub = "") {
    if (!items.length) return chartCard(id, title, sub, h("p", { class: "m-hint fam-statempty" }, t("No entries yet.")));
    const shown = items.length > TOP ? [...items.slice(0, TOP - 1), { label: t("Other"), n: items.slice(TOP - 1).reduce((a, b) => a + b.n, 0), other: true }] : items;
    const max = Math.max(...shown.map((x) => x.n));
    return chartCard(id, title, sub, h("div", { class: "fam-bars" }, shown.map((x) => h("div", { class: "fam-barrow" },
      h("span", { class: "fam-barlabel", title: x.label }, x.label),
      h("span", { class: "fam-bartrack" }, h("span", { class: "fam-bar", "data-series": x.other ? "other" : "one", style: `width:${(x.n / max) * 100}%`, tabindex: "0", "data-tip": `${x.label}: ${x.n}` })),
      h("span", { class: "fam-val" }, String(x.n))))),
    { table: [[title, t("Count")], ...items.map((x) => [x.label, x.n])] });
  }
  function columnCard(id, title, items, sub = "") {
    if (!items.length) return chartCard(id, title, sub, h("p", { class: "m-hint fam-statempty" }, t("No Dates Yet")));
    const max = Math.max(1, ...items.map((x) => x.n));
    const step = Math.ceil(items.length / 8); // axis labels: at most about eight
    return chartCard(id, title, sub, h("div", { class: "fam-cols", style: `--n:${items.length}` }, items.map((x, i) => h("div", { class: "fam-col" },
      h("span", { class: "fam-coltrack" }, h("span", { class: "fam-val" }, x.n ? String(x.n) : ""), h("span", { class: "fam-bar", "data-series": "one", style: `height:${Math.round((x.n / max) * 130)}px`, tabindex: x.n ? "0" : null, "data-tip": `${x.label}: ${x.n}${x.note ? ` (${x.note})` : ""}` })),
      h("span", { class: "fam-collabel", "aria-hidden": i % step ? "true" : null }, i % step ? "\u00a0" : x.label)))),
    { table: [[t("Decade"), title], ...items.map((x) => [x.label, x.n])] });
  }

  const unsub = store.subscribe((c) => { if (["rev", "scope", "family", "ext", "focusId"].some((k) => c.has(k))) render(); });
  render();
  return { destroy: unsub };
}

/** [{ label, n }] by key, most first; label from the first value seen for the key. */
function countBy(values, keyOf, labelOf) {
  const m = new Map();
  for (const v of values) {
    const raw = v.trim();
    const k = keyOf(raw);
    if (!m.has(k)) m.set(k, { label: labelOf(raw), n: 0 });
    m.get(k).n++;
  }
  return [...m.values()].sort((a, b) => b.n - a.n || a.label.localeCompare(b.label));
}

/** Decades from the first to the last with people, gaps filled with 0. */
function fillDecades(map) {
  if (!map.size) return [];
  const ds = [...map.keys()];
  const out = [];
  for (let d = Math.min(...ds); d <= Math.max(...ds); d += 10) out.push([d, map.get(d) || 0]);
  return out;
}
const decadeLabel = (d, lang) => (lang === "de" ? `${d}er` : `${d}s`);
