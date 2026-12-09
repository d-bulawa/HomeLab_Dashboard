# CLAUDE.md · Mace Status

Loaded when you work in `tools/status/`. Repo-wide rules (tokens only from `tools/design`, UI text English + German dictionary, `node scripts/check-tools.mjs status` before pushing) are in the root `CLAUDE.md`. Class prefix `st-`, version in `js/version.js` (bump with `?v=` in `index.html`). The title "Mace Status" is a literal English string, never `t()`.

One page with four tiles over the monitoring tools of the NAS: **Uptime Kuma** (services up/down, 40-beat bars, uptime), **Speedtest Tracker** (latest down/up/ping and a history chart), **What's Up Docker** (containers with updates) and **AdGuard Home** (queries, blocked share, top lists). Pure browser client, no backend, no own container. Header summary pill: all fine / n need attention.

## Structure

- `js/data/sources.js`: `FETCHERS` kuma / speed / wud / dns, each via `getJson` (8 s timeout, `X-Requested-With`, `credentials: "omit"`). `loadAll(config, { transport, timeoutMs })` returns per source `{ state, data }`, `state` = `ok | unconfigured | insecure | offline | auth | error | loading`. One source failing never blocks the others. Takes a `transport` (fetch-compatible), so the mock runs the real code.
- `js/data/normalize.js` (pure, unit tested): `normalizeKuma`, `normalizeSpeed` (`toMbps`), `normalizeWud`, `normalizeDns`, `summarize`. Kuma beat status 0 down / 1 up / 2 slow(pending) / 3 paused.
- `js/data/mock.js`: `createMockTransport({ state })` answers the same endpoints under same-origin `/mock` (so it never trips mixed-content on https Pages). `?mock=1` (also `&state=empty|loading|offline|down`); `config.json` `"demo": true` forces it (Pages).
- `js/ui/*`: `header.js`, `cards.js` (the four tiles), `charts.js` (bars, line, share bar), `profile.js` (dark mode, language, connections form), `popover.js` (prefix `st`), `dom.js`. `js/main.js`: config, mock switch, store, refresh every 60 s and on tab focus.
- `js/settings.js`: all `localStorage` keys start with `st-`.

## Data and settings

- Addresses and credentials only in `localStorage` (`st-kuma-url`, `st-kuma-slug`, `st-speed-url`, `st-speed-key`, `st-wud-url`, `st-dns-url`, `st-dns-user`, `st-dns-pass`). `config.json` (gitignored, template `config.example.json`) only holds default addresses and `dashboardUrl`/`demo`; never a key or password (served without login).
- Red is used only for down/offline.

## Endpoints used (NOT yet verified against running services)

No Kuma/Speedtest/WUD/AdGuard instance existed when this was written (NAS not built yet), so the payload shapes come from the projects' docs and memory. **Check each against the real service on the first go-live and fix `normalize.js` + `mock.js` together.**

- Uptime Kuma: `GET /api/status-page/<slug>` and `/api/status-page/heartbeat/<slug>` (needs a published status page with that slug; the login-protected API is not used).
- Speedtest Tracker: `GET /api/v1/results/latest` and `/api/v1/results?per_page=30` with `Authorization: Bearer <token>` (API token from the Speedtest Tracker user profile). `download`/`upload` are assumed to be bits per second (`toMbps`); verify.
- What's Up Docker: `GET /api/containers` (`updateAvailable`).
- AdGuard Home: `GET /control/stats` (Basic auth if set).
- All four need **CORS** for the dashboard origin or a reverse-proxy path on the dashboard origin; otherwise the tile shows "Offline". The tool tells https-dashboard-to-http-service (mixed content) apart (`insecure`).

## Tests

`node --test "tools/status/tests/*.test.mjs"` (normalizers, mock through the real sources, German dictionary: every `t()`/`tn()` string needs an entry, no unused ones) and `NODE_PATH=$(npm root -g) node scripts/check-tools.mjs status [--shots DIR]`.

## Header logo

The header logo is `launcherLogo()` from `tools/shared/launcher.js`: it opens the tool overview (Dashboard tile, favorites, all tools, list from the dashboard's `np-apps`). There is no separate Home/Back-to-Dashboard button; do not add one.

## Area charts

The fill under a line is always the shared gradient: `areaPath(svg, d, cls)` from `tools/shared/chart.js` (bundle.css `.m-area`, opaque at the top, transparent at the bottom). Only the colour is set here, via `--m-area` on the svg.
