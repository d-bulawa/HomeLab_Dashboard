// Statistics section: result trend per discipline and gun (average per series, min–max whisker = spread),
// best values, shots and costs per month, per gun, how long the ammunition lasts, and the service state of
// every gun. Every chart has a table twin ("Show as Table").
import { h, icon, btn, clear, seg, select } from "./dom.js";
import { barChart, trendChart } from "./charts.js";
import { gunName } from "./guns.js";
import { ammoName } from "./ammo.js";
import { filterSessions, resultTrend, bests, byMonth, byGun, ammoRange } from "../model/stats.js";
import { maintenance } from "../model/rounds.js";
import { usedValues } from "../model/sessions.js";
import { todayIso, monthOf, addDays } from "../model/dates.js";
import * as F from "./fmt.js";
import { t, tn } from "../i18n.js";

const PERIODS = [["12m", "12 Months"], ["year", "This Year"], ["all", "All"]];
let filters = { period: "12m", gunId: "", discipline: "" };    // kept while the page is open

export function mountStats(app, root) {
  const { store } = app;
  const draw = () => clear(root, page(app, draw));
  draw();
  const unsub = store.subscribe((changed) => { if (changed.has("book")) draw(); });
  return { destroy: unsub };
}

function range(period, sessions) {
  const today = todayIso();
  if (period === "year") return { from: `${today.slice(0, 4)}-01-01`, to: today };
  if (period === "12m") return { from: `${monthOf(addDays(today, -334))}-01`, to: today };
  return { from: sessions[0]?.date || today, to: today };
}

function page(app, redraw) {
  const book = app.book;
  const set = (patch) => { filters = { ...filters, ...patch }; redraw(); };
  const guns = Object.values(book.guns).sort((a, b) => gunName(a).localeCompare(gunName(b)));
  const disciplines = usedValues(book, "discipline").sort();
  if (filters.gunId && !book.guns[filters.gunId]) filters.gunId = "";
  const { from, to } = range(filters.period, filterSessions(book));
  const sessions = filterSessions(book, { gunId: filters.gunId, discipline: filters.discipline, from, to });
  const wrap = h("div", { class: "gn-page" },
    h("div", { class: "gn-pagehead" }, h("h2", { class: "gn-h2" }, t("Statistics"))),
    h("div", { class: "gn-filters" },
      seg(PERIODS.map(([k, l]) => [k, t(l)]), filters.period, (v) => set({ period: v }), t("Period")),
      select([["", t("All Guns")], ...guns.map((g) => [g.id, gunName(g)])], filters.gunId, (v) => set({ gunId: v }), t("Gun")),
      select([["", t("All Disciplines")], ...disciplines.map((d) => [d, d])], filters.discipline, (v) => set({ discipline: v }), t("Discipline"))));
  if (!Object.keys(book.sessions).length) {
    wrap.append(h("div", { class: "gn-empty" }, icon("chart", { cls: "gn-emptyico" }), h("b", {}, t("No sessions yet")), h("p", {}, t("Statistics appear once you have logged sessions."))));
    wrap.append(maintenanceCard(app));
    return wrap;
  }
  wrap.append(h("div", { class: "gn-statgrid" }, trendCard(app, sessions), bestsCard(app, sessions), monthCard(app, sessions, from, to, "shots"), monthCard(app, sessions, from, to, "cost"), gunCard(app, sessions), ammoCard(app), maintenanceCard(app)));
  return wrap;
}

/** A card with a chart and its table twin. */
function chartCard(title, chartBox, table, { note, wide } = {}) {
  return h("section", { class: `gn-card gn-pane gn-stat${wide ? " gn-wide2" : ""}` },
    h("h3", { class: "m-section-title" }, title),
    chartBox, note ? h("p", { class: "m-hint" }, note) : null,
    h("details", { class: "gn-twin" }, h("summary", {}, t("Show as Table")), h("div", { class: "gn-tablebox" }, table)));
}
const table = (heads, rows) => h("table", { class: "m-table" },
  h("thead", {}, h("tr", {}, heads.map(([l, num]) => h("th", { class: num ? "m-num" : null }, l)))),
  h("tbody", {}, rows.map((r) => h("tr", {}, r.map((c, i) => h("td", { class: heads[i][1] ? "m-num" : null }, c))))));

