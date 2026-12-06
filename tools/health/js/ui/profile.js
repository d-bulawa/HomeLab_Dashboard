// Profile popover: dark mode and language (shared rows), then the backend connection (address and access
// token, stored only in this browser; the Garmin login itself lives in the backend).

import { h } from "./dom.js";
import { openPopover, closePopover } from "./popover.js";
import { profileRows } from "../../../shared/profile.js";
import * as S from "../settings.js";
import { t } from "../i18n.js";
import { VERSION } from "../version.js";

export function openProfile(app, anchor) {
  openPopover({
    id: "profile", anchor, label: t("Profile: Settings and Connection"), width: 360,
    content: () => h("div", { class: "hl-profile" },
      profileRows({ darkLabel: t("Dark Mode"), langLabel: t("Language"), onLang: () => { closePopover({ restoreFocus: false }); app.remount(); } }),
      h("div", { class: "m-sep" }),
      app.mock ? h("p", { class: "hl-pnote", text: t("Demo: all values are sample data.") }) : connectionForm(app),
      h("p", { class: "hl-version", text: `Mace Health ${VERSION}` })),
  });
}

function connectionForm(app) {
  const c = S.apiConfig(app.config);
  const inp = (value, attrs) => h("input", { class: "m-input", value: value || "", autocomplete: "off", spellcheck: "false", ...attrs });
  const url = inp(c.url, { type: "url", placeholder: "http://192.168.178.20:8790" });
  const key = inp(c.key, { type: "password", placeholder: t("Optional") });
  const form = h("form", { class: "hl-form" },
    h("div", { class: "m-pop-title", text: t("Health Backend") }),
    h("p", { class: "hl-pnote", text: t("The backend signs in to Garmin Connect and serves your data to this page. Enter its address, or a path such as /health-api behind a reverse proxy on this origin.") }),
    h("label", { class: "m-field hl-pfield" }, h("span", { class: "m-label", text: t("Address") }), url),
    h("label", { class: "m-field hl-pfield" }, h("span", { class: "m-label", text: t("Access Token") }), key),
    h("p", { class: "hl-pnote", text: t("Stored only in this browser. Your Garmin password is never entered here.") }),
    h("div", { class: "hl-endrow" }, h("button", { type: "submit", class: "m-btn", text: t("Save and Connect") })));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    S.set("api-url", url.value.trim().replace(/\/+$/, ""));
    S.set("api-key", key.value.trim());
    closePopover({ restoreFocus: false });
    app.refresh();
  });
  return form;
}
