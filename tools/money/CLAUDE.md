# CLAUDE.md · tools/money (Mace Money)

Loaded when you work in `tools/money/`. Finance overview: read bank statements of several accounts, categorise, analyse, flag anomalies. Backend and rights: `money-api/CLAUDE.md`. Card "Money" (German "Finanzen") in group Home, `/tools/money/index.html`. Title "Mace Money" is a literal English string (never `t()`). Class prefix `mn-`, localStorage prefix `mn-` (`mn-api-url`, `mn-ha-token`, `mn-user`).

## Privacy rules (priority over everything)
- Real data never under `tools/` (served without login), never in the repo, never in logs, never in `config.json` (only `apiUrl`, `dashboardUrl`, `demo`).
- Statement files are **parsed in the browser and never uploaded**; only the finished transactions go to `money-api`. Credentials only in `localStorage` (`mn-*`).
- The Pages demo uses only the invented sample data (`js/data/sample.js`, example IBANs). Test data and test PDFs are synthetic (`tests/synth.mjs`); never add a real statement, not even redacted, to the repo.
- Encryption at rest: Synology encrypted shared folder for `./money-data`, key not next to the data (README). Proposed to and chosen by the user, not decided silently.

## Status
- **Stages 1 (Import), 2 (Overview, categories, charts, filters), 3 (recurring costs) and 4 (anomalies): done.** Stage 5 (sharing dialog; server rights exist already), 6 (enrichment: Paperless, PayPal/Amazon file import; FinTS/PSD2 only after research is presented to the user) are open.
- **Unverified:** the Sparkasse and comdirect PDF/CSV layouts are written from public descriptions, not from real files. Safety nets: the sum check (opening + Σ amounts − closing) and the anonymised layout diagnosis for unknown PDFs (digits → 9, words → x, keywords kept). Credit card and depot have no PDF parser yet; they use the generic CSV/CAMT paths. When a real statement fails, fix the bank config in `import/pdf-statement.js` (`BANKS`) and add a synthetic test that mirrors the layout, never the real file.

## Structure
- `js/main.js`: `app` (connect → health → whoami → listAccounts → loadAccount, `update(id, fn, summary)` with `If-Match` retry up to 3×, `createAccount`, `patchAccount`, `deleteAccount`, `setShares`, `writable()`), views `overview` (default), `transactions`, `recurring`, `categories`, `import`, `accounts`; `filters` live in the store (`app.setFilters`), shared by Overview and Bookings; `status` view when not ready. Default API URL `${protocol}//${hostname}:8789`.
- `js/model/`: `money.js` (whole cents only: `parseAmount` de/en, `formatCents`, `sumCents`), `dates.js`, `txn.js` (`hash`, `similarity`, `planImport`, `checkBalance`), `import-plan.js`, `access.js` (client mirror of `money-api/access.mjs`, server is authoritative), `select.js`, `categories.js` (built-in + user rules, `categorize`, `applyChoice`, `payeeKey`), `stats.js` (periods anchored on the newest booking, totals, `byMonth`, `byCategory`, `balanceSeries`, `niceTicks`), `recurring.js` (`detectRecurring`, `recurringTotals`, `upcoming`), `anomalies.js` (`detectAnomalies`, `dismissedIds`), `view.js` (`buildView`: the filtered rows for the current filters).
- `js/import/`: `xml.js`, `csv.js`, `camt.js` (CAMT.053), `csv-formats.js` (Sparkasse CSV-CAMT, comdirect CSV, generic), `pdf-extract.js` (browser pdf.js), `pdf-rows.js` (rows from items: y tolerance 2.5, cell gap 9, `diagnose`), `pdf-statement.js` (`BANKS`, `detectBank`), `index.js` (`readStatementFile`: type by content, 25 MB max). All parsers return `{format,label,bank,iban,currency,from,to,opening,closing,rows[],warnings[]}`; unknown layouts throw `ImportError`.
- `js/data/`: `mock-backend.js` (`?mock=1`, `&state=empty|loading|offline`, roles), `http-backend.js` (Bearer HA token), `sample.js` (`makeSample`, deterministic; contains a double charge, an unusually high grocery bill, fees, a price increase and quarterly/annual insurance for stages 3–4; Savings owned by "partner" with the demo user read-only).
- `js/ui/`: `import.js` (dropzone, preview, sum check, editable rows; copy the FileList with `[...fileList]` before clearing the input), `transactions.js`, `accounts.js`, `overview.js`, `recurring.js`, `alerts.js` (alert texts, dismiss/restore, Overview section), `charts.js` (plain SVG drawn at real width), `filters.js` (inline, bottom sheet on phones), `cat-edit.js`, `categories.js` (rules tab), `cats.js`, `header.js`, `profile.js`, `status.js`, `fmt.js`, `dom.js`, `popover.js`.
- `vendor/pdfjs/` is a copy of the PDF Editor's pdf.js (`useSystemFonts: false` plus `standardFontDataUrl`).

