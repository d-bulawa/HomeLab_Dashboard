# CLAUDE.md · Mace Health

Loaded when you work in `tools/health/`. Repo-wide rules (tokens only from `tools/design`, UI text English + German dictionary, `node scripts/check-tools.mjs health` before pushing) are in the root `CLAUDE.md`. Class prefix `hl-`, version in `js/version.js` (bump with `?v=` in `index.html`; shown bottom right as `.hl-verbadge`, hidden on phones). The title "Mace Health" is a literal English string, never `t()`.

Fitness and health tracker over Garmin Connect data. Three tabs (URL hash `#overview`, `#coach`, `#achievements`):

- **Overview:** week KPIs plus today's daily summary; recent workouts as cards on the left (pin button); body silhouette front/back on the right with a heatmap of muscle zones over 2/4/6 weeks (`hl-weeks`). Clicking a zone (figure or zone list; the list rows are the keyboard path) highlights the workouts of that period whose `zones[zone] >= ZONE_HIT` (0.3, `overview.js`) and fades the rest; the list grows to show every match, a pill above it names the count and clears the pick. The pick survives redraws for the page visit (module state).
- **Coach:** goal form → rule-based plan → `.ics` download for the calendar "Sport"; "Refine with AI" only when the backend reports `llm: true`, and it only adds a note (`hl-plan.note`), never replaces sessions. The goal chip "Custom Goal" (free text) is enabled only with `llm: true` (otherwise disabled with a hint): the backend's LLM writes the whole plan (`POST /api/coach/plan`), the tool cleans it with `normalizeCustomPlan` and stores it as `hl-plan.custom` (custom plans are not regenerated). Every session of a plan is a button that opens the exercise guide (`ui/session.js`, bottom sheet; centered on desktop): per exercise a start/end line figure, sets × reps, trained zones and three steps; runs/cardio/mobility get general tips (`KIND_TIPS`).
- **Achievements:** Garmin badges (earned and in progress), personal records, six-week totals, weeks-in-a-row streak, pinned workouts.

## Decisions (2026-12-06, from the user)

