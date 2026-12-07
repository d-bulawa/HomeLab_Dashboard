// Bookings: list of all loaded accounts (or the chosen ones), search, newest first, grouped by month.
// Filters (period, accounts, categories, search) are shared with the Overview; the category of a booking can be changed here.

import { h, icon, clear } from "./dom.js";
import { t, tn, num } from "../i18n.js";
import { money, date, month } from "./fmt.js";
import { mountFilters } from "./filters.js";
import { openCategoryEditor } from "./cat-edit.js";
import { catNamer } from "./cats.js";
import { buildView } from "../model/view.js";
import { totals } from "../model/stats.js";
import { can } from "../model/access.js";
import { openDocLink, paperlessClient } from "./enrich.js";

const PAGE = 100;

export function mountTransactions(app, root) {
  const { store } = app;
  let shown = PAGE;
  const fbox = h("div");
  const list = h("div", { class: "mn-txlist" });
  clear(root, h("div", { class: "mn-tx" }, fbox, list));
  const filters = mountFilters(app, fbox, { search: true });

  const accountName = (id) => store.get().docs[id]?.name || "";

  function drawList() {
    const s = store.get();
    const name = catNamer(s.docs);
    clear(list);
    if (!s.accounts.length) return list.append(h("div", { class: "mn-empty" }, icon("bank", { cls: "mn-emptyico" }), h("b", {}, t("No bookings yet")), h("p", {}, t("Import a statement to see your bookings here."))));
    const v = buildView(s, s.filters);
    const rows = v.rows;
    if (!rows.length) return list.append(h("div", { class: "mn-empty" }, h("b", {}, t("Nothing found")), h("p", {}, t("No booking matches the filters."))));
    const many = s.accounts.length > 1;
    const slice = rows.slice(0, shown);
    const tot = totals(rows);
    list.append(h("div", { class: "mn-count", role: "status" }, tn(rows.length, "{n} booking", "{n} bookings"), h("span", { class: "m-hint" }, ` · ${t("Income")} ${money(tot.income, v.currency)} · ${t("Expenses")} ${money(-tot.expenses, v.currency)}`)));
    let cur_month = "", tbody = null;
    const cols = [t("Date"), t("Payee and Purpose"), t("Category"), many ? t("Account") : null, t("Amount")].filter(Boolean);
    const span = cols.length;
    const table = h("table", { class: "m-table mn-rows mn-tx-table" },
      h("thead", {}, h("tr", {}, cols.map((c, i) => h("th", { scope: "col", class: i === cols.length - 1 ? "m-num" : null }, c)))),
      tbody = h("tbody"));
    const client = paperlessClient(app);
    for (const r of slice) {
      const ym = r.date.slice(0, 7);
      if (ym !== cur_month) { cur_month = ym; tbody.append(h("tr", { class: "mn-monthrow" }, h("th", { colspan: span, scope: "colgroup" }, month(ym, "long")))); }
      const editable = can(s.docs[r.account]?.role, "write");
      const label = name(r.category);
      const tag = editable
        ? h("button", { type: "button", class: "m-tag mn-cattag", "data-manual": r.cat ? "true" : null, "aria-haspopup": "dialog", "aria-expanded": "false", title: t("Change category"), "aria-label": `${t("Category")}: ${label}. ${t("Change category")}`, onclick: (e) => openCategoryEditor(app, r, e.currentTarget) }, label)
        : h("span", { class: "m-tag mn-cattag" }, label);
      tbody.append(h("tr", {},
        h("td", { "data-label": t("Date"), class: "mn-date" }, date(r.date)),
        h("td", { "data-label": t("Payee and Purpose"), class: "mn-what" }, h("b", {}, r.payee || r.type || t("(no name)")), r.purpose ? h("span", { class: "m-hint mn-purpose" }, r.purpose) : null,
          r.note ? h("span", { class: "m-hint mn-note" }, r.note) : null,
          r.link || (client && editable && r.amount !== 0) ? clipButton(app, r, !!r.link) : null),
        h("td", { "data-label": t("Category"), class: "mn-catcol" }, tag),
        many ? h("td", { "data-label": t("Account"), class: "mn-acctcol" }, h("span", { class: "m-tag" }, accountName(r.account))) : null,
        h("td", { "data-label": t("Amount"), class: "m-num mn-amt", "data-sign": r.amount < 0 ? "out" : "in" }, money(r.amount, r.currency, { sign: true }))));
    }
    list.append(table);
    if (rows.length > slice.length) list.append(h("div", { class: "mn-more" }, h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: () => { shown += PAGE; drawList(); } }, h("span", {}, t("Show More ({n} left)", { n: num(rows.length - slice.length) })))));
  }

  drawList();
  let lastFilters = store.get().filters;
  const unsub = store.subscribe((changed) => {
    if (changed.has("filters") && store.get().filters !== lastFilters) { lastFilters = store.get().filters; shown = PAGE; }
    if (changed.has("docs") || changed.has("accounts") || changed.has("filters")) drawList();
  });
  return { destroy() { unsub(); filters.destroy(); } };
}

function clipButton(app, r, linked) {
  const label = linked ? `${t("Linked Document")}: ${r.link.title}` : t("Find Document");
  const b = h("button", { type: "button", class: "m-tag mn-clip", "data-linked": linked ? "true" : null, "aria-haspopup": "dialog", "aria-expanded": "false", title: label, "aria-label": label, onclick: (e) => openDocLink(app, r, e.currentTarget) },
    icon("clip", { cls: "mn-ico" }), linked ? h("span", {}, r.link.title) : null);
  return b;
}
