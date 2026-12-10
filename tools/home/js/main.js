// Entry point: loads the house (sample house with ?mock=1 or config "demo"), picks the view (three.js, or
// the 2D SVG plan when WebGL is missing, lost or ?gl=0), and keeps the HTML overlays (room names, later
// the device buttons) on their projected positions.

import { initLang, initTheme, applyTheme, t } from "./i18n.js";
import * as S from "./settings.js";
import { VERSION } from "./version.js";
import { normalizeHouse, floorVisibility, roomLabelPoint } from "./model/house.js";
import { SAMPLE_HOUSE } from "./model/sample-house.js";
import { hasWebGL, createScene3D } from "./view/scene3d.js";
import { createPlan2D } from "./view/plan2d.js";
import { createOverlay } from "./view/overlay.js";
import { h, clear, iconButton } from "./ui/dom.js";
import { closePopover } from "./ui/popover.js";
import { mountHeader } from "./ui/header.js";
import { floorPanel } from "./ui/floors.js";

const params = new URLSearchParams(location.search);
const MOCK_PARAM = params.get("mock") === "1";
const FORCE_FLAT = params.get("gl") === "0";

async function loadConfig() {
  if (MOCK_PARAM) return {};
  try {
    const res = await fetch("./config.json", { cache: "no-store" });
    return res.ok ? await res.json() : {};
  } catch { return {}; }
}

