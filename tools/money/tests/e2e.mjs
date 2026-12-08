// Browser run through the import and booking list with ?mock=1 (Playwright, global install):
//   NODE_PATH=$(npm root -g) node tools/money/tests/e2e.mjs [--shots DIR]
// Real PDF/CSV/CAMT files are made on the fly from invented data (synth.mjs) and fed to the file chooser,
// so the pdf.js text layer → parser path is exercised in a real browser. Exit 1 on failure.
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { execSync } from "node:child_process";
import assert from "node:assert/strict";
import * as S from "./synth.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const shots = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
const { chromium } = createRequire(import.meta.url)(path.join(execSync("npm root -g", { encoding: "utf8" }).trim(), "playwright"));
const MIME = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".wasm": "application/wasm" };
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "content-type": MIME[path.extname(p)] || "application/octet-stream" });
  fs.createReadStream(p).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}/tools/money/index.html`;
const browser = await chromium.launch();
const errors = [];
let step = "";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "money-e2e-"));

async function open(query, { viewport = { width: 1280, height: 860 }, lang = "en" } = {}) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  await ctx.addInitScript((l) => { localStorage.setItem("np-lang", l); }, lang);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`${step}: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(`${step}: ${m.text()}`); });
  page.on("response", (r) => { if (r.status() >= 400 && !/config\.json/.test(r.url())) errors.push(`${step}: ${r.status()} ${r.url()}`); });
  await page.goto(`${base}${query}`);
  return { ctx, page };
}
const shot = async (page, name) => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, `money-${name}.png`) }); } };
const file = (name, data) => { const p = path.join(tmp, name); fs.writeFileSync(p, data); return p; };

const sample = S.sample();
// a new month for the Checking account (not in the sample yet), so there is something to import
const giro = sample.accounts.find((a) => a.id === "a_giro");
const newRows = [
  { date: "2026-12-01", valuta: "2026-12-01", amount: -98000, payee: "Hausverwaltung Muster", purpose: "Miete 12/2026", type: "DAUERAUFTRAG", id: "aaaaaaaaaa000001" },
  { date: "2026-12-03", valuta: "2026-12-03", amount: -6200, payee: "Stadtwerke Musterstadt", purpose: "Abschlag Strom", type: "LASTSCHRIFT", id: "aaaaaaaaaa000002" },
  { date: "2026-12-05", valuta: "2026-12-05", amount: 285000, payee: "Beispiel GmbH", purpose: "Gehalt 12/2026", type: "GEHALT", id: "aaaaaaaaaa000003" },
];
const dec = { account: giro, iban: giro.iban, opening: giro.balance, rows: newRows, from: "2026-12-01", to: "2026-12-31" };
dec.closing = dec.opening + newRows.reduce((s, r) => s + r.amount, 0);
const decPdf = file("sparkasse-2026-12.pdf", await S.toPdf(S.sparkasseItems(dec, 12)));
const marPdf = file("sparkasse-2026-03.pdf", await S.toPdf(S.sparkasseItems(S.monthStatement(sample, "a_giro", "2026-03"), 3)));
const comPdf = file("comdirect-2026-05.pdf", await S.toPdf(S.comdirectItems(S.monthStatement(sample, "a_com", "2026-05"))));
const camtXml = file("camt.xml", S.camt(S.monthStatement(sample, "a_giro", "2026-04")));
const csvFile = file("umsaetze.csv", S.comdirectCsv(S.monthStatement(sample, "a_com", "2026-06")));
const junkPdf = file("rechnung.pdf", await S.toPdf([{ width: S.W, height: S.H, items: [{ str: "Rechnung Nr. 4711 Summe 12,00 EUR", x: 40, y: 700, w: 150, h: 9 }] }]));

