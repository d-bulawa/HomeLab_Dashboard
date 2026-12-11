// Page header: brand (logo, "Mace Home", subtitle), the view switch (Top View / 3D) and the actions:
// reset view, edit plan (editor on/off), a link to Home Assistant and the avatar with the profile popover.

import { h, icon, iconButton, clear, seg } from "./dom.js";
import { launcherLogo } from "../../../shared/launcher.js";
import { openProfile } from "./profile.js";
import { t } from "../i18n.js";

export function mountHeader(app, root) {
  const logo = h("img", { src: "../../images/logo.png", alt: "" });
  logo.addEventListener("error", () => logo.replaceWith(h("span", { class: "hm-logofallback m-grad", "aria-hidden": "true" })));
  const avatar = h("button", { type: "button", class: "m-avatar", "aria-haspopup": "dialog", "aria-expanded": "false", "aria-label": t("Profile and Settings"), title: t("Profile and Settings"), onclick: () => openProfile(app, avatar) }, icon("user", { cls: "" }));
  const subtitle = h("div", { class: "m-subtitle hm-subtitle" });
  const viewSeg = seg([["top", t("Top View")], ["3d", "3D"], ["list", t("List")]], app.state.list ? "list" : app.state.mode, (v) => app.setMode(v), t("View"));
  viewSeg.classList.add("hm-viewseg");
  const reset = iconButton("reset", t("Reset View"), () => app.resetView(), { cls: "hm-reset" });
  const edit = iconButton("edit", t("Place Devices"), () => app.toggleEditor(), { cls: "hm-editbtn" });
  // link to Home Assistant itself (same window, like every link between the tools and services)
  const haLink = h("a", { class: "m-circle hm-halink", "aria-label": t("Open Home Assistant"), title: t("Open Home Assistant") }, icon("house", { cls: "" }));

  clear(root,
    h("div", { class: "m-brand hm-brand" },
      launcherLogo(logo, { current: "Smart Home", dashboardUrl: app.config.dashboardUrl }),
      h("div", { class: "hm-brandtext" }, h("h1", { class: "m-title" }, h("b", { text: "Mace" }), " Home"), subtitle)),
    h("div", { class: "m-center hm-center" }, viewSeg),
    h("div", { class: "m-actions" },
      reset, edit, haLink,
      avatar));

  function render() {
    const ed = app.state.editing;
    subtitle.textContent = ed ? (app.dirty ? t("Editing · unsaved changes") : t("Editing")) : app.mock ? t("Sample data (demo)") : app.house ? app.house.name : "";
    viewSeg.hidden = ed || !app.house?.floors.length;
    reset.hidden = ed || !app.house?.floors.length || app.state.list;
    edit.hidden = !app.house;
    const ha = app.haUrl;
    haLink.hidden = !/^https?:\/\//.test(ha);
    if (!haLink.hidden) haLink.href = ha;
    edit.setAttribute("aria-pressed", String(ed));
    viewSeg.querySelectorAll("button").forEach((b) => {
      b.setAttribute("aria-pressed", String(b.dataset.v === (app.state.list ? "list" : app.flat ? "top" : app.state.mode)));
      b.disabled = app.flat && b.dataset.v === "3d";
    });
  }
  render();
  return { render };
}
