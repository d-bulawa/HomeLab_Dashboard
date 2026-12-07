// Display formatting in the interface language: amounts (integer cents), dates, masked IBANs.
import { getLang } from "../i18n.js";
import { formatCents } from "../model/money.js";
import { fmtDate, monthLabel } from "../model/dates.js";

export const money = (cents, currency = "EUR", opts = {}) => formatCents(cents, { lang: getLang(), currency, ...opts });
export const date = (iso) => fmtDate(iso, getLang());
export const month = (ym, style) => monthLabel(ym, getLang(), style);
/** "DE89 3704 … 3000": the account is recognisable, the number not readable at a glance. */
export function maskIban(iban) {
  const s = String(iban || "").replace(/\s+/g, "");
  return s.length > 8 ? `${s.slice(0, 4)} … ${s.slice(-4)}` : s;
}
/** "+30 %" / "−12 %" for a ratio (0.3 = +30 %), no decimals. */
export const pctText = (p) => `${p > 0 ? "+" : "−"}${Math.round(Math.abs(p) * 100)} %`;
