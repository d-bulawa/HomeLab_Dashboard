// The import preview: matching accounts by IBAN, corrections, skipping, sum check, merging.
import { test } from "node:test";
import assert from "node:assert/strict";
import { prepareItem, planItem, mergeItem, chainNote } from "../js/model/import-plan.js";
import { parsePdfStatement } from "../js/import/pdf-statement.js";
import * as S from "./synth.mjs";

const sample = S.sample();
const stOf = (ym) => parsePdfStatement(S.sparkasseItems(S.monthStatement(sample, "a_giro", ym)));
const emptyDoc = (extra = {}) => ({ id: "a_000000000001", currency: "EUR", iban: "DE89370400440532013000", txns: {}, statements: [], ...extra });

test("matches the account by IBAN, otherwise proposes a new one", () => {
  const st = stOf("2026-03");
  assert.equal(prepareItem(st, { accounts: [emptyDoc()] }).accountId, "a_000000000001");
  assert.equal(prepareItem(st, { accounts: [emptyDoc({ iban: "DE02120300000000202051" })] }).accountId, "");
  assert.match(prepareItem(st, { accounts: [] }).newAccount.name, /Sparkasse 3000/);
});

test("plan: everything new on an empty account, sum check ok; corrections change the check", () => {
  const item = prepareItem(stOf("2026-03"), { accounts: [emptyDoc()] });
  const p = planItem(item, emptyDoc());
  assert.equal(p.counts.new, item.rows.length);
  assert.equal(p.check.state, "ok");
  item.rows[0].amount += 250;
  assert.equal(planItem(item, emptyDoc()).check.diff, 250);
  item.rows[0].skip = true;
  const q = planItem(item, emptyDoc());
  assert.equal(q.counts.skip, 1);
  assert.equal(q.check.state, "mismatch");
  item.rows[0].skip = false; item.rows[0].invalid = "amount";
  assert.equal(planItem(item, emptyDoc()).rows[0].status, "invalid");
});

test("merge twice: the second time adds nothing and records no second statement", () => {
  const doc = emptyDoc();
  const data = { txns: {}, statements: [], rules: [], categories: [], dismissed: {} };
  const item = prepareItem(stOf("2026-03"), { accounts: [doc] });
  const a = mergeItem(data, item, doc, { by: "me" });
  assert.equal(a.added, item.rows.length);
  assert.equal(data.statements.length, 1);
  const b = mergeItem(data, prepareItem(stOf("2026-03"), { accounts: [doc] }), doc, { by: "me" });
  assert.equal(b.added, 0);
  assert.equal(b.duplicates, item.rows.length);
  assert.equal(data.statements.length, 1);
  assert.equal(Object.keys(data.txns).length, item.rows.length);
  assert.ok(Object.values(data.txns).every((t) => t.account === doc.id && /^[a-f0-9]{16}$/.test(t.id)));
});

test("chain note: opening must equal the previous closing", () => {
  const march = stOf("2026-03"), april = stOf("2026-04");
  const doc = emptyDoc({ statements: [{ to: march.to, closing: march.closing }] });
  assert.equal(chainNote(doc, april), "ok");
  assert.equal(chainNote(emptyDoc({ statements: [{ to: march.to, closing: march.closing + 1 }] }), april), "gap");
  assert.equal(chainNote(emptyDoc(), april), null);
});
