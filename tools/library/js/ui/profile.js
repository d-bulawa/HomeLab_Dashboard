// Profile popover: dark mode and language (shared rows), reader defaults, library → tab
// assignment, reading apps (Open In App on iPhone/iPad, OPDS address) and the Komga connection.

import { h, icon, seg } from "./dom.js";
import { openPopover, closePopover, toast } from "./popover.js";
import { profileRows } from "../../../shared/profile.js";
import * as S from "../settings.js";
import { opdsUrls } from "../logic/device.js";
import { t } from "../i18n.js";
import { VERSION } from "../version.js";

export function openProfile(app, anchor) {
  openPopover({
    id: "profile", anchor, label: t("Profile: Settings and Connection"), width: 360,
    content: (close) => h("div", { class: "lb-profile" },
      profileRows({ darkLabel: t("Dark Mode"), langLabel: t("Language"), onLang: () => { closePopover({ restoreFocus: false }); app.remount(); } }),
      h("div", { class: "m-sep" }),
      readerDefaults(),
      libraryTabs(app),
      h("div", { class: "m-sep" }),
      h("div", { class: "m-pop-title", text: t("Reading Apps") }),
      app.ios ? h("button", { type: "button", class: "lb-menuitem m-row", onclick: () => openInApp(app) }, h("span", {}, icon("phone"), t("Open In App")), icon("external")) : null,
      h("button", { type: "button", class: "lb-menuitem m-row", onclick: () => { close(); openOpdsHelp(app, anchor); } }, h("span", {}, icon("info"), t("OPDS Address for Apps")), icon("chevronRight")),
      app.mock ? null : h("div", { class: "m-sep" }),
      app.mock ? null : connectionForm(app),
      h("p", { class: "lb-version", text: `Mace Library ${VERSION}` })),
  });
}

function readerDefaults() {
  const p = S.readerPrefs(), tp = S.textPrefs();
  const save = (patch) => S.setJson("reader", { ...S.readerPrefs(), ...patch });
  const row = (label, control) => h("div", { class: "m-row lb-prow" }, h("span", { text: label }), control);
  const sw = h("button", { type: "button", class: "m-switch", role: "switch", "aria-checked": String(p.autoHide), "aria-label": t("Hide Controls While Reading"),
    onclick: () => { const on = sw.getAttribute("aria-checked") !== "true"; sw.setAttribute("aria-checked", String(on)); save({ autoHide: on }); } });
  return h("div", {},
    h("div", { class: "m-pop-title", text: t("Reader Defaults") }),
    row(t("Fit"), seg([["screen", t("Screen")], ["width", t("Width")], ["height", t("Height")]], p.fit, (v) => save({ fit: v }), t("Fit"))),
    row(t("Pages"), seg([["auto", t("Auto")], ["single", t("Single")], ["double", t("Double")]], p.layout, (v) => save({ layout: v }), t("Pages"))),
    row(t("Direction"), seg([["ltr", t("L to R")], ["rtl", t("R to L")]], p.dir, (v) => save({ dir: v }), t("Direction"))),
    row(t("Text Paper"), seg([["auto", t("Auto")], ["light", t("Light")], ["dark", t("Dark")], ["sepia", t("Sepia")]], tp.paper, (v) => S.setJson("text", { ...S.textPrefs(), paper: v }), t("Text Paper"))),
    row(t("Hide Controls While Reading"), sw));
}

function libraryTabs(app) {
  const libs = app.store.get().libraries;
  if (!libs.length) return null;
  const tabs = app.libraryTabs();
  return h("div", {},
    h("div", { class: "m-sep" }),
    h("div", { class: "m-pop-title", text: t("Library Tabs") }),
    h("p", { class: "lb-note", text: t("Auto puts series with EPUB or PDF books under Ebooks and the rest under Comics.") }),
    libs.map((l) => h("div", { class: "m-row lb-prow" }, h("span", { class: "lb-ellipsis", text: l.name }),
      seg([["auto", t("Auto")], ["comics", t("Comics")], ["ebooks", t("Ebooks")]], tabs[l.id] || "auto", (v) => app.setLibraryTab(l.id, v), l.name))));
}

