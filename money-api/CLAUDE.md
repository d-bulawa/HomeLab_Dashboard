# CLAUDE.md · money-api (Mace Money backend)

Loaded when you work in `money-api/`. Frontend: `tools/money/CLAUDE.md`. Node 22 built-ins only, runs in stock `node:22-alpine` (compose service `money-api`, port 8789, read-only, `./money-api` → `/app`, `./money-data` → `/data`, gitignored). Starts as root with only CHOWN/SETUID/SETGID, takes over `/data` for `MONEY_UID`/`MONEY_GID` (= PUID/PGID) and drops privileges. Never commit data or the data folder.

## Data layout
`accounts/<id>.json` (meta, shares, transactions, statements, version), `backups/<id>/` (7 days all, then daily to 90 days, then monthly), `trash/` (deleted accounts), `users.json`, `changes.jsonl` (who/what/when, **no contents**). Files 0600, dirs 0700. Encryption at rest = encrypted Synology shared folder (README); the key is never stored next to the data.

## API
`/api/health` (no auth; `{auth}`), `whoami`, `users`, `accounts` (GET/POST), `accounts/:id` (GET/PATCH/DELETE), `accounts/:id/data` (PUT, needs `If-Match` version, 409 returns the current doc), `accounts/:id/shares` (PUT, owner only), `accounts/:id/backups`, `backups/:bid/restore`, `changes`.

## Auth and rights
- `MONEY_AUTH=homeassistant`: the browser's own HA token is validated over the HA WebSocket (`auth/current_user`); user key = lower-case HA user id; `MONEY_HA_USERS` optionally restricts users. **No emergency password.** `none` (dev/test only) takes the user from `X-Money-User`.
- Roles: `owner` / `edit` / `read` (`access.mjs`: `roleOf`, `can`, `checkShares`). A stranger gets **404, never 403**. Editors cannot change owner or shares through the data route. Rights are enforced here; `tools/money/js/model/access.js` is only a UI mirror (parity test `tools/money/tests/access.test.mjs`).
- Validation in `validate.mjs` (`checkMeta`, `checkTxn`, `checkData`, `LIMITS`): amounts are integers (cents), dates ISO, currency per account. A booking may carry `link { src, id, title }` (Paperless document, cut to 20/40/120 characters, dropped when it has no id) and a `note` (≤300); no URL is stored, the tool builds it from the user's own Paperless address.

## Settings
`MONEY_PORT` (8789), `MONEY_DATA_DIR`, `MONEY_AUTH`, `MONEY_HA_URL`, `MONEY_HA_USERS`, `MONEY_ALLOWED_ORIGINS` (CORS), `MONEY_MAX_MB` (32), `MONEY_UID/GID`.

## Dashboard KPIs
`GET /api/summary` (auth like every route): `{accounts, transactions, latest}` over the accounts the caller may see, for the dashboard card KPIs (Homepage `customapi` with `HA_TOKEN`). Counts and the newest booking date only, never amounts, names or IBANs.

## Tests
`node --test money-api/tests/rights.test.mjs` (spawns a server with several users).
