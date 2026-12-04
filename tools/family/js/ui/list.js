// List view: the accessible outline of the tree, with a filter. Grouped by generation,
// surname, birth family (birth name, else surname) or decade of birth.
// Up/down move between people, Enter opens details. Same focus rules as the tree.

import { h, icon, clear } from "./dom.js";
import { relationTag } from "../model/kinship.js";
import { translateText } from "../model/glossary.js";
import { t, tn, getLang } from "../i18n.js";
import { layoutTree } from "../view/layout.js";
import { focusSet } from "../model/focus.js";
import { displayName, searchText, isDeceased } from "../model/model.js";
import { sortKey } from "../model/dates.js";
import { photo, lifeYears } from "./person.js";
import { input } from "./forms.js";

export function mountList(app, root) {
  const { store } = app;
  const filter = input("", { type: "search", placeholder: t("Filter by name, place or occupation"), "aria-label": t("Filter the list") });
  const list = h("div", { class: "fam-outline" });
  const status = h("p", { class: "m-hint fam-liststatus", "aria-live": "polite" });
  const GROUPS = [["gen", "Generation"], ["surname", "Surname"], ["family", "Family|origin"], ["born", "Born"]];
  const seg = h("div", { class: "m-seg fam-listseg", role: "group", "aria-label": t("Group the list by") },
    GROUPS.map(([k, label]) => h("button", { type: "button", "data-value": k, onclick: () => store.set({ listGroup: k }) }, t(label))));
  const scroller = h("div", { class: "fam-listscroll" }, list);
  clear(root, h("section", { class: "m-card fam-listcard", "aria-label": t("People as a list") },
    h("div", { class: "fam-listtop" }, h("div", { class: "fam-filter" }, icon("search"), filter), seg, status), scroller));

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
      const keyOf = (id) => {
        const p = tree.people[id];
        if (mode === "surname") return (p.surname || "").trim();
        if (mode === "family") return (p.birthName || p.surname || "").trim();
        const y = born(id);
        return y == null ? "" : String(Math.floor(y / 10) * 10);
      };
      for (const id of all) { const k = keyOf(id); if (!map.has(k)) map.set(k, []); map.get(k).push(id); }
      const keys = [...map.keys()].sort((a, b) => (!a) - (!b) || (mode === "born" ? Number(a) - Number(b) : cmp(a, b)));
      const none = mode === "born" ? t("Birth date unknown") : t("No surname");
      sections = keys.map((k) => ({
        key: `${mode}:${k}`,
        title: !k ? none : mode === "born" ? (lang === "de" ? `${k}er` : `${k}s`) : mode === "family" ? t("Family {name}", { name: k }) : k,
        ids: map.get(k).sort(mode === "born" ? byBirth : byName),
      }));
    }
    let shown = 0;
    const groups = sections.map((sec, g) => {
      const ids = sec.ids.filter(match);
      if (!ids.length) return null;
      shown += ids.length;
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
            rel ? h("span", { class: "m-tag", "data-accent": rel === "Home person" ? "" : null }, t(rel)) : null,
            isDeceased(p) ? h("span", { class: "fam-sr" }, t("deceased")) : null));
        })));
    }).filter(Boolean);
    clear(list, groups.length ? groups : h("p", { class: "m-pop-empty" }, t("No one matches the filter.")));
    status.textContent = words.length ? tn(shown, "{n} match", "{n} matches") : tn(shown, "{n} person", "{n} people");
    const rows = [...list.querySelectorAll(".fam-row")];
    const cur = rows.find((r) => r.dataset.id === s.selected) || rows[0];
    if (cur) cur.tabIndex = 0;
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
    if (k == null) return;
    e.preventDefault();
    rows[i].tabIndex = -1; rows[k].tabIndex = 0; rows[k].focus();
  });
  filter.addEventListener("input", render);
  const unsub = store.subscribe((c) => { if (["rev", "selected", "scope", "ext", "others", "focusId", "listGroup"].some((k) => c.has(k))) render(); });
  render();
  return { destroy: unsub, focusRow: (id) => list.querySelector(`.fam-row[data-id="${CSS.escape(id)}"]`)?.focus() };
}
