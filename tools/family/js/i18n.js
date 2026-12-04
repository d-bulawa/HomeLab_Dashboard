// UI text is English; German comes from the dictionary in i18n-de.js (exact English →
// German), the same approach as I18N.de in config/custom.js. Language and theme are
// shared with the dashboard through its localStorage keys (np-lang, theme-mode).

import { DE } from "./i18n-de.js";

const DICTS = { de: DE };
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
export const locale = () => (lang === "de" ? "de-DE" : "en-GB");

/** Translate an exact English string and fill {placeholders}. */
export function t(en, vars) {
  let s = (DICTS[lang] && DICTS[lang][en]) || en;
  if (s.includes("|")) s = s.replace(/\|[a-z]+$/, ""); // "Partner|f": context for German only
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

/** Plural helper: tn(3, "{n} person", "{n} people"). */
export function tn(n, one, many) { return t(n === 1 ? one : many, { n: n.toLocaleString(locale()) }); }

/** Date and time of a log entry. */
export function formatStamp(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return "";
  return new Intl.DateTimeFormat(locale(), { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(d);
}

export function formatBytes(n) {
  if (n == null) return "";
  const f = (x, d) => x.toLocaleString(locale(), { maximumFractionDigits: d });
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${f(Math.round(n / 1024), 0)} KB`;
  return `${f(n / 1024 / 1024, 1)} MB`;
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
