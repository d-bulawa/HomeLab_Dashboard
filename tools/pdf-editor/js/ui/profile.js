// Profile popover: dark mode and language (shared rows), then the PDF backend (address and API
// key, stored only in this browser; never in config.json).

import { h } from "./dom.js";
import { openPopover, closePopover } from "./popover.js";
import { profileRows } from "../../../shared/profile.js";
import * as S from "../settings.js";
import { t } from "../i18n.js";
import { VERSION } from "../version.js";

export function openProfile(app, anchor) {
  openPopover({
    id: "profile", anchor, label: t("Profile: Settings and Backend"), width: 380,
    content: () => h("div", { class: "pe-profile" },
      profileRows({ darkLabel: t("Dark Mode"), langLabel: t("Language"), onLang: () => { closePopover({ restoreFocus: false }); app.remount(); } }),
      h("div", { class: "m-sep" }),
      app.mock ? h("p", { class: "pe-pnote", text: t("Sample mode: the backend is simulated.") })
        : app.demo ? h("p", { class: "pe-pnote", text: t("Online demo: Office to PDF and certificate signatures need the backend in the home network and are off here.") })
        : backendForm(app),
      h("p", { class: "pe-version", text: `Mace PDF Editor ${VERSION}` })),
  });
}

function backendForm(app) {
  const url = h("input", { class: "m-input", type: "text", value: S.get("backend-url", ""), placeholder: "/pdf", autocomplete: "off", spellcheck: "false" });
  const key = h("input", { class: "m-input", type: "password", value: S.get("backend-key", ""), placeholder: t("Only if login is on"), autocomplete: "off" });
  const field = (label, input) => h("label", { class: "m-field pe-pfield" }, h("span", { class: "m-label", text: label }), input);
  const form = h("form", { class: "pe-form" },
    h("div", { class: "m-pop-title", text: t("PDF Backend (Stirling-PDF)") }),
    h("p", { class: "pe-pnote", text: t("Only for Office to PDF and certificate signatures. Everything else runs in this browser.") }),
    field(t("Address"), url), field(t("API Key"), key),
    h("p", { class: "pe-pnote", text: t("Use /pdf when the dashboard is opened through the gateway; a full address needs CORS on the backend. Stored only in this browser.") }),
    h("div", { class: "pe-endrow" }, h("button", { type: "submit", class: "m-btn", text: t("Save and Check") })));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    S.set("backend-url", url.value.trim().replace(/\/+$/, ""));
    S.set("backend-key", key.value.trim());
    closePopover({ restoreFocus: false });
    app.connectBackend();
  });
  return form;
}
