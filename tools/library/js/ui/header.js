// Page header: brand (logo, "Mace Library", subtitle), the Comics/Ebooks tabs in the center,
// the link back to the dashboard and the avatar with the profile popover.

import { h, icon, clear } from "./dom.js";
import { openProfile } from "./profile.js";
import { t, tn, num } from "../i18n.js";

const initials = (name) => (name || "").replace(/@.*/, "").split(/[\s._-]+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("");

export function mountHeader(app, root) {
  const { store } = app;
  const subtitle = h("div", { class: "m-subtitle lb-subtitle" });
  const logo = h("img", { src: "/images/logo.png", alt: "" });
  logo.addEventListener("error", () => logo.replaceWith(h("span", { class: "lb-logofallback m-grad", "aria-hidden": "true" })));
  const avatar = h("button", { type: "button", class: "m-avatar", "aria-haspopup": "dialog", "aria-expanded": "false", onclick: () => openProfile(app, avatar) });
  const tabs = h("nav", { class: "m-tabs lb-tabs", "aria-label": t("Sections") });

  clear(root,
    h("div", { class: "m-brand lb-brand" },
      h("div", { class: "m-logo" }, logo),
      h("div", { class: "lb-brandtext" }, h("h1", { class: "m-title" }, h("b", { text: "Mace" }), ` ${t("Library")}`), subtitle)),
    h("div", { class: "m-center lb-center" }, tabs),
    h("div", { class: "m-actions" },
      h("a", { class: "m-circle", href: app.config.dashboardUrl || "/", "aria-label": t("Back to Dashboard"), title: t("Back to Dashboard") }, icon("home", { cls: "" })),
      avatar));

  function renderTabs() {
    const s = store.get();
    const count = (tab) => s.series.filter((x) => x.tab === tab).length;
    clear(tabs, [["comics", "Comics"], ["ebooks", "Ebooks"]].map(([id, label]) => h("button", {
      type: "button", class: "m-tab", "aria-current": String(s.tab === id && s.route.name !== "read"),
      onclick: () => app.setTab(id),
    }, t(label), s.series.length ? h("span", { class: "lb-tabcount", text: num(count(id)) }) : null)));
  }
  function renderSubtitle() {
    const s = store.get();
    const st = s.conn.status;
    let text;
    if (s.loading) text = s.loading.total ? t("Loading {done} of {total} series…", { done: num(s.loading.done), total: num(s.loading.total) }) : t("Loading Library…");
    else if (app.mock && st === "online") text = `${t("Sample library (demo)")} · ${tn(s.series.length, "{n} series", "{n} series")}`;
    else if (st === "online") text = `Komga · ${tn(s.series.length, "{n} series", "{n} series")}`;
    else if (st === "connecting") text = t("Connecting to Komga…");
    else if (st === "unconfigured") text = t("Komga Is Not Set Up");
    else if (st === "offline") text = t("Offline");
    else text = t("Not Connected");
    subtitle.textContent = text;
  }
  function renderAvatar() {
    const u = store.get().user;
    const ini = app.mock ? "" : initials(u?.name);
    clear(avatar, ini || icon("user", { cls: "" }));
    const label = t("Profile: Settings and Connection");
    avatar.setAttribute("aria-label", u?.name && !app.mock ? `${label} (${u.name})` : label);
  }

  const unsub = store.subscribe((changed) => {
    if (changed.has("series") || changed.has("tab") || changed.has("route")) renderTabs();
    if (changed.has("conn") || changed.has("loading") || changed.has("series")) renderSubtitle();
    if (changed.has("user")) renderAvatar();
  });
  renderTabs(); renderSubtitle(); renderAvatar();
  return { destroy: unsub, openProfile: () => openProfile(app, avatar) };
}