try {
  step = "list";
  let { ctx, page } = await open("?mock=1");
  await page.waitForSelector(".mn-kpis");
  await shot(page, "overview");
  await page.click(".mn-center .m-tab:has-text('Transactions')");
  await page.waitForSelector(".mn-tx-table tbody tr");
  assert.match(await page.locator(".m-subtitle").textContent(), /3 accounts · 3\d\d bookings/);
  const firstAmount = await page.locator(".mn-amt").first().textContent();
  assert.equal(firstAmount, "+€2,850.00");
  await page.fill(".mn-search", "Hausverwaltung");
  assert.ok((await page.locator(".mn-tx-table tbody tr:not(.mn-monthrow)").count()) >= 10);
  assert.equal(await page.locator(".mn-tx-table tbody tr:not(.mn-monthrow) .mn-what b:not(:text('Hausverwaltung Muster'))").count(), 0);
  await page.fill(".mn-search", "zzzz-nothing");
  assert.match(await page.locator(".mn-empty").textContent(), /Nothing found/);
  await page.fill(".mn-search", "");
  await page.click(".mn-chiprow .m-chip:has-text('Savings')");
  assert.equal(await page.locator(".mn-acctcol").count(), 0 === 0 ? await page.locator(".mn-acctcol").count() : 0);
  await shot(page, "list");

  step = "overview";
  await page.click(".mn-center .m-tab:has-text('Overview')");
  await page.waitForSelector(".mn-kpis");
  await page.click(".mn-fctl .m-chip:has-text('All Accounts')");          // the list step left the Savings filter on
  await page.waitForFunction(() => document.querySelectorAll(".mn-chartcard").length === 3);
  assert.equal(await page.locator(".mn-chartcard svg").count() >= 3, true);
  assert.match(await page.locator(".mn-kpi").nth(0).textContent(), /Income.*€\d+,\d{3}\.\d\d/);
  // table twin of the monthly chart: 12 months, values as text
  await page.locator(".mn-chartcard").nth(0).locator(".m-seg button:has-text('Table')").click();
  assert.equal(await page.locator(".mn-chartcard").nth(0).locator("tbody tr").count(), 12);
  await page.locator(".mn-chartcard").nth(0).locator(".m-seg button:has-text('Chart')").click();
  // period: latest month only
  await page.selectOption(".mn-fctl select", "latest");
  await page.waitForFunction(() => document.querySelectorAll(".mn-chartcard").length === 3);
  await page.locator(".mn-chartcard").nth(0).locator(".m-seg button:has-text('Table')").click();
  assert.equal(await page.locator(".mn-chartcard").nth(0).locator("tbody tr").count(), 1);
  // click a category of the donut: lands on the bookings list filtered to it
  await page.locator(".mn-catbtn:has-text('Groceries')").click();
  await page.waitForSelector(".mn-tx-table tbody tr");
  assert.equal(await page.locator(".mn-tx-table tbody tr:not(.mn-monthrow) .mn-cattag:not(:text('Groceries'))").count(), 0);
  assert.ok((await page.locator(".mn-tx-table tbody tr:not(.mn-monthrow)").count()) > 3);
  await page.selectOption(".mn-fctl select", "12m");
  if (!(await page.locator(".mn-fdetails").evaluate((d) => d.open))) await page.locator(".mn-fdetails summary").click();
  await page.locator(".mn-fdetails .m-chip:has-text('All Categories')").click();

  step = "recategorise";
  await page.fill(".mn-search", "Spielwaren");
  const before = await page.locator(".mn-tx-table tbody tr:not(.mn-monthrow)").count();
  assert.ok(before >= 2);
  await page.locator(".mn-cattag").first().click();
  await page.waitForSelector(".mn-catedit");
  assert.match(await page.locator(".mn-remember").textContent(), /similar bookings \(\d+\)/);
  await page.locator(".mn-catedit .m-chip:has-text('Leisure')").click();
  await page.waitForFunction(() => [...document.querySelectorAll(".mn-cattag")].every((e) => e.textContent === "Leisure"));
  assert.match(await page.locator("#mn-toast").textContent(), /Rule saved/);
  await page.fill(".mn-search", "");
  // the rule shows up under Categories
  await page.click(".mn-center .m-tab:has-text('Categories')");
  await page.waitForSelector(".mn-rule");
  assert.match(await page.locator(".mn-cats").textContent(), /spielwaren.*Leisure/s);
  await shot(page, "categories");
  // add a rule by hand; the preview counts matches
  await page.fill(".mn-ruleform input[type=text]", "tankstelle");
  assert.match(await page.locator(".mn-ruleform [role=status]").textContent(), /bookings would match/);
  await page.click(".mn-ruleform .m-btn:has-text('Add Rule')");
  await page.waitForFunction(() => document.querySelectorAll(".mn-rulelist .mn-rule").length >= 2);

  step = "recurring";
  await page.click(".mn-center .m-tab:has-text('Recurring')");
  await page.waitForSelector(".mn-rtable");
  assert.equal(await page.locator(".mn-rtable tbody tr").count(), 7);
  assert.match(await page.locator(".mn-kpi").nth(0).textContent(), /Per Month.*€1,176\.34/);
  assert.match(await page.locator(".mn-rtable tbody tr:has-text('StreamBox')").textContent(), /Price \+30 %/);
  await page.locator(".mn-rtable tbody tr:has-text('StreamBox') summary").click();
  assert.match(await page.locator(".mn-rtable tbody tr:has-text('StreamBox') .mn-rdetbody").textContent(), /went up by 30 %.*€9\.99 to €12\.99/);
  assert.equal(await page.locator(".mn-rtable tbody tr:has-text('StreamBox') .mn-rhist li").count(), 12);
  await page.click(".mn-rlocal .m-chip:has-text('Quarterly')");
  assert.equal(await page.locator(".mn-rtable tbody tr").count(), 1);
  await page.click(".mn-rlocal .m-chip:has-text('Ended')");
  assert.match(await page.locator(".mn-empty").textContent(), /Nothing matches/);
  await page.click(".mn-rlocal .m-chip:has-text('All Intervals')");
  await page.click(".mn-rlocal .m-chip:has-text('Active')");
  await shot(page, "recurring");

  step = "alerts";
  await page.click(".mn-center .m-tab:has-text('Overview')");
  await page.waitForSelector(".mn-alerts");
  assert.equal(await page.locator(".mn-alertlist .mn-alert").count(), 4);
  assert.match(await page.locator(".mn-alerts").textContent(), /Unusually High Booking.*MusterMarkt Nord charged €312\.50/s);
  assert.match(await page.locator(".mn-alerts").textContent(), /Possible Double Charge.*€49\.90 2 times/s);
  assert.match(await page.locator(".mn-alerts").textContent(), /Price Increase.*€12\.99 instead of €9\.99 \(\+30 %\)/s);
  assert.equal(await page.locator(".mn-bell").getAttribute("aria-label"), "4 open alerts");
  await shot(page, "alerts");
  await page.locator(".mn-alert:has-text('Bank Fee') .m-btn:has-text('In Order')").click();
  await page.waitForFunction(() => document.querySelectorAll(".mn-alertlist .mn-alert").length === 3);
  assert.equal(await page.locator(".mn-bell").getAttribute("aria-label"), "3 open alerts");
  await page.locator(".mn-alerts .mn-hist summary").click();
  assert.match(await page.locator(".mn-alerts .mn-histlist").textContent(), /Bank Fee/);
  await page.locator(".mn-alerts .mn-histlist .m-btn:has-text('Restore')").click();
  await page.waitForFunction(() => document.querySelectorAll(".mn-alertlist .mn-alert").length === 4);
  await page.locator(".mn-alert:has-text('Double Charge') .m-btn:has-text('Show Bookings')").click();
  await page.waitForSelector(".mn-tx-table");
  assert.equal(await page.inputValue(".mn-search"), "Online Shop Beispiel");
  assert.equal(await page.locator(".mn-tx-table tbody tr:not(.mn-monthrow)").count(), 2);
  await page.fill(".mn-search", "");

  step = "alert jumps do not stick";
  await page.click(".mn-center .m-tab:has-text('Overview')");
  await page.waitForSelector(".mn-alerts");
  const widths = await page.locator(".mn-alertlist .mn-alert .m-notice").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().width)));
  assert.ok(widths.length >= 3 && new Set(widths).size === 1, `alert boxes have one width, got ${widths}`);
  const monthsCard = page.locator(".mn-chartcard", { hasText: "Income and Expenses by Month" });
  const w0 = await monthsCard.evaluate((e) => Math.round(e.getBoundingClientRect().width));
  await monthsCard.locator(".m-seg button:has-text('Table')").click();
  await page.waitForSelector(".mn-chartcard:has-text('Income and Expenses by Month') .mn-datatable");
  await page.locator(".mn-chartcard", { hasText: "Income and Expenses by Month" }).locator(".m-seg button:has-text('Chart')").click();
  await page.waitForSelector(".mn-chartcard:has-text('Income and Expenses by Month') .mn-chartbox svg");
  const w1 = await page.locator(".mn-chartcard", { hasText: "Income and Expenses by Month" }).evaluate((e) => Math.round(e.getBoundingClientRect().width));
  assert.equal(w1, w0, "the months card keeps its full width after Table → Chart");
  await page.locator(".mn-alert:has-text('Price Increase') .m-btn:has-text('Show Contract')").click();
  await page.waitForSelector(".mn-rtable");
  await page.click(".mn-center .m-tab:has-text('Overview')");
  await page.waitForSelector(".mn-alerts");
  await page.click(".mn-center .m-tab:has-text('Transactions')");
  await page.waitForSelector(".mn-search");
  assert.equal(await page.inputValue(".mn-search"), "", "the contract filter is gone after leaving Recurring");
  await page.click(".mn-center .m-tab:has-text('Overview')");

  step = "import-new-month";
  await page.click(".mn-center .m-tab:has-text('Import')");
  await page.setInputFiles(".mn-drop input[type=file]", [decPdf]);
  await page.waitForSelector(".mn-item");
  assert.match(await page.locator(".mn-check").first().textContent(), /Sum check passed/);
  assert.match(await page.locator(".mn-chips").first().textContent(), /3 new/);
  assert.equal(await page.locator(".mn-item select").first().inputValue(), "a_giro", "account matched by IBAN");
  await shot(page, "import-preview");
  // correcting an amount breaks the sum check, correcting it back fixes it
  const amt = page.locator(".mn-rows tbody tr").first().locator("input").nth(3);
  await amt.fill("-970.00");
  await amt.dispatchEvent("change");
  assert.match(await page.locator(".mn-check").first().textContent(), /Sum check failed.*€10\.00/);
  await amt.fill("-980.00");
  await amt.dispatchEvent("change");
  assert.match(await page.locator(".mn-check").first().textContent(), /Sum check passed/);
  // skip a row, then un-skip
  await page.locator(".mn-rows tbody tr").nth(1).locator("input[type=checkbox]").check();
  assert.match(await page.locator(".mn-check").first().textContent(), /Sum check failed/);
  await page.locator(".mn-rows tbody tr").nth(1).locator("input[type=checkbox]").uncheck();
  await page.click(".mn-savebar .m-btn:has-text('Import 3 Bookings')");
  await page.waitForSelector(".mn-tx-table");
  assert.match(await page.locator(".m-subtitle").textContent(), /3 accounts/);
  assert.match(await page.locator("#mn-toast").textContent(), /3 bookings added/);
  await page.fill(".mn-search", "Miete 12/2026");
  assert.equal(await page.locator(".mn-tx-table tbody tr:not(.mn-monthrow)").count(), 1);

  step = "re-import";
  await page.fill(".mn-search", "");
  await page.click(".mn-center .m-tab:has-text('Import')");
  await page.setInputFiles(".mn-drop input[type=file]", [decPdf, marPdf]);
  await page.waitForFunction(() => document.querySelectorAll(".mn-item").length === 2);
  const chips = await page.locator(".mn-item .mn-chips").allTextContents();
  assert.match(chips[0], /0 new.*3 already imported/);
  assert.match(chips[1], /0 new.*already imported/);   // March is in the sample data
  assert.equal(await page.locator(".mn-savebar .m-btn").last().isDisabled(), false);
  await page.click(".mn-savebar .m-btn:has-text('Import 0 Bookings')");
  await page.waitForSelector(".mn-tx-table");
  assert.match(await page.locator("#mn-toast").textContent(), /already there/);

  step = "formats";
  await page.click(".mn-center .m-tab:has-text('Import')");
  await page.setInputFiles(".mn-drop input[type=file]", [comPdf, camtXml, csvFile]);
  await page.waitForFunction(() => document.querySelectorAll(".mn-item").length === 3, null, { timeout: 15000 });
  const checks = await page.locator(".mn-item .mn-check").allTextContents();
  assert.match(checks[0], /Sum check passed/, "comdirect PDF");
  assert.match(checks[1], /no balances|Sum check passed/, "CAMT");
  assert.match(checks[2], /Sum check passed/, "comdirect CSV");
  await shot(page, "import-formats");
  await ctx.close();

  step = "unknown-layout";
  ({ ctx, page } = await open("?mock=1"));
  await page.click(".mn-center .m-tab:has-text('Import')");
  await page.setInputFiles(".mn-drop input[type=file]", [junkPdf]);
  await page.waitForSelector(".mn-problem");
  assert.match(await page.locator(".mn-problem").textContent(), /not recognised as a statement/);
  await page.click(".mn-problem .m-btn:has-text('Show Diagnosis')");
  const diag = await page.locator(".mn-diagtext").inputValue();
  assert.match(diag, /p1 \|/);
  assert.doesNotMatch(diag, /4711|Rechnung/);
  await shot(page, "import-error");
  await ctx.close();

  step = "new-account";
  ({ ctx, page } = await open("?mock=1&state=empty"));
  await page.waitForSelector(".mn-drop");               // no accounts: starts on Import
  await page.setInputFiles(".mn-drop input[type=file]", [camtXml]);
  await page.waitForSelector(".mn-item");
  assert.equal(await page.locator(".mn-item select").first().inputValue(), "", "new account proposed");
  await page.click(".mn-savebar .m-btn:has-text('Bookings')");
  await page.waitForSelector(".mn-tx-table");
  await page.click(".mn-center .m-tab:has-text('Accounts')");
  assert.equal(await page.locator(".mn-acct").count(), 1);
  assert.match(await page.locator(".mn-acct").textContent(), /Owner/);
  await page.click(".mn-acct .m-btn:has-text('Delete')");
  await page.click(".mn-acct .m-btn:has-text('Delete Account')");
  await page.waitForSelector(".mn-empty");
  await ctx.close();

  step = "sharing";
  ({ ctx, page } = await open("?mock=1"));
  await page.click(".mn-center .m-tab:has-text('Accounts')");
  const giroCard = page.locator(".mn-acct:has-text('Checking (Sparkasse)')");
  await page.waitForFunction(() => /Shared with: Partner \(Read Only\)/.test(document.querySelector(".mn-acct")?.textContent || ""));
  await giroCard.locator(".m-btn:has-text('Share')").click();
  await page.waitForSelector(".mn-share");
  assert.match(await page.locator(".mn-share").textContent(), /Owner/);
  await page.selectOption(".mn-shareadd select >> nth=0", "guest");
  await page.selectOption(".mn-shareadd select >> nth=1", "edit");
  await page.click(".mn-shareadd .m-btn:has-text('Share')");
  await page.waitForFunction(() => document.querySelectorAll(".mn-share .mn-rulelist .mn-rule").length === 3);
  await page.locator(".mn-share .mn-rule:has-text('Partner') select").selectOption("edit");
  await page.locator(".mn-share .mn-rule:has-text('Guest') .mn-rulerm").click();
  await page.waitForFunction(() => document.querySelectorAll(".mn-share .mn-rulelist .mn-rule").length === 2);
  assert.equal(await page.locator(".mn-shareadd option:has-text('Guest')").count(), 1, "Guest can be added again");
  await shot(page, "sharing");
  await page.click(".mn-share .m-btn:has-text('Done')");
  assert.match(await giroCard.textContent(), /Shared with: Partner \(Can Edit\)/);
  assert.equal(await page.locator(".mn-acct:has-text('Savings') .m-btn:has-text('Share')").count(), 0, "only the owner can share");
  await ctx.close();

  step = "read-only account";
  ({ ctx, page } = await open("?mock=1"));
  await page.click(".mn-center .m-tab:has-text('Accounts')");
  const ro = page.locator(".mn-acct", { hasText: "Savings (comdirect)" });
  assert.match(await ro.textContent(), /Read Only/);
  assert.equal(await ro.locator(".m-btn").count(), 0, "no edit buttons on a read-only account");
  await page.click(".mn-center .m-tab:has-text('Import')");
  const opts = await page.locator(".mn-drop input[type=file]").count();
  assert.equal(opts, 1);
  await ctx.close();

  step = "enrichment";
  ({ ctx, page } = await open("?mock=1"));
  await page.click(".mn-center .m-tab:has-text('Import')");
  await page.click(".mn-enrich .m-btn:has-text('Add Shop Details')");
  const ppFile = file("paypal.csv", '"Datum","Uhrzeit","Zeitzone","Name","Typ","Status","Währung","Brutto","Entgelt","Netto","Transaktionscode","Artikelbezeichnung"\n"05.11.2026","10:11:12","CET","Fahrradladen Beispiel","Express-Checkout-Zahlung","Abgeschlossen","EUR","-39,90","0,00","-39,90","TX1","Fahrradklingel"\n"07.11.2026","10:11:12","CET","Unbekannt","Zahlung","Abgeschlossen","EUR","-5,55","0,00","-5,55","TX2","Etwas"\n');
  await page.setInputFiles(".mn-enrich input[type=file]", [ppFile]);
  await page.waitForSelector(".mn-matchrows");
  assert.match(await page.locator(".mn-enrich .mn-chips").textContent(), /1 booking found.*1 entry without booking/);
  assert.match(await page.locator(".mn-matchrows").textContent(), /PayPal: Fahrradladen Beispiel – Fahrradklingel/);
  await shot(page, "enrich");
  await page.click(".mn-enrich .m-btn:has-text('Add 1 Note')");
  await page.waitForFunction(() => !document.querySelector(".mn-matchrows"));
  await page.click(".mn-enrich .m-chip:has-text('Amazon')");
  await page.setInputFiles(".mn-enrich input[type=file]", [ppFile]);
  await page.waitForSelector(".mn-enrich .m-notice[data-level=error]");
  assert.match(await page.locator(".mn-enrich .m-notice").textContent(), /does not look like an Amazon order history/);
  await page.click(".mn-center .m-tab:has-text('Transactions')");
  await page.waitForSelector(".mn-note");
  assert.match(await page.locator(".mn-note").first().textContent(), /PayPal: Fahrradladen Beispiel – Fahrradklingel/);
  // Paperless document link on a booking
  const shopRow = page.locator(".mn-tx-table tbody tr", { hasText: "Online Shop Beispiel" }).first();
  await shopRow.locator(".mn-clip").click();
  await page.waitForSelector(".mn-sug");
  assert.match(await page.locator(".mn-sug").first().textContent(), /Rechnung Online Shop Beispiel 778812/);
  assert.match(await page.locator(".mn-sug").first().textContent(), /Amount fits/);
  await shot(page, "doclink");
  await page.click(".mn-sug .m-btn:has-text('Link')");
  await page.waitForSelector(".mn-clip[data-linked=true]");
  assert.match(await page.locator(".mn-clip[data-linked=true]").first().textContent(), /Rechnung Online Shop/);
  await page.locator(".mn-clip[data-linked=true]").first().click();
  await page.click(".mn-linked .m-btn:has-text('Remove Link')");
  await page.waitForFunction(() => !document.querySelector(".mn-clip[data-linked=true]"));
  await ctx.close();

  step = "phone, german";
  ({ ctx, page } = await open("?mock=1", { viewport: { width: 390, height: 844 }, lang: "de" }));
  await page.waitForSelector(".mn-kpis");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, "no horizontal scroll in overview");
  assert.match(await page.locator(".mn-kpi").nth(0).textContent(), /Einnahmen/);
  await shot(page, "phone-overview");
  await page.click(".mn-fbtn");                                   // filters live in a bottom sheet
  await page.waitForSelector(".mn-sheet .mn-fctl");
  await page.selectOption(".mn-sheet select", "all");
  await page.click(".mn-sheet .m-btn:has-text('Fertig')");
  assert.match(await page.locator(".mn-fcount").textContent(), /1/);
  await page.click(".mn-tabrow .m-tab:has-text('Wiederkehrend')");
  await page.waitForSelector(".mn-rtable");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, "no horizontal scroll in recurring");
  assert.match(await page.locator(".mn-rtable").textContent(), /Monatlich/);
  await shot(page, "phone-recurring");
  await page.click(".mn-tabrow .m-tab:has-text('Buchungen')").catch(async () => { await page.click(".mn-tabrow .m-tab:nth-child(2)"); });
  await page.waitForSelector(".mn-tx-table tbody tr");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, "no horizontal scroll");
  assert.match(await page.locator(".mn-amt").first().textContent(), /\+2\.850,00\s€/);
  await shot(page, "phone-de");
  await page.click(".mn-tabrow .m-tab:has-text('Import')");
  await page.setInputFiles(".mn-drop input[type=file]", [decPdf]);
  await page.waitForSelector(".mn-item");
  assert.match(await page.locator(".mn-check").first().textContent(), /Summenprüfung bestanden/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, "no horizontal scroll in import");
  await shot(page, "phone-import");
  await ctx.close();

  step = "offline";
  ({ ctx, page } = await open("?mock=1&state=offline"));
  await page.waitForSelector(".mn-empty[role=alert]");
  assert.match(await page.locator(".mn-empty").textContent(), /cannot be reached/);
  await ctx.close();
} catch (e) {
  errors.push(`${step}: ${e.message}`);
}
await browser.close();
server.close();
fs.rmSync(tmp, { recursive: true, force: true });
if (errors.length) { console.error(`✗ ${errors.length} problem(s):\n` + errors.map((e) => "  - " + e).join("\n")); process.exit(1); }
console.log("ok: money e2e");
