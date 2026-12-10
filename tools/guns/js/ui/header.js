// Page header: brand ("Mace Guns", subtitle), the section tabs (in the header on wide screens, as a bottom
// tab bar on phones: thumb reach at the range) and the profile button.
import { h, icon, clear } from "./dom.js";
import { launcherLogo } from "../../../shared/launcher.js";
import { openProfile } from "./profile.js";
import { canWrite } from "../model/access.js";
import { maintenance } from "../model/rounds.js";
import { t, tn } from "../i18n.js";

export const TABS = [["sessions", "Sessions", "calendar"], ["guns", "Guns", "gun"], ["ammo", "Ammo", "box"], ["targets", "Targets", "target"], ["disciplines", "Disciplines", "list"], ["stats", "Statistics", "chart"]];

export function mountHeader(app, root, tabbar) {
  const { store } = app;
  const subtitle = h("div", { class: "m-subtitle gn-subtitle" });
  const logo = h("img", { src: "../../images/logo.png", alt: "" });
  logo.addEventListener("error", () => logo.replaceWith(h("span", { class: "gn-logofallback m-grad", "aria-hidden": "true" })));
  const ro = h("span", { class: "m-tag gn-ro", hidden: true }, t("Read Only"));
  const avatar = h("button", { type: "button", class: "m-avatar", "aria-haspopup": "dialog", "aria-expanded": "false", "aria-label": t("Profile and Settings"), title: t("Profile and Settings"), onclick: () => openProfile(app, avatar) }, icon("user", { cls: "" }));
  const tabs = h("nav", { class: "m-tabs gn-tabs", "aria-label": t("Sections") },
    TABS.map(([id, label, ic]) => h("button", { type: "button", class: "m-tab", dataset: { tab: id }, onclick: () => app.setTab(id) }, icon(ic, { cls: "gn-tabico" }), h("span", {}, t(label)))));
  const bar = h("nav", { class: "m-tabbar gn-tabbar", "aria-label": t("Sections") },
    TABS.map(([id, label, ic]) => h("button", { type: "button", class: "m-tabbar-item", dataset: { tab: id }, onclick: () => app.setTab(id) },
      h("span", { class: "m-tabbar-icon" }, icon(ic, { cls: "" }), h("span", { class: "m-badge gn-tabbadge", hidden: true })), h("span", {}, t(label)))));
  clear(root,
    h("div", { class: "m-brand gn-brand" },
      launcherLogo(logo, { current: "Guns", dashboardUrl: app.config.dashboardUrl }),
      h("div", { class: "gn-brandtext" }, h("h1", { class: "m-title" }, h("b", { text: "Mace" }), " Guns"), subtitle)),
    h("div", { class: "m-center gn-center" }, tabs),
    h("div", { class: "m-actions" }, ro, avatar));
  clear(tabbar, bar);

  function render() {
    const s = store.get();
    const book = s.book;
    const guns = book ? Object.values(book.guns).filter((g) => !g.archived).length : 0;
    const due = book ? Object.keys(book.guns).filter((id) => maintenance(book, id).due).length : 0;
    subtitle.textContent = s.status !== "ready" ? (app.mock ? t("Sample data (demo)") : t("Not connected"))
      : `${tn(guns, "{n} gun", "{n} guns")}${due ? " · " + tn(due, "{n} service due", "{n} services due") : ""}`;
    ro.hidden = s.status !== "ready" || canWrite(s.role);
    for (const b of [...tabs.querySelectorAll(".m-tab")]) b.setAttribute("aria-current", String(b.dataset.tab === s.tab));
    for (const b of [...bar.querySelectorAll(".m-tabbar-item")]) { if (b.dataset.tab === s.tab) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); }
    tabs.hidden = bar.hidden = s.status !== "ready";
  }
  const unsub = store.subscribe((changed) => { if (changed.has("book") || changed.has("tab") || changed.has("status") || changed.has("role")) render(); });
  render();
  return { destroy() { unsub(); } };
}
