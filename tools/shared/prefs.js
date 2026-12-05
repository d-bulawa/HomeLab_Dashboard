// Shared by the tools (family, music-player, meals): interface language and theme,
// stored under the dashboard's own localStorage keys (np-lang, theme-mode), so a tool
// opens in the language and theme the dashboard shows.

let lang = "en";

export function initLang() {
  try { lang = localStorage.getItem("np-lang") === "de" ? "de" : "en"; } catch { lang = "en"; }
  document.documentElement.lang = lang;
  return lang;
}
export function getLang() { return lang; }
export function setLang(l) {
  lang = l === "de" ? "de" : "en";
  try { localStorage.setItem("np-lang", lang); } catch { /* private mode */ }
  document.documentElement.lang = lang;
}

// Theme: Homepage stores "theme-mode" ("dark" | "light"); light is the default.
export function initTheme() {
  let mode = "light";
  try { mode = localStorage.getItem("theme-mode") === "dark" ? "dark" : "light"; } catch { /* ignore */ }
  applyTheme(mode);
  return mode;
}
export function applyTheme(mode) {
  document.documentElement.dataset.theme = mode;
  document.documentElement.classList.toggle("dark", mode === "dark");
}
export function setTheme(mode) {
  applyTheme(mode);
  try { localStorage.setItem("theme-mode", mode); } catch { /* ignore */ }
}
export const isDark = () => document.documentElement.dataset.theme === "dark";
