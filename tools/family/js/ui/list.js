// List view: the accessible outline of the tree, with a filter. Grouped by generation,
// surname, family (surname and birth name: a person can stand in both groups) or decade of birth.
// Up/down move between people, Enter opens details. Same focus rules as the tree.

import { h, icon, clear } from "./dom.js";
import { relationTag, compactGreats } from "../model/kinship.js";
import { translateText } from "../model/glossary.js";
import { t, tn, getLang } from "../i18n.js";
import { layoutTree } from "../view/layout.js";
import { focusSet, familyKeysOf } from "../model/focus.js";
import { displayName, searchText, isDeceased, genderOf } from "../model/model.js";
import { sortKey, formatDate, age, isDate, today } from "../model/dates.js";
import { GENDER_LABEL } from "./panel.js";
import { photo, lifeYears } from "./person.js";
import { input } from "./forms.js";

export function mountList(app, root) {
  const { store } = app;
  const filter = input("", { type: "search", placeholder: t("Filter by Name, Place or Occupation"), "aria-label": t("Filter the List") });
  const list = h("div", { class: "fam-outline" });
  const status = h("p", { class: "m-hint fam-liststatus", "aria-live": "polite" });
  const GROUPS = [["gen", "Generation"], ["surname", "Surname"], ["family", "Family|origin"], ["born", "Born"]];
  const seg = h("div", { class: "m-seg fam-listseg", role: "group", "aria-label": t("Group the List by") },
    GROUPS.map(([k, label]) => h("button", { type: "button", "data-value": k, onclick: () => store.set({ listGroup: k }) }, t(label))));
  // layout: the outline of cards, or a table with one column per detail
  const LAYOUTS = [["cards", "list", "Cards"], ["table", "table", "Table"]];
  const layoutSeg = h("div", { class: "m-seg fam-layoutseg", role: "group", "aria-label": t("Show As") },
    LAYOUTS.map(([k, ic, label]) => h("button", { type: "button", "data-value": k, title: t(label), "aria-label": t(label), onclick: () => store.set({ listLayout: k }) }, icon(ic))));
  const scroller = h("div", { class: "fam-listscroll" }, list);
  clear(root, h("section", { class: "m-card fam-listcard", "aria-label": t("People as a List") },
    h("div", { class: "fam-listtop" }, h("div", { class: "fam-filter" }, icon("search"), filter), seg, layoutSeg, status), scroller));
  let sortCol = null, sortDir = 1; // table: column key and direction, null = group order

  function render() {
    const s = store.get();
    const tree = app.ctl?.tree;
    if (!tree || !Object.keys(tree.people).length) { clear(list); return; }
    const center = s.focusId && tree.people[s.focusId] ? s.focusId : tree.meta.homeId;
    const focus = focusSet(app.ctl.ix, center, { scope: s.scope, ext: s.ext, family: s.family });
    const L = layoutTree(tree, { visible: s.others === "hide" ? focus : null, homeId: tree.meta.homeId });
    const q = filter.value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
    const words = q.split(/\s+/).filter(Boolean);
    const match = (id) => !words.length || words.every((w) => searchText(tree.people[id]).includes(w));
    const mode = GROUPS.some(([k]) => k === s.listGroup) ? s.listGroup : "gen";
    for (const b of seg.children) b.setAttribute("aria-pressed", String(b.dataset.value === mode));
    const lang = getLang();
    const cmp = (a, b) => a.localeCompare(b, lang === "de" ? "de" : "en", { sensitivity: "base" });
    const born = (id) => sortKey(tree.people[id].birth?.date);
    const byBirth = (a, b) => (born(a) ?? 1e9) - (born(b) ?? 1e9);
    const byName = (a, b) => cmp(tree.people[a].given || "", tree.people[b].given || "") || byBirth(a, b);
    // sections: [{ key, title, ids }]
    let sections;
    if (mode === "gen") {
      sections = L.rows.map((row, g) => {
        const years = row.ids.map(born).filter((v) => v != null).sort((a, b) => a - b);
        const span = years.length ? ` · ${Math.floor(years[0])}–${Math.floor(years[years.length - 1])}` : "";
        return { key: `g${g}`, title: `${t("Generation {n}", { n: g + 1 })}${span}`, ids: row.ids };
      });
    } else {
      const all = L.rows.flatMap((r) => r.ids);
      const map = new Map();
      // family: a person belongs to the family of their surname and of their birth name
      // (shown in both groups), never to a partner's family by marriage alone
      const keysOf = (id) => {
        const p = tree.people[id];
        if (mode === "surname") return [(p.surname || "").trim()];
        if (mode === "family") { const ks = familyKeysOf(p); return ks.length ? ks : [""]; }
        const y = born(id);
        return [y == null ? "" : String(Math.floor(y / 10) * 10)];
      };
      for (const id of all) for (const k of keysOf(id)) { if (!map.has(k)) map.set(k, []); map.get(k).push(id); }
      const keys = [...map.keys()].sort((a, b) => (!a) - (!b) || (mode === "born" ? Number(a) - Number(b) : cmp(a, b)));
      const none = mode === "born" ? t("Birth Date Unknown") : t("No Surname");
      sections = keys.map((k) => ({
        key: `${mode}:${k}`,
        title: !k ? none : mode === "born" ? (lang === "de" ? `${k}er` : `${k}s`) : mode === "family" ? t("Family {name}", { name: k }) : k,
        ids: map.get(k).sort(mode === "born" ? byBirth : byName),
      }));
    }
    const layout = s.listLayout === "table" ? "table" : "cards";
    for (const b of layoutSeg.children) b.setAttribute("aria-pressed", String(b.dataset.value === layout));
    list.dataset.layout = layout;
    scroller.dataset.layout = layout;
    const shownIds = new Set(); // a person can stand in two family groups
    if (layout === "table") {
      const shownSections = sections.map((sec) => ({ ...sec, ids: sec.ids.filter(match) })).filter((sec) => sec.ids.length);
      for (const sec of shownSections) for (const id of sec.ids) shownIds.add(id);
      clear(list, shownSections.length ? renderTable(tree, shownSections, focus, s, lang, mode) : h("p", { class: "m-pop-empty" }, t("No one matches the filter.")));
      finish(words, shownIds.size, s);
      return;
    }
    const groups = sections.map((sec, g) => {
      const ids = sec.ids.filter(match);
      if (!ids.length) return null;
      for (const id of ids) shownIds.add(id);
      const gid = `fam-gen-${g}`;
      return h("div", { class: "fam-gen", role: "group", "aria-labelledby": gid },
        h("h3", { class: "m-outline-gen", id: gid }, sec.title, mode !== "gen" ? h("span", { class: "fam-gencount" }, ` · ${ids.length}`) : null),
        h("ul", { class: "m-outline" }, ids.map((id) => {
          const p = tree.people[id];
          const rel = relationTag(app.ctl.ix, tree.meta.homeId, id);
          const dim = focus && !focus.has(id);
          const sub = [lifeYears(p), translateText(p.birth?.place || p.residence, lang, "place")];
          const née = p.birthName && p.birthName !== p.surname ? t("née {name}", { name: p.birthName }) : "";
          return h("li", {}, h("button", { type: "button", class: "m-outline-row fam-row", "data-id": id, "aria-current": String(s.selected === id), "data-dim": dim || null,
            tabindex: "-1", onclick: () => app.select(id, { open: true }) },
            photo(app.ctl, p),
            h("span", { class: "fam-rowtext" }, h("span", { class: "fam-rowname" }, displayName(p), née ? h("span", { class: "fam-rownee" }, ` (${née})`) : null),
              h("span", { class: "fam-rowsub" }, sub.filter(Boolean).join(" · "))),
            rel ? h("span", { class: "m-tag", "data-accent": rel === "Home Person" ? "" : null }, compactGreats(t(rel))) : null,
            isDeceased(p) ? h("span", { class: "fam-sr" }, t("deceased")) : null));
        })));
    }).filter(Boolean);
    clear(list, groups.length ? groups : h("p", { class: "m-pop-empty" }, t("No one matches the filter.")));
    finish(words, shownIds.size, s);
  }
  function finish(words, shown, s) {
    status.textContent = words.length ? tn(shown, "{n} Match", "{n} Matches") : tn(shown, "{n} Person", "{n} People");
    const rows = [...list.querySelectorAll(".fam-row")];
    const cur = rows.find((r) => r.dataset.id === s.selected) || rows[0];
    if (cur) cur.tabIndex = 0;
  }
  // Table layout: the same people and groups, one row each, sortable by any column.
  function renderTable(tree, sections, focus, s, lang, mode) {
    const now = today();
    const fmt = (d) => (isDate(d) ? formatDate(d, lang, { style: "short", compact: true }) : "");
    const ageOf = (p) => (isDate(p.birth?.date) ? age(p.birth.date, isDeceased(p) ? (isDate(p.death?.date) ? p.death.date : null) : now) : null);
    const COLS = [
      { key: "name", label: "Name", text: (p) => displayName(p) + (p.birthName && p.birthName !== p.surname ? ` (${t("née {name}", { name: p.birthName })})` : "") },
      { key: "rel", label: "Relation", text: (p, id) => { const r = relationTag(app.ctl.ix, tree.meta.homeId, id); return r ? compactGreats(t(r)) : ""; } },
      { key: "gender", label: "Gender", text: (p) => (genderOf(p) ? t(GENDER_LABEL[genderOf(p)]) : "") },
      { key: "born", label: "Born", text: (p) => fmt(p.birth?.date), sort: (p) => sortKey(p.birth?.date) },
      { key: "bplace", label: "Birthplace", text: (p) => translateText(p.birth?.place, lang, "place") || "" },
      { key: "died", label: "Died", text: (p) => fmt(p.death?.date) || (isDeceased(p) ? "†" : ""), sort: (p) => sortKey(p.death?.date) },
      { key: "dplace", label: "Place of Death", text: (p) => translateText(p.death?.place, lang, "place") || "" },
      { key: "age", label: "Age", num: true, text: (p) => { const a = ageOf(p); return a ? `${a.approx ? "~" : ""}${a.years}` : ""; }, sort: (p) => ageOf(p)?.years },
      { key: "cause", label: "Cause of Death", text: (p) => translateText(p.death?.cause, lang, "cause", genderOf(p)) || "" },
      { key: "occ", label: "Occupation", text: (p) => translateText(p.occupation, lang, "occupation", genderOf(p)) || "" },
      { key: "res", label: "Residence|table", text: (p) => translateText(p.residence, lang, "place") || "" },
    ];
    const col = COLS.find((c) => c.key === sortCol);
    const cmp = (a, b) => a.localeCompare(b, lang === "de" ? "de" : "en", { sensitivity: "base", numeric: true });
    const order = (ids) => {
      if (!col) return ids;
      const val = (id) => (col.sort ? col.sort(tree.people[id], id) : col.text(tree.people[id], id));
      return [...ids].sort((a, b) => {
        const va = val(a), vb = val(b);
        const ea = va == null || va === "", eb = vb == null || vb === "";
        if (ea || eb) return ea - eb; // empty cells last in both directions
        return sortDir * (typeof va === "number" ? va - vb : cmp(String(va), String(vb)));
      });
    };
    const head = h("tr", {}, COLS.map((c) => h("th", { scope: "col", class: c.num ? "fam-num" : null, "aria-sort": sortCol === c.key ? (sortDir > 0 ? "ascending" : "descending") : "none" },
      h("button", { type: "button", class: "fam-sortbtn", onclick: () => { if (sortCol === c.key) { if (sortDir > 0) sortDir = -1; else sortCol = null; } else { sortCol = c.key; sortDir = 1; } render(); } },
        t(c.label), sortCol === c.key ? h("span", { class: "fam-sortmark", "aria-hidden": "true" }, sortDir > 0 ? "▲" : "▼") : null))));
    const bodies = sections.map((sec) => h("tbody", {},
      h("tr", { class: "fam-tgroup" }, h("th", { scope: "colgroup", colspan: String(COLS.length) }, sec.title, mode !== "gen" ? h("span", { class: "fam-gencount" }, ` · ${sec.ids.length}`) : null)),
      order(sec.ids).map((id) => {
        const p = tree.people[id];
        return h("tr", { class: "fam-row fam-trow", "data-id": id, "aria-current": String(s.selected === id), "data-dim": focus && !focus.has(id) ? "" : null, tabindex: "-1",
          onclick: () => app.select(id, { open: true }) },
          COLS.map((c, i) => {
            const v = c.text(p, id);
            if (i === 0) return h("th", { scope: "row" }, h("span", { class: "fam-tname" }, photo(app.ctl, p), h("span", {}, v)), isDeceased(p) ? h("span", { class: "fam-sr" }, t("deceased")) : null);
            if (c.key === "rel") return h("td", {}, v ? h("span", { class: "m-tag", "data-accent": v === t("Home Person") ? "" : null }, v) : "");
            return h("td", { class: c.num ? "fam-num" : null }, v);
          }));
      })));
    return h("div", { class: "fam-ptablewrap" }, h("table", { class: "fam-table fam-ptable" }, h("caption", { class: "fam-sr" }, t("People as a Table")), h("thead", {}, head), bodies));
  }
  list.addEventListener("keydown", (e) => {
    const rows = [...list.querySelectorAll(".fam-row")];
    const i = rows.indexOf(document.activeElement);
    if (i < 0) return;
    let k = null;
    if (e.key === "ArrowDown") k = Math.min(rows.length - 1, i + 1);
    else if (e.key === "ArrowUp") k = Math.max(0, i - 1);
    else if (e.key === "Home") k = 0;
    else if (e.key === "End") k = rows.length - 1;
    if ((e.key === "Enter" || e.key === " ") && rows[i].tagName === "TR") { e.preventDefault(); rows[i].click(); return; }
    if (k == null) return;
    e.preventDefault();
    rows[i].tabIndex = -1; rows[k].tabIndex = 0; rows[k].focus();
  });
  filter.addEventListener("input", render);
  const unsub = store.subscribe((c) => { if (["rev", "selected", "scope", "ext", "others", "focusId", "listGroup", "listLayout"].some((k) => c.has(k))) render(); });
  render();
  return { destroy: unsub, focusRow: (id) => list.querySelector(`.fam-row[data-id="${CSS.escape(id)}"]`)?.focus() };
}
