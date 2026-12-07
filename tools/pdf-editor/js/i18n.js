// UI text is English (Title Case for labels); German comes from i18n-de.js (exact English → German).
// Language and theme are shared with the dashboard through np-lang and theme-mode.

import { initLang, getLang, setLang, initTheme, applyTheme, setTheme } from "../../shared/prefs.js";
import { DE } from "./i18n-de.js";

export { initLang, getLang, setLang, initTheme, applyTheme, setTheme };

/** Translate an exact English string and fill {placeholders}. */
export function t(en, vars) {
  let s = (getLang() === "de" && DE[en]) || en;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

export const locale = () => (getLang() === "de" ? "de-DE" : "en-US");
export const num = (n, digits = 0) => Number(n || 0).toLocaleString(locale(), { maximumFractionDigits: digits, minimumFractionDigits: digits });

/** Plural helper: tn(count, singular, plural), both with {n}. */
export function tn(n, one, many) { return t(n === 1 ? one : many, { n: num(n) }); }

/** 1.4 MB / 820 KB in the interface locale. */
export function fmtSize(bytes) {
  if (bytes >= 1024 * 1024) return `${num(bytes / 1024 / 1024, 1)} MB`;
  return `${num(Math.max(1, bytes / 1024))} KB`;
}
