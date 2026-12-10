# CLAUDE.md · guns-api (Mace Guns backend)

Loaded when you work in `guns-api/`. Frontend: `tools/guns/CLAUDE.md`. Node 22 built-ins only, runs in stock `node:22-alpine` (compose service `guns-api`, port 8791, read-only, `./guns-api` → `/app`, `./guns-data` → `/data`, gitignored; through the gateway at `/guns-api`). Starts as root with only CHOWN/SETUID/SETGID, takes over `/data` for `GUNS_UID`/`GUNS_GID` (= PUID/PGID) and drops privileges. Never commit data or the data folder.

**Why its own service and not a family-api collection:** the data says what is owned and so what could be where. A separate container keeps rights (fixed list, write/read, readers without serials), data folder, backups and the encrypted volume apart from family/meals, and family-api has no per-user roles.

## Data layout
`book.json` (one document: `guns`, `accessories`, `ammo`, `bookings`, `sessions`, `targets`, `version`), `files/<sha256>.jpeg|png` (gun photos only, cleaned), `backups/<stamp>.json` (7 days all, then daily to 90 days, then monthly), `changes.jsonl` (who/when/summary, **no contents**). Files 0600, dirs 0700. Unused photos are removed (once an hour on save, when no backup refers to them, after a day). Encryption at rest = encrypted Synology shared folder (README, Dennis' decision 2026-12-10: volume level only, no app crypto); the key is never stored next to the data.

## API
`/api/health` (no auth), `whoami` (`{id, name, role}`), `book` (GET with ETag; PUT `{book, changes}` needs `If-Match`, 409 returns the current book), `files` (POST raw JPEG/PNG → `{id}`; GET `files/:sha256`), `backups` (GET, `POST backups/:id/restore`), `changes`. No `/api/summary` on purpose: not even counts go to the dashboard.

## Auth and rights
- `GUNS_AUTH=homeassistant`: the browser's own HA token is checked over the HA WebSocket (`auth/current_user`), then against the **fixed list** `GUNS_USERS` (`name-or-id:write|read`, comma separated; HA id matched first, then name; unknown role → read). Not listed → 403 `code: "not-listed"`. Empty list = nobody. **No emergency password.** `none` (dev/test only) takes the user from `X-Guns-User`, still checked against the list.
- `write`: everything incl. upload and restore. `read`: GET book and photos only; **readers get the book without `serial` and `permit`** (`restricted: true` on each gun). Rules in `access.mjs` (`parseUsers`, `roleOf`, `can`), UI mirror `tools/guns/js/model/access.js`.
- CORS: `GUNS_ALLOWED_ORIGINS` for direct access; an Origin whose host equals the request `Host` (gateway, same origin) is allowed without CORS headers.

## Validation (`validate.mjs`)
Every entry is rebuilt from a fixed field list; unknown fields are dropped, so there is **no way to store a storage place, safe code/location or key hiding place**. Ids `<prefix>_<6–20 [a-z0-9]>`, keys must equal ids, references checked (accessory → gun, booking → ammo/session, session → gun/ammo, target → session), dates ISO, quantities whole numbers (purchase/use > 0, correction ≠ 0), money in cents, limits in `LIMITS`. Competition-only fields are emptied for trainings.

## Photos (`images.mjs`)
Type sniffed from bytes (JPEG/PNG only, never SVG/GIF/WebP), all APP1–APP15 and COM segments (JPEG) or tEXt/zTXt/iTXt/eXIf/tIME/iCCP chunks (PNG) cut out, max 4096 px side, stored under the SHA-256 of the cleaned bytes. The tool already shrinks to 1600 px JPEG on a canvas (drops EXIF). **Target photos are never uploaded.**

## Settings
`GUNS_PORT` (8791), `GUNS_DATA_DIR`, `GUNS_AUTH`, `GUNS_HA_URL`, `GUNS_USERS`, `GUNS_ALLOWED_ORIGINS`, `GUNS_MAX_MB` (16), `GUNS_MAX_FILE_MB` (8), `GUNS_UID/GID`.

## Tests
`node --test guns-api/tests/server.test.mjs` (roles, field whitelist, references, EXIF/GPS removal from crafted JPEG/PNG, spawned server with a writer and a reader: 403s, 409, 428, readers without serials, log without contents, file modes).
