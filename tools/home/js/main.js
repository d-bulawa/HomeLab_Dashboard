// Entry point: loads the house (sample house in memory with ?mock=1 or config "demo", otherwise from the
// home-api backend), shows it in the viewer (three.js, or the 2D SVG plan when WebGL is missing, lost or
// ?gl=0) or in the editor, and keeps the HTML overlays (room names, later the device buttons) in place.

import { initLang, initTheme, applyTheme, t, num, tn } from "./i18n.js";
import * as S from "./settings.js";
import { VERSION } from "./version.js";

/** metres between the outer walls and the room names around the house (the views fit this much more) */
export const LABEL_MARGIN = 1.1;
import { floorVisibility, roomOutsidePoint, floorBounds, livingFloors } from "./model/house.js";
import { createMockStore, createHttpStore } from "./data/store.js";
import { hasWebGL, createScene3D } from "./view/scene3d.js";
import { createPlan2D } from "./view/plan2d.js";
import { createOverlay } from "./view/overlay.js";
import { h, clear, icon, iconButton } from "./ui/dom.js";
import { closePopover, toast } from "./ui/popover.js";
import { mountHeader } from "./ui/header.js";
import { floorPanel } from "./ui/floors.js";
import { openProfile } from "./ui/profile.js";
import { SAMPLE_HOUSE, SAMPLE_STORAGE } from "./model/sample-house.js";
import { createHaClient } from "./ha/client.js";
import { createMockHa, mockDevices, stressDevices } from "./ha/mock.js";
import { createDeviceLayer } from "./ha/devices.js";
import { openDetails } from "./ui/details.js";
import { summaries } from "./model/rooms.js";
import { openRoom, renderList, roomFacts } from "./ui/rooms.js";
import { MOODS, MOOD_NAMES, currentMood, lampColor, lampLevel } from "./view/moods.js";
import { kindOf } from "./ha/entities.js";
import { normalizeHouse } from "./model/house.js";
import { createStorageLayer, openStorage, renderStorageList } from "./ui/storage.js";

const params = new URLSearchParams(location.search);
const MOCK_PARAM = params.get("mock") === "1";
const FORCE_FLAT = params.get("gl") === "0";
const HA_MODE = params.get("ha") || "";                       // mock HA: offline | auth | slow
const NO_GROUPS = params.get("group") === "0";                 // tests: every device button, no room clusters
const STRESS = Math.min(400, Math.max(0, Number(params.get("devices")) || 0));   // performance check

async function loadConfig() {
  if (MOCK_PARAM) return {};
  try {
    const res = await fetch("./config.json", { cache: "no-store" });
    return res.ok ? await res.json() : {};
  } catch { return {}; }
}

const HA_ERRORS = {
  unconfigured: "Enter your Home Assistant address and token under Profile › Connection to see your devices.",
  insecure: "This page is https, the Home Assistant address is http: the browser blocks that. Use Home Assistant's https address.",
  auth: "Home Assistant did not accept the token. Check it under Profile › Connection.",
  offline: "Home Assistant cannot be reached. Trying again…",
};

const LOAD_ERRORS = {
  unconfigured: "Enter the backend address and your Home Assistant token under Profile › Connection.",
  auth: "The backend did not accept the sign-in. Check your Home Assistant token under Profile › Connection.",
  offline: "The backend cannot be reached. Is the home-api container running?",
  insecure: "This page is https, the backend address is http: the browser blocks that. Use the gateway path /home-api.",
  error: "The floor plan could not be loaded.",
};

