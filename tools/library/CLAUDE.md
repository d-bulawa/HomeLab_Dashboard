# CLAUDE.md · Mace Library

Loaded when you work in `tools/library/`. Repo-wide rules (tokens only from `tools/design`, UI text English + German dictionary, `node scripts/check-tools.mjs` before pushing) are in the root `CLAUDE.md`. Class prefix `lb-`, version in `js/version.js` (bump with `?v=` in `index.html`).

Comic and ebook reader as a pure browser client for **Komga**. Komga is the only data source and the only store (catalog, covers, pages, EPUB resources, read progress); no own database, no own server container. On the NAS Komga runs separately (later DS225+); the optional compose profile `komga` is only for testing.

## Structure

- `js/data/komga-client.js`: `KomgaClient` (all HTTP), `KomgaError.kind` = `unconfigured | insecure | offline | auth | forbidden | notfound | server`. Takes a `transport` (fetch-compatible), so the mock runs the same code.
- `js/data/mock-server.js`: `createMockKomga({ state })` → `{ base, transport }`, a fake Komga 1.30.2 answering the same endpoints with Canvas images (no copyrighted content). `?mock=1&state=empty|loading|offline|error`; `config.json` `"demo": true` forces it (Pages). Special series: `S-STARFALL` (mixed aspect ratios, wide spreads), `S-MOON` (RTL manga), `S-LONGROAD` (webtoon), `S-ATLAS` (fixed-layout EPUB, divina-compatible), `S-FIELD` (PDF magazine), `S-HARBOR` (text EPUB with `script`, `onclick`, red CSS to prove the sanitizer); plus ~1,200 generated series.
- `js/data/normalize.js`: Komga DTO → `Series { id, title, titleSort, libraryId, booksCount, unread, read, inProgress, publisher, genres, tags, status, language, ageRating, year, added, lastRead, tab }`, `Book`, pages `{ n, w, h, mediaType }`, WebPub manifest `{ title, layout, readingOrder, toc }`.
- `js/logic/*` (pure, unit tested): `catalog.js` (tab assignment, filter, sort, group, facets, saved view per tab), `pages.js` (spreads with cover alone and wide pages alone, fit sizes, webtoon heuristic, preload set), `mode.js` (available/default reading mode, direction), `progress.js` (start page, page progress, EPUB locator, `snapToPosition`, debouncer), `lru.js`, `device.js` (iOS/iPadOS detection, OPDS URLs).
- `js/ui/*`: `header.js`, `library.js` (toolbar, Continue Reading row, virtualized cover grid over window scroll), `series.js`, `reader.js` (shell, paged engine, webtoon strip engine, end card), `text-reader.js` (text EPUB: sanitizer + endless scroll), `profile.js` (dark mode, language, reader defaults, library tabs, reading apps/OPDS, connection form), `labels.js`, `popover.js` (shared popover with prefix `lb`).
- `js/main.js`: config, connection, store, hash routes `#/series/<id>`, `#/read/<bookId>` (reader overlays the view below; Esc/back returns). `js/settings.js`: all `localStorage` keys start with `lb-`.

## Data and settings

- Credentials only in `localStorage`: `lb-url`, `lb-auth` (`key` | `password`), `lb-key`, `lb-user`, `lb-pass`. Never in `config.json` (served without login) or the repo. `config.json` (gitignored, template `config.example.json`) holds only `komgaUrl` (default address), `dashboardUrl`, `libraryTabs` ({ libraryId: "comics" | "ebooks" }), `iosAppUrl`, `demo`.
- Per browser: `lb-view-comics` / `lb-view-ebooks` (sort, group, filters, search per tab), `lb-tab`, `lb-reader` (fit, layout, dir, coverAlone, autoHide), `lb-text` (size, leading, paper), `lb-library-tabs` (overrides), `lb-book-modes`, `lb-series-modes` (webtoon per series), `lb-series-dir`, `lb-device` (device id sent with EPUB progression).
- Tabs: library assignment wins (config, then profile), otherwise automatic: a series with any EPUB/PDF book (`books/list` with `mediaProfile` EPUB/PDF) goes to Ebooks, the rest (DIVINA) to Comics. Magazines (PDF) therefore land under Ebooks unless their library is assigned.
- Reading mode per book: `pickMode` (webtoon if series reading direction is WEBTOON/VERTICAL or pages are tall strips; text EPUB → scroll; PDF, divina-compatible/fixed-layout EPUB, comics → paged). The user's choice is remembered per book (`lb-book-modes`), webtoon also per series.
- Images: fetched with auth headers, kept as blob URLs in LRU caches (pages 14, covers 400, EPUB resources 80; evicted URLs are revoked); the next 3 spreads are preloaded.

## Komga API (checked against Komga 1.30.2, container `gotson/komga:1.30.2`)

All endpoints used were called against a real 1.30.2 instance with the sample books from `scripts/make-library-sample.py`; do not add endpoints without checking them the same way.

