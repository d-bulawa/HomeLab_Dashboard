// Change the category of one booking: a popover (bottom sheet on phones) with the category chips, "remember for
// similar bookings" and a field for a new category of your own.
import { h, clear } from "./dom.js";
import { openPopover, closePopover } from "./popover.js";
import { t, tn } from "../i18n.js";
import { allCategories, rulesAbove, categoryContext, applyChoice, clearChoice, customId, ruleFromTxn, payeeKey, countMatches } from "../model/categories.js";
import { catNamer } from "./cats.js";
import { allTxns } from "../model/select.js";

const rid = () => `r_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function openCategoryEditor(app, txn, anchor) {
  const s = app.store.get();
  const doc = s.docs[txn.account];
  const name = catNamer(s.docs);
  const cats = allCategories(s.docs).filter((c) => c.id !== "transfer" || true);
  const similar = payeeKey(txn) ? countMatches(allTxns(s.docs), ruleFromTxn(txn, "x", "")) : 0;
  let remember = similar > 1;
  const above = rulesAbove(s.docs, txn.account);
  const own = categoryContext(s.docs).own;

  const save = async (cat, newName = "") => {
    closePopover();
    await app.act(() => app.update(txn.account, (data) => applyChoice(data, txn, cat, { remember, newName, ruleId: rid(), above, own }),
      remember ? `Rule: ${payeeKey(txn)}` : "Category changed"));
    if (remember && similar > 1) app.toast(t("Rule saved: {n} similar bookings follow it.", { n: similar }));
  };

  openPopover({
    id: "category", anchor, label: t("Choose Category"), width: 360,
    content: () => {
      const box = h("div", { class: "mn-catedit" });
      const draw = () => {
        const input = h("input", { class: "m-input", type: "text", maxlength: "40", placeholder: t("New category"), "aria-label": t("New category") });
        clear(box,
          h("p", { class: "mn-pnote" }, h("b", {}, txn.payee || txn.purpose || t("(no name)"))),
          payeeKey(txn) ? h("label", { class: "mn-remember" }, h("input", { type: "checkbox", checked: remember, onchange: (e) => { remember = e.target.checked; } }), h("span", {}, similar > 1 ? t("Remember for similar bookings ({n})", { n: similar }) : t("Remember for similar bookings"))) : null,
          h("div", { class: "m-toolbar mn-chiprow mn-catchips", role: "group", "aria-label": t("Categories") },
            cats.map((c) => h("button", { type: "button", class: "m-chip", "aria-pressed": String(txn.category === c.id), onclick: () => save(c.id) }, name(c.id)))),
          h("form", { class: "mn-newcat", onsubmit: (e) => { e.preventDefault(); const nm = input.value.trim(); if (!nm) return; save(customId(nm, new Set(cats.map((c) => c.id))), nm); } },
            input, h("button", { type: "submit", class: "m-btn mn-small" }, h("span", {}, t("Add")))),
          txn.cat ? h("button", { type: "button", class: "m-btn mn-small", "data-variant": "ghost", onclick: async () => { closePopover(); await app.act(() => app.update(txn.account, (d) => clearChoice(d, txn.id), "Category reset")); } }, h("span", {}, t("Back to Automatic"))) : null);
      };
      draw();
      return box;
    },
  });
}
