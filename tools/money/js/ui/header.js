// Page header: brand ("Mace Money", subtitle), the section tabs (in the header on wide screens, in their
// own row on phones) and the actions: back to the dashboard and the profile.

import { h, icon, clear } from "./dom.js";
import { openProfile } from "./profile.js";
import { computeAlerts } from "./alerts.js";
import { t, tn } from "../i18n.js";

export const TABS = [["overview", "Overview", "chart"], ["transactions", "Transactions", "list"], ["recurring", "Recurring", "repeat"], ["categories", "Categories", "tag"], ["import", "Import", "upload"], ["accounts", "Accounts", "bank"]];

export function mountHeader(app, root, tabRow) {
  const { store } = app;
  const subtitle = h("div", { class: "m-subtitle mn-subtitle" });
  const logo = h("img", { src: "../../images/logo.png", alt: "" });
  logo.addEventListener("error", () => logo.replaceWith(h("span", { class: "mn-logofallback m-grad", "aria-hidden": "true" })));
  const bell = h("button", { type: "button", class: "m-circle mn-bell", hidden: true, onclick: () => { app.setTab("overview"); setTimeout(() => document.getElementById("mn-alerts")?.scrollIntoView({ block: "start" }), 50); } }, icon("bell", { cls: "" }), h("span", { class: "mn-belldot", "aria-hidden": "true" }));
  const avatar = h("button", { type: "button", class: "m-avatar", "aria-haspopup": "dialog", "aria-expanded": "false", "aria-label": t("Profile and Settings"), title: t("Profile and Settings"), onclick: () => openProfile(app, avatar) }, icon("user", { cls: "" }));
  const tabs = () => h("nav", { class: "m-tabs mn-tabs", "aria-label": t("Sections") },
    TABS.map(([id, label, ic]) => h("button", { type: "button", class: "m-tab", dataset: { tab: id }, "aria-current": String(store.get().tab === id), onclick: () => app.setTab(id) },
      icon(ic, { cls: "mn-tabico" }), h("span", {}, t(label)))));
  const centerTabs = tabs(), rowTabs = tabs();
  clear(root,
    h("div", { class: "m-brand mn-brand" },
      h("div", { class: "m-logo" }, logo),
      h("div", { class: "mn-brandtext" }, h("h1", { class: "m-title" }, h("b", { text: "Mace" }), " Money"), subtitle)),
    h("div", { class: "m-center mn-center" }, centerTabs),
    h("div", { class: "m-actions" },
      bell,
      h("a", { class: "m-circle", href: app.config.dashboardUrl || "../../", "aria-label": t("Back to Dashboard"), title: t("Back to Dashboard") }, icon("home", { cls: "" })),
      avatar));
  clear(tabRow, rowTabs);

  function render() {
    const s = store.get();
    const n = s.accounts.length;
    const bookings = Object.values(s.docs).reduce((a, d) => a + Object.keys(d.txns || {}).length, 0);
    subtitle.textContent = s.status !== "ready" ? (app.mock ? t("Sample data (demo)") : t("Not connected"))
      : n ? `${tn(n, "{n} account", "{n} accounts")} · ${tn(bookings, "{n} booking", "{n} bookings")}` : t("No accounts yet");
    const open = s.status === "ready" && s.accounts.length ? computeAlerts(s, null).open.length : 0;
    bell.hidden = !open;
    bell.setAttribute("aria-label", open ? t("{n} open alerts", { n: open }) : t("Alerts"));
    bell.title = bell.getAttribute("aria-label");
    for (const el of [centerTabs, rowTabs]) el.querySelectorAll(".m-tab").forEach((b) => b.setAttribute("aria-current", String(b.dataset.tab === s.tab)));
  }
  const unsub = store.subscribe((changed) => { if (changed.has("accounts") || changed.has("docs") || changed.has("tab") || changed.has("status")) render(); });
  render();
  return { destroy() { unsub(); } };
}
