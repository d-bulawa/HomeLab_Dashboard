# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A configuration-only repo (no build, lint or test tooling) for a [Homepage](https://gethomepage.dev) v2.x dashboard (`ghcr.io/gethomepage/homepage`) running in Docker. YAML comments and the README are in German; dashboard-visible text in the YAML files (group names, descriptions, widget labels) is English because English is the default UI language, with German provided by the `I18N.de` dictionary in `custom.js`. Keep that split. `README.md` has the full setup/go-live runbook.

## Commands

```bash
cp .env.example .env          # then fill in secrets/URLs (.env is gitignored)
docker compose up -d
docker compose logs -f homepage
docker compose logs dockerproxy   # when container status is empty
docker compose down
```

Dashboard at http://localhost:3000. Edits to `config/*.yaml`, `custom.css` and `custom.js` are picked up by reloading the page (refresh icon bottom right); no container restart needed. Changes to `docker-compose.yml` or `.env` need `docker compose up -d`.

## Architecture

- **One compose file, two environments.** Staging (Windows Docker Desktop) and live (Synology DS225+) differ *only* in `.env`; never fork `docker-compose.yml` per environment. Compose runs `homepage` plus a read-only `dockerproxy` (tecnativa socket proxy, `CONTAINERS=1`, `POST=0`); `config/docker.yaml` points the docker host `nas` at `dockerproxy:2375`.
- **Secrets/URLs only via `.env`.** YAML files reference `{{HOMEPAGE_VAR_*}}`; never hard-code URLs or tokens. A variable missing from `.env` stays as literal `{{...}}` and breaks YAML parsing (especially `widgets.yaml`), so every variable in `.env.example` must be set, even with dummy values. When adding a new variable, add it to `.env.example` too.
- **Service cards** live in `config/services.yaml` (groups → cards with `widget`), compact link rows in `config/bookmarks.yaml` (group `Admin`). Group order and columns are defined in `config/settings.yaml` `layout:` and must use the same group names as the YAML files. Cards within each group (and the Admin bookmarks) are kept in alphabetical order; YAML order is display order. The `GO-LIVE` block in `services.yaml` (NAS & Docker) is commented out until the NAS exists. NAS containers register their own cards via `homepage.*` labels in their own compose files (see README).
- **`settings.yaml` must not set `theme:`**, otherwise the dark-mode switch in the profile menu (`custom.js`) stops working.
- **Look and extra UI are injected, not built in.**
  - `config/custom.css` overrides Homepage's `theme-slate` palette via RGB tokens per mode (`:root` = light, `html.dark` = dark), then adds card/header/favorites styling. Accent/background tokens are at the top of the file. It is publicly readable without login: no URLs or secrets in it.
  - `config/custom.js` (single IIFE with a `CONFIG` block at the top) scrapes Homepage's rendered React DOM (`li.service[data-name]`, `#information-widgets`, `#theme`) and adds the fixed header (brand + date/time subtitle, section tabs with scrollspy and hamburger overflow via `layoutTabs`, weather pill, expanding search, alerts and profile buttons), favorites bar and card images in its own `#np-*` nodes. It only reads/marks Homepage's DOM and never restructures it. It uses a `MutationObserver` to re-apply after React re-renders; Homepage upgrades can break these selectors.
  - Favorites are stored per browser in `localStorage` (`np-favorites`), matched by exact service name; renaming a service in the YAML silently drops it from favorites. `CONFIG.defaultFavorites` is the shared starting set. The order is the array order and is changed by drag and drop (Pointer Events; mouse always, touch only in edit mode, Alt+arrows on the keyboard). Favorite tiles and hero backgrounds take their gradient from `CONFIG.toolColors` (fallback: orange/amber derived from the name).
  - The profile popover (avatar button) holds the dark-mode switch and the EN/DE language switch (`CONFIG.defaultLang`, stored in `np-lang`). `custom.js` translates Homepage-rendered text by rewriting text nodes (`nodeValue` only) via `I18N.de` (exact English text → German) and replaces Homepage's datetime widget with its own `#np-clock`, which is the header subtitle (short format on phones); the now-empty `#information-widgets` row is collapsed by `collapseInfoRow`. New English text in `services.yaml`/`bookmarks.yaml` needs a matching `I18N.de` entry. Group names in `settings.yaml` `layout:` must match the (English) names in the YAML files. Drag and drop of favorite tiles only works in edit mode.
  - Header details: the weather pill is built from Homepage's openmeteo widget DOM (icon svg + number) and that widget is hidden via `body.np-has-weather`; the bell dot comes from service status tags (`.bg-rose-500` offline, `.bg-orange-400` slow). Red (`--red`) is reserved for alerts: no red tool gradients or buttons. `--header-h` is set from the real header height by JS.
  - Header logo: `images/logo.png` is a transparent square centered on the logo's circle (side = 1.2065 × circle diameter); `.np-logo` sizes the circle to the height of title + greeting via the `--np-t/--np-s/--np-gap` variables on `.np-brand`, so change text sizes through those variables. Falls back to an orange tile if the file is missing.
  - KPI highlight: `CONFIG.kpiFlags` maps card → { KPI label → flag KPI label } (English original labels). The flag box (e.g. Games → "New" = `new_count`) is hidden and, when its value is > 0, the target box ("Free now") gets `data-np-hot` (orange fill). Keep those labels in `services.yaml` in sync.
  - Default theme is `CONFIG.defaultTheme` (light), applied once per browser; bump `CONFIG.themeInitKey` to force it again.
