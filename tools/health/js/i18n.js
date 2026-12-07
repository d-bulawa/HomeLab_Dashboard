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

/** Translate a stored text L(text, vars) from coach/plan.js; vars may be L texts themselves. */
export function tx(x) {
  if (x == null) return "";
  if (typeof x === "string") return t(x);
  const vars = x.vars ? Object.fromEntries(Object.entries(x.vars).map(([k, v]) => [k, v && typeof v === "object" ? tx(v) : typeof v === "number" ? num(v, v % 1 ? 1 : 0) : v])) : undefined;
  return t(x.s, vars);
}

export const locale = () => (getLang() === "de" ? "de-DE" : "en-US");
export const num = (n, digits = 0) => Number(n || 0).toLocaleString(locale(), { maximumFractionDigits: digits, minimumFractionDigits: digits });

/** Plural helper: tn(count, singular, plural, vars?), both with {n}. */
export function tn(n, one, many, vars = {}) { return t(n === 1 ? one : many, { ...vars, n: num(n) }); }

export function fmtTime(d) {
  return d ? new Date(d).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" }) : "";
}
/** "Sat, 5 Dec" / "Sa., 5. Dez." */
export function fmtDay(d, { year = false } = {}) {
  return new Date(d).toLocaleDateString(locale(), { weekday: "short", day: "numeric", month: "short", ...(year ? { year: "numeric" } : {}) });
}
export function fmtDate(d) {
  return new Date(d).toLocaleDateString(locale(), { day: "numeric", month: "short", year: "numeric" });
}
/** 45 → "45 min", 78 → "1:18 h" (same in both languages). */
export function fmtMinutes(min) {
  const m = Math.round(min || 0);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")} h`;
}
/** Seconds → "4:22" or "1:02:10". */
export function fmtClock(sec) {
  const s = Math.round(sec || 0), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
}
/** "5 minutes ago" / "vor 5 Minuten" (Intl, so no dictionary entries needed). */
export function ago(d, now = Date.now()) {
  const sec = Math.round((new Date(d).getTime() - now) / 1000);
  const rtf = new Intl.RelativeTimeFormat(locale(), { numeric: "auto" });
  const abs = Math.abs(sec);
  if (abs < 3600) return rtf.format(Math.round(sec / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(sec / 3600), "hour");
  return rtf.format(Math.round(sec / 86400), "day");
}