function trendCard(app, sessions) {
  const counts = new Map();
  for (const x of sessions) if (x.series.length) counts.set(x.discipline, (counts.get(x.discipline) || 0) + 1);
  const discs = [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a) || a.localeCompare(b));
  const disc = filtersDisc(discs);
  const pts = resultTrend(sessions.filter((s) => s.discipline === disc));
  const title = disc ? t("Result Trend: {d}", { d: disc }) : t("Result Trend");
  if (pts.length < 1) return h("section", { class: "gn-card gn-pane gn-stat gn-wide2" }, h("h3", { class: "m-section-title" }, t("Result Trend")), h("p", { class: "m-hint" }, t("No series results in this period.")));
  const box = h("div", { class: "gn-chartbox" });
  trendChart(box, pts.map((p) => ({ date: p.date, y: p.avg, lo: p.min, hi: p.max, title: t("{date}: average {a} per series, from {lo} to {hi}", { date: F.date(p.date), a: F.dec(p.avg, 1), lo: F.dec(p.min, 1), hi: F.dec(p.max, 1) }) })),
    { describe: t("Average per series over time for {d}, {n} sessions; the vertical lines show the spread from the weakest to the best series.", { d: disc || "–", n: pts.length }), fmt: (v) => F.dec(v, v % 1 ? 1 : 0), xLabel: F.shortDate, c: "1" });
  const tbl = table([[t("Date")], [t("Series"), 1], [t("Average"), 1], [t("Weakest"), 1], [t("Best"), 1], [t("Spread (SD)"), 1]],
    [...pts].reverse().map((p) => [F.date(p.date), F.int(p.n), F.dec(p.avg, 1), F.dec(p.min, 1), F.dec(p.max, 1), p.sd == null ? "–" : F.dec(p.sd, 2)]));
  return chartCard(title, h("div", {}, discs.length > 1 && !filters.discipline ? h("p", { class: "m-hint" }, t("Showing the discipline with the most sessions. Pick a discipline above to see another.")) : null,
    h("div", { class: "m-chart-legend" }, h("span", { class: "m-chart-key", "data-c": "1" }, t("Average per Series")), h("span", { class: "gn-whiskerkey" }, t("Weakest to Best Series"))), box), tbl, { wide: true });
}
function filtersDisc(discs) {
  if (filters.discipline) return filters.discipline;
  return discs[0] || "";
}

function bestsCard(app, sessions) {
  const list = bests(sessions);
  const open = (id) => { app.open("sessions", id); app.setTab("sessions"); };
  const link = (b, text) => b ? h("button", { type: "button", class: "gn-link", onclick: () => open(b.sessionId), title: F.date(b.date) }, text) : "–";
  return h("section", { class: "gn-card gn-pane gn-stat" }, h("h3", { class: "m-section-title" }, t("Best Values")),
    list.length ? h("div", { class: "gn-tablebox" }, table([[t("Discipline")], [t("Best Result"), 1], [t("Best Series"), 1], [t("Best Average"), 1]],
      list.map((b) => [b.discipline || "–", link(b.total, F.dec(b.total.value, b.total.value % 1 ? 1 : 0)), link(b.series, F.dec(b.series.value, b.series.value % 1 ? 1 : 0)), link(b.avg, F.dec(b.avg.value, 1))])))
      : h("p", { class: "m-hint" }, t("No series results in this period.")));
}

function monthCard(app, sessions, from, to, kind) {
  const months = byMonth(app.book, sessions, monthOf(from), monthOf(to));
  const box = h("div", { class: "gn-chartbox" });
  const val = (m) => (kind === "shots" ? m.shots : m.cents);
  const fmtV = kind === "shots" ? (v) => F.int(v) : (v) => F.money(v, { digits: 0 });
  const total = months.reduce((a, m) => a + val(m), 0);
  barChart(box, months.map((m) => ({ label: F.month(m.ym, "short"), value: val(m), title: `${F.month(m.ym)}: ${fmtV(val(m))}` })),
    { describe: kind === "shots" ? t("Shots per month, {n} in total.", { n: F.int(total) }) : t("Costs per month, {n} in total.", { n: F.money(total, { digits: 0 }) }), fmt: kind === "shots" ? F.int : (v) => F.money(v, { digits: 0 }), c: kind === "shots" ? "3" : "2" });
  const unpriced = months.reduce((a, m) => a + m.unpriced, 0);
  const tbl = table([[t("Month")], [t("Sessions"), 1], [kind === "shots" ? t("Shots") : t("Costs"), 1]], [...months].reverse().filter((m) => m.sessions).map((m) => [F.month(m.ym), F.int(m.sessions), fmtV(val(m))]));
  return chartCard(kind === "shots" ? t("Shots per Month") : t("Costs per Month"), box, tbl,
    { note: kind === "cost" && unpriced ? t("{n} shots have no known price (no ammunition booked out, or no purchase price).", { n: F.int(unpriced) }) : kind === "shots" ? t("{n} shots in this period.", { n: F.int(total) }) : t("{n} in this period.", { n: F.money(total) }) });
}

