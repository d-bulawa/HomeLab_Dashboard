// Shopping list (#/shopping): one list for everyone who uses the book, sorted into shop
// sections. Add a line ("2 l Milch", "Brot"), tick items off (they move to the end of their
// section), move an item to another section, remove checked items or clear the list (inline
// confirmation), copy or share the open items as text. Recipes add their ingredients from
// the recipe page and the week plan. Amounts follow the units option (cups stay cups).

import { h, icon, iconButton, clear, nextId, announce } from "./dom.js";
import { openPopover, menuKeys, toast } from "./popover.js";
import { confirmInline } from "./dialogs.js";
import { t, tn, getLang } from "../i18n.js";
import { displayAmount, parseLine } from "../model/quantity.js";
import { groupItems, openCount, listText, addItems, SECTIONS, SECTION_LABELS, sectionOf } from "../model/shopping.js";
import { newId } from "../model/recipe.js";
import { nameFor } from "../model/plural.js";

export function mountShopping(app, root) {
  const { store } = app;
  const inputId = nextId("ml-shop");
  const input = h("input", { id: inputId, class: "m-input", type: "text", autocomplete: "off", placeholder: t("e.g. 2 l milk"), enterkeyhint: "done" });
  const form = h("form", { class: "ml-shopadd" },
    h("label", { class: "ml-sr", for: inputId }, t("Add an Item")), input,
    h("button", { type: "submit", class: "m-btn" }, icon("plus"), h("span", {}, t("Add"))));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const lines = input.value.split(/\n|;/).map((x) => x.trim()).filter(Boolean);
    if (!lines.length) { input.focus(); return; }
    const items = lines.map((l) => { const p = parseLine(l); return { name: p.name || l, amount: p.amount, unit: p.unit, note: p.note }; });
    app.ctl.edit({ code: "Added {title} to the Shopping List", vars: { title: items.map((x) => x.name).join(", ") } }, (d) => addItems(d.shopping, items, { newId, by: app.userName }));
    input.value = "";
    input.focus();
    announce(t("Added {title} to the Shopping List", { title: items.map((x) => x.name).join(", ") }));
  });
  const head = h("div", { class: "ml-pagehead" });
  const body = h("div", { class: "ml-shopbody" });
  clear(root, h("div", { class: "ml-shopping" }, head, form, body));

  const amountText = (it) => (it.amount || it.unit ? displayAmount(it, { system: store.get().units, lang: getLang() }).text : "");
  const recipeTitle = (rid) => app.ctl.recipe(rid)?.title;

  function toggle(it) {
    app.ctl.edit({ code: it.done ? "Unchecked {title}" : "Checked Off {title}", vars: { title: it.name } }, (d) => { d.shopping[it.id].done = !it.done; });
  }
  function remove(it) {
    app.ctl.edit({ code: "Removed {title} from the Shopping List", vars: { title: it.name } }, (d) => { delete d.shopping[it.id]; });
    toast(t("“{title}” removed. Undo brings it back.", { title: it.name }));
  }
  function itemMenu(anchor, it) {
    openPopover({ id: "shop-item", anchor, label: it.name, role: "menu", width: 250, content: (close) => {
      const cur = SECTION_LABELS[it.section] ? it.section : sectionOf(it.name);
      const m = h("div", { role: "none" },
        h("div", { class: "m-pop-title" }, t("Move to Section")),
        SECTIONS.filter(([k]) => k !== cur).map(([k, label]) => h("button", { type: "button", role: "menuitem", class: "m-item ml-menuitem", onclick: () => {
          close();
          app.ctl.edit({ code: "Moved {title} to {section}", vars: { title: it.name, section: label } }, (d) => { d.shopping[it.id].section = k; });
        } }, h("span", { class: "m-item-name" }, t(label)))),
        h("div", { class: "m-sep" }),
        h("button", { type: "button", role: "menuitem", class: "m-item ml-menuitem", onclick: () => { close(); remove(it); } }, icon("trash"), h("span", { class: "m-item-name" }, t("Remove"))));
      menuKeys(m);
      return m;
    } });
  }

  async function share() {
    const text = listText(groupItems(app.ctl.book.shopping), { label: (k) => t(SECTION_LABELS[k]), amountText, nameOf: (it) => nameFor(it) });
    if (!text) return;
    if (navigator.share && window.matchMedia("(pointer: coarse)").matches) {
      try { await navigator.share({ title: t("Shopping List"), text }); return; } catch (err) { if (err?.name === "AbortError") return; }
    }
    try { await navigator.clipboard.writeText(text); toast(t("Shopping list copied.")); }
    catch { toast(t("Copying is not allowed here. Select the text instead."), { error: true }); }
  }

  function render() {
    const book = app.ctl.book;
    const all = Object.values(book.shopping || {});
    const open = openCount(book.shopping);
    const done = all.length - open;
    document.title = `${t("Shopping List")} · Mace ${t("Meals")}`;
    const clearBtn = h("button", { type: "button", class: "m-pill", disabled: !all.length }, icon("trash"), t("Clear List"));
    clearBtn.addEventListener("click", () => confirmInline(clearBtn, {
      text: t("Remove all {n} items from the shopping list? Undo brings them back.", { n: all.length }),
      confirm: t("Clear List"),
      onConfirm: () => app.ctl.edit({ code: "Cleared the Shopping List", vars: {} }, (d) => { d.shopping = {}; }),
    }));
    const doneBtn = h("button", { type: "button", class: "m-pill", disabled: !done, onclick: () => {
      app.ctl.edit({ code: "Removed Checked Items from the Shopping List", vars: {} }, (d) => { for (const x of Object.values(d.shopping)) if (x.done) delete d.shopping[x.id]; });
      toast(tn(done, "{n} checked item removed.", "{n} checked items removed."));
    } }, icon("check"), t("Remove Checked"));
    clear(head,
      h("div", { class: "ml-pagetitle" },
        h("h1", { class: "ml-h1" }, t("Shopping List")),
        h("p", { class: "m-hint" }, all.length ? [tn(open, "{n} Open Item", "{n} Open Items"), done ? tn(done, "{n} Checked", "{n} Checked") : null].filter(Boolean).join(" · ") : t("Nothing to buy."))),
      h("div", { class: "ml-btnrow ml-pageactions" },
        h("button", { type: "button", class: "m-pill", disabled: !open, onclick: share }, icon("share"), t("Copy or Share")),
        doneBtn, clearBtn));
    if (!all.length) {
      clear(body, h("div", { class: "m-card ml-state" }, h("div", { class: "m-empty" },
        h("span", { class: "ml-emptyicon", "aria-hidden": "true" }, icon("basket")),
        h("h2", { class: "m-dialog-title" }, t("The List Is Empty")),
        h("p", { class: "m-hint ml-emptytext" }, t("Add items above, or add a recipe's ingredients from the recipe page or the week plan.")),
        h("div", { class: "ml-btnrow ml-center" }, h("a", { class: "m-btn", "data-variant": "ghost", href: "#/plan" }, icon("calendar"), t("Week Plan"))))));
      return;
    }
    clear(body, groupItems(book.shopping).map((g) => h("section", { class: "m-card ml-shopsec", "aria-labelledby": `ml-sec-${g.key}` },
      h("h2", { class: "m-section-title", id: `ml-sec-${g.key}` }, t(SECTION_LABELS[g.key]), h("span", { class: "ml-groupcount" }, String(g.items.filter((x) => !x.done).length))),
      h("ul", { class: "m-checklist" }, g.items.map((it) => {
        const from = it.recipes.map(recipeTitle).filter(Boolean);
        return h("li", { "data-id": it.id },
          h("button", { type: "button", class: "m-checkrow", role: "checkbox", "aria-checked": String(it.done), onclick: () => toggle(it) },
            h("span", { class: "m-check", "aria-hidden": "true" }, icon("check", { cls: "" })),
            h("span", { class: "m-checkrow-qty" }, amountText(it)),
            h("span", { class: "m-checkrow-name" }, nameFor(it), it.note ? h("span", { class: "m-ing-note" }, `, ${it.note}`) : null,
              from.length ? h("small", { class: "m-checkrow-from" }, from.join(", ")) : null)),
          iconButton("more", t("More for {title}", { title: it.name }), (e) => itemMenu(e.currentTarget, it), { size: "xs", haspopup: "menu", cls: "ml-rowmore" }));
      })))));
  }

  function renderKeepFocus() {
    const a = document.activeElement;
    const rowId = a?.closest?.("li[data-id]")?.dataset.id;
    const isMore = a?.classList?.contains("ml-rowmore");
    render();
    if (rowId) root.querySelector(`li[data-id="${CSS.escape(rowId)}"] ${isMore ? ".ml-rowmore" : ".m-checkrow"}`)?.focus({ preventScroll: true });
  }

  const unsub = store.subscribe((c) => { if (c.has("rev") || c.has("units")) renderKeepFocus(); });
  render();
  return { destroy: unsub };
}
