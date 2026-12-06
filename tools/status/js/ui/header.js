// Page header: brand (logo, "Mace Status", subtitle with the last update) and the actions:
// refresh, link back to the dashboard, avatar with the profile popover.

import { h, icon, iconButton, clear } from "./dom.js";
import { openProfile } from "./profile.js";
import { t, fmtTime } from "../i18n.js";

export function mountHeader(app, root) {
  const { store } = app;
  const subtitle = h("div", { class: "m-subtitle st-subtitle" });
  const logo = h("img", { src: "../../images/logo.png", alt: "" });
  logo.addEventListener("error", () => logo.replaceWith(h("span", { class: "st-logofallback m-grad", "aria-hidden": "true" })));
  const avatar = h("button", { type: "button", class: "m-avatar", "aria-haspopup": "dialog", "aria-expanded": "false", "aria-label": t("Profile: Settings and Connections"), title: t("Profile: Settings and Connections"), onclick: () => openProfile(app, avatar) }, icon("user", { cls: "" }));
  const refresh = iconButton("refresh", t("Refresh"), () => app.refresh(), { cls: "st-refresh" });

  clear(root,
    h("div", { class: "m-brand st-brand" },
      h("div", { class: "m-logo" }, logo),
      h("div", { class: "st-brandtext" }, h("h1", { class: "m-title" }, h("b", { text: "Mace" }), " Status"), subtitle)),
    h("div", { class: "m-center st-center" }),
    h("div", { class: "m-actions" },
      refresh,
      h("a", { class: "m-circle", href: app.config.dashboardUrl || "/", "aria-label": t("Back to Dashboard"), title: t("Back to Dashboard") }, icon("home", { cls: "" })),
      avatar));

  function render() {
    const s = store.get();
    subtitle.textContent = app.mock ? t("Sample data (demo)") : s.loading && !s.updatedAt ? t("Checking…") : s.updatedAt ? t("Updated {time}", { time: fmtTime(s.updatedAt) }) : "";
    refresh.toggleAttribute("data-busy", !!s.loading);
    refresh.setAttribute("aria-busy", String(!!s.loading));
  }
  const unsub = store.subscribe((changed) => { if (changed.has("loading") || changed.has("updatedAt")) render(); });
  render();
  return { destroy: unsub };
}