function gunCard(app, sessions) {
  const rows = byGun(app.book, sessions);
  return h("section", { class: "gn-card gn-pane gn-stat" }, h("h3", { class: "m-section-title" }, t("Per Gun")),
    rows.length ? h("div", { class: "gn-tablebox" }, table([[t("Gun")], [t("Sessions"), 1], [t("Shots"), 1], [t("Costs"), 1], [t("Per Shot"), 1]],
      rows.map((r) => { const g = app.book.guns[r.gunId]; const priced = r.shots - r.unpriced; return [g ? gunName(g) : "–", F.int(r.sessions), F.int(r.shots), F.money(r.cents, { digits: 0 }), priced ? F.money(r.cents / priced, { digits: 3 }) : "–"]; })))
      : h("p", { class: "m-hint" }, t("No sessions in this period.")));
}

function ammoCard(app) {
  const today = todayIso();
  const list = Object.values(app.book.ammo).filter((m) => !m.archived).map((m) => ({ m, r: ammoRange(app.book, m.id, { today }) }));
  return h("section", { class: "gn-card gn-pane gn-stat" }, h("h3", { class: "m-section-title" }, t("Ammunition Range")),
    h("p", { class: "m-hint" }, t("At the pace of the last six months.")),
    list.length ? h("ul", { class: "gn-list" }, list.map(({ m, r }) => h("li", { class: "gn-li" },
      h("span", { class: "gn-litext" }, h("b", {}, `${m.caliber} · ${ammoName(m)}`), h("span", { class: "gn-meta" }, r.perMonth ? t("{n} per month · lasts until about {date}", { n: F.int(r.perMonth), date: r.until ? F.date(r.until) : "–" }) : t("No use in the last six months"))),
      h("span", { class: "gn-sessnums" }, h("b", {}, r.months == null ? "–" : F.dec(r.months, r.months >= 10 ? 0 : 1)), h("span", {}, t("months")))))) : h("p", { class: "m-hint" }, t("No ammunition yet")));
}

export function maintenanceCard(app) {
  const guns = Object.values(app.book.guns).filter((g) => !g.archived);
  return h("section", { class: "gn-card gn-pane gn-stat" }, h("h3", { class: "m-section-title" }, t("Maintenance")),
    guns.length ? h("ul", { class: "gn-list" }, guns.map((g) => {
      const m = maintenance(app.book, g.id);
      return h("li", { class: "gn-li" }, h("button", { type: "button", class: "gn-lirow gn-mrow", onclick: () => { app.open("guns", g.id); app.setTab("guns"); } },
        h("span", { class: "gn-litext" }, h("b", {}, gunName(g)),
          m.interval ? meter(m) : h("span", { class: "gn-meta" }, t("No service interval set"))),
        m.due ? h("span", { class: "m-tag gn-due" }, t("Service Due")) : m.soon ? h("span", { class: "m-tag", "data-accent": "" }, t("Service Soon")) : null));
    })) : h("p", { class: "m-hint" }, t("No guns yet")));
}

/** Rounds since the last service against the interval, as a meter with text. */
export function meter(m) {
  const pct = Math.min(100, Math.round((m.since / m.interval) * 100));
  return h("span", { class: "gn-meterbox" },
    h("span", { class: "m-meter", role: "meter", "aria-valuemin": "0", "aria-valuemax": String(m.interval), "aria-valuenow": String(Math.min(m.since, m.interval)), "aria-label": t("Rounds since the last service"), "data-level": m.due ? "warn" : null, style: { "--v": `${pct}%` } }, h("span", {})),
    h("span", { class: "gn-meta" }, m.due ? t("{n} of {i} rounds: service due", { n: F.int(m.since), i: F.int(m.interval) }) : t("{n} of {i} rounds · {l} left", { n: F.int(m.since), i: F.int(m.interval), l: F.int(m.left) })));
}
