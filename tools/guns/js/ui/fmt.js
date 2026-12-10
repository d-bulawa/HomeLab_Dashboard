// Display formatting in the interface language: money (integer cents), numbers, dates.
import { getLang, locale } from "../i18n.js";
import { fmtDate, monthLabel } from "../model/dates.js";

export const money = (cents, { digits = 2 } = {}) => cents == null ? "–" : new Intl.NumberFormat(locale(), { style: "currency", currency: "EUR", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(cents / 100);
export const int = (n) => Number(n || 0).toLocaleString(locale(), { maximumFractionDigits: 0 });
export const dec = (n, digits = 1) => n == null || !Number.isFinite(n) ? "–" : Number(n).toLocaleString(locale(), { minimumFractionDigits: digits, maximumFractionDigits: digits });
export const date = (iso) => fmtDate(iso, getLang());
export const shortDate = (iso) => fmtDate(iso, getLang(), { day: "numeric", month: "short" });
export const monthShort = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString(locale(), { month: "short" });
export const month = (ym, style) => monthLabel(ym, getLang(), style);
/** Parses "12,50" or "12.50" (euros) into cents; null when empty or not a number. */
export function parseMoney(s) {
  const t = String(s ?? "").trim().replace(/\s|€/g, "");
  if (!t) return null;
  const norm = t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t;
  const n = Number(norm);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
}
/** Parses a decimal typed with "," or "." (e.g. a series result "96,4"). */
export function parseNum(s) {
  const t = String(s ?? "").trim().replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}
