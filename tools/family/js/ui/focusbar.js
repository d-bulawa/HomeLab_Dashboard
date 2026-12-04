// Focus control: whose family is in focus (the home person, or anyone picked with
// "Focus on"), "My family" or "Everyone", extension chips and what happens to the others.

import { h, icon, clear } from "./dom.js";
import { openPopover } from "./popover.js";
import { t } from "../i18n.js";
import { photo } from "./person.js";
import { displayName, searchText } from "../model/model.js";
import { EXTENSIONS } from "../model/focus.js";

const EXT_LABEL = {
  partnerFamily: "Partner's family",
  grandparents: "Grandparents",
  greatGrandparents: "Great-grandparents",
  cousins: "Aunts, uncles, cousins",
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
    const chip = h("button", { type: "button", class: "m-focus-home", title: t("Show or change the home person"), "aria-haspopup": "dialog", "aria-expanded": "false", onclick: (e) => homePicker(e.currentTarget, center) },
      photo(app.ctl, p), h("span", {}, h("small", {}, isHome ? t("Home") : t("Focus")), displayName(p)));
    const scope = h("div", { class: "m-tabs", role: "group", "aria-label": t("Who is shown") },
      [["family", isHome ? "My family" : "Their family"], ["all", "Everyone"]].map(([v, label]) =>
        h("button", { type: "button", class: "m-tab", "aria-current": String(s.scope === v), onclick: () => store.set({ scope: v }) }, t(label))));
    const chips = s.scope === "family" ? h("div", { class: "fam-chips", role: "group", "aria-label": t("Add to the focus") },
      h("span", { class: "fam-chiplabel" }, t("Add")),
      EXTENSIONS.map((x) => {
        const on = s.ext.includes(x);
        return h("button", { type: "button", class: "m-chip", "aria-pressed": String(on),
          onclick: () => store.set({ ext: on ? s.ext.filter((y) => y !== x) : [...s.ext, x] }) }, on ? icon("check") : icon("plus"), t(EXT_LABEL[x]));
      })) : null;
    const others = s.scope === "family" ? h("div", { class: "fam-others" },
      h("span", { class: "fam-chiplabel", id: "fam-others-l" }, t("Others")),
      h("div", { class: "m-seg", role: "group", "aria-labelledby": "fam-others-l" },
        [["dim", "Dimmed"], ["hide", "Hidden"]].map(([v, label]) => h("button", { type: "button", "aria-pressed": String(s.others === v), onclick: () => store.set({ others: v }) }, t(label))))) : null;
    const back = !isHome ? h("button", { type: "button", class: "m-pill", onclick: () => store.set({ focusId: null }) }, t("Back to home person")) : null;
    clear(root, chip, scope, chips, others, back);
  }
  // show the person in the chip, or pick another home person
  function homePicker(anchor, center) {
    const tree = app.ctl.tree;
    openPopover({
      id: "home", anchor, label: t("Home person"), width: 300, placement: "below",
      content: (close) => {
        const q = h("input", { type: "search", class: "m-input", placeholder: t("Type a name"), "aria-label": t("Choose a new home person"), "data-autofocus": "" });
        const list = h("div", { class: "fam-homelist", role: "listbox", "aria-label": t("People") });
        const render = () => {
          const words = q.value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/\s+/).filter(Boolean);
          const ids = Object.keys(tree.people).filter((id) => id !== tree.meta.homeId && words.every((w) => searchText(tree.people[id]).includes(w)))
            .sort((a, b) => displayName(tree.people[a]).localeCompare(displayName(tree.people[b])));
          clear(list, ids.length ? ids.slice(0, 40).map((id) => h("button", { type: "button", role: "option", class: "m-item fam-menuitem fam-homeitem",
            onclick: () => { close(); app.setHome(id); } }, photo(app.ctl, tree.people[id]), h("span", { class: "m-item-name" }, displayName(tree.people[id]))))
            : h("p", { class: "m-pop-empty" }, t("No one matches the filter.")));
        };
        q.addEventListener("input", render);
        q.addEventListener("keydown", (e) => { if (e.key === "ArrowDown") { e.preventDefault(); list.querySelector("button")?.focus(); } });
        list.addEventListener("keydown", (e) => {
          const items = [...list.querySelectorAll("button")], i = items.indexOf(document.activeElement);
          if (e.key === "ArrowDown") { e.preventDefault(); items[Math.min(items.length - 1, i + 1)]?.focus(); }
          else if (e.key === "ArrowUp") { e.preventDefault(); (i <= 0 ? q : items[i - 1]).focus(); }
        });
        render();
        return h("div", { class: "fam-homepick" },
          h("button", { type: "button", class: "m-item fam-menuitem", onclick: () => { close(); app.jumpTo(center); } }, icon("target"), h("span", { class: "m-item-name" }, t("Show {name}", { name: displayName(tree.people[center]) }))),
          h("div", { class: "m-pop-title" }, t("Choose a new home person")),
          h("div", { class: "fam-homeq" }, q), list);
      },
    });
  }
  const unsub = store.subscribe((c) => { if (["rev", "scope", "ext", "others", "focusId", "status"].some((k) => c.has(k))) render(); });
  render();
  return { destroy: unsub };
}
