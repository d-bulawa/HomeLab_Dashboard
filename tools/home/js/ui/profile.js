// Profile popover: dark mode and language (shared rows); the connection settings follow in stage 3.

import { h } from "./dom.js";
import { openPopover, closePopover } from "./popover.js";
import { profileRows } from "../../../shared/profile.js";
import { t } from "../i18n.js";
import { VERSION } from "../version.js";

export function openProfile(app, anchor) {
  openPopover({
    id: "profile", anchor, label: t("Profile and Settings"), width: 340,
    content: () => h("div", { class: "hm-profile" },
      profileRows({ darkLabel: t("Dark Mode"), langLabel: t("Language"),
        onTheme: () => app.recolor(),
        onLang: () => { closePopover({ restoreFocus: false }); app.remount(); } }),
      h("div", { class: "m-sep" }),
      app.mock ? h("p", { class: "hm-pnote", text: t("Demo: a sample house with sample devices.") }) : null,
      h("p", { class: "hm-version", text: `Mace Home ${VERSION}` })),
  });
}
