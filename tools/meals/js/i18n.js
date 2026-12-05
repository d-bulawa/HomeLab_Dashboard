// UI text is English (the dictionary key, Title Case for labels, sentence case for hints);
// German comes from i18n-de.js (exact English → German). Language and theme are shared with
// the dashboard (np-lang, theme-mode). The recipe's own language is separate: recipe text is
// shown as written; only units, numbers and the interface follow the UI language.

import { initLang, getLang, setLang, initTheme, applyTheme, setTheme } from "../../shared/prefs.js";
import { DE } from "./i18n-de.js";

export { initLang, getLang, setLang, initTheme, applyTheme, setTheme };
export const locale = () => (getLang() === "de" ? "de-DE" : "en-GB");

let lowerKeys = null;
const canonical = (en) => {
  lowerKeys ||= new Map(Object.keys(DE).map((k) => [k.toLowerCase(), k]));
  return lowerKeys.get(en.toLowerCase()) || en;
};

export function t(en, vars) {
  if (typeof en !== "string") return en;
  if (DE[en] === undefined) en = canonical(en);
  let s = (getLang() === "de" && DE[en]) || en;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

/** Plural helper: tn(3, "{n} Recipe", "{n} Recipes"). */
export function tn(n, one, many) { return t(n === 1 ? one : many, { n: n.toLocaleString(locale()) }); }

export const num = (n, digits = 1) => Number(n).toLocaleString(locale(), { maximumFractionDigits: digits });

export function formatStamp(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return "";
  return new Intl.DateTimeFormat(locale(), { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(d);
}

export function formatBytes(n) {
  if (n == null) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${num(Math.round(n / 1024), 0)} KB`;
  return `${num(n / 1024 / 1024, 1)} MB`;
}
