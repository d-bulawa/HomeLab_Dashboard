// Shared by the tools (family, music-player, meals): the two rows every profile popover
// starts with, dark mode (m-switch) and EN/DE (m-seg). Labels come from the tool, so
// each keeps its own wording and dictionary.

import { h } from "./dom.js";
import { getLang, setLang, setTheme, isDark } from "./prefs.js";

/**
 * profileRows({ darkLabel, langLabel, onTheme(mode), onLang(lang) }) → [darkRow, langRow]
 * onLang runs after the language is stored (tools close the popover and re-render there).
 */
export function profileRows({ darkLabel, langLabel, onTheme, onLang }) {
  const sw = h("button", { type: "button", class: "m-switch", role: "switch", "aria-checked": String(isDark()), "aria-label": darkLabel,
    onclick: () => { const on = sw.getAttribute("aria-checked") !== "true"; sw.setAttribute("aria-checked", String(on)); setTheme(on ? "dark" : "light"); onTheme?.(on ? "dark" : "light"); } });
  const seg = h("div", { class: "m-seg", role: "group", "aria-label": langLabel },
    ["en", "de"].map((l) => h("button", { type: "button", "aria-pressed": String(getLang() === l), lang: l, text: l.toUpperCase(),
      onclick: () => { if (getLang() === l) return; setLang(l); onLang?.(l); } })));
  return [
    h("div", { class: "m-row" }, h("span", {}, darkLabel), sw),
    h("div", { class: "m-row" }, h("span", {}, langLabel), seg),
  ];
}