1. **Data path:** a small backend container `health-api` with the unofficial `python-garminconnect` (Garmin login with password/MFA happens once in the backend, its token store lives in the backend's data folder). **Not built yet**; the tool runs on `?mock=1` / `config.json` `"demo": true`. The Home Assistant Garmin integration was rejected: daily values only, no activity details for the heatmap.
2. **Calendar:** `.ics` download now (works offline and on Pages). Direct iCloud CalDAV and Garmin calendar writes come later through the backend (browser: CORS).
3. **Coach:** rule-based generator in the tool (`js/coach/plan.js`, deterministic) plus an optional LLM refinement through the backend (`POST /api/coach/refine`, key only in the backend).
4. Public Pages demo: yes, with sample data only.

## Structure

- `js/data/api.js`: `createClient({ url, key }, { transport, timeoutMs })` with `status`, `activities`, `badges`, `records`, `daily`, `refine`; `loadAll(client)` → `{ state, data }`, `state` = `ok | unconfigured | insecure | offline | auth | login | error | loading`. Activities decide the state; badges/records/daily are optional.
- `js/data/normalize.js` (pure, tested): Garmin payload → model. `typeOf(typeKey)` → `run | ride | swim | walk | hike | row | yoga | strength | cardio | other`. Activity: `{ id, name, type, start (local ISO without zone), minutes, km, kcal, avgHr, load, sets[{cat, reps, kg}], zones{zone: 0..1} }`. Also `totals`, `weekStart`, `weekStreak`.
- `js/data/muscles.js` (pure, tested): 12 `ZONES`, `TYPE_ZONES` (activity type → weights), `EXERCISE_ZONES` (Garmin exercise category → weights), `zonesOf`, `heat(activities, { now, days })` = minutes × weight with a 14-day half-life, levels 0..4 relative to the top zone.
- `js/data/mock.js`: fake backend under same-origin `/mock`, Garmin-shaped payloads, six weeks of training seeded by calendar day. `?state=empty|loading|offline|login`.
- `js/coach/plan.js` (pure, tested): `makePlan(input, baseline(activities))`. Goals `10k | muscle | weight | fitness`, 2–5 days (fixed weekday slots, key session at the weekend), 4/8/12 weeks, phases base/build/recovery (every 4th week)/final. Text is stored as `L(text, vars)` and translated at render/export with `tx()` from `i18n.js` (vars may be `L` themselves). Only the input is stored (`hl-plan`), the plan is regenerated (follows language and current baseline).
- `js/coach/exercises.js`: the exercise guide, keyed by the English exercise name used in `plan.js` (a test checks every plan exercise has an entry): `zones`, one or two `poses` (joint angles + hip position), `props` (dumbbell, bench, bar, cable … from `ui/figure.js`, injected by `useProps` so the module stays DOM-free) and three steps as `L()`. Adding an exercise to `plan.js` needs an entry here plus German strings.
- `js/ui/figure.js`: line-art man from a pose (forward kinematics, two-bone IK for hands/feet on targets), `exerciseFigure(ex, label)` draws start and end side by side (viewBox 240×150). Colours via `hl-fx-*` classes (tokens only). `js/ui/geom.js`: shared path helpers (`limb`, `oval`, `mirrorPath`) for `body.js` and `figure.js`.
- `js/coach/ics.js` (tested): RFC 5545, floating local times, CRLF, folding by UTF-8 octets, `X-WR-CALNAME:Sport`.
- `js/ui/*`: `header.js` (tabs in `m-center`, own row on phones), `overview.js`, `body.js` (gender-neutral front/back figures, simplified anatomy: the trunk outline includes a rounded deltoid cap so the shoulder zones sit inside it, upper arm starts under the deltoid, deltoid ends in a point on the outer upper arm, back plate = trapezius + latissimus, shoulder-blade lines; tapered `limb()` paths, left half mirrored by `mirrorPath`, silhouette drawn twice (outline layer, fill layer) so parts merge; muscle plates with `data-level` fills), `coach.js` (form draft survives redraws), `achievements.js`, `common.js` (activity card, state bodies), `profile.js`, `popover.js` (prefix `hl`), `dom.js` (icons).
- `js/settings.js`: `localStorage` keys `hl-api-url`, `hl-api-key`, `hl-weeks`, `hl-pins` (snapshots, survive the six-week window), `hl-plan`.

## Rules

- Backend address and token only in `localStorage`; `config.json` (gitignored, template `config.example.json`) only `apiUrl` default, `dashboardUrl`, `demo`. Never a Garmin password anywhere in the tool.
- Heatmap: neutral → `color-mix` of `--accent` → `--accent-deep`. **No red** (`--alert` only for backend errors).
- `tests/i18n.test.mjs` scans `t("…")`, `tn(…)`, `L("…")`, `ZONE_LABEL` and `LEVEL_LABEL`: a new label table shown via `t(variable)` must be added there.

## Planned backend API (health-api, NOT built, contract assumed)

All JSON, optional `Authorization: Bearer <hl-api-key>`, CORS for the dashboard origin (or a reverse-proxy path like `/health-api`). 401/403 → `auth`, 409 → `login` (no Garmin session).

| Endpoint | Wraps (python-garminconnect) | Notes |
|---|---|---|
| `GET /api/status` | – | `{ garmin: "ok" \| "login", llm: bool, version }` |
| `GET /api/activities?start=YYYY-MM-DD&end=YYYY-MM-DD` | `get_activities_by_date(start, end)` | raw list, newest first; for `strength_training` the backend merges `exerciseSets` from `get_activity_exercise_sets(id)` |
| `GET /api/badges` | `get_earned_badges()`, `get_in_progress_badges()` | `{ earned: [...], inProgress: [...] }` |
| `GET /api/records` | `get_personal_record()` | raw list |
| `GET /api/daily?date=` | `get_stats(date)` | raw object |
| `POST /api/coach/refine` | LLM of the backend | body `{ goal, focus, days, weeks, notes, baseline, lang, sessions[] }` → `{ note }` |
| `POST /api/coach/plan` | LLM of the backend | custom goal: body `{ goal (free text), days, weeks, start, time, baseline, lang }` → `{ plan: { weeks: [{ phase?, sessions: [{ date?, kind, title, minutes, detail, exercises?: [{ name, sets, reps, steps? }] }] }] }, note? }`; `kind` from `run ride swim walk hike row yoga strength cardio mobility other`, exercise names that match `EXERCISES` get the figure guide, others show their own `steps` |
| later | CalDAV (iCloud app-specific password in the backend), Garmin workout scheduling | for direct calendar sync |

## Garmin fields assumed and NOT yet verified

No Garmin account was reachable when this was written; shapes come from the library's examples and memory. **Check each against a real account when the backend exists and fix `normalize.js`, `muscles.js` and `mock.js` together.**

- Activity: `activityId`, `activityName`, `startTimeLocal` ("YYYY-MM-DD HH:MM:SS", local), `startTimeGMT`, `activityType.typeKey`, `duration` (s), `distance` (m), `calories`, `averageHR`, `activityTrainingLoad`.
- Exercise sets: `exerciseSets[].setType` (`ACTIVE`/`REST`), `repetitionCount`, `weight` (**assumed grams**), `exercises[].category` (e.g. `BENCH_PRESS`, `CURL`, `SQUAT`, `DEADLIFT`, `PULL_UP`; the names in `EXERCISE_ZONES` are guesses for some), `probability`.
- Badges: `badgeId`, `badgeName`, `badgeCategoryId` (icon mapping 1 run, 2 ride, 3 swim, 5 steps, 7 strength, 9 other: **guessed**), `badgeEarnedDate`, `badgeEarnedNumber`, `badgePoints`, `badgeProgressValue`, `badgeTargetValue`.
- Personal records: `typeId` → 1 fastest 1 km, 3 fastest 5 km, 4 fastest 10 km (value seconds), 7 longest run, 8 longest ride (value metres): **mapping guessed**; `prStartTimeLocalFormatted` / `prStartTimeGmtFormatted`.
- Daily (`get_stats`): `totalSteps`, `dailyStepGoal`, `restingHeartRate`, `bodyBatteryMostRecentValue`, `averageStressLevel`.

## Tests

`node --test "tools/health/tests/*.test.mjs"` (normalizers, heatmap, mock through the real client, plan generator, ics, German dictionary) and `NODE_PATH=$(npm root -g) node scripts/check-tools.mjs health [--shots DIR]`.

## Header logo

The header logo is `launcherLogo()` from `tools/shared/launcher.js`: it opens the tool overview (Dashboard tile, favorites, all tools, list from the dashboard's `np-apps`). There is no separate Home/Back-to-Dashboard button; do not add one.