- Auth: `X-API-Key` header (API keys exist since 1.20; created under Account › API Keys) or user/password: first request `Authorization: Basic` + `X-Auth-Token: login`; the response's `X-Auth-Token` session is then sent as `X-Auth-Token` (Basic dropped). Every request sends `X-Requested-With: XMLHttpRequest` (otherwise a 401 triggers the browser's Basic dialog). `credentials: "omit"`. One retry on 401 with Basic when a session expired.
- CORS: Komga only answers cross-origin with `KOMGA_CORS_ALLOWED_ORIGINS=<dashboard origin>` (comma separated). Preflight then allows `x-api-key` and exposes `X-Auth-Token`.
- `GET /api/v2/users/me` (connect; role `PAGE_STREAMING` needed for pages, else `forbidden`), `GET /api/v1/libraries`.
- `POST /api/v1/series/list` and `/api/v1/books/list` with search conditions (`{ condition: { allOf: [{ deleted: { operator: "isFalse" } }, { libraryId: { operator: "is", value } }] } }`, `mediaProfile`, `readStatus`), paged with `page`/`size` (series 500, books 1000).
- `GET /api/v1/books/ondeck`, books `list` with `readStatus IN_PROGRESS` sorted `readProgress.readDate,desc` for Continue Reading.
- `GET /api/v1/series/{id}`, `/api/v1/books/{id}`, `/api/v1/books/{id}/next?...` (404 = last book → null), `/api/v1/series/{id}/thumbnail`, `/api/v1/books/{id}/thumbnail`.
- `GET /api/v1/books/{id}/pages` (sizes) and `/pages/{n}`: **PDF pages are rendered to images only if `Accept` names an image type**; we send `image/webp,image/avif,image/jpeg,image/png,image/gif,image/*;q=0.8` (verified 3200×4141 JPEG for the sample PDF).
- Page progress: `PATCH /api/v1/books/{id}/read-progress` `{ page }` or `{ completed: true }`, `DELETE` = unread; series `POST`/`DELETE /api/v1/series/{id}/read-progress`.
- EPUB: `GET /api/v1/books/{id}/manifest` (WebPub; **406 with `Accept: application/json` alone**, send `application/webpub+json, application/json`), resources at `/api/v1/books/{id}/resource/<href>`, `GET`/`PUT /api/v1/books/{id}/progression` (`application/vnd.readium.progression+json, application/json`), `GET /api/v1/books/{id}/positions` (`application/vnd.readium.position-list+json, application/json`; 406 otherwise).
- **Progression must sit on a position**: PUT answers `400 Invalid progression` when `locations.progression` is beyond the last position of that chapter (e.g. 0.99 or 1 when the chapter's last position is 0.8). `snapToPosition` snaps to the last position at or before the reading point; at the end of the book it sends the very last position (`totalProgression` 1), which makes Komga set `completed: true`. The mock rejects the same way.
- OPDS for apps: `/opds/v1.2/catalog` (Atom) and `/opds/v2/catalog` (JSON), both 200 with Basic auth.
- Not modelled by Komga: ComicInfo `Format=Webtoon` (series reading direction stays LEFT_TO_RIGHT unless set in Komga), hence the strip heuristic.

## Why no EPUB library

Komga already unpacks EPUBs and serves the WebPub manifest, every resource, the position list and Readium progression. epub.js or Readium's navigator would download and unzip the EPUB again (or need their own server) and add ~200 KB of vendored code. Text EPUBs are rendered by `text-reader.js`: each chapter's XHTML is parsed with DOMParser and copied through an allowlist (no scripts, styles, event handlers, forms, iframes; ids prefixed `lbx-`, internal links via `data-href`, images through the auth blob cache), then stacked in one scrolling column with our own font size, line height and paper colors (`--paper-*` tokens). Fixed-layout EPUBs and PDFs use Komga's page images (divina-compatible) in the paged engine. Nothing is vendored, no CDN.

## iOS

`isAppleMobile` includes iPadOS (Macintosh + `maxTouchPoints > 1`). "Open In App" appears only on iOS and only when `config.json` `iosAppUrl` is set; the dashboard's `CONFIG.deviceLinks` (`config/custom.js`) does the same for the card. Both stay **empty**: no reading app's URL scheme was verified, so none is invented. The OPDS help in the profile shows both catalog addresses to copy.

## Tests

```bash
node --test "tools/library/tests/*.test.mjs"                       # logic + German dictionary coverage
NODE_PATH=$(npm root -g) node tools/library/tests/e2e.mjs [shots]   # Playwright against ?mock=1
NODE_PATH=$(npm root -g) node scripts/check-tools.mjs library --shots /tmp/shots
```

`i18n.test.mjs` fails when a `t()`/`tn()` string has no entry in `js/i18n-de.js` or an entry is unused. Real Komga: `python3 scripts/make-library-sample.py`, `docker compose --profile komga up -d komga`, create the admin, two libraries (`/data/comics`, `/data/ebooks`), an API key, add the page's origin to `KOMGA_CORS_ORIGINS`.

## Header logo

The header logo is `launcherLogo()` from `tools/shared/launcher.js`: it opens the tool overview (Dashboard tile, favorites, all tools, list from the dashboard's `np-apps`). There is no separate Home/Back-to-Dashboard button; do not add one.
