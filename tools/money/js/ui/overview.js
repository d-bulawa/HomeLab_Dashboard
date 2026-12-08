// Overview: income and spending for the chosen period, by month, by category, and the balance curve.
// Every chart has a table twin (Chart | Table switch) so the values are readable without the picture.
import { h, icon, seg, clear } from "./dom.js";
import { t, tn, num, getLang } from "../i18n.js";
import { money, month, date } from "./fmt.js";
import { mountFilters } from "./filters.js";
import { barChart, lineChart, donut } from "./charts.js";
import { catNamer } from "./cats.js";
import { computeAlerts, alertsSection } from "./alerts.js";
import { buildView } from "../model/view.js";
import { totals, byMonth, byCategory, topN, balanceSeries, monthEndBalances } from "../model/stats.js";

const CLASSES = ["mn-c1", "mn-c2", "mn-c3", "mn-c4", "mn-c5", "mn-c6", "mn-c7"];
const pct = (x) => `${num(x * 100, x > 0 && x < 0.1 ? 1 : 0)} %`;

export function mountOverview(app, root) {
  const { store } = app;
  const mode = { months: "chart", cats: "chart", balance: "chart" };
  const fbox = h("div");
  const body = h("div", { class: "mn-ovbody" });
  clear(root, h("div", { class: "mn-overview" }, fbox, body));
  const filters = mountFilters(app, fbox, { search: false });

  const card = (key, title, hint, content, redraw, { wide = false } = {}) => {
    const sw = seg([["chart", t("Chart")], ["table", t("Table")]], mode[key], (v) => { mode[key] = v; redraw(); }, t("Show {name} as", { name: title }));
    return h("section", { class: `mn-card mn-chartcard${wide ? " mn-span2" : ""}`, "aria-label": title },
      h("div", { class: "mn-charthead" }, h("div", {}, h("h2", { class: "mn-h3" }, title), hint ? h("p", { class: "m-hint mn-charthint" }, hint) : null), sw),
      content);
  };

  function kpi(label, value, sub, { tone } = {}) {
    return h("div", { class: "mn-kpi", "data-tone": tone || null }, h("span", { class: "mn-kpilabel" }, label), h("b", {}, value), sub ? h("span", { class: "mn-kposub m-hint" }, sub) : null);
  }

  function table(head, rows, numCols = []) {
    return h("div", { class: "mn-tablebox" }, h("table", { class: "m-table mn-datatable" },
      h("thead", {}, h("tr", {}, head.map((c, i) => h("th", { scope: "col", class: numCols.includes(i) ? "m-num" : null }, c)))),
      h("tbody", {}, rows.map((r) => h("tr", {}, r.map((c, i) => h("td", { "data-label": head[i], class: numCols.includes(i) ? "m-num" : null }, c)))))));
  }

  function draw() {
    const s = store.get();
    const name = catNamer(s.docs);
    clear(body);
    if (!s.accounts.length || !Object.values(s.docs).some((d) => Object.keys(d.txns || {}).length)) {
      return body.append(h("div", { class: "mn-empty" }, icon("chart", { cls: "mn-emptyico" }), h("b", {}, t("No bookings yet")), h("p", {}, t("Import a statement to see your overview here.")), h("button", { type: "button", class: "m-btn", onclick: () => app.setTab("import") }, icon("upload", { cls: "" }), h("span", {}, t("Import a Statement")))));
    }
    const v = buildView(s, s.filters);
    const cur = v.currency;
    if (v.skipped.length) body.append(h("div", { class: "m-notice", role: "status", "data-level": "warn" }, h("span", {}, t("Accounts in another currency are left out: {names}.", { names: v.skipped.map((d) => d.name).join(", ") }))));
    const tot = totals(v.rows);
    const series = balanceSeries(v.docs, v.range);
    const lastBal = series.points[series.points.length - 1];
    body.append(h("div", { class: "mn-kpis", role: "group", "aria-label": t("Key Figures") },
      kpi(t("Income"), money(tot.income, cur), tn(v.rows.filter((r) => r.category !== "transfer" && r.amount > 0).length, "{n} booking", "{n} bookings"), { tone: "in" }),
      kpi(t("Expenses"), money(tot.expenses, cur), tn(v.rows.filter((r) => r.category !== "transfer" && r.amount < 0).length, "{n} booking", "{n} bookings")),
      kpi(t("Net"), money(tot.net, cur, { sign: true }), tot.net >= 0 ? t("Left over in this period") : t("Spent more than earned")),
      kpi(t("Balance"), lastBal ? money(lastBal.balance, cur) : "–", lastBal ? t("As of {date}", { date: date(lastBal.date) }) : t("Not enough data"))));
    const al = computeAlerts(s, s.filters.accountIds);
    if (al.open.length || al.dismissed.length) body.append(alertsSection(app, al, s));
    if (!v.rows.length) {
      return body.append(h("div", { class: "mn-empty" }, h("b", {}, t("Nothing in this period")), h("p", {}, t("No bookings match the filters. Choose another period or reset the filters."))));
    }

    const grid = h("div", { class: "mn-ovgrid" });
    body.append(grid);

    // 1) months
    const months = byMonth(v.rows, v.range.from, v.range.to);
    const monthsCard = () => {
      const best = months.reduce((m, x) => (x.expenses > m.expenses ? x : m), months[0]);
      const hint = months.length > 1 ? t("Highest spending: {month} with {amount}", { month: month(best.ym, "long"), amount: money(best.expenses, cur) }) : "";
      let content;
      if (mode.months === "table") {
        content = table([t("Month"), t("Income"), t("Expenses"), t("Net")], months.map((m) => [month(m.ym, "long"), money(m.income, cur), money(m.expenses, cur), money(m.income - m.expenses, cur, { sign: true })]), [1, 2, 3]);
      } else {
        const box = h("div", { class: "mn-chartbox" });
        barChart(box, months, { labelIncome: t("Income"), labelExpenses: t("Expenses"), describe: t("Income and expenses per month, {n} months. Use the table view for the values.", { n: months.length }) });
        content = h("div", {}, h("ul", { class: "mn-legend", "aria-hidden": "true" }, h("li", {}, h("i", { class: "mn-sw mn-bg-c2" }), t("Income")), h("li", {}, h("i", { class: "mn-sw mn-bg-c1" }), t("Expenses"))), box);
      }
      return card("months", t("Income and Expenses by Month"), hint, content, () => { const n = monthsCard(); monthsEl.replaceWith(n); monthsEl = n; }, { wide: true });
    };
    let monthsEl = monthsCard();
    grid.append(monthsEl);

    // 2) categories
    const catsAll = byCategory(v.periodRows, "out");
    const catsTop = topN(catsAll, 7);
    const catsCard = () => {
      const label = (c) => (c.cat === "__rest" ? t("{n} More Categories", { n: c.count }) : name(c.cat));
      const total = catsAll.reduce((a, c) => a + c.total, 0);
      const picked = new Set(s.filters.cats || []);
      let content;
      if (!catsTop.length) content = h("p", { class: "m-hint mn-pad" }, t("No expenses in this period."));
      else if (mode.cats === "table") {
        content = table([t("Category"), t("Amount"), t("Share")], catsAll.map((c) => [name(c.cat), money(c.total, cur), pct(c.share)]), [1, 2]);
      } else {
        const cls = catsTop.map((c, i) => (c.cat === "__rest" ? "mn-cother" : CLASSES[i]));
        const ring = donut(catsTop, cls, { describe: t("Spending by category, {n} categories. Use the table view for the values.", { n: catsAll.length }), centerTop: money(total, cur), centerBottom: t("Spent") });
        const list = h("ul", { class: "mn-catlist" }, catsTop.map((c, i) => {
          const row = h("span", { class: "mn-catrow" }, h("i", { class: `mn-sw mn-bg-${cls[i].slice(3)}` }), h("span", { class: "mn-catname" }, label(c)), h("span", { class: "mn-catamt" }, money(c.total, cur)), h("span", { class: "mn-catpct m-hint" }, pct(c.share)));
          if (c.cat === "__rest") return h("li", {}, row);
          return h("li", {}, h("button", { type: "button", class: "mn-catbtn", "aria-pressed": String(picked.has(c.cat)), title: t("Show these bookings"), onclick: () => app.jumpTo("transactions", { cats: [c.cat] }) }, row));
        }));
        content = h("div", { class: "mn-catbody" }, h("div", { class: "mn-donutbox" }, ring), list);
      }
      return card("cats", t("Spending by Category"), catsAll.length ? t("Biggest item: {name} with {share}", { name: name(catsAll[0].cat), share: pct(catsAll[0].share) }) : "", content, () => { const n = catsCard(); catsEl.replaceWith(n); catsEl = n; });
    };
    let catsEl = catsCard();
    grid.append(catsEl);

    // 3) balance
    const balCard = () => {
      let content;
      if (!series.points.length) content = h("p", { class: "m-hint mn-pad" }, t("Not enough data for a balance curve."));
      else if (mode.balance === "table") {
        content = table([t("Month"), t("Balance at Month End")], monthEndBalances(series.points).map((m) => [month(m.ym, "long"), money(m.balance, cur)]), [1]);
      } else {
        const box = h("div", { class: "mn-chartbox" });
        lineChart(box, series.points, { describe: t("Balance over time, {n} data points. Use the table view for the values.", { n: series.points.length }) });
        content = box;
      }
      const hint = series.estimated ? t("Some accounts have no statement balance yet, so this curve shows changes only.") : "";
      return card("balance", t("Balance"), hint, content, () => { const n = balCard(); balEl.replaceWith(n); balEl = n; });
    };
    let balEl = balCard();
    grid.append(balEl);
  }

  draw();
  const unsub = store.subscribe((changed) => { if (changed.has("docs") || changed.has("accounts") || changed.has("filters")) draw(); });
  return { destroy() { unsub(); filters.destroy(); } };
}
