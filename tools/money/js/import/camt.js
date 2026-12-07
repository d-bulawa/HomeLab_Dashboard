// CAMT.053 (ISO 20022 bank-to-customer statement, XML): the reliable way, every German bank offers it.
// Verified against the public ISO 20022 structure (camt.053.001.02/.08 element names); real files from
// Sparkasse/comdirect not yet tested (see tools/money/CLAUDE.md).

import { parseXml, child, kids, textOf, descendants } from "./xml.js";
import { statement, ImportError } from "./errors.js";
import { parseDate } from "../model/dates.js";

const cents = (txt) => { const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(txt).trim()); return m ? Number(m[1]) * 100 + Number((m[2] || "").padEnd(2, "0") || 0) : null; };
// <Wrapper><Dt>2024-02-01</Dt></Wrapper> or <Wrapper><DtTm>…</DtTm></Wrapper>
const dateOf = (el, wrapper) => { const d = textOf(el, wrapper, "Dt") || textOf(el, wrapper, "DtTm"); return d ? parseDate(d.slice(0, 10)) : null; };

export function isCamt(text) { return /<(?:\w+:)?Document[\s>]/.test(text.slice(0, 4000)) && /BkToCstmrStmt/.test(text.slice(0, 20000)); }

export function parseCamt(text) {
  let root;
  try { root = parseXml(text); } catch (err) { throw new ImportError("camt-xml", "The XML file is damaged and cannot be read.", { detail: err.message }); }
  const stmts = descendants(root, "Stmt");
  if (!stmts.length) throw new ImportError("camt-empty", "The file has no account statement (camt.053 expected).");
  return stmts.map((s) => {
    const iban = textOf(s, "Acct", "Id", "IBAN");
    const currency = textOf(s, "Acct", "Ccy") || child(s, "Bal", "Amt")?.attrs.Ccy || "EUR";
    const warnings = [];
    const bal = (code) => {
      for (const b of kids(s, "Bal")) {
        if (textOf(b, "Tp", "CdOrPrtry", "Cd") !== code) continue;
        const v = cents(textOf(b, "Amt"));
        if (v == null) continue;
        return { value: textOf(b, "CdtDbtInd") === "DBIT" ? -v : v, date: dateOf(b, "Dt") };
      }
      return null;
    };
    const op = bal("OPBD") || bal("PRCD"), cl = bal("CLBD");
    const rows = [];
    for (const n of kids(s, "Ntry")) {
      if (textOf(n, "Sts") && !/^(BOOK|BOOKED)$/i.test(textOf(n, "Sts"))) { warnings.push({ code: "pending", text: "An entry that is not booked yet was skipped." }); continue; }
      const v = cents(textOf(n, "Amt"));
      if (v == null) { warnings.push({ code: "row", text: "An entry without a valid amount was skipped." }); continue; }
      const credit = textOf(n, "CdtDbtInd") !== "DBIT";
      let amount = credit ? v : -v;
      if (textOf(n, "RvslInd") === "true") amount = -amount;          // reversal: opposite direction
      const date = dateOf(n, "BookgDt") || dateOf(n, "ValDt");
      if (!date) { warnings.push({ code: "row", text: "An entry without a date was skipped." }); continue; }
      const parties = descendants(n, "TxDtls");
      const tx = parties[0] || n;
      const who = credit ? "Dbtr" : "Cdtr";
      const payee = textOf(tx, "RltdPties", who, "Nm") || textOf(tx, "RltdPties", who, "Pty", "Nm");
      const cpIban = textOf(tx, "RltdPties", credit ? "DbtrAcct" : "CdtrAcct", "Id", "IBAN");
      const purpose = kids(child(tx, "RmtInf"), "Ustrd").map((u) => u.text.trim()).filter(Boolean).join(" ") || textOf(n, "AddtlNtryInf");
      rows.push({
        date, valuta: dateOf(n, "ValDt") || date, amount, payee, purpose,
        type: textOf(n, "BkTxCd", "Prtry", "Cd") || textOf(n, "AddtlNtryInf").slice(0, 40),
        iban: cpIban, ref: textOf(tx, "Refs", "EndToEndId").replace(/^NOTPROVIDED$/i, ""),
      });
    }
    return statement({
      format: "camt053", label: "CAMT.053 (XML)", iban, currency, from: op?.date, to: cl?.date,
      opening: op?.value ?? null, closing: cl?.value ?? null, rows, warnings,
    });
  });
}
