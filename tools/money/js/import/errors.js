// Import errors carry a code (for the dictionary / tests) and an English message (translated in the UI).
export class ImportError extends Error {
  constructor(code, message, extra = {}) { super(message); this.name = "ImportError"; this.code = code; this.extra = extra; }
}

/** Common statement shape returned by every parser:
 *  { format, label, bank, iban, currency, from, to, opening, closing, rows: [{ date, valuta, amount, payee, purpose, type, iban, ref }], warnings: [{ code, text }] } */
export function statement(o) {
  const rows = o.rows || [];
  const dates = rows.map((r) => r.date).sort();
  return {
    format: o.format, label: o.label, bank: o.bank || "", iban: (o.iban || "").replace(/\s+/g, "").toUpperCase(), currency: o.currency || "EUR",
    from: o.from || dates[0] || null, to: o.to || dates[dates.length - 1] || null,
    opening: o.opening ?? null, closing: o.closing ?? null, rows, warnings: o.warnings || [],
  };
}