async function start() {
  initLang();
  initTheme();
  noPageZoom();
  document.body.append(h("div", { class: "hm-verbadge", "aria-hidden": "true", title: `Mace Home ${VERSION}` }, `v${VERSION}`));
  const config = await loadConfig();
  const mock = MOCK_PARAM || config.demo === true;
  const root = document.getElementById("app");

  const state = {
    floor: S.get("floor") || "",
    mode: S.get("view") === "top" ? "top" : "3d",
    roof: false,
    showAbove: false,
    editing: false,
    list: S.get("view") === "list",          // the accessible list instead of the plan
    layer: S.get("layer") === "storage" ? "storage" : "devices",   // what the pins on the plan are (0.16.0)
    tempMode: S.get("temp") === "1",          // room floors coloured by temperature
    moodChoice: ["auto", ...MOODS].includes(S.get("mood")) ? S.get("mood") : "auto",   // light mood of the 3D view
  };

  let view = null, overlay = null, headerRef = null, notice = null, panelHost = null, viewHost = null, layer = null, editor = null;
  let lastFrame = null, lastFloor = null, turnBox = null, panelRO = null, moodBox = null;

  const app = {
    config, mock, state, house: null, version: "0", dirty: false, loadError: null, store: null,
    ha: null, mockHa: null, haNames: new Map(), haAreas: new Map(), haRegistry: null,
    fmt: (n, d) => num(n, d),
    haArea: (id) => app.haAreas.get(app.haRegistry?.entityArea.get(id)) || "",
    get haUrl() { return mock ? "" : (S.get("ha-url") || config.haUrl || "").trim(); },
    get flat() { return !!view && !view.canvas; },
    remount: () => mount(),
    recolor: () => view?.recolor(),
    setMode(m) {
      S.set("view", m);
      if (m === "list" || state.list) { state.list = m === "list"; if (m !== "list") state.mode = m; mount(); return; }
      state.mode = m; view?.setMode(m); renderPanel(); headerRef?.render();
    },
    /** Devices or Storage (0.16.0); list: also switch the list on or off */
    setLayer(l, { list } = {}) {
      state.layer = l === "storage" ? "storage" : "devices";
      S.set("layer", state.layer === "storage" ? "storage" : "");
      if (list !== undefined && list !== state.list) { state.list = list; S.set("view", list ? "list" : state.mode); mount(); return; }
      if (state.list) { mount(); return; }
      setOverlay(); headerRef?.render(); renderPanel();
    },
    /** A storage change (add/remove an item, quantities): applied at once and saved; on a conflict the
     * same change is applied to the newer stored house and saved again. */
    async editStorage(fn, opts = {}) {
      const before = app.house;
      app.house = normalizeHouse(fn(app.house));
      storageChanged(opts);
      const summary = [{ summary: "Edited storage" }];
      try { app.version = await app.store.save(app.house, app.version, summary); }
      catch (err) {
        if (err.code === "conflict") {
          try { app.house = normalizeHouse(fn(err.house)); app.version = await app.store.save(app.house, err.version, summary); }
          catch (err2) { app.house = err2.house || err.house; app.version = err2.version || err.version; toast(t("The plan was changed elsewhere. Your change was not saved; please try again."), { error: true }); }
        } else { app.house = before; toast(t(LOAD_ERRORS[err.code] || LOAD_ERRORS.error), { error: true }); }
        storageChanged(opts);
      }
    },
    setFloor(id) { state.floor = id; S.set("floor", id); applyHouse(true); renderPanel(); focusFloor(id); },
    setOption(k, v) {
      state[k] = v;
      if (k === "tempMode") { S.set("temp", v ? "1" : ""); renderPanel(); updateRooms(); return; }
      applyHouse(true); renderPanel(); if (lastFrame) onFrame(lastFrame);
    },
    resetView: () => view?.reset(),
    setMood(m) { state.moodChoice = m; S.set("mood", m === "auto" ? "" : m); applyLight(); },
    connect() { app.store = makeStore(); connectHa(); return load(); },
    /** registry (areas, names) for the entity list; cached per connection */
    async registry() {
      if (!app.haRegistry && app.ha?.status === "ready") {
        app.haRegistry = await app.ha.registry();
        app.haAreas = new Map(app.haRegistry.areas.map((a) => [a.id, a.name]));
        app.haNames = app.haRegistry.names;
      }
      return app.haRegistry;
    },
    /** from the editor: the edited house (dirty until saved) */
    setHouse(house, { dirty = false } = {}) { app.house = house; if (dirty) app.dirty = true; headerRef?.render(); editor?.refresh(); },
    async saveHouse() {
      try {
        app.version = await app.store.save(app.house, app.version, [{ summary: "Edited the floor plan" }]);
        app.dirty = false;
        toast(t("Saved."));
      } catch (err) {
        if (err.code === "conflict") { app.version = err.version; toast(t("The plan was changed elsewhere. Save again to replace that version with yours."), { error: true }); }
        else toast(t(LOAD_ERRORS[err.code] || LOAD_ERRORS.error), { error: true });
      }
      headerRef?.render(); editor?.refresh();
    },
    toggleEditor() { if (state.editing) app.exitEditor(); else { state.editing = true; mount(); } },
    exitEditor() { const id = editor?.floorId; if (id && livingFloors(app.house).some((f) => f.id === id)) state.floor = id; state.editing = false; mount(); },
  };

  function makeStore() {
    if (mock) return createMockStore({ seed: { ...SAMPLE_HOUSE, devices: [...mockDevices(), ...stressDevices(STRESS)], storage: SAMPLE_STORAGE } });
    return createHttpStore({ base: S.get("api") || config.homeApi || "/home-api", token: S.get("token") || "" });
  }
  async function load() {
    app.loadError = null;
    try {
      const r = await app.store.load();
      app.house = r.house; app.version = r.version; app.dirty = false;
    } catch (err) { app.house = null; app.loadError = err.code || "error"; }
    mount();
  }

  let details = null, storePop = null, storeQuery = "";
  const storage = createStorageLayer({ onOpen: (id, el) => { storePop = openStorage(app, id, el); } });
  function storageChanged(opts = {}) {
    storePop?.update(opts);
    if (state.layer !== "storage") return;
    if (listHost) renderStorage();
    else if (overlay) { overlay.set([...roomLabels(), ...layerItems()]); updateRooms(); if (lastFrame) onFrame(lastFrame); }
  }
  function renderStorage() {
    if (!listHost) return;
    const k = document.activeElement?.dataset?.key, y = listHost.scrollTop;
    const pos = document.activeElement?.selectionStart;
    listHost.replaceChildren(renderStorageList(app, { query: storeQuery, onQuery: (q) => { storeQuery = q; renderStorage(); }, onOpen: (id, el) => { storePop = openStorage(app, id, el); } }));
    listHost.scrollTop = y;
    const el = k && listHost.querySelector(`[data-key="${CSS.escape(k)}"]`);
    if (el) { el.focus({ preventScroll: true }); if (k === "search" && pos != null) el.setSelectionRange(pos, pos); }
  }
  /** the pins of the chosen layer for the overlay */
  function layerItems() {
    const floors = new Map(livingFloors(app.house).map((f) => [f.id, f]));
    return state.layer === "storage" ? storage.items(app.house, floors) : devices.items(app.house, floors);
  }
  function setOverlay() {
    if (!overlay || !app.house) return;
    overlay.set([...roomLabels(), ...layerItems()]);
    updateRooms();
    if (lastFrame) onFrame(lastFrame);
  }
  const devices = createDeviceLayer({
    getHa: () => app.ha, getNames: () => app.haNames, fmt: app.fmt,
    onDetails: (dev, el) => { showDetails(dev, el); },
    // a room's cluster button: zoom in until the room shows its devices
    onCluster: (key, box) => { if (view?.focusRoom) view.focusRoom(box.poly, box.floor); },
  });

  function connectHa() {
    app.ha?.close();
    app.haRegistry = null;
    let url = app.haUrl, token = S.get("token") || "", transport;
    if (mock) {
      app.mockHa = createMockHa({ mode: HA_MODE, stress: STRESS });
      url = "/mock-ha"; token = "demo"; transport = app.mockHa.transport;
    }
    app.ha = createHaClient({ url, token, transport,
      onStatus: (s) => { haNotice(); devices.refresh(); details?.update(); scheduleRooms(); if (s === "ready") app.registry().then(() => { devices.refresh(); editor?.refresh(); }).catch(() => {}); editor?.refresh(); },
      onStates: (ids) => { devices.refresh(ids); details?.update(); scheduleRooms(); app.onStates?.(ids); } });
    app.ha.connect();
  }

  let haHost = null;
  function haNotice() {
    if (!haHost) return;
    const s = app.ha?.status;
    const msg = HA_ERRORS[s];
    if (!msg || (s === "unconfigured" && !app.house?.devices.length)) return haHost.replaceChildren();
    haHost.replaceChildren(h("div", { class: "m-notice hm-notice", "data-level": "warn", role: "status", "data-ha": s },
      h("span", {}, t(msg)),
      s === "offline" ? null : h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: () => openProfile(app, document.querySelector(".m-avatar")) }, t("Connection Settings"))));
  }

  const vis = () => floorVisibility(app.house, state.floor, { showAbove: state.showAbove });

  function applyHouse(keepCamera) {
    if (!view || !app.house) return;
    // a new floor choice changes what is shown, so the camera is re-fitted; toggles keep it
    view.setHouse(app.house, vis(), { roof: state.roof, keepCamera: keepCamera && lastFloor === state.floor, focus: state.floor });
    lastFloor = state.floor;
  }

  function renderPanel() {
    if (panelHost && app.house) clear(panelHost, floorPanel(app, statusHost));
    if (turnBox) turnBox.hidden = !view?.canvas || state.mode === "top";
    if (moodBox) moodBox.hidden = !view?.canvas;
  }
  function focusFloor(id) { panelHost?.querySelector(`[data-floor="${id}"]`)?.focus(); }

  function onFrame(frame) { lastFrame = frame; overlay?.update(frame, shownItem()); }
  /** Which overlay items show: items of solid floors; room names only of the top solid floor (the ones
   * below are inside the house) and none under the roof. In the 2D plan only the drawn floor counts. */
  function shownItem() {
    const house = app.house;
    const v = view && !view.canvas && view.floor ? new Map(house.floors.map((f) => [f.id, f.id === view.floor.id ? "solid" : "hidden"])) : vis();
    const solid = house.floors.filter((f) => v.get(f.id) === "solid");
    const top = solid[solid.length - 1]?.id;
    const roofOn = !!view?.canvas && state.roof && state.mode !== "top" && solid.some((f) => f.roof);
    return (it) => v.get(it.floor) === "solid" && (it.kind !== "room" && it.kind !== "device" && it.kind !== "cluster" && it.kind !== "storage" || (it.floor === top && !roofOn));
  }

  // ── rooms: summaries, shading, label values, status chips, room popover, list view ──
  let sum = null, roomPop = null, roomQueued = false, statusHost = null, listHost = null;
  const labelVals = new Map();
  const getSum = () => sum || (sum = summaries(app.house, app.ha?.status === "ready" ? app.ha.states : new Map()));
  function scheduleRooms() {
    if (roomQueued) return;
    roomQueued = true;
    requestAnimationFrame(() => { roomQueued = false; updateRooms(); });
  }
  /** Light mood (auto: HA's sun.sun or the clock) and the lamps that are on, for the 3D view. */
  function applyLight() {
    if (!view?.setMood || !app.house) return;
    const states = app.ha?.status === "ready" ? app.ha.states : new Map();
    const mood = currentMood(state.moodChoice, states.get("sun.sun"));
    view.setMood(mood);
    viewHost?.setAttribute("data-mood", mood);
    const lamps = [];
    for (const d of app.house.devices) {
      const e = states.get(d.entity);
      if (!e || kindOf(d.entity, e.attributes) !== "light") continue;
      const level = lampLevel(e);
      if (level > 0) lamps.push({ floor: d.floor, at: d.at, z: d.z, level, color: lampColor(e.attributes) });
    }
    view.setLamps(lamps);
    moodBox?.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mood === state.moodChoice)));
  }
  // auto follows the clock when HA has no sun.sun: look again every five minutes
  setInterval(() => { if (state.moodChoice === "auto") applyLight(); }, 5 * 60 * 1000);

  function updateRooms() {
    if (!app.house || state.editing) return;
    sum = null;
    const x = getSum();
    const shades = new Map(x.rooms.map((r) => [r.key, { glow: r.lightsOn.length > 0, level: r.level }]));
    view?.shade?.(shades, state.tempMode);
    applyLight();
    for (const r of x.rooms) {
      const v = labelVals.get(r.key);
      if (!v) continue;
      v.val.textContent = r.temp != null ? `${num(r.temp, 1)}°` : "";
      v.el.setAttribute("aria-label", [t(r.room.name), ...roomFacts(r)].join(", "));
    }
    if (statusHost) {
      const chips = [];
      // they sit in the left button column under the floor toggles (Dennis), not over the plan
      if (x.windowsOpen) chips.push(h("button", { type: "button", class: "m-chip hm-statuschip", "data-level": "warn", onclick: () => app.setLayer("devices", { list: true }) }, icon("window", { cls: "" }), tn(x.windowsOpen, "{n} Window Open", "{n} Windows Open")));
      if (x.lightsOn) chips.push(h("button", { type: "button", class: "m-chip hm-statuschip", onclick: () => app.setLayer("devices", { list: true }) }, icon("light", { cls: "" }), tn(x.lightsOn, "{n} Light On", "{n} Lights On")));
      statusHost.replaceChildren(...chips);
    }
    roomPop?.update();
    if (listHost && state.layer === "storage") renderStorage();
    else if (listHost) {
      const k = document.activeElement?.dataset?.key;
      const y = listHost.scrollTop;
      listHost.replaceChildren(renderList(app, x, showDetails));
      listHost.scrollTop = y;
      if (k) listHost.querySelector(`[data-key="${CSS.escape(k)}"]`)?.focus({ preventScroll: true });
    }
  }
  function showDetails(dev, el) { details = openDetails(app, dev, el); }

  function roomLabels() {
    const items = [];
    labelVals.clear();
    for (const f of livingFloors(app.house)) {
      const box = floorBounds(f), z = f.elevation + 0.05;
      // the floor's box from floor to wall top: the overlay keeps every name outside its projection
      const zt = f.elevation + f.wallHeight;
      const ring = [z, zt].flatMap((y) => [[box.minX, y, box.minY], [box.maxX, y, box.minY], [box.maxX, y, box.maxY], [box.minX, y, box.maxY]]);
      for (const r of f.rooms) {
        if (!r.name) continue;
        const key = `${f.id}:${r.id}`;
        const val = h("span", { class: "m-roomlabel-val" });
        const el = h("button", { type: "button", class: "m-roomlabel", "data-tint": String(r.tint), "data-interactive": "", "aria-haspopup": "dialog",
          onclick: () => { roomPop = openRoom(app, key, el, getSum, showDetails); } }, h("span", {}, t(r.name)), val);
        labelVals.set(key, { el, val });
        // outside the floor, all around it, with a leader line to the room (clear of the device buttons)
        const { at, room } = roomOutsidePoint(r.polygon, box, LABEL_MARGIN);
        items.push({ key: `room:${key}`, kind: "room", floor: f.id, world: [at[0], f.elevation + 0.05, at[1]], target: [room[0], f.elevation + 0.05, room[1]], ring, occlude: false, el });
      }
    }
    return items;
  }

  function makeView(flat) {
    view?.dispose();
    view = null;
    if (!flat) {
      view = createScene3D(viewHost, { onFrame, onLost: () => fallBack("lost"), insets: viewInsets });
      if (!view) return makeView(true);
    } else view = createPlan2D(viewHost, { onFrame });
    viewHost.dataset.renderer = view.canvas ? "webgl" : "svg";
    lastFloor = null;
    view.setMode(state.mode);
    applyHouse(false);
    if (sum) updateRooms();
    window.__hm = { view, overlay, app, devices };    // for tests and the performance check
  }

  /** Screen edges of the plan covered by the button columns: the start view fills the rest (px). */
  function viewInsets() {
    const v = viewHost.getBoundingClientRect(), ins = { left: 0, right: 0, top: 0, bottom: 0 };
    const p = panelHost?.firstElementChild?.getBoundingClientRect();
    const z = turnBox?.parentElement?.querySelector(".hm-zoom")?.getBoundingClientRect();
    if (v.width < 760) {
      // phones: floor buttons along the bottom, zoom/turn buttons top right
      if (p?.height) ins.bottom = v.bottom - p.top;
      const m = moodBox && !moodBox.hidden ? moodBox.getBoundingClientRect() : null;
      if (m?.height) ins.top = m.bottom - v.top;
    } else {
      if (p?.width) ins.left = p.right - v.left;
      if (z?.width) ins.right = v.right - z.left;
      const m = moodBox && !moodBox.hidden ? moodBox.getBoundingClientRect() : null;
      if (m?.height) ins.bottom = v.bottom - m.top;
    }
    return ins;
  }

  function fallBack(reason) {
    clear(notice, h("div", { class: "m-notice hm-notice", "data-level": "warn", role: "status" },
      h("span", {}, reason === "lost" ? t("The 3D view stopped (the graphics memory was reclaimed). Showing the plan from above.") : t("3D is not available in this browser. Showing the plan from above.")),
      reason === "lost" ? h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: () => { clear(notice); makeView(false); renderPanel(); headerRef.render(); } }, t("Try 3D Again")) : null));
    makeView(true);
    renderPanel();
    headerRef?.render();
  }

  function emptyCard(main, titleText, body, action) {
    clear(main, h("div", { class: "m-card hm-empty" },
      h("div", { class: "m-empty" }, h("h2", { class: "hm-emptytitle" }, titleText), body ? h("p", { class: "hm-emptytext" }, body) : null, action)));
  }

  function mount() {
    closePopover({ restoreFocus: false });
    statusHost = null; listHost = null; labelVals.clear();
    view?.dispose(); view = null;
    editor?.destroy(); editor = null;
    overlay = null;
    document.title = "Mace Home";
    document.body.classList.toggle("hm-editing", state.editing);
    const header = h("header", { class: "m-header hm-header" });
    notice = h("div", { class: "hm-noticehost" });
    haHost = h("div", { class: "hm-noticehost" });
    const main = h("main", { class: "hm-main" });
    clear(root, header, notice, haHost, main);
    haNotice();
    headerRef = mountHeader(app, header);

    if (!app.store) return emptyCard(main, t("Loading…"), "", null);
    if (!app.house) {
      return emptyCard(main, t("Floor Plan Not Available"), t(LOAD_ERRORS[app.loadError] || LOAD_ERRORS.error),
        h("button", { type: "button", class: "m-btn", onclick: () => openProfile(app, document.querySelector(".m-avatar")) }, t("Connection Settings")));
    }
    if (state.editing) {
      // versioned, so the browser cannot keep an old editor from its cache after an update
      import(`./editor/editor.js?v=${VERSION}`).then(({ mountEditor }) => { if (state.editing) { editor = mountEditor(app, main); window.__hm = { editor, app }; } });
      return;
    }
    if (!app.house.floors.length) {
      return emptyCard(main, t("No Floor Plan Yet"), t("Draw the first floor: load the architect's plan as a picture or PDF page, set its scale and trace the walls."),
        h("button", { type: "button", class: "m-btn", onclick: () => app.toggleEditor() }, t("Start Drawing")));
    }

    if (state.list) {
      listHost = h("div", { class: "hm-listhost" });
      clear(main, listHost);
      updateRooms();
      headerRef.render();
      return;
    }
    // the chosen floor must be one we live on (a floor may have become a shell in the editor)
    if (state.floor !== "all" && !livingFloors(app.house).some((f) => f.id === state.floor)) state.floor = livingFloors(app.house)[0]?.id || "all";
    viewHost = h("div", { class: "m-viewport hm-view", tabindex: "0", role: "application",
      "aria-roledescription": t("Floor plan"),
      "aria-label": t("Floor plan of {name}. Left and right arrow keys turn the view, Shift and arrow keys move, plus and minus zoom.", { name: t(app.house.name) }) });
    layer = h("div", { class: "hm-layer" });
    panelHost = h("div", { class: "hm-panelhost" });
    panelRO?.disconnect();
    panelRO = new ResizeObserver(() => view?.refill?.());
    panelRO.observe(panelHost);
    const zoom = h("div", { class: "m-zoom hm-zoom" },
      iconButton("plus", t("Zoom In"), () => view?.zoom(1.25), { size: "sm" }),
      iconButton("minus", t("Zoom Out"), () => view?.zoom(1 / 1.25), { size: "sm" }));
    // the iso view turns in 90° steps (also with the left/right arrow keys)
    turnBox = h("div", { class: "m-zoom hm-turn" },
      iconButton("turnleft", t("Turn Left"), () => view?.turn?.(-1), { size: "sm" }),
      iconButton("turnright", t("Turn Right"), () => view?.turn?.(1), { size: "sm" }));
    viewHost.addEventListener("keydown", (e) => {
      if (e.target !== viewHost || e.altKey || e.ctrlKey || e.metaKey) return;
      if (view?.key(e)) e.preventDefault();
    });
    statusHost = h("div", { class: "hm-status", role: "status" });   // placed into the floor panel by renderPanel
    // light moods (Andon-like): Auto follows the sun, or a fixed time of day
    const MOOD_ICON = { auto: "auto", day: "sun", golden: "sunset", blue: "dusk", night: "moon" };
    moodBox = h("div", { class: "m-seg hm-moodbar", role: "group", "aria-label": t("Light Mood") },
      ...["auto", ...MOODS].map((m) => h("button", { type: "button", dataset: { mood: m }, title: t(MOOD_NAMES[m]), "aria-label": t(MOOD_NAMES[m]), "aria-pressed": String(m === state.moodChoice), onclick: () => app.setMood(m) },
        icon(MOOD_ICON[m], { cls: "" }), h("span", { class: "hm-moodname" }, t(MOOD_NAMES[m])))));
    const stage = h("div", { class: "hm-stage" }, viewHost, layer, panelHost, turnBox, zoom, moodBox);
    pinchInStage(stage, viewHost, () => view);
    clear(main, stage);
    overlay = createOverlay(layer, { occluded: (w) => view?.occluded(w) ?? false, isMoving: () => viewHost.hasAttribute("data-moving"), grouping: !NO_GROUPS });
    overlay.set([...roomLabels(), ...layerItems()]);
    if (FORCE_FLAT || !hasWebGL()) fallBack("none"); else makeView(false);
    renderPanel();
    headerRef.render();
    updateRooms();
  }

  window.addEventListener("storage", (e) => {
    if (e.key === "theme-mode") { applyTheme(e.newValue === "dark" ? "dark" : "light"); view?.recolor(); }
    if (e.key === "np-lang") { initLang(); mount(); }
  });
  window.addEventListener("beforeunload", (e) => { if (app.dirty) e.preventDefault(); });
  mount();
  app.connect();
}

start();

// Phones (Dennis 0.11.1: a pinch on the plan often zoomed the whole page instead). iOS Safari ignores
// user-scalable=no, so: no browser pinch or double-tap zoom anywhere in the tool (the list keeps its
// one-finger scroll), and a pinch that starts on a button or room name over the plan zooms the plan.
function noPageZoom() {
  for (const ev of "gesturestart gesturechange gestureend".split(" ")) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
  document.addEventListener("touchmove", (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
}
function pinchInStage(stage, viewHost, getView) {
  let last = 0;
  const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  // the canvas handles its own pinch (OrbitControls / plan2d); this one only when a finger is on an overlay
  const own = (e) => e.touches.length === 2 && [...e.touches].some((t) => !viewHost.contains(t.target));
  stage.addEventListener("touchstart", (e) => { last = own(e) ? dist(e.touches) : 0; }, { passive: true });
  stage.addEventListener("touchmove", (e) => {
    if (e.touches.length > 1) e.preventDefault();
    if (!own(e)) { last = 0; return; }
    const d = dist(e.touches);
    if (last && d > 0) getView()?.zoom?.(d / last);
    last = d;
  }, { passive: false });
  stage.addEventListener("touchend", () => { last = 0; }, { passive: true });
}
