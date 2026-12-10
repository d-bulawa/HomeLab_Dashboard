# CLAUDE.md · Mace Home

Loaded when you work in `tools/home/`. Repo-wide rules (tokens only from `tools/design`, UI text English + German dictionary, `node scripts/check-tools.mjs home` before pushing) are in the root `CLAUDE.md`. Class prefix `hm-`, version in `js/version.js` (bump with `?v=` in `index.html`). The title "Mace Home" is a literal English string, never `t()`. Settings keys in `localStorage` start with `hm-`.

The home as a 3D model of the floor plan, with device buttons where the devices physically are (Home Assistant). Built in stages; **stages 1–5 are done** (viewer, editor, HA devices, control, rooms); optional later work is listed at the end:

1. Viewer (done, 0.1.0): house from the data model in 3D, since 0.6.0 a fixed 3/4 view that turns in 90° steps, pan and zoom (mouse, touch, keyboard), Top View / 3D, floor choice (one floor or all; floors below as ghost, upper floors as ghost on request), roof off by default, room names, Reset View, 2D fallback.
2. Editor (done, 0.2.0): plan picture or PDF page (drawing scale 1:n) → calibrate two points → trace walls (grid, right angles, corners and wall lines snap), doors/windows/passages on walls, rooms with name and colour, floor heights, add/delete floors, shell floors, move the plan picture to align floors over the ghost of the floor below; undo/redo, save to `home-api`; SVG/DXF import as a dashed wall proposal to confirm.
3. HA connection and devices (done, 0.3.0): WebSocket client with an exchangeable transport (real WebSocket or the mock HA), device buttons `.m-device` with live state over the plan, tap toggles lights/switches/scenes (state only from HA, rejection → toast), everything else opens the details, problems visible (no connection, auth, offline, unknown or unavailable entity), editor tool Device (entity list by HA area, searchable, or a typed entity id; tap to place, label, icon, height, drag, delete), link to Home Assistant in the header and the profile.
4. Control (done, 0.4.0): tap toggles; long press (touch), right click or the context menu key open the details with the controls: switch, brightness, colour temperature, colour (native colour well → `rgb_color`), blind position and Up/Stop/Down, thermostat target ± and mode, scene/script Activate, media play/pause and volume; **hold-to-confirm** (`.m-hold`, 1.2 s, pointer or held Space/Enter) for locks, garage doors and the alarm, which never act on a tap; a lock or alarm that needs a code only points to HA. Every control shows HA's state; a sent value is `data-pending` until HA's state event redraws the popover; rejections show inline (`m-notice` error) and as a toast.
5. Rooms and overview (done, 0.5.0): room names are buttons with the room temperature and open the room popover (facts: temperature, humidity, lights on, windows/doors open, presence; Lights Off; device rows with a switch); rooms with a light on glow (floor mixed with `--accent-from`); chip Temperature colours room floors by band (`cold` blue `--chart-3`, `cool` `--chart-7`, `ok` neutral, `warm` `--accent-from`, `hot` `--accent-deep`; never red); status chips "n Windows Open" (warn dot) and "n Lights On" open the list; view switch Top View / 3D / **List**: every floor, room and device as cards and rows (keyboard and screen reader friendly, focus kept across live updates).

## Structure

