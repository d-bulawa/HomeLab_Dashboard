// Money is always whole cents (integers), never floats. Parsing and formatting work on strings.
// One account has one currency; amounts of different currencies are never added up.

/**
 * Text → cents (integer) or null. Understands "1.234,56", "-12,34", "12,34-", "12,34 S" (Soll),
 * "12,34 H" (Haben), "+5,00", "EUR 5,00", "1,234.56" with decimal ".", and plain integers ("12").
 * More than two decimals is not an amount (null), so "1,234" with decimal "," is rejected.
 */
export function parseAmount(input, { decimal = "," } = {}) {
  if (input == null) return null;
  let s = String(input).replace(/[  \s]+/g, " ").trim();
  if (!s) return null;
  let sign = 1;
  const trail = /\s*([+-]|S|H)$/i.exec(s);
  if (trail) {
    const c = trail[1].toUpperCase();
    sign = c === "-" || c === "S" ? -1 : 1;
    s = s.slice(0, trail.index).trim();
  }
  const lead = /^([+-])\s*/.exec(s);
  if (lead) { if (trail && lead[1] === "-") return null; if (lead[1] === "-") sign = -1; s = s.slice(lead[0].length); }
  s = s.replace(/^(?:EUR|USD|CHF|GBP|€|\$|£)\s*/i, "").replace(/\s*(?:EUR|USD|CHF|GBP|€|\$|£)$/i, "");
  const group = decimal === "," ? "." : ",";
  const re = decimal === "," ? /^(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/ : /^(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/;
  const m = re.exec(s);
  if (!m) return null;
  const whole = m[1].split(group).join("");
  const frac = (m[2] || "").padEnd(2, "0");
  const cents = Number(whole) * 100 + Number(frac);
  if (!Number.isSafeInteger(cents)) return null;
  return sign * cents || 0;
}

const SYMBOL = { EUR: "€", USD: "$", GBP: "£", CHF: "CHF" };

/** Cents → "1.234,56 €" (de) or "€1,234.56" (en). Integer arithmetic only. */
export function formatCents(cents, { lang = "en", currency = "EUR", sign = false, symbol = true } = {}) {
  const n = Math.round(Number(cents) || 0);
  const abs = Math.abs(n);
  const de = lang === "de";
  const whole = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, de ? "." : ",");
  const body = `${whole}${de ? "," : "."}${String(abs % 100).padStart(2, "0")}`;
  const sym = SYMBOL[currency] || currency;
  const sgn = n < 0 ? "−" : sign && n > 0 ? "+" : "";
  if (!symbol) return sgn + body;
  return de ? `${sgn}${body} ${sym}` : `${sgn}${sym === "CHF" ? "CHF " : sym}${body}`;
}

/** Sum of integer cents. */
export const sumCents = (list) => list.reduce((a, b) => a + b, 0);

/** Text for an amount field while editing: "-12,34" (de) / "-12.34" (en), no grouping. */
export function amountToInput(cents, lang = "en") {
  const abs = Math.abs(cents);
  return `${cents < 0 ? "-" : ""}${Math.floor(abs / 100)}${lang === "de" ? "," : "."}${String(abs % 100).padStart(2, "0")}`;
}
