// Focus control: whose family is in focus (the home person, or anyone picked with
// "Focus on"), "My Family" or "Everyone", extension chips and what happens to the others.

import { h, icon, clear } from "./dom.js";
import { openPopover } from "./popover.js";
import { t } from "../i18n.js";
import { photo } from "./person.js";
import { displayName, searchText, partnersOf, childrenOf, isFormerUnion } from "../model/model.js";
import { EXTENSIONS, familyNames } from "../model/focus.js";

const EXT_LABEL = {
  partnerFamily: "Partner's Family",
  grandparents: "Grandparents",
  greatGrandparents: "Great-Grandparents",
  cousins: "Aunts, Uncles, Cousins",
};

export function mountFocusbar(app, root) {
  const { store } = app;
  function render() {
    const s = store.get();
    const tree = app.ctl?.tree;
    if (!tree || s.status !== "ready") { clear(root); root.hidden = true; return; }
    root.hidden = false;
    const home = tree.meta.homeId;
    const center = s.focusId && tree.people[s.focusId] ? s.focusId : home;
    const p = tree.people[center];
    const isHome = center === home;
    const chip = h("button", { type: "button", class: "m-focus-home", title: t("Show or Change the Home Person"), "aria-haspopup": "dialog", "aria-expanded": "false", onclick: (e) => homePicker(e.currentTarget, center) },
      photo(app.ctl, p), h("span", {}, h("small", {}, isHome ? t("Home") : t("Focus")), displayName(p)));
    const fams = familyNames(tree);
    const famOn = s.scope === "other" && fams.some((f) => f.name === s.family);
    const otherTab = h("button", { type: "button", class: "m-tab fam-othertab", "aria-current": String(famOn), "aria-haspopup": "listbox", "aria-expanded": "false",
      onclick: (e) => familyPicker(e.currentTarget, fams) },
      famOn ? t("{name} Family", { name: s.family }) : t("Other Family"), icon("chevronDown", { size: 12 }));
    const scope = h("div", { class: "m-tabs", role: "group", "aria-label": t("Who Is Shown") },
      h("button", { type: "button", class: "m-tab", "aria-current": String(s.scope === "family"), onclick: () => store.set({ scope: "family" }) }, t(isHome ? "My Family" : "Their Family")),
      otherTab,
      h("button", { type: "button", class: "m-tab", "aria-current": String(s.scope === "all" || (s.scope === "other" && !famOn)), onclick: () => store.set({ scope: "all" }) }, t("Everyone")));
    const chips = s.scope === "family" ? h("div", { class: "fam-chips", role: "group", "aria-label": t("Add to the Focus") },
      h("span", { class: "fam-chiplabel" }, t("Add")),
      EXTENSIONS.map((x) => {
        const on = s.ext.includes(x);
        return h("button", { type: "button", class: "m-chip", "aria-pressed": String(on),
          onclick: () => store.set({ ext: on ? s.ext.filter((y) => y !== x) : [...s.ext, x] }) }, on ? icon("check") : icon("plus"), t(EXT_LABEL[x]));
      })) : null;
    const line = s.scope === "family" ? h("div", { class: "fam-chips fam-linechip", role: "group", "aria-label": t("Highlight") },
      h("button", { type: "button", class: "m-chip", "aria-pressed": String(!!s.bloodLine), title: t("Ancestors and Descendants by Birth"),
        onclick: () => store.set({ bloodLine: !s.bloodLine }) }, s.bloodLine ? icon("check") : icon("plus"), t("Direct Blood Line"))) : null;
    const others = s.scope === "family" || famOn ? h("div", { class: "fam-others" },
      h("span", { class: "fam-chiplabel", id: "fam-others-l" }, t("Others")),
      h("div", { class: "m-seg", role: "group", "aria-labelledby": "fam-others-l" },
        [["dim", "Dimmed"], ["hide", "Hidden"]].map(([v, label]) => h("button", { type: "button", "aria-pressed": String(s.others === v), onclick: () => store.set({ others: v }) }, t(label))))) : null;
    const back = !isHome ? h("button", { type: "button", class: "m-pill", onclick: () => store.set({ focusId: null }) }, t("Back to Home Person")) : null;
    clear(root, chip, scope, chips, line, others, back);
  }
  // families by name (surname or birth name)
  function familyPicker(anchor, fams) {
    const cur = store.get().scope === "other" ? store.get().family : "";
    openPopover({
      id: "family", anchor, label: t("Other Family"), width: 260, placement: "below",
      content: (close) => {
        const list = h("div", { class: "fam-homelist", role: "listbox", "aria-label": t("Families") },
          fams.length ? fams.map((f) => h("button", { type: "button", role: "option", class: "m-item fam-menuitem fam-familyitem", "aria-selected": String(f.name === cur),
            onclick: () => { close(); store.set({ scope: "other", family: f.name }); } },
            h("span", { class: "m-item-name" }, t("{name} Family", { name: f.name })), h("span", { class: "m-item-meta" }, String(f.count))))
            : h("p", { class: "m-pop-empty" }, t("No family names yet.")));
        list.addEventListener("keydown", (e) => {
          const items = [...list.querySelectorAll("button")], i = items.indexOf(document.activeElement);
          if (e.key === "ArrowDown") { e.preventDefault(); items[Math.min(items.length - 1, i + 1)]?.focus(); }
          else if (e.key === "ArrowUp") { e.preventDefault(); items[Math.max(0, i - 1)]?.focus(); }
        });
        setTimeout(() => (list.querySelector("[aria-selected=true]") || list.querySelector("button"))?.focus());
        return h("div", { class: "fam-homepick" }, h("div", { class: "m-pop-title" }, t("Show a Family")), list);
      },
    });
  }
  // Favourites at the top of the home person picker, per browser (fam-favorites). Until the
  // first change: the home person's own household (home person, current partners, children).
  function favorites(tree) {
    let ids = null;
    try { ids = JSON.parse(localStorage.getItem("fam-favorites")); } catch { /* ignore */ }
    if (!Array.isArray(ids)) {
      const home = tree.meta.homeId;
      ids = home && tree.people[home] ? [home, ...partnersOf(app.ctl.ix, home).filter((x) => !isFormerUnion(x.union)).map((x) => x.id), ...childrenOf(app.ctl.ix, home).map((x) => x.id)] : [];
      ids = [...new Set(ids)];
      saveFavorites(ids);
    }
    return ids.filter((id) => tree.people[id]);
  }
  function saveFavorites(ids) { try { localStorage.setItem("fam-favorites", JSON.stringify(ids)); } catch { /* private mode */ } }

  // show the person in the chip, or pick another home person
  function homePicker(anchor, center) {
    const tree = app.ctl.tree;
    openPopover({
      id: "home", anchor, label: t("Home Person"), width: 300, placement: "below",
      content: (close) => {
        const q = h("input", { type: "search", class: "m-input", placeholder: t("Type a Name"), "aria-label": t("Choose a New Home Person"), "data-autofocus": "" });
        const list = h("div", { class: "fam-homelist", role: "listbox", "aria-label": t("People") });
        const render = () => {
          const words = q.value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/\s+/).filter(Boolean);
          const ids = Object.keys(tree.people).filter((id) => id !== tree.meta.homeId && words.every((w) => searchText(tree.people[id]).includes(w)))
            .sort((a, b) => displayName(tree.people[a]).localeCompare(displayName(tree.people[b])));
          const favs = favorites(tree);
          const favSet = new Set(favs);
          const row = (id) => h("div", { class: "fam-homerow" },
            h("button", { type: "button", role: "option", class: "m-item fam-menuitem fam-homeitem", onclick: () => { close(); app.setHome(id); } },
              photo(app.ctl, tree.people[id]), h("span", { class: "m-item-name" }, displayName(tree.people[id]))),
            h("button", { type: "button", class: "fam-star", "aria-pressed": String(favSet.has(id)), tabindex: "-1",
              title: favSet.has(id) ? t("Remove from Favorites") : t("Add to Favorites"), "aria-label": `${favSet.has(id) ? t("Remove from Favorites") : t("Add to Favorites")}: ${displayName(tree.people[id])}`,
              onclick: () => { saveFavorites(favSet.has(id) ? favs.filter((x) => x !== id) : [...favs, id]); render(); } }, icon("star")));
          const top = favs.filter((id) => ids.includes(id));
          const rest = ids.filter((id) => !favSet.has(id));
          clear(list, ids.length ? [
            top.length ? h("div", { class: "m-pop-title" }, t("Favorites")) : null, ...top.map(row),
            top.length && rest.length ? h("div", { class: "m-pop-title" }, t("Everyone")) : null, ...rest.slice(0, 40).map(row)].filter(Boolean)
            : h("p", { class: "m-pop-empty" }, t("No one matches the filter.")));
        };
        q.addEventListener("input", render);
        q.addEventListener("keydown", (e) => { if (e.key === "ArrowDown") { e.preventDefault(); list.querySelector("button.fam-homeitem")?.focus(); } });
        list.addEventListener("keydown", (e) => {
          const items = [...list.querySelectorAll("button.fam-homeitem")], i = items.indexOf(document.activeElement);
          if (e.key === "ArrowDown") { e.preventDefault(); items[Math.min(items.length - 1, i + 1)]?.focus(); }
          else if (e.key === "ArrowUp") { e.preventDefault(); (i <= 0 ? q : items[i - 1]).focus(); }
        });
        render();
        return h("div", { class: "fam-homepick" },
          h("button", { type: "button", class: "m-item fam-menuitem", onclick: () => { close(); app.jumpTo(center); } }, icon("target"), h("span", { class: "m-item-name" }, t("Show {name}", { name: displayName(tree.people[center]) }))),
          h("div", { class: "m-pop-title" }, t("Choose a New Home Person")),
          h("div", { class: "fam-homeq" }, q), list);
      },
    });
  }
  const unsub = store.subscribe((c) => { if (["rev", "scope", "family", "ext", "others", "focusId", "status", "bloodLine"].some((k) => c.has(k))) render(); });
  render();
  return { destroy: unsub };
}
