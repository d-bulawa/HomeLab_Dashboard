# CLAUDE.md · Mace Guns (tools/guns)

Sport shooting tool: inventory (guns, accessories, ammunition with bookings), later sessions, statistics and target evaluation. Card "Guns" in group Lifestyle, **hidden by default** (`CONFIG.defaultHidden`, applied once per browser via `np-hidden-seen`), **never in the public Pages demo** (`build-demo.py` `SKIP`, not in `tools-pages.yml`, not in `OWN` of `shared/launcher.js`). Backend: `guns-api/CLAUDE.md`. Title "Mace Guns" is a literal, never `t()`.

## Privacy rules (Dennis, 2026-12-10)
- Real data only in `guns-api` (`./guns-data`), never under `tools/`, never in the repo or logs. Encryption at rest = encrypted Synology folder (volume level only).
- Never store: storage location, safe code or safe location, key hiding places. The book has no such field; notes are checked by `model/privacy.js` `mentionsStorage` and the form asks once more before saving such a note (`guardedNotes` in `ui/guns.js`).
- Serial numbers are masked in the view (`maskSerial`, fixed length, "Show" reveals for 30 s). Readers get no serial/permit from the server at all.
- Gun photos: shrunk to 1600 px JPEG on a canvas in the browser (`ui/photos.js`, drops EXIF/GPS), cleaned again by the server. **Target photos are evaluated in the browser and never stored or uploaded**; only the hit coordinates are saved (later on Dennis' vector target).
- Users: fixed list `GUNS_USERS`; Dennis writes, others read only.

## Structure
`index.html`, `css/gn.css` (prefix `gn-`, tokens only), `js/main.js` (app, store, `update(fn, summary)` with If-Match retry, `remove(items, label, summary)` with Undo snackbar), `js/data/` (`http-backend.js`, `mock-backend.js` + `sample.js` for `?mock=1`, `&state=empty|loading|offline`, `&role=read`, `&tab=`), `js/model/` (pure, unit tested: `stock.js` bookings → stock/ledger/cost per shot, `sessions.js` session ↔ use booking, `stats.js` trend/bests/by month/by gun/ammo range/ticks, `rounds.js` round count and maintenance, `privacy.js`, `access.js`, `dates.js`, `ids.js`), `js/ui/` (`header.js` tabs + phone tab bar, `sessions.js`, `guns.js`, `ammo.js`, `stats.js` + `charts.js` (SVG with bundle.css `m-chart-*`, table twin per chart), `sheet.js` bottom sheet on phones / dialog on desktop, `snack.js` Undo, `photos.js`, `profile.js`, `status.js`, `fmt.js`), `js/i18n-de.js`.

## Data model (book)
- `guns[g_…]`: maker, model, caliber, kind (pistol|revolver|rifle|shotgun|air|other), serial, acquired, permit (WBK entry text), disciplines[], notes, photos[sha256], roundsBefore (fired before tracking), serviceInterval (rounds, 0 = off), services[{id, date, rounds, note}], archived.
- `accessories[a_…]`: gunId ("" = general), kind (sight|optic|magazine|suppressor|cleaning|case|other; suppressor = status note only), name, notes.
- `ammo[m_…]`: caliber, maker, bullet, weight (grain), lot, notes, archived.
- `bookings[b_…]`: ammoId, date, kind (purchase +qty with total `cents` | use +qty, counts negative | correction ±qty), sessionId, note. **Stock is never stored**: `stockOf` sums the bookings; "Count" books the difference as a correction. Cost per shot = priced purchases' cents / their rounds (weighted average).
- `sessions[s_…]`: date, kind (training|competition), venue (range or club), gunId, ammoId ("" = not booked out), discipline, shots, series[] (result per series, 0–1000, decimals allowed), weather, notes; competition only: event, organizer, place, field (participants). `model/sessions.js` `putSession` keeps exactly **one use booking per session** in step (created, changed, moved to other ammunition, removed when ammo or shots go); `sessionParts` lists booking + targets to delete with a session (Undo puts all back). `lastDefaults` prefills gun, ammunition (same caliber), discipline, venue and shots from the last session with that gun.
- `targets`: schema in `guns-api/validate.mjs`, UI from stage 4.
- Round count = roundsBefore + shots of all sessions with the gun. Maintenance: rounds since the last service ≥ interval → due (warn colour, never red); within 10 % → soon.

## Statistics (stage 3)
Filters: period (12 months, this year, all), gun, discipline (kept while the page is open). Trend = average per series per session with a min–max whisker (spread), SD in the table twin; without a chosen discipline the one with most sessions is shown. Costs = shots × weighted cost per shot of the session's ammunition; sessions without ammunition or price count as "unpriced" (shown in a note, never guessed). Ammunition range = stock / use per 30 days over the last 180 days. Maintenance meter (`m-meter`, warn colour when due) on the statistics page and the gun page; "Log Service" stores `{date, rounds: roundsOf(until date), note}`.

## Stages
1. Inventory (0.1.0) — done. 2. Sessions and competitions (0.2.0) — done; start tab. 3. Statistics, maintenance reminders (0.3.0) — done. 4. Target evaluation. 5. Records/reminders (research first, no export yet: Dennis 2026-12-10).

## Tests
`node --test tools/guns/tests/model.test.mjs tools/guns/tests/i18n.test.mjs`, `node tools/guns/tests/e2e.mjs [dir]` (Playwright walk-through with screenshots), `NODE_PATH=$(npm root -g) node scripts/check-tools.mjs guns --shots DIR`, backend `node --test guns-api/tests/server.test.mjs`.
