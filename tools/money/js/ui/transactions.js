// Bookings: list of all loaded accounts (or the chosen ones), search, newest first, grouped by month.
// Filters by period and category, categories and charts come with stage 2.

import { h, icon, clear } from "./dom.js";
import { t, tn, num } from "../i18n.js";
import { money, date, month } from "./fmt.js";
import { allTxns } from "../model/select.js";

const PAGE = 100;

export function mountTransactions(app, root) {
  const { store } = app;
  const f = { accountIds: null, q: "", shown: PAGE };
  const tools = h("div", { class: "mn-filters" });
  const list = h("div", { class: "mn-txlist" });
  clear(root, h("div", { class: "mn-tx" }, tools, list));

  const accountName = (id) => store.get().docs[id]?.name || "";

  function drawTools() {
    const accounts = store.get().accounts;
    clear(tools);
    const q = h("input", { class: "m-input mn-search", type: "search", value: f.q, placeholder: t("Search payee or purpose"), "aria-label": t("Search bookings"), oninput: (e) => { f.q = e.target.value; f.shown = PAGE; drawList(); } });
    tools.append(h("div", { class: "mn-searchbox" }, icon("search", { cls: "mn-ico mn-searchico" }), q));
    if (accounts.length > 1) {
      tools.append(h("div", { class: "m-toolbar mn-chiprow", role: "group", "aria-label": t("Accounts") },
        h("button", { type: "button", class: "m-chip", "aria-pressed": String(!f.accountIds), onclick: () => { f.accountIds = null; f.shown = PAGE; drawTools(); drawList(); } }, t("All Accounts")),
        accounts.map((a) => h("button", { type: "button", class: "m-chip", "aria-pressed": String(!!f.accountIds?.has(a.id)), onclick: () => {
          const next = new Set(f.accountIds || []);
          next.has(a.id) ? next.delete(a.id) : next.add(a.id);
          f.accountIds = next.size ? next : null; f.shown = PAGE; drawTools(); drawList();
        } }, a.name))));
    }
  }

  function matches(txn, q) {
    if (!q) return true;
    const hay = `${txn.payee} ${txn.purpose} ${txn.note || ""}`.toLowerCase();
    return q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
  }

  function drawList() {
    const s = store.get();
    clear(list);
    if (!s.accounts.length) return list.append(h("div", { class: "mn-empty" }, icon("bank", { cls: "mn-emptyico" }), h("b", {}, t("No bookings yet")), h("p", {}, t("Import a statement to see your bookings here."))));
    const rows = allTxns(s.docs, f.accountIds).filter((x) => matches(x, f.q));
    if (!rows.length) return list.append(h("div", { class: "mn-empty" }, h("b", {}, t("Nothing found")), h("p", {}, t("No booking matches your search."))));
    const many = s.accounts.length > 1;
    const shown = rows.slice(0, f.shown);
    const sumIn = rows.filter((r) => r.amount > 0).reduce((a, r) => a + r.amount, 0), sumOut = rows.filter((r) => r.amount < 0).reduce((a, r) => a + r.amount, 0);
    const cur = rows.every((r) => r.currency === rows[0].currency) ? rows[0].currency : null;
    list.append(h("div", { class: "mn-count", role: "status" }, tn(rows.length, "{n} booking", "{n} bookings"), cur ? h("span", { class: "m-hint" }, ` · ${t("Income")} ${money(sumIn, cur)} · ${t("Expenses")} ${money(sumOut, cur)}`) : null));
    let cur_month = "", tbody = null;
    const table = h("table", { class: "m-table mn-rows mn-tx-table" },
      h("thead", {}, h("tr", {}, [t("Date"), t("Payee and Purpose"), many ? t("Account") : null, t("Amount")].filter(Boolean).map((c, i, a) => h("th", { scope: "col", class: i === a.length - 1 ? "m-num" : null }, c)))),
      tbody = h("tbody"));
    for (const r of shown) {
      const ym = r.date.slice(0, 7);
      if (ym !== cur_month) { cur_month = ym; tbody.append(h("tr", { class: "mn-monthrow" }, h("th", { colspan: many ? 4 : 3, scope: "colgroup" }, month(ym, "long")))); }
      tbody.append(h("tr", {},
        h("td", { "data-label": t("Date"), class: "mn-date" }, date(r.date)),
        h("td", { "data-label": t("Payee and Purpose"), class: "mn-what" }, h("b", {}, r.payee || r.type || t("(no name)")), r.purpose ? h("span", { class: "m-hint mn-purpose" }, r.purpose) : null),
        many ? h("td", { "data-label": t("Account"), class: "mn-acctcol" }, h("span", { class: "m-tag" }, accountName(r.account))) : null,
        h("td", { "data-label": t("Amount"), class: "m-num mn-amt", "data-sign": r.amount < 0 ? "out" : "in" }, money(r.amount, r.currency, { sign: true }))));
    }
    list.append(table);
    if (rows.length > shown.length) list.append(h("div", { class: "mn-more" }, h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: () => { f.shown += PAGE; drawList(); } }, h("span", {}, t("Show More ({n} left)", { n: num(rows.length - shown.length) })))));
  }

  drawTools(); drawList();
  const unsub = store.subscribe((changed) => { if (changed.has("docs") || changed.has("accounts")) { drawTools(); drawList(); } });
  return { destroy: unsub };
}
