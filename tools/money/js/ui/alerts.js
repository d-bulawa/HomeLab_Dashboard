// Anomaly alerts: computed from the bookings, shown in the Overview and counted on the bell in the header.
// "In Order" dismisses an alert: for accounts you can edit it is saved in the account (everyone with access
// sees it), for read-only accounts only in this browser (mn-dismissed). The dashboard's own bell cannot show
// tool alerts, so they live here only.
import { h, icon, clear } from "./dom.js";
import { t } from "../i18n.js";
import * as S from "../settings.js";
import { money, date } from "./fmt.js";
import { catNamer } from "./cats.js";
import { buildView, DEFAULT_FILTERS } from "../model/view.js";
import { detectAnomalies, dismissedIds, splitDismissed } from "../model/anomalies.js";
import { can } from "../model/access.js";
import { todayIso } from "../model/dates.js";
import { pctText } from "./fmt.js";

const LOCAL = "dismissed";
const localIds = () => { try { return JSON.parse(S.get(LOCAL, "[]")).slice(-500); } catch { return []; } };

/** { open, dismissed } for the chosen accounts (null = all). */
export function computeAlerts(state, accountIds = null) {
  const v = buildView(state, { ...DEFAULT_FILTERS, period: "all", accountIds });
  const alerts = detectAnomalies(v.all, v.docs);
  return { ...splitDismissed(alerts, dismissedIds(v.docs, localIds())), currency: v.currency };
}

const EVERY = { weekly: "every week", monthly: "every month", quarterly: "every quarter", yearly: "every year" };

/** { title, text, why } of one alert, in the interface language. */
export function describeAlert(a, { docs, name, cur }) {
  const m = (c) => money(c, cur);
  const account = docs[a.account]?.name || "";
  switch (a.kind) {
    case "high": return { title: t("Unusually High Booking"), text: t("{payee} charged {amount} ({category}). Bookings in this category are usually around {typical}.", { payee: a.payee, amount: m(a.amount), category: name(a.category), typical: m(a.typical) }), why: t("Flagged because it is far above the usual range of its category.") };
    case "double": return { title: t("Possible Double Charge"), text: t("{payee} debited {amount} {count} times within two days (latest {date}).", { payee: a.payee, amount: m(a.amount), count: a.count, date: date(a.date) }), why: t("Flagged because the same payee took the same amount twice in a row. Check your statement; if it was a mistake, ask the payee for a refund.") };
    case "fee": return a.recurring
      ? { title: t("Recurring Fee"), text: t("{payee} charges {amount} {interval}, about {perYear} a year.", { payee: a.payee, amount: m(a.amount), interval: t(EVERY[a.interval]), perYear: m(a.perYear) }), why: t("Flagged because bank fees add up. Check whether another account model is cheaper.") }
      : { title: t("Bank Fee"), text: t("{payee} charged a fee of {amount}{purpose}.", { payee: a.payee, amount: m(a.amount), purpose: a.purpose ? ` (${a.purpose})` : "" }), why: t("Flagged because bank fees are worth knowing about.") };
    case "price": return { title: t("Price Increase"), text: t("{payee} now costs {to} instead of {from} ({pct}) since {date}, about {more} more per year.", { payee: a.payee, to: m(a.to), from: m(a.from), pct: pctText(a.pct), date: date(a.date), more: m(a.perYearMore) }), why: t("Flagged because a recurring cost went up. Compare it with other offers or ask the provider.") };
    case "new": return { title: t("New Recurring Cost"), text: t("{payee} looks like a new recurring cost: {amount} {interval}, about {perMonth} a month.", { payee: a.payee, amount: m(a.amount), interval: t(EVERY[a.interval]), perMonth: m(a.perMonth) }), why: t("Flagged because it started recently and has come back more than once.") };
    case "overdraft": return { title: t("Account Overdrawn"), text: t("{account} went below zero on {date} (down to −{amount}).", { account, date: date(a.date), amount: m(a.amount) }), why: t("Flagged because an overdraft usually costs interest.") };
    case "low": return { title: t("Low Balance"), text: t("{account} has {amount}, less than the fixed costs of one month ({fixed}).", { account, amount: m(a.amount), fixed: m(a.fixed) }), why: t("Flagged because the next recurring debits may not be covered.") };
    default: return { title: a.kind, text: "", why: "" };
  }
}