async function start() {
  initLang();
  initTheme();
  document.body.append(h("div", { class: "hm-verbadge", "aria-hidden": "true", title: `Mace Home ${VERSION}` }, `v${VERSION}`));
  const config = await loadConfig();
  const mock = MOCK_PARAM || config.demo === true;
  const root = document.getElementById("app");

  // Until the backend exists (stage 2), only the sample house can be shown.
  const house = mock ? normalizeHouse(SAMPLE_HOUSE) : null;

  const state = {
    floor: S.get("floor") || house?.floors[0]?.id || "all",
    mode: S.get("view") === "top" ? "top" : "3d",
    roof: false,
    showAbove: false,
  };
  if (house && state.floor !== "all" && !house.floors.some((f) => f.id === state.floor)) state.floor = house.floors[0]?.id || "all";

  let view = null, overlay = null, headerRef = null, notice = null, panelHost = null, viewHost = null, layer = null;
  let lastFrame = null;

  const app = {
    config, mock, house, state,
    get flat() { return !!view && !view.canvas; },
    remount: () => mount(),
    recolor: () => view?.recolor(),
    setMode(m) { state.mode = m; S.set("view", m); view?.setMode(m); renderPanel(); headerRef?.render(); },
    setFloor(id) { state.floor = id; S.set("floor", id); applyHouse(true); renderPanel(); focusFloor(id); },
    setOption(k, v) { state[k] = v; applyHouse(true); renderPanel(); if (lastFrame) onFrame(lastFrame); },
    resetView: () => view?.reset(),
  };

  const vis = () => floorVisibility(house, state.floor, { showAbove: state.showAbove });

  function applyHouse(keepCamera) {
    if (!view || !house) return;
    // a new floor choice changes what is shown, so the camera is re-fitted; toggles keep it
    view.setHouse(house, vis(), { roof: state.roof, keepCamera: keepCamera && lastFloor === state.floor });
    lastFloor = state.floor;
  }
  let lastFloor = null;

  function renderPanel() {
    if (!panelHost || !house) return;
    clear(panelHost, floorPanel(app));
  }
  function focusFloor(id) { panelHost?.querySelector(`[data-floor="${id}"]`)?.focus(); }

  function onFrame(frame) {
    lastFrame = frame;
    overlay?.update(frame, shownItem());
  }
  /** Which overlay items show: items of solid floors; room names only of the top solid floor (the ones
   * below are inside the house) and none under the roof. In the 2D plan only the drawn floor counts. */
  function shownItem() {
    const v = view && !view.canvas && view.floor ? new Map(house.floors.map((f) => [f.id, f.id === view.floor.id ? "solid" : "hidden"])) : vis();
    const solid = house.floors.filter((f) => v.get(f.id) === "solid");
    const top = solid[solid.length - 1]?.id;
    const roofOn = !!view?.canvas && state.roof && state.mode !== "top" && solid.some((f) => f.roof);
    return (it) => v.get(it.floor) === "solid" && (it.kind !== "room" || (it.floor === top && !roofOn));
  }

  function roomLabels() {
    const items = [];
    for (const f of house.floors) {
      for (const r of f.rooms) {
        if (!r.name) continue;
        const [x, y] = roomLabelPoint(r);
        items.push({ key: `room:${f.id}:${r.id}`, kind: "room", floor: f.id, world: [x, f.elevation + 0.05, y], occlude: false,
          el: h("span", { class: "m-roomlabel", "data-tint": String(r.tint) }, t(r.name)) });
      }
    }
    return items;
  }

  function makeView(flat) {
    view?.dispose();
    view = null;
    if (!flat) {
      view = createScene3D(viewHost, { onFrame, onLost: () => fallBack("lost") });
      if (!view) return makeView(true);
    } else view = createPlan2D(viewHost, { onFrame });
    viewHost.dataset.renderer = view.canvas ? "webgl" : "svg";
    lastFloor = null;
    view.setMode(state.mode);
    applyHouse(false);
    window.__hm = { view, overlay, app };    // for tests and the performance check
  }

  function fallBack(reason) {
    clear(notice, h("div", { class: "m-notice hm-notice", "data-level": "warn", role: "status" },
      h("span", {}, reason === "lost" ? t("The 3D view stopped (the graphics memory was reclaimed). Showing the plan from above.") : t("3D is not available in this browser. Showing the plan from above.")),
      reason === "lost" ? h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: () => { clear(notice); makeView(false); renderPanel(); headerRef.render(); } }, t("Try 3D Again")) : null));
    notice.hidden = false;
    makeView(true);
    renderPanel();
    headerRef?.render();
  }

  function mount() {
    closePopover({ restoreFocus: false });
    view?.dispose(); view = null;
    document.title = "Mace Home";
    const header = h("header", { class: "m-header hm-header" });
    notice = h("div", { class: "hm-noticehost" });
    const main = h("main", { class: "hm-main" });
    clear(root, header, notice, main);
    headerRef = mountHeader(app, header);

    if (!house) {
      clear(main, h("div", { class: "m-card hm-empty" },
        h("div", { class: "m-empty" },
          h("h2", { class: "hm-emptytitle", text: t("No Floor Plan Yet") }),
          h("p", { class: "hm-emptytext", text: t("The floor plan editor and the storage on the NAS come in the next stage. Open the sample house to try the viewer.") }),
          h("a", { class: "m-btn", href: "?mock=1" }, t("Open the Sample House")))));
      return;
    }

    viewHost = h("div", { class: "m-viewport hm-view", tabindex: "0", role: "application",
      "aria-roledescription": t("Floor plan"),
      "aria-label": t("Floor plan of {name}. Arrow keys rotate, Shift and arrow keys move, plus and minus zoom.", { name: t(house.name) }) });
    layer = h("div", { class: "hm-layer" });
    panelHost = h("div", { class: "hm-panelhost" });
    const zoom = h("div", { class: "m-zoom hm-zoom" },
      iconButton("plus", t("Zoom In"), () => view?.zoom(1.25), { size: "sm" }),
      iconButton("minus", t("Zoom Out"), () => view?.zoom(1 / 1.25), { size: "sm" }));
    viewHost.addEventListener("keydown", (e) => {
      if (e.target !== viewHost || e.altKey || e.ctrlKey || e.metaKey) return;
      if (view?.key(e)) e.preventDefault();
    });
    clear(main, h("div", { class: "hm-stage" }, viewHost, layer, panelHost, zoom));
    overlay = createOverlay(layer, { occluded: (w) => view?.occluded(w) ?? false, isMoving: () => viewHost.hasAttribute("data-moving") });
    overlay.set(roomLabels());
    if (FORCE_FLAT || !hasWebGL()) fallBack("none"); else makeView(false);
    renderPanel();
    headerRef.render();
  }

  window.addEventListener("storage", (e) => {
    if (e.key === "theme-mode") { applyTheme(e.newValue === "dark" ? "dark" : "light"); view?.recolor(); }
    if (e.key === "np-lang") { initLang(); mount(); }
  });
  mount();
}

start();