- `js/model/geometry.js` (pure, tested): wall frame, `cutWall(length, height, openings)` → solid boxes around doors/windows, polygon area/centroid/point-in-polygon, `labelPoint` (inside L-shaped rooms), `calibrate`/`imageToPlan`/`planToImage` (editor), `project(world, viewProjElements, w, h)` (overlay positions), `fitView` (2D).
- `js/model/house.js` (pure, tested): `normalizeHouse` (defaults, clamps openings into their wall, drops dangling references; never throws), `floorVisibility(house, sel, { showAbove })` → floor id → `solid | ghost | hidden`, bounds helpers, `roomAt`.
- `js/model/sample-house.js`: the self-drawn sample house (invented 11 × 9 m, ground floor, upper floor, attic with gable roof). The only house that may appear in the repo or the Pages demo.
- `js/view/scene3d.js`: three.js view. **Camera (0.6.0, Dennis: no free rotation, a 3/4 view that turns to all four sides, style like Xiaomi Home 3D):** one `OrthographicCamera`, elevation `ISO_TILT` 50° (true isometric 35° hid too much behind the walls), azimuth `π/4 + quarter·π/2`; `turn(±1)` animates 90° in `TURN_MS` 420 ms (instant with reduced motion); OrbitControls only pan and zoom (`enableRotate` false, one finger / left mouse pans). `fit()` sizes the frustum so the house fits at all four azimuths (turning does not zoom). Keys: Left/Right turn, Shift+arrows or Up/Down pan, +/− zoom; in the top view arrows pan. Look: walls of a floor are **one merged, vertex-coloured mesh** (light sides, top `colors.wallTop`), rooms are extruded slabs (`SLAB` 0.18 m) tinted with the chart colours; a floor without rooms gets one slab from `wallLoop(floor)` (closed wall chain) or its bounding box. One sun (`DirectionalLight`, PCF soft shadows) plus a hemisphere light; **shadows fall only on the `ShadowMaterial` ground plane** (receiving them inside greyed out the room colours). Windows are glass panes, roof built from the top floor's bounds. Renders **only on change** (controls `change`, turn animation, data, resize, theme), never in a loop; `enableDamping` stays off for that reason. Pixel ratio capped at `MAX_PIXEL_RATIO` 1.75. `occluded(world)` raycasts along the view direction against the solid wall meshes (dims overlays behind walls); the overlay runs it only when the camera rests. `webglcontextlost` → `onLost` → main switches to 2D with a notice and "Try 3D Again".
- `js/view/overlay.js`: DOM overlays projected onto the view; device buttons whose points land on the same spot (the 3/4 view stacks a ceiling light over a wall thermostat) are pushed apart by `declutter` (box overlap, 4 passes; widths read only when the camera rests).
- House file (editor, floor panel "House File"): "Load House File" reads a `.json` house (normalized, undoable, then Save stores it in home-api), "Save as File" downloads `mace-home.json`. Dennis's real house is such a file and lives **only** in the private project files, never in the repo.
- `js/view/plan2d.js`: SVG top view with the same interface (fallback when `hasWebGL()` is false, the context is lost, or `?gl=0`). Shows one floor (with "All Floors" the lowest), walls cut at doors, glass lines at windows; drag pans, wheel/pinch zooms.
- `js/view/overlay.js`: HTML overlays (room names now, device buttons in stage 3) moved by `transform` to `project()`ed positions; `shown(item)` decides per item. Room names show only for the top solid floor and not under the roof.
- `js/view/colors.js`: colours read from the tokens at runtime (`--plan-*`, `--chart-*`), so dark mode and token changes apply to the 3D model; `recolor()` after a theme switch. `roomColor(palette, room, shade, tempMode)` for both views; views have `shade(Map key → { glow, level }, tempMode)` (3D recolours the room materials in place, no rebuild). main.js recomputes the summaries once per animation frame after state events.
- `js/editor/ops.js` (pure, tested): snapping pipeline `snapPoint` (corner > wall line > right angle from the previous point > grid), `addWalls`, `moveCorner` (joined walls move together, openings re-clamped), `wallAt`, openings, rooms, floors, `shiftFloor`, `scaleFromRatio(renderScale, ratio)` (PDF points → metres), `createHistory` (undo/redo over snapshots; every op returns a new house).
- `js/editor/import.js` (pure, tested): `parseDXF` (LINE, LWPOLYLINE, POLYLINE/VERTEX, `$INSUNITS`, y flipped), `parseSVG` (line, polyline, polygon, rect, path M/L/H/V/Z; **transforms are ignored**), `proposeWalls` (parallel line pairs 5–60 cm apart → one wall with that thickness, single lines → 12 cm walls, short lines dropped), `placeAt`.
- `js/editor/picture.js`: images as they are; PDF pages rendered with **Mace PDF's vendored pdf.js** (`../../../pdf-editor/vendor/pdfjs/`, loaded only when a PDF is opened; keep that path working when pdf-editor changes), max 4096 px side, uploaded as PNG.
- `js/editor/editor.js`: the editor UI (SVG in plan metres, tools, side panel, floor row). Delete buttons arm on the first tap and act on the second (no `confirm()`). Keys: Enter ends a wall chain/room, Esc cancels, Delete removes the selection, Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y, arrows pan, +/- zoom. `window.__hm.editor` while editing.
- `js/ha/client.js`: `createHaClient({ url, token, transport, onStatus, onStates })` → `connect/close/status/user/states/call/registry`. Status `unconfigured | insecure | connecting | ready | auth | offline`; reconnects with backoff (1, 3, 8, 20, 60 s) and resubscribes; `auth_invalid` stops retrying. `applyEntities` handles the compressed `subscribe_entities` events (`a` full, `c` with `+`/`-`, `r` removed). `normalizeRegistry` → areas, entity → area (own or its device's), names, hidden.
- `js/ha/mock.js`: fake HA as a transport (`createMockHa({ mode, stress })`): 38 sample entities (incl. a garage door) in 11 areas, `mockDevices()` placements for the sample house, `stressDevices(n)` for `?devices=n`. `?ha=offline|auth|slow`. `switch.broken_plug` rejects every call, `sensor.attic_temperature` is unavailable, `light.removed_lamp` is placed but unknown to HA. Services implemented: toggle/turn_on/turn_off, light brightness/colour, cover position/open/close/stop, climate temperature/mode, lock, alarm arm/disarm, media play/pause/volume, scene.
- `js/ha/entities.js` (pure, tested): `kindOf` (domain + device_class), `defaultIcon`, `ICONS`/`ICON_NAMES`, `isCritical` (lock, alarm, garage: never on a single tap), `tapAction`, `displayState` (on, value text, problem, alert), `stateWord`, `roomForArea` (HA area name ↔ room name), `groupByArea`, `PLACEABLE` domains, `controlsFor(id, entity)` (control descriptors from domain, `supported_color_modes`, `supported_features` bits, `hvac_modes`, `code_format`/`code_arm_required`) and `serviceFor(id, control, value)` → `{ domain, service, data }`, colour helpers.
- `js/ha/devices.js`: the viewer's device buttons (built once per placement, repainted on state events only for the changed entities; `data-busy` until HA's new state arrives, at most 8 s). Devices show only for the top solid floor and not under the roof, like room names; behind walls dimmed.
- `js/ui/details.js`: device popover (sheet on phones): state, problem explanation, controls, area, last change, entity id; live while open, but no redraw while a control is pressed (applied on release) and focus returns to the same `data-ctl` control after a redraw.
- `js/model/rooms.js` (pure, tested): `summaries(house, states)` puts each placed device into the room under its point (`roomAt`) and sums per room (lights, lightsOn, temp mean of sensors and thermostats, humidity, windowsOpen, doorsOpen, presence, alerts, level); devices outside every room are `unplaced`. `tempLevel(°C)`.
- `js/ui/rooms.js`: `openRoom` (room popover, live), `renderList` (list view), `deviceRow`, `lightsOff` (one `light.turn_off` with the room's lights as target).
- `js/ui/controls.js`: draws `controlsFor()` descriptors, sends via `serviceFor()`, `holdButton()`.
- `js/data/store.js`: `createHttpStore({ base, token })` (Bearer = the user's HA token, `If-Match` versions, 409 → `StoreError("conflict")`, files fetched with the sign-in as object URLs) and `createMockStore()` (sample house, in memory; the demo saves only in the tab). Errors carry `code`: `unconfigured | insecure | offline | auth | conflict | error`.
- `js/ui/*`: `header.js` (brand, Top View/3D, Reset View, Edit Plan, avatar), `floors.js` (floor choice `m-floors`, chips Upper Floors / Roof), `profile.js` (dark mode, language, link to HA, Connection: backend address `hm-api`, default `/home-api`, HA address `hm-ha-url`, HA token `hm-token`; config.json may give `haUrl`/`homeApi` defaults, never a token), `popover.js` (prefix `hm`), `dom.js` (icons). `js/main.js` wires it; `window.__hm` exposes `{ view, overlay, app }` for the browser tests.

## Data model (plan metres, x right, y down)

```
{ v: 1, name,
  floors: [{ id, name, elevation, height, wallHeight,
             walls: [{ id, a: [x, y], b: [x, y], thickness, height? }],
             openings: [{ id, wall, kind: door|window|passage, offset (centre from a), width, height, sill }],
             rooms: [{ id, name, polygon: [[x, y]…], tint 0–7 }],
             roof?: { kind: "gable", axis: x|y, rise, overhang },
             shell?: true,             // not our floor: outer walls only, neutral, not in the floor choice
             plan?: { file, name, width, height, scale (m/px), origin [x, y], rotation, opacity, ratio?, renderScale? } }],
  devices: [{ id, entity, floor, at: [x, y], z, icon, label }],
  files: { [id]: { id, name, type } } }
```
World axes in 3D: plan x → x, plan y → z, height → y. Wall boxes at the wall's ends reach half a thickness past the end point, so corners close.

## Home Assistant (unverified against a real HA)

The browser talks to HA directly over its WebSocket API (`wss://<ha>/api/websocket`), signed in with the user's long-lived token. WebSocket has no CORS, so no proxy is needed; a backend proxy would only add a second place that holds tokens. HA's address only in `hm-ha-url` (never in the repo; Dennis's is a Tailscale ts.net https address). Rights come from HA: each person uses their own token (best a non-admin HA user); `list_for_display` and `area_registry/list` should work for non-admins (from HA's source, not tried). **Unverified until go-live**: the message shapes listed at the top of `ha/client.js`, the `list_for_display` keys (`ei`, `ai`, `di`, `en`, `hb`), which device classes Dennis's devices report, and whether a non-admin user may call every service used here.

## Sensitive data

The real floor plan, walls and device placements reveal the layout and the ways into the house. They never go under `tools/` or `images/` (served without login), never into the repo or the Pages demo. Storage: the backend `home-api` (`family-api/server.mjs` with `MACE_COLLECTION=home`, `./home-data`, gateway path `/home-api`, sign-in with the user's HA token). Dennis's plans (simplified PNG, architect PDF 1:50, vector, no DXF) and photos of the house are only in the project's upload folder; his ground floor (not theirs) becomes a shell floor.

## Design system additions

Tokens `--plan-ground`, `--plan-floor`, `--plan-wall`, `--plan-wall-cut`, `--plan-roof` (`tools/design/tokens.json`). Components in `bundle.css`: `.m-floors` (floor choice, `data-row` for one row), `.m-roomlabel` (`data-tint`, `data-behind`), `.m-device` (device button: `.m-device-ico`, `.m-device-val`, `data-on|problem|alert|behind|busy|compact|selected`), `.m-slider` (range input, fill via `--v`, `data-pending`), `.m-hold` (hold-to-confirm, `data-holding`, `--hold-ms`), `.m-roomlabel[data-interactive]` with `.m-roomlabel-val`. Mirrored into the design system artifact.

## Vendor libraries (`vendor/`, fixed files, no CDN)

| Library | Version | Licence | Files |
|---|---|---|---|
| three.js | 0.187.0 (r187) | MIT (`vendor/three/LICENSE`) | `three.module.min.js`, `three.core.min.js`, `OrbitControls.min.js` |

The npm build ships no minified files any more: they were minified with esbuild 0.25 (`--minify --format=esm --legal-comments=inline`), the import in `three.module.min.js` points to `./three.core.min.js`, and `OrbitControls` (from `examples/jsm/controls/`) imports `./three.module.min.js` instead of the bare `three`. To update: `npm pack three`, repeat those three steps, run the tests. `check-tools.mjs` skips `vendor/`.

## Tests and measurements

- `node --test "tools/home/tests/*.test.mjs"`: HA client against the mock (states, call, rejection, auth, offline, reconnect), entity logic, device ops, geometry, model, sample house, editor ops, DXF/SVG import, German dictionary (also the strings in the editor's `TOOLS`/`HINT` and main's `LOAD_ERRORS` tables).
- `NODE_PATH=$(npm root -g) node tools/home/tests/browser.mjs [--shots DIR]`: WebGL in Chromium with SwiftShader (software rendering), labels per floor, keyboard, roof, Top View, lost context → 2D, `?gl=0` on a phone in dark mode, phone fit; editor: walls, door, undo/redo, room with name, picture + calibrate, a generated PDF page at 1:50 (10.50 m wide), a generated DXF double line → one 30 cm wall, save, new floor in the viewer, phone layout, shell floor; devices: live state, tap, rejection toast, lock opens details, missing/unavailable, `?ha=auth|offline` notices, placing from the entity list, the 100-button timing; control: right click → brightness slider (focus kept), thermostat +, lock short press ignored / held 1.2 s unlocks / held Space locks, inline rejection, phone long press → sheet with blind position (German); rooms: status chip counts, label temperature, room popover facts, Lights Off, temperature colours, list view with a switch toggled by Space and focus kept, phone 2D + list in dark mode.
- `NODE_PATH=$(npm root -g) node scripts/check-tools.mjs home --shots DIR`: shared lint + smoke test.
- Measured 2026-12-10 (stage 1, sample house, SwiftShader in the container, 1280×800): 9 draw calls, 688 triangles for one floor; one camera step incl. render and overlay update about 16 ms.
- Measured 2026-12-10 (0.6.0, iso view, SwiftShader): camera step about 45–65 ms at 1280×800 with soft shadows, 20–30 ms at 390×844, 124 buttons in view.
- Measured 2026-12-10 (stage 3, SwiftShader in the container): 123 device buttons in view on the ground floor (`?devices=100`): one camera step incl. render and overlay update 28 ms at 1280×800, 16 ms at 390×844; repainting all buttons about 1 ms. A real phone is still to be measured (Dennis's iPhone/iPad).

## Optional later work (stage 6, not built)

- Measure on Dennis's iPhone/iPad (numbers above are SwiftShader in a container).
- Areas from HA as a hint when drawing rooms; room ↔ area mapping stored per room instead of by name.
- History sparkline in the device details (HA `history/stream`), energy view.
- Alarm/lock codes in the tool (today: only HA's own UI), garage with a camera snapshot.
- Glow from the real light colour (`hs_color`), per-light light cones.
- Floors with a stair opening; non-gable roofs; DWG via a converter (only PDF exists today).

