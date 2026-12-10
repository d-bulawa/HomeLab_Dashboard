# CLAUDE.md · Mace Home

Loaded when you work in `tools/home/`. Repo-wide rules (tokens only from `tools/design`, UI text English + German dictionary, `node scripts/check-tools.mjs home` before pushing) are in the root `CLAUDE.md`. Class prefix `hm-`, version in `js/version.js` (bump with `?v=` in `index.html`). The title "Mace Home" is a literal English string, never `t()`. Settings keys in `localStorage` start with `hm-`.

The home as a 3D model of the floor plan, with device buttons where the devices physically are (Home Assistant). Built in stages; **stages 1 (viewer) and 2 (editor) are done**, the rest is planned:

1. Viewer (done, 0.1.0): house from the data model in 3D, rotate/tilt/zoom (mouse, touch, keyboard), Top View / 3D, floor choice (one floor or all; floors below as ghost, upper floors as ghost on request), roof off by default, room names, Reset View, 2D fallback.
2. Editor (done, 0.2.0): plan picture or PDF page (drawing scale 1:n) → calibrate two points → trace walls (grid, right angles, corners and wall lines snap), doors/windows/passages on walls, rooms with name and colour, floor heights, add/delete floors, shell floors, move the plan picture to align floors over the ghost of the floor below; undo/redo, save to `home-api`; SVG/DXF import as a dashed wall proposal to confirm.
3. HA connection and devices (WebSocket API, entity list by area, place on the plan, live state). Mock and real over one transport interface.
4. Control (tap toggles, long press/popover for dimmer, colour, cover, climate, scenes, media; hold-to-confirm for locks/garage/alarm).
5. Rooms and overview (room cards, room actions, light glow, temperature colours, accessible list view).

## Structure

