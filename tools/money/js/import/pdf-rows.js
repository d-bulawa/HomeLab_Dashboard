// Text items with positions → table rows. Items on one line (same y within a tolerance) form a row;
// neighbours closer than GAP points are one cell (a phrase), wider gaps start a new cell (a column).
// Pure functions, tested with item lists made by tests/synth.mjs.

const Y_TOL = 2.5, GAP = 9;

/** pages: [{ width, height, items: [{ str, x, y, w }] }] → rows in reading order across pages. */
export function buildRows(pages) {
  const rows = [];
  pages.forEach((pg, pageIndex) => {
    const items = [...pg.items].sort((a, b) => b.y - a.y || a.x - b.x);
    const lines = [];
    for (const it of items) {
      const line = lines.find((l) => Math.abs(l.y - it.y) <= Y_TOL);
      if (line) line.items.push(it); else lines.push({ y: it.y, items: [it] });
    }
    lines.sort((a, b) => b.y - a.y);
    for (const l of lines) {
      l.items.sort((a, b) => a.x - b.x);
      const cells = [];
      for (const it of l.items) {
        const last = cells[cells.length - 1];
        const x2 = it.x + (it.w || it.str.length * 4.5);
        if (last && it.x - last.x2 < GAP) {
          last.text += (it.x - last.x2 > 0.8 || /\s$/.test(last.text) ? " " : "") + it.str.trim();
          last.x2 = Math.max(last.x2, x2);
        } else cells.push({ text: it.str.trim(), x: it.x, x2 });
      }
      rows.push({ page: pageIndex, width: pg.width, cells, text: cells.map((c) => c.text).join(" ") });
    }
  });
  return rows;
}

export const AMOUNT_CELL = /^(?:[+-]\s*)?\d{1,3}(?:\.\d{3})*,\d{2}(?:\s*(?:[+-]|[SH]))?(?:\s*EUR)?$/;
export const DATE_CELL = /^\d{2}\.\d{2}\.(?:\d{2}|\d{4})?$/;

/** Anonymised structure of a PDF for diagnosing an unknown layout: digits → 9, words keep only
 *  known statement keywords, the rest becomes x/X. Shows columns (x positions), no personal data. */
const KEEP = /^(kontoauszug|buchungstag|buchung|wert|valuta|wertstellung|vorgang|buchungstext|verwendungszweck|umsatz|soll|haben|betrag|saldo|kontostand|alter|neuer|neu|alt|am|vom|bis|zum|seite|von|iban|bic|eur|empf[äa]nger|auftraggeber|lastschrift|gutschrift|[üu]berweisung|dauerauftrag|entgelt|ref|kto|blz|sparkasse|comdirect|girokonto|konto|nr|datum|in|zeitraum|[üu]bertrag|auszug)\.?:?$/i;
export function diagnose(pages) {
  const out = [];
  buildRows(pages).forEach((r) => {
    const cells = r.cells.map((c) => {
      const t = c.text.split(/\s+/).map((w) => (KEEP.test(w) ? w : w.replace(/\d/g, "9").replace(/[A-ZÄÖÜ]/g, "X").replace(/[a-zäöüß]/g, "x"))).join(" ");
      return `${Math.round(c.x)}:${t}`;
    });
    out.push(`p${r.page + 1} | ${cells.join(" | ")}`);
  });
  return out.join("\n");
}
