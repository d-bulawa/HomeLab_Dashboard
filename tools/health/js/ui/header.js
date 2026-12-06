// Page header: brand (logo, "Mace Health", subtitle), the three tabs in the centre (on phones in a row of
// their own) and the actions: refresh, link back to the dashboard, avatar with the profile popover.

import { h, icon, iconButton, clear } from "./dom.js";
import { openProfile } from "./profile.js";
import { t, fmtTime } from "../i18n.js";

export const TABS = [["overview", "Overview"], ["coach", "Coach"], ["achievements", "Achievements"]];
const TAB_LABEL = { overview: () => t("Overview"), coach: () => t("Coach"), achievements: () => t("Achievements") };

export function mountHeader(app, root) {
  const { store } = app;
  const subtitle = h("div", { class: "m-subtitle hl-subtitle" });
  const logo = h("img", { src: "../../images/logo.png", alt: "" });
  logo.addEventListener("error", () => logo.replaceWith(h("span", { class: "hl-logofallback m-grad", "aria-hidden": "true" })));
  const avatar = h("button", { type: "button", class: "m-avatar", "aria-haspopup": "dialog", "aria-expanded": "false", "aria-label": t("Profile: Settings and Connection"), title: t("Profile: Settings and Connection"), onclick: () => openProfile(app, avatar) }, icon("user", { cls: "" }));
  const refresh = iconButton("refresh", t("Refresh"), () => app.refresh(), { cls: "hl-refresh" });
  const tabs = h("nav", { class: "m-tabs hl-tabs", "aria-label": t("Sections") },
    TABS.map(([id]) => h("a", { class: "m-tab", href: `#${id}`, dataset: { tab: id }, text: TAB_LABEL[id]() })));

  clear(root,
    h("div", { class: "m-brand hl-brand" },
      h("div", { class: "m-logo" }, logo),
      h("div", { class: "hl-brandtext" }, h("h1", { class: "m-title" }, h("b", { text: "Mace" }), " Health"), subtitle)),
    h("div", { class: "m-center hl-center" }, tabs),
    h("div", { class: "m-actions" },
      refresh,
      h("a", { class: "m-circle", href: app.config.dashboardUrl || "/", "aria-label": t("Back to Dashboard"), title: t("Back to Dashboard") }, icon("home", { cls: "" })),
      avatar));

  function render() {
    const s = store.get();
    subtitle.textContent = app.mock ? t("Sample data (demo)") : s.loading && !s.updatedAt ? t("Loading…") : s.updatedAt ? t("Updated {time}", { time: fmtTime(s.updatedAt) }) : "";
    refresh.toggleAttribute("data-busy", !!s.loading);
    refresh.setAttribute("aria-busy", String(!!s.loading));
    tabs.querySelectorAll(".m-tab").forEach((a) => {
      const on = a.dataset.tab === s.tab;
      a.setAttribute("aria-current", String(on));
    });
  }
  const unsub = store.subscribe((changed) => { if (changed.has("loading") || changed.has("updatedAt") || changed.has("tab")) render(); });
  render();
  return { destroy: unsub };
}
