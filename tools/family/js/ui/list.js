// List view: the accessible outline of the tree, by generation, with a filter.
// Up/down move between people, Enter opens details. Same focus rules as the tree.

import { h, icon, clear } from "./dom.js";
import { t, tn } from "../i18n.js";
import { layoutTree } from "../view/layout.js";
import { focusSet, relationLabel } from "../model/focus.js";
import { displayName, searchText, isDeceased } from "../model/model.js";
import { sortKey } from "../model/dates.js";
import { photo, lifeYears } from "./person.js";
import { input } from "./forms.js";

export function mountList(app, root) {
  const { store } = app;
  const filter = input("", { type: "search", placeholder: t("Filter by name, place or occupation"), "aria-label": t("Filter the list") });
  const list = h("div", { class: "fam-outline" });
  const status = h("p", { class: "m-hint fam-liststatus", "aria-live": "polite" });
  clear(root, h("section", { class: "m-card fam-listcard", "aria-label": t("People as a list") },
    h("div", { class: "fam-listtop" }, h("div", { class: "fam-filter" }, icon("search"), filter), status), list));

  function render() {
    const s = store.get();
    const tree = app.ctl?.tree;
    if (!tree || !Object.keys(tree.people).length) { clear(list); return; }
    const center = s.focusId && tree.people[s.focusId] ? s.focusId : tree.meta.homeId;
    const focus = focusSet(app.ctl.ix, center, { scope: s.scope, ext: s.ext });
    const L = layoutTree(tree, { visible: s.others === "hide" ? focus : null, homeId: tree.meta.homeId });
    const q = filter.value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
    const words = q.split(/\s+/).filter(Boolean);
    let shown = 0;
    const groups = L.rows.map((row, g) => {
      const ids = row.ids.filter((id) => !words.length || words.every((w) => searchText(tree.people[id]).includes(w)));
      if (!ids.length) return null;
      shown += ids.length;
      const years = row.ids.map((id) => sortKey(tree.people[id].birth?.date)).filter((v) => v != null).sort((a, b) => a - b);
      const span = years.length ? ` · ${Math.floor(years[0])}–${Math.floor(years[years.length - 1])}` : "";
      const gid = `fam-gen-${g}`;
      return h("div", { class: "fam-gen", role: "group", "aria-labelledby": gid },
        h("h3", { class: "m-outline-gen", id: gid }, `${t("Generation {n}", { n: g + 1 })}${span}`),
        h("ul", { class: "m-outline" }, ids.map((id) => {
          const p = tree.people[id];
          const rel = relationLabel(app.ctl.ix, tree.meta.homeId, id);
          const dim = focus && !focus.has(id);
          return h("li", {}, h("button", { type: "button", class: "m-outline-row fam-row", "data-id": id, "aria-current": String(s.selected === id), "data-dim": dim || null,
            tabindex: "-1", onclick: () => app.select(id, { open: true }) },
            photo(app.ctl, p),
            h("span", { class: "fam-rowtext" }, h("span", { class: "fam-rowname" }, displayName(p)),
              h("span", { class: "fam-rowsub" }, [lifeYears(p), p.birth?.place || p.residence].filter(Boolean).join(" · "))),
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
  const unsub = store.subscribe((c) => { if (["rev", "selected", "scope", "ext", "others", "focusId"].some((k) => c.has(k))) render(); });
  render();
  return { destroy: unsub, focusRow: (id) => list.querySelector(`.fam-row[data-id="${CSS.escape(id)}"]`)?.focus() };
}