export async function dismiss(app, alert) {
  const doc = app.store.get().docs[alert.account];
  if (doc && can(doc.role, "write")) await app.act(() => app.update(doc.id, (d) => { (d.dismissed ||= {})[alert.id] = todayIso(); }, "Alert marked in order"));
  else { S.set(LOCAL, JSON.stringify([...new Set([...localIds(), alert.id])])); app.store.set({ docs: { ...app.store.get().docs } }); }
}

export async function restore(app, alert) {
  const doc = app.store.get().docs[alert.account];
  const ids = localIds();
  if (ids.includes(alert.id)) { S.set(LOCAL, JSON.stringify(ids.filter((x) => x !== alert.id))); app.store.set({ docs: { ...app.store.get().docs } }); }
  if (doc && can(doc.role, "write") && doc.dismissed?.[alert.id]) await app.act(() => app.update(doc.id, (d) => { delete (d.dismissed || {})[alert.id]; }, "Alert restored"));
}

function jump(app, a) {
  const f = { cats: null, accountIds: a.account ? [a.account] : null };
  if (a.kind === "price" || a.kind === "new") { app.setFilters({ ...f, q: a.payee }); app.setTab("recurring"); }
  else if (a.txnIds?.length) { app.setFilters({ ...f, q: a.payee, period: "all" }); app.setTab("transactions"); }
}

/** The alert section of the Overview. */
export function alertsSection(app, { open, dismissed, currency }, state) {
  const name = catNamer(state.docs);
  const ctx = { docs: state.docs, name, cur: currency };
  const SHOW = 4;
  let all = false;
  const box = h("section", { class: "mn-card mn-pane mn-alerts", id: "mn-alerts", tabindex: "-1", "aria-label": t("Alerts") });
  const draw = () => {
    clear(box, h("div", { class: "mn-charthead" }, h("h2", { class: "mn-h2" }, icon("bell", { cls: "mn-h2ico" }), t("Alerts"), open.length ? h("span", { class: "mn-badge", "aria-label": t("{n} open", { n: open.length }) }, String(open.length)) : null)));
    if (!open.length) box.append(h("p", { class: "m-hint" }, dismissed.length ? t("Nothing needs a look. Dismissed alerts are listed below.") : t("Nothing unusual found in your bookings.")));
    const list = h("ul", { class: "mn-alertlist" });
    for (const a of all ? open : open.slice(0, SHOW)) {
      const d = describeAlert(a, ctx);
      const target = a.kind === "price" || a.kind === "new" || a.txnIds?.length;
      list.append(h("li", { class: "mn-alert" },
        h("div", { class: "m-notice", "data-level": a.level === "info" ? null : a.level },
          h("span", { class: "mn-alerttext" }, h("b", {}, d.title), h("span", {}, d.text), h("span", { class: "m-hint" }, d.why))),
        h("div", { class: "mn-alertacts" },
          target ? h("button", { type: "button", class: "m-btn mn-small", "data-variant": "ghost", onclick: () => jump(app, a) }, h("span", {}, a.kind === "price" || a.kind === "new" ? t("Show Contract") : t("Show Bookings"))) : null,
          h("button", { type: "button", class: "m-btn mn-small", title: t("Mark as in order: it will not be shown again"), onclick: () => dismiss(app, a) }, icon("check", { cls: "" }), h("span", {}, t("In Order"))))));
    }
    if (list.children.length) box.append(list);
    if (open.length > SHOW) box.append(h("div", { class: "mn-more" }, h("button", { type: "button", class: "m-btn mn-small", "data-variant": "ghost", onclick: () => { all = !all; draw(); } }, h("span", {}, all ? t("Show Fewer") : t("Show All ({n})", { n: open.length })))));
    if (dismissed.length) {
      box.append(h("details", { class: "mn-hist" }, h("summary", {}, t("Dismissed ({n})", { n: dismissed.length })),
        h("ul", { class: "mn-histlist" }, dismissed.map((a) => { const d = describeAlert(a, ctx); return h("li", {}, h("span", {}, `${d.title}: ${d.text}`), h("button", { type: "button", class: "m-btn mn-small", "data-variant": "ghost", onclick: () => restore(app, a) }, h("span", {}, t("Restore")))); }))));
    }
  };
  draw();
  return box;
}
