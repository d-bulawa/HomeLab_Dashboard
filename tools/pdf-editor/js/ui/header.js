// Page header: brand ("Mace PDF Editor", subtitle with file name and page count), the section
// tabs (in the header on wide screens, in their own row on phones) and the actions: undo, redo,
// download, back to the dashboard, profile.

import { h, icon, iconButton, btn, clear } from "./dom.js";
import { openProfile } from "./profile.js";
import { t, tn } from "../i18n.js";

export const TABS = [["files", "Files", "file"], ["pages", "Pages", "pages"], ["edit", "Edit", "edit"], ["backend", "Convert & Sign", "convert"]];

export function mountHeader(app, root, tabRow) {
  const { store } = app;
  const subtitle = h("div", { class: "m-subtitle pe-subtitle" });
  const logo = h("img", { src: "../../images/logo.png", alt: "" });
  logo.addEventListener("error", () => logo.replaceWith(h("span", { class: "pe-logofallback m-grad", "aria-hidden": "true" })));
  const avatar = h("button", { type: "button", class: "m-avatar", "aria-haspopup": "dialog", "aria-expanded": "false", "aria-label": t("Profile: Settings and Backend"), title: t("Profile: Settings and Backend"), onclick: () => openProfile(app, avatar) }, icon("user", { cls: "" }));
  const undo = iconButton("undo", t("Undo"), () => app.undo(), { cls: "pe-hundo" });
  const redo = iconButton("redo", t("Redo"), () => app.redo(), { cls: "pe-hundo" });
  // phones: undo/redo float bottom right (thumb reach) instead of crowding the header
  const fabUndo = iconButton("undo", t("Undo"), () => app.undo());
  const fabRedo = iconButton("redo", t("Redo"), () => app.redo());
  const fab = h("div", { class: "pe-fab", role: "group", "aria-label": t("Undo and Redo") }, fabUndo, fabRedo);
  document.querySelector(".pe-fab")?.remove();
  document.body.append(fab);
  const download = btn(t("Download PDF"), () => app.download(), { iconName: "download", cls: "pe-dl" });

  const tabs = () => h("nav", { class: "m-tabs pe-tabs", "aria-label": t("Sections") },
    TABS.map(([id, label, ic]) => h("button", { type: "button", class: "m-tab", dataset: { tab: id }, "aria-current": String(store.get().tab === id), onclick: () => app.setTab(id) },
      icon(ic, { cls: "pe-tabico" }), h("span", {}, t(label)))));
  const centerTabs = tabs();
  const rowTabs = tabs();

  clear(root,
    h("div", { class: "m-brand pe-brand" },
      h("div", { class: "m-logo" }, logo),
      h("div", { class: "pe-brandtext" }, h("h1", { class: "m-title" }, h("b", { text: "Mace" }), " PDF Editor"), subtitle)),
    h("div", { class: "m-center pe-center" }, centerTabs),
    h("div", { class: "m-actions" }, undo, redo, download,
      h("a", { class: "m-circle", href: app.config.dashboardUrl || "../../", "aria-label": t("Back to Dashboard"), title: t("Back to Dashboard") }, icon("home", { cls: "" })),
      avatar));
  clear(tabRow, rowTabs);

  function render() {
    const s = store.get();
    const n = s.doc.pages.length;
    subtitle.textContent = n ? `${app.fileName()} · ${tn(n, "{n} page", "{n} pages")}` : app.mock ? t("Sample data (demo)") : t("Files stay on this device");
    undo.disabled = fabUndo.disabled = !app.history.canUndo;
    redo.disabled = fabRedo.disabled = !app.history.canRedo;
    fab.hidden = !app.history.canUndo && !app.history.canRedo;
    undo.title = app.history.canUndo ? `${t("Undo")}: ${t(app.history.undoLabel || "Change")}` : t("Undo");
    redo.title = app.history.canRedo ? `${t("Redo")}: ${t(app.history.redoLabel || "Change")}` : t("Redo");
    download.disabled = !n || !!s.busy;
    for (const el of [centerTabs, rowTabs]) el.querySelectorAll(".m-tab").forEach((b) => b.setAttribute("aria-current", String(b.dataset.tab === s.tab)));
  }
  const unsub = store.subscribe((changed) => { if (changed.has("doc") || changed.has("tab") || changed.has("busy")) render(); });
  render();
  return { destroy() { unsub(); fab.remove(); } };
}