- `js/model/geometry.js` (pure, tested): wall frame, `cutWall(length, height, openings)` → solid boxes around doors/windows, polygon area/centroid/point-in-polygon, `labelPoint` (inside L-shaped rooms), `calibrate`/`imageToPlan`/`planToImage` (editor), `project(world, viewProjElements, w, h)` (overlay positions), `fitView` (2D).
- `js/model/house.js` (pure, tested): `normalizeHouse` (defaults, clamps openings into their wall, drops dangling references; never throws), `floorVisibility(house, sel, { showAbove })` → floor id → `solid | ghost | hidden`, bounds helpers, `roomAt`.
- `js/model/sample-house.js`: the self-drawn sample house (invented 11 × 9 m, ground floor, upper floor, attic with gable roof). The only house that may appear in the repo or the Pages demo.
- `js/view/scene3d.js`: three.js view. Walls of a floor are **one merged, vertex-coloured mesh** (light sides, dark cut top like a plan), rooms are `ShapeGeometry` tinted with the chart colours, windows are glass panes, roof built from the top floor's bounds. Renders **only on change** (controls `change`, data, resize, theme), never in a loop; `enableDamping` stays off for that reason. Pixel ratio capped at `MAX_PIXEL_RATIO` 1.75. `occluded(world)` raycasts against the solid wall meshes (dims overlays behind walls); the overlay runs it only when the camera rests (`data-moving` on the viewport while dragging). `webglcontextlost` → `onLost` → main switches to 2D with a notice and "Try 3D Again".
- `js/view/plan2d.js`: SVG top view with the same interface (fallback when `hasWebGL()` is false, the context is lost, or `?gl=0`). Shows one floor (with "All Floors" the lowest), walls cut at doors, glass lines at windows; drag pans, wheel/pinch zooms.
- `js/view/overlay.js`: HTML overlays (room names now, device buttons in stage 3) moved by `transform` to `project()`ed positions; `shown(item)` decides per item. Room names show only for the top solid floor and not under the roof.
- `js/view/colors.js`: colours read from the tokens at runtime (`--plan-*`, `--chart-*`), so dark mode and token changes apply to the 3D model; `recolor()` after a theme switch.
- `js/editor/ops.js` (pure, tested): snapping pipeline `snapPoint` (corner > wall line > right angle from the previous point > grid), `addWalls`, `moveCorner` (joined walls move together, openings re-clamped), `wallAt`, openings, rooms, floors, `shiftFloor`, `scaleFromRatio(renderScale, ratio)` (PDF points → metres), `createHistory` (undo/redo over snapshots; every op returns a new house).
- `js/editor/import.js` (pure, tested): `parseDXF` (LINE, LWPOLYLINE, POLYLINE/VERTEX, `$INSUNITS`, y flipped), `parseSVG` (line, polyline, polygon, rect, path M/L/H/V/Z; **transforms are ignored**), `proposeWalls` (parallel line pairs 5–60 cm apart → one wall with that thickness, single lines → 12 cm walls, short lines dropped), `placeAt`.
- `js/editor/picture.js`: images as they are; PDF pages rendered with **Mace PDF's vendored pdf.js** (`../../../pdf-editor/vendor/pdfjs/`, loaded only when a PDF is opened; keep that path working when pdf-editor changes), max 4096 px side, uploaded as PNG.
- `js/editor/editor.js`: the editor UI (SVG in plan metres, tools, side panel, floor row). Delete buttons arm on the first tap and act on the second (no `confirm()`). Keys: Enter ends a wall chain/room, Esc cancels, Delete removes the selection, Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y, arrows pan, +/- zoom. `window.__hm.editor` while editing.
- `js/data/store.js`: `createHttpStore({ base, token })` (Bearer = the user's HA token, `If-Match` versions, 409 → `StoreError("conflict")`, files fetched with the sign-in as object URLs) and `createMockStore()` (sample house, in memory; the demo saves only in the tab). Errors carry `code`: `unconfigured | insecure | offline | auth | conflict | error`.
- `js/ui/*`: `header.js` (brand, Top View/3D, Reset View, Edit Plan, avatar), `floors.js` (floor choice `m-floors`, chips Upper Floors / Roof), `profile.js` (dark mode, language, Connection: backend address `hm-api`, default `/home-api`, and HA token `hm-token`), `popover.js` (prefix `hm`), `dom.js` (icons). `js/main.js` wires it; `window.__hm` exposes `{ view, overlay, app }` for the browser tests.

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

## Sensitive data

The real floor plan, walls and device placements reveal the layout and the ways into the house. They never go under `tools/` or `images/` (served without login), never into the repo or the Pages demo. Storage: the backend `home-api` (`family-api/server.mjs` with `MACE_COLLECTION=home`, `./home-data`, gateway path `/home-api`, sign-in with the user's HA token). Dennis's plans (simplified PNG, architect PDF 1:50, vector, no DXF) and photos of the house are only in the project's upload folder; his ground floor (not theirs) becomes a shell floor.

## Design system additions

Tokens `--plan-ground`, `--plan-floor`, `--plan-wall`, `--plan-wall-cut`, `--plan-roof` (`tools/design/tokens.json`). Components in `bundle.css`: `.m-floors` (floor choice, `data-row` for one row), `.m-roomlabel` (`data-tint`, `data-behind`). Mirrored into the design system artifact.

## Vendor libraries (`vendor/`, fixed files, no CDN)

| Library | Version | Licence | Files |
|---|---|---|---|
| three.js | 0.187.0 (r187) | MIT (`vendor/three/LICENSE`) | `three.module.min.js`, `three.core.min.js`, `OrbitControls.min.js` |

The npm build ships no minified files any more: they were minified with esbuild 0.25 (`--minify --format=esm --legal-comments=inline`), the import in `three.module.min.js` points to `./three.core.min.js`, and `OrbitControls` (from `examples/jsm/controls/`) imports `./three.module.min.js` instead of the bare `three`. To update: `npm pack three`, repeat those three steps, run the tests. `check-tools.mjs` skips `vendor/`.

## Tests and measurements

- `node --test "tools/home/tests/*.test.mjs"`: geometry, model, sample house, editor ops, DXF/SVG import, German dictionary (also the strings in the editor's `TOOLS`/`HINT` and main's `LOAD_ERRORS` tables).
- `NODE_PATH=$(npm root -g) node tools/home/tests/browser.mjs [--shots DIR]`: WebGL in Chromium with SwiftShader (software rendering), labels per floor, keyboard, roof, Top View, lost context → 2D, `?gl=0` on a phone in dark mode, phone fit; editor: walls, door, undo/redo, room with name, picture + calibrate, a generated PDF page at 1:50 (10.50 m wide), a generated DXF double line → one 30 cm wall, save, new floor in the viewer, phone layout, shell floor.
- `NODE_PATH=$(npm root -g) node scripts/check-tools.mjs home --shots DIR`: shared lint + smoke test.
- Measured 2026-12-10 (stage 1, sample house, SwiftShader in the container, 1280×800): 9 draw calls, 688 triangles for one floor; one camera step incl. render and overlay update about 16 ms. Real phone/tablet numbers and the 100-button check follow with stage 3.