## Rules
- Duplicates: ids are `hash(account|date|amount|n)`; `planImport` pairs by (date, amount) with token similarity ≥ 0.3; a stored row from another source also counts (cross-format). Re-import must not change anything.
- Money in whole cents, currency per account; income uses `--chart-2` (teal; income bars and amounts), expenses are `--chart-1` (orange), **red never for expenses** (only for real errors/alerts).
- UI text English Title Case + `js/i18n-de.js`; `tests/i18n.test.mjs` checks completeness. Phone: cards instead of tables.
- Categories: a booking's category is computed, never stored by rules: `txn.cat` (own choice) > user rules (`doc.rules`, newest first, all accounts merged) > IBAN of an own account = `transfer` > built-in keywords (`BUILTIN`, German + English) > `income`/`other`. `transfer` is left out of every sum. Custom categories live in `doc.categories` (`c_<slug>`). Rules and `cat` already pass the server's `checkData`, so no backend change was needed.
- Recurring: series = same payee key + purpose key (digits stripped), second pass by payee alone when the purpose text changes every time. Needs ≥3 bookings (weekly ≥4, yearly ≥2) with ≥70 % of the gaps in the interval range (weekly 6–8, monthly 26–35, quarterly 85–97, yearly 350–380 days) and steady amounts (consecutive amounts within 15 %, price steps allowed and reported as `change`). Same-day duplicates count as one step (`twice`). A series is `active` unless its next debit is overdue by more than 40 % of the interval (at the newest booking date). Expenses only, transfers ignored; the section uses all bookings of the selected accounts (no period) with the shared account/category/search filters. Cancellation hint is text only; nothing is changed anywhere.
- Anomalies (`model/anomalies.js`, recent window = 90 days before the newest booking): `high` (expense above max(50 €, 2×Q3, Q3+3×IQR) of its category's other bookings, ≥9 bookings in the category, not housing/taxes/insurance/travel, not part of a recurring series), `double` (same account, payee, amount ≥10 € within 2 days), `fee` (category fees; a recurring fee is one alert per series), `price` (series amount up >3 % within 365 days), `new` (series just recognised, first booking ≤120 days ago, account has older history), `overdraft` (error, red: balance <0 in the window; needs a statement closing balance) and `low` (giro balance below the monthly sum of its active recurring costs). Alert ids are `kind:hash(booking or series ids)`, so they stay stable across imports. "In Order" writes `doc.dismissed[id] = date` for accounts you can edit (shared with everyone who has access) and `mn-dismissed` in localStorage for read-only accounts. Level colours: info = grey dot, warn = `--warn`, only overdraft uses `--alert`. The dashboard's own bell is built from service status tags and cannot show tool alerts, so the alerts live in the Overview and on the tool's own bell in the header (not in the dashboard header).
- Charts: tokens `--chart-1…7`, `--chart-other`, `--chart-grid` (no red); colour is never the only carrier (legend with values, `<title>`, table twin via the Chart | Table switch). Category colours are assigned by rank in the current view (top 7 + "More Categories"). Balance curve anchors on the newest statement closing balance (`doc.statements`), otherwise `estimated`.
- New missing UI pieces go to `tools/design/tokens.json` / `bundle.css` (added so far: `.m-table`, `.m-notice[data-level="ok"]`, chart tokens `chart-1…7/other/grid`); mirror them into the Design System artifact (**not done yet**, do it with the next design change).

## Tests
```bash
node --test tools/money/tests/import.test.mjs     # parsers per bank/format, balance check
node --test tools/money/tests/plan.test.mjs       # duplicate detection
node --test tools/money/tests/stats.test.mjs      # categories, rules, totals, balance, view
node --test tools/money/tests/recurring.test.mjs  # recurring detection
node --test tools/money/tests/anomalies.test.mjs  # anomalies and dismissals
node --test tools/money/tests/i18n.test.mjs
node --test tools/money/tests/access.test.mjs     # client/server rights parity
node --test money-api/tests/rights.test.mjs
NODE_PATH=$(npm root -g) node tools/money/tests/e2e.mjs
NODE_PATH=$(npm root -g) node scripts/check-tools.mjs money
```
Run test files one by one (`node --test <dir>` fails). pdf.js does not run in plain Node, so parser tests use position-item arrays from `tests/synth.mjs`; the real pdf.js path is covered by the Playwright e2e (PDFs built with pdf-lib).
