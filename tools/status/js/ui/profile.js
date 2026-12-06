// Profile popover: dark mode and language (shared rows), then the four sources (addresses and keys,
// stored only in this browser).

import { h } from "./dom.js";
import { openPopover, closePopover } from "./popover.js";
import { profileRows } from "../../../shared/profile.js";
import * as S from "../settings.js";
import { t } from "../i18n.js";
import { VERSION } from "../version.js";

export function openProfile(app, anchor) {
  openPopover({
    id: "profile", anchor, label: t("Profile: Settings and Connections"), width: 380,
    content: () => h("div", { class: "st-profile" },
      profileRows({ darkLabel: t("Dark Mode"), langLabel: t("Language"), onLang: () => { closePopover({ restoreFocus: false }); app.remount(); } }),
      h("div", { class: "m-sep" }),
      app.mock ? h("p", { class: "st-pnote", text: t("Demo: all values are sample data.") }) : sourcesForm(app),
      h("p", { class: "st-version", text: `Mace Status ${VERSION}` })),
  });
}

function sourcesForm(app) {
  const c = S.sourceConfig(app.config);
  const inp = (value, attrs) => h("input", { class: "m-input", value: value || "", autocomplete: "off", spellcheck: "false", ...attrs });
  const field = (label, input) => h("label", { class: "m-field st-pfield" }, h("span", { class: "m-label", text: label }), input);
  const f = {
    kumaUrl: inp(c.kuma.url, { type: "url", placeholder: "http://192.168.178.20:3001" }), kumaSlug: inp(c.kuma.slug, { type: "text", placeholder: "home" }),
    speedUrl: inp(c.speed.url, { type: "url", placeholder: "http://192.168.178.20:8765" }), speedKey: inp(c.speed.key, { type: "password", placeholder: t("API token") }),
    wudUrl: inp(c.wud.url, { type: "url", placeholder: "http://192.168.178.20:3004" }),
    dnsUrl: inp(c.dns.url, { type: "url", placeholder: "http://192.168.178.20:3080" }), dnsUser: inp(c.dns.user, { type: "text" }), dnsPass: inp(c.dns.pass, { type: "password" }),
  };
  const form = h("form", { class: "st-form" },
    h("div", { class: "m-pop-title", text: t("Sources") }),
    h("p", { class: "st-pnote", text: t("Each service must allow this page's origin ({origin}, CORS), or sit behind a reverse proxy on this origin: enter a path such as /status/kuma instead of an address.", { origin: location.origin }) }),
    h("div", { class: "m-section-title", text: "Uptime Kuma" }),
    field(t("Address"), f.kumaUrl), field(t("Status Page Slug"), f.kumaSlug),
    h("div", { class: "m-section-title", text: "Speedtest Tracker" }),
    field(t("Address"), f.speedUrl), field(t("API Token"), f.speedKey),
    h("div", { class: "m-section-title", text: "What's Up Docker" }),
    field(t("Address"), f.wudUrl),
    h("div", { class: "m-section-title", text: "AdGuard Home" }),
    field(t("Address"), f.dnsUrl), field(t("User"), f.dnsUser), field(t("Password"), f.dnsPass),
    h("p", { class: "st-pnote", text: t("Stored only in this browser. Use read-only accounts and tokens where the service offers them.") }),
    h("div", { class: "st-endrow" }, h("button", { type: "submit", class: "m-btn", text: t("Save and Connect") })));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const trim = (i) => i.value.trim().replace(/\/+$/, "");
    S.set("kuma-url", trim(f.kumaUrl)); S.set("kuma-slug", f.kumaSlug.value.trim());
    S.set("speed-url", trim(f.speedUrl)); S.set("speed-key", f.speedKey.value.trim());
    S.set("wud-url", trim(f.wudUrl));
    S.set("dns-url", trim(f.dnsUrl)); S.set("dns-user", f.dnsUser.value.trim()); S.set("dns-pass", f.dnsPass.value);
    closePopover({ restoreFocus: false });
    app.refresh();
  });
  return form;
}
