// Page header: brand (logo, "Mace Music", subtitle), link back to the dashboard and
// the avatar with the profile popover (dark mode, EN/DE, Music Assistant connection).

import { h, icon, clear } from "./dom.js";
import { openPopover, closePopover } from "./popover.js";
import { t, tn, getLang, setLang, setTheme } from "../i18n.js";

const initials = (name) => (name || "").trim().split(/\s+/).slice(0, 2).map((w) => (w[0] || "").toUpperCase()).join("");

export function mountHeader(app, root) {
  const { store } = app;
  const subtitle = h("div", { class: "m-subtitle mp-subtitle" });
  const logo = h("img", { src: "/images/logo.png", alt: "" });
  logo.addEventListener("error", () => logo.replaceWith(h("span", { class: "mp-logofallback m-grad", "aria-hidden": "true" })));
  const avatar = h("button", {
    type: "button", class: "m-avatar", "aria-label": t("Profile: dark mode and language"), "aria-haspopup": "dialog", "aria-expanded": "false",
    onclick: (e) => openProfile(e.currentTarget),
  });
  // Avatar: picture of the Home Assistant person, else initials, else a person icon.
  function renderAvatar() {
    const u = store.get().user;
    const ini = initials(u?.name);
    const fallback = () => clear(avatar, ini || icon("user", { cls: "" }));
    if (u?.picture) {
      const img = h("img", { src: u.picture, alt: "", referrerpolicy: "no-referrer" });
      img.addEventListener("error", fallback);
      clear(avatar, img);
    } else fallback();
    avatar.setAttribute("aria-label", u?.name ? `${t("Profile: dark mode and language")} (${u.name})` : t("Profile: dark mode and language"));
  }
  clear(root,
    h("div", { class: "m-brand" },
      h("div", { class: "m-logo" }, logo),
      h("div", { class: "mp-brandtext" }, h("h1", { class: "m-title" }, h("b", { text: "Mace" }), ` ${t("Music")}`), subtitle)),
    h("div", { class: "m-center" }),
    h("div", { class: "m-actions" },
      h("a", { class: "m-circle", href: app.config.dashboardUrl || "/", "aria-label": t("Back to dashboard"), title: t("Back to dashboard") }, icon("home", { cls: "" })),
      avatar));

  function renderSubtitle() {
    const s = store.get();
    const st = s.conn.status;
    let text;
    if (app.mock) text = t("Sample library (mock)");
    else if (st === "online") text = s.trackCount != null ? t("Music Assistant · {n} tracks", { n: s.trackCount.toLocaleString(getLang() === "de" ? "de-DE" : "en-US") }) : "Music Assistant";
    else if (st === "insecure") text = t("Connection blocked");
    else if (st === "connecting") text = t("Connecting to Music Assistant…");
    else if (st === "offline") text = t("Offline · last update {time}", { time: s.lastOnline ? new Date(s.lastOnline).toLocaleTimeString(getLang() === "de" ? "de-DE" : "en-US", { hour: "2-digit", minute: "2-digit" }) : "–" });
    else text = t("Music Assistant is not set up");
    if (app.mock && s.trackCount != null) text = `${text} · ${tn(s.trackCount, "{n} track", "{n} tracks")}`;
    subtitle.textContent = text;
  }

  function openProfile(anchor) {
    openPopover({
      id: "profile", anchor, label: t("Profile: dark mode and language"), width: 320,
      content: () => {
        const dark = document.documentElement.dataset.theme === "dark";
        const sw = h("button", { type: "button", class: "m-switch", role: "switch", "aria-checked": String(dark), "aria-label": t("Dark mode"),
          onclick: () => { const on = sw.getAttribute("aria-checked") !== "true"; sw.setAttribute("aria-checked", String(on)); setTheme(on ? "dark" : "light"); } });
        const seg = h("div", { class: "m-seg", role: "group", "aria-label": t("Language") },
          ["en", "de"].map((l) => h("button", { type: "button", "aria-pressed": String(getLang() === l), text: l.toUpperCase(), lang: l,
            onclick: () => { if (getLang() === l) return; setLang(l); closePopover({ restoreFocus: false }); app.remount(); } })));
        const field = (value, placeholder, type = "url") => h("input", { type, value: value || "", placeholder, autocomplete: "off", spellcheck: "false" });
        const url = field(app.conn.url, "http://192.168.178.100:8095");
        const token = field(app.conn.token, "", "password");
        const haUrl = field(app.conn.haUrl, "http://192.168.178.100:8123");
        const haToken = field(app.conn.haToken, "", "password");
        const s = store.get();
        const haState = s.haStatus === "online" ? t("Signed in as {name}", { name: s.user?.name || "–" })
          : s.haStatus === "error" ? t("Not connected: {msg}", { msg: s.haError || "" })
          : s.haStatus === "connecting" ? t("Connecting…") : t("Optional: avatar and ratings on all your devices.");
        const lbl = (text, input) => h("label", { class: "mp-lbl" }, h("span", { text }), h("span", { class: "mp-field" }, input));
        const form = h("form", { class: "mp-connform" },
          h("b", { class: "mp-formhead", text: "Music Assistant" }),
          lbl(t("Server URL"), url),
          lbl(t("Access token"), token),
          h("b", { class: "mp-formhead", text: "Home Assistant" }),
          h("p", { class: "mp-note", text: haState }),
          lbl(t("Server URL"), haUrl),
          lbl(t("Your access token"), haToken),
          h("p", { class: "mp-note", text: t("Stored only in this browser.") }),
          h("div", { class: "m-row mp-endrow" }, h("button", { type: "submit", class: "m-pill", "data-active": true, text: t("Save and connect") })));
        form.addEventListener("submit", (e) => {
          e.preventDefault();
          closePopover({ restoreFocus: false });
          const clean = (v) => v.value.trim().replace(/\/+$/, "");
          app.saveConnection({ url: clean(url), token: token.value.trim(), haUrl: clean(haUrl), haToken: haToken.value.trim() });
        });
        return h("div", {},
          h("div", { class: "m-row" }, h("span", { text: t("Dark mode") }), sw),
          h("div", { class: "m-row" }, h("span", { text: t("Language") }), seg),
          app.mock ? null : h("div", { class: "m-sep" }),
          app.mock ? null : h("div", { class: "m-pop-title", text: t("Connection") }),
          app.mock ? null : form);
      },
    });
  }

  const unsub = store.subscribe((changed) => {
    if (changed.has("conn") || changed.has("trackCount")) renderSubtitle();
    if (changed.has("user")) renderAvatar();
  });
  renderSubtitle();
  renderAvatar();
  return { destroy: unsub, openProfile: () => openProfile(avatar) };
}