- **Card images:** `images/tiles/<slug>.{png,jpg,webp,svg}` where slug = lowercase name with special chars → `-` (`FRITZ!Box 7690` → `fritz-box-7690`). Screenshots take precedence over the `.svg` placeholders; `_placeholder.svg` is the fallback; exceptions go in `CONFIG.tileImages`. Static files in `images/` are likely served without login, so no screenshots containing credentials.
- **Favorite tile icons:** tiles are square; `CONFIG.favIcons` (name → file) maps to white-on-alpha PNGs in `images/fav-icons/`, drawn as a CSS mask (`.np-fav-card.np-has-icon::after`, 30° rotated, cropped top right). Keep this folder separate from `images/tiles/`, whose files are picked up as card hero images by slug.
- **Docker-mounted dirs:** `./config` → `/app/config`, `./images` → `/app/public/images`, `./icons` → `/app/public/icons`, `./tools` → `/app/public/tools` (served without login).
- **Own tools (`tools/`):** standalone pages served at `/tools/<name>/` on the dashboard's origin, so they share `localStorage` with it (language `np-lang`, theme `theme-mode`). Plain HTML/CSS/JS ES modules, no build. They link `tools/design/tokens.css` (compiled from the design system's `tokens.json`) and `tools/design/bundle.css` (verbatim copy of its `components/bundle.css`); keep both in sync with the design system and `config/custom.css`. Tool CSS uses only those tokens. UI text English with an `I18N`-style German dictionary.
- **Music Player (`tools/music-player/`):** Music Assistant client over its WebSocket API (`/ws`, `auth` command with a long-lived token, `{message_id, command, args}`, partial results concatenated, events after auth). Modules: `js/data/client.js` (interface + normalized shapes), `ma-client.js` (real), `mock-client.js` + `mock-library.js` (`?mock=1&state=empty|loading|offline|nocover|noartist`), `ratings.js` (stars: `HaRatingStore` per Home Assistant user via `frontend/get_user_data`/`set_user_data` key `mace_music_ratings`, else `LocalRatingStore` in `localStorage` `mp-ratings`; Music Assistant has only favorite), `ha.js` (minimal HA WebSocket client: current user, person picture for the avatar, user data), `net.js` (URL or same-origin path → http/ws base, mixed-content check), `js/state.js` (store, persisted `mp-*` keys), `js/ui/*` (header, library with virtualized grouped list, queue, playback, popovers/sheets, menus, slider), `js/main.js` (wiring). Connection: URLs/tokens from the in-page form (`localStorage` `mp-ma-url`/`mp-ma-token`, `mp-ha-url`/`mp-ha-token`; the HA token is the user's own and is never read from `config.json`) or `config.json` (gitignored; `config.example.json` is the template). Never commit a token. Test UI changes with Playwright against `?mock=1` in light/dark, desktop/phone.

## Design system

The visual language of this dashboard (tokens, components, tool gradients, rules such as "red only for alerts") is published as a Design System artifact: https://claude.ai/artifact/J7wt6YkRKSU25Rg1sa4UC2 (private, readable by the owner's sessions). Before building or restyling any UI for a tool, read its `project/README.md` and `project/tokens.json` (use the Artifact `read` action with those paths) and link its `components/bundle.css` classes (`m-*`) instead of restyling. `config/custom.css` is the live implementation for Homepage and the source of the token values: when you change a token there (colors, radii, shadows, type), update `project/tokens.json` in the design system too, and vice versa.

## Gotchas

- `HOMEPAGE_ALLOWED_HOSTS` must contain the exact host:port used to open the dashboard, otherwise "Host validation failed".
- Home Assistant widget templates in `services.yaml` depend on entity IDs from the user's HA instance (`sensor.games_summary`, `update.studio_code_server_update`, ...); wrong IDs render as 0/"Nein"/"–" rather than erroring.
- The built-in login has no rate limit: the dashboard is meant for LAN/VPN only, never port-forwarded or exposed via Tailscale Funnel.
- DSM widget must use `http://…:5000` (self-signed HTTPS on 5001 fails).