function connectionForm(app) {
  const c = app.conn;
  const field = (label, input) => h("label", { class: "m-field lb-pfield" }, h("span", { class: "m-label", text: label }), input);
  const inp = (value, attrs) => h("input", { class: "m-input", value: value || "", autocomplete: "off", spellcheck: "false", ...attrs });
  const url = inp(c.url, { type: "url", placeholder: "http://192.168.178.100:25600", "aria-describedby": "lb-urlhint" });
  const key = inp(c.key, { type: "password", placeholder: t("API key from Komga › Account") });
  const user = inp(c.user, { type: "text", placeholder: "reader@example.org" });
  const pass = inp(c.pass, { type: "password" });
  let auth = c.auth === "password" ? "password" : "key";
  const keyBox = h("div", { class: "lb-pfields" }, field(t("API Key"), key));
  const pwBox = h("div", { class: "lb-pfields" }, field(t("User (Email)"), user), field(t("Password"), pass));
  const sync = () => { keyBox.hidden = auth !== "key"; pwBox.hidden = auth !== "password"; };
  const status = app.store.get().conn.status;
  const form = h("form", { class: "lb-connform" },
    h("div", { class: "m-pop-title", text: t("Connection") }),
    status === "online" ? h("p", { class: "lb-note", text: t("Connected as {name}.", { name: app.store.get().user?.name || "–" }) }) : null,
    field(t("Komga Address"), url),
    h("p", { class: "lb-note", id: "lb-urlhint", text: t("Komga must allow this page's origin: KOMGA_CORS_ALLOWED_ORIGINS={origin}", { origin: location.origin }) }),
    h("div", { class: "m-row lb-prow" }, h("span", { text: t("Sign In With") }),
      seg([["key", t("API Key")], ["password", t("Password")]], auth, (v) => { auth = v; sync(); }, t("Sign In With"))),
    keyBox, pwBox,
    h("p", { class: "lb-note", text: t("Stored only in this browser. Best use a separate Komga user that sees only the libraries you read here.") }),
    h("div", { class: "lb-endrow" }, h("button", { type: "submit", class: "m-btn", text: t("Save and Connect") })));
  sync();
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    closePopover({ restoreFocus: false });
    app.saveConnection({ url: url.value.trim().replace(/\/+$/, ""), auth, key: key.value.trim(), user: user.value.trim(), pass: pass.value });
  });
  return form;
}

/** iPhone/iPad: open the reading app named in config.json (iosAppUrl, a URL scheme only). */
function openInApp(app) {
  const scheme = String(app.config.iosAppUrl || "").trim();
  if (!scheme) { toast(t("No app is set up. Enter its URL scheme as iosAppUrl in config.json.")); return; }
  location.href = scheme;
}

function copyField(value, label) {
  const input = h("input", { class: "m-input lb-copyinput", value, readonly: true, "aria-label": label, onfocus: (e) => e.target.select() });
  const btn = h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: async () => {
    let ok = false;
    try { await navigator.clipboard.writeText(value); ok = true; }
    catch { input.focus(); input.select(); try { ok = document.execCommand("copy"); } catch { ok = false; } }
    toast(ok ? t("Copied.") : t("Select the address and copy it."));
  } }, icon("copy"), t("Copy"));
  return h("div", { class: "lb-copyrow" }, input, btn);
}

export function openOpdsHelp(app, anchor) {
  const base = app.mock ? "http://192.168.178.100:25600" : app.conn.url;
  const urls = opdsUrls(base);
  openPopover({
    id: "opds", anchor, label: t("OPDS Address for Apps"), width: 380,
    content: () => h("div", { class: "lb-help" },
      h("div", { class: "m-pop-title", text: t("OPDS Address for Apps") }),
      h("p", { class: "lb-note", text: t("Reading apps such as Panels, Chunky or KOReader can browse Komga directly. Add an OPDS catalog in the app with this address and your Komga user.") }),
      urls ? [h("span", { class: "m-label lb-copylabel", text: "OPDS 1.2" }), copyField(urls.v1, "OPDS 1.2"), h("span", { class: "m-label lb-copylabel", text: "OPDS 2.0" }), copyField(urls.v2, "OPDS 2.0")]
        : h("p", { class: "m-notice", "data-level": "warn", text: t("Set up the connection first.") }),
      app.mock ? h("p", { class: "lb-note", text: t("Demo: the address is an example.") }) : null,
      h("p", { class: "lb-note", text: t("Apps that write their progress back to Komga share it with this reader.") })),
  });
}
