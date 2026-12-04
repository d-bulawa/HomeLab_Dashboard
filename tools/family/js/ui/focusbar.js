// Focus control: whose family is in focus (the home person, or anyone picked with
// "Focus on"), "My family" or "Everyone", extension chips and what happens to the others.

import { h, icon, clear } from "./dom.js";
import { t } from "../i18n.js";
import { photo } from "./person.js";
import { displayName } from "../model/model.js";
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
    const chip = h("button", { type: "button", class: "m-focus-home", title: t("Show this person"), onclick: () => app.jumpTo(center) },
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
  const unsub = store.subscribe((c) => { if (["rev", "scope", "ext", "others", "focusId", "status"].some((k) => c.has(k))) render(); });
  render();
  return { destroy: unsub };
}
