// Pin placement (2D, SVG; 0.16.0 also storage pins): the house plan is fixed (Dennis, 2026-12-11: no floor plan editor; the
// house comes from the backend as it is), so this only places Home Assistant devices on it: pick an
// entity, tap where the device is, drag to move, label, icon, height, remove. Undo/redo, save to the
// backend. A house file can still be loaded or saved (a prepared plan, a backup). All edits go through
// the pure operations in ops.js.

import { h, clear, icon } from "../ui/dom.js";
import { t } from "../i18n.js";
import { toast } from "../ui/popover.js";
import { wallFrame, labelPoint, bounds, fitView } from "../model/geometry.js";
import { normalizeHouse } from "../model/house.js";
import * as E from "./ops.js";
import { STORAGE_KINDS, addPin, updatePin, deletePin } from "../model/storage.js";
import { ICONS, ICON_NAMES, PLACEABLE, domainOf, kindOf, defaultIcon, entityName, groupByArea, roomForArea } from "../ha/entities.js";

const NS = "http://www.w3.org/2000/svg";
const s = (tag, attrs = {}) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) if (v != null) e.setAttribute(k, v); return e; };
const TOOLS = [["select", "Select", "cursor"], ["device", "Device", "device"], ["storage", "Storage", "box"]];
const HINT = {
  select: "Tap a pin to edit it, drag it to move it. Drag empty space to pan.",
  storage: "Tap on the plan where the cupboard, shelf or box is.",
  device: "Pick a Home Assistant entity in the list, then tap where the device is.",
  devicePlace: "Tap on the plan where {name} is.",
};
const GRID = 0.05;

/**
 * mountEditor(app, host) → { reset, refresh, floorId, destroy }
 * app: { house, version, store, state, setHouse(house, { dirty }), saveHouse(), exitEditor() }
 */
export function mountEditor(app, host) {
  const hist = E.createHistory(app.house);
  const living = () => cur().floors.filter((f) => !f.shell);
  let floorId = app.state.floor !== "all" && app.house.floors.some((f) => f.id === app.state.floor && !f.shell) ? app.state.floor : (app.house.floors.find((f) => !f.shell) || app.house.floors[0])?.id;
  let tool = "select", sel = null, hover = null, preview = null;
  let pick = null, query = "";             // device tool: the entity to place, the list's search text
  let view = { scale: 40, ox: 0, oy: 0 }, fitted = false;

  const cur = () => preview || hist.current;
  const floor = () => cur().floors.find((f) => f.id === floorId) || null;

  // ── layout ──
  const svg = s("svg", { class: "hm-edsvg", "aria-label": t("Floor plan with devices"), role: "img" });
  const canvas = h("div", { class: "hm-edcanvas", tabindex: "0" }, svg);
  const toolbar = h("div", { class: "hm-edtools m-toolbar", role: "toolbar", "aria-label": t("Tools") });
  const side = h("aside", { class: "m-card hm-edside", "aria-label": t("Properties") });
  const bottom = h("div", { class: "hm-edbottom" });
  const hint = h("p", { class: "m-hint hm-edhint", role: "status", "aria-live": "polite" });
  const root = h("div", { class: "hm-editor" }, h("div", { class: "hm-edstage" }, canvas, toolbar, hint, bottom), side);
  clear(host, root);

  const toPlan = (e) => { const r = svg.getBoundingClientRect(); return [(e.clientX - r.left - view.ox) / view.scale, (e.clientY - r.top - view.oy) / view.scale]; };
  const tol = (px = 10) => px / view.scale;

  function fit() {
    const f = floor();
    const pts = f ? [...f.walls.flatMap((w) => [w.a, w.b]), ...f.rooms.flatMap((r) => r.polygon)] : [];
    const b = pts.length ? bounds(pts) : { minX: 0, minY: 0, maxX: 12, maxY: 10, w: 12, h: 10, cx: 6, cy: 5 };
    const H = canvas.clientHeight || 600;
    view = fitView(b, canvas.clientWidth || 800, Math.max(120, H - 130), 36);
    view.oy += 62;
    fitted = true;
  }

  function commit(next, { keepSel = false } = {}) {
    preview = null;
    if (next === hist.current) return draw();
    hist.push(normalizeHouse(next));
    if (!keepSel) sel = null;
    app.setHouse(hist.current, { dirty: true });
    draw(); panel(); tools();
  }

  // ── drawing: the plan as it is (rooms, walls, openings), the devices on top ──
  function draw() {
    if (!fitted && canvas.clientWidth) fit();
    const f = floor();
    svg.replaceChildren();
    const g = s("g", { transform: `translate(${view.ox} ${view.oy}) scale(${view.scale})` });
    svg.append(g);
    if (!f) return;
    for (const r of f.rooms) {
      g.append(s("polygon", { points: r.polygon.map((q) => q.join(",")).join(" "), class: "hm-edroom", "data-tint": r.tint }));
      if (r.name) { const [x, y] = labelPoint(r.polygon); const tx = s("text", { x, y, class: "hm-edroomname", "font-size": 12 / view.scale }); tx.textContent = t(r.name); g.append(tx); }
    }
    for (const w of f.walls) g.append(s("line", { x1: w.a[0], y1: w.a[1], x2: w.b[0], y2: w.b[1], class: "hm-edwall", "stroke-width": w.thickness }));
    for (const o of f.openings) {
      const w = f.walls.find((x) => x.id === o.wall);
      const { dir } = wallFrame(w);
      const a = [w.a[0] + dir[0] * (o.offset - o.width / 2), w.a[1] + dir[1] * (o.offset - o.width / 2)];
      const b = [w.a[0] + dir[0] * (o.offset + o.width / 2), w.a[1] + dir[1] * (o.offset + o.width / 2)];
      g.append(s("line", { x1: a[0], y1: a[1], x2: b[0], y2: b[1], class: `hm-edopen hm-ed${o.kind}`, "stroke-width": w.thickness * 1.15 }));
    }
    for (const d of cur().devices) {
      if (d.floor !== f.id) continue;
      const isSel = sel?.type === "device" && sel.id === d.id;
      const r = 11 / view.scale;
      const dg = s("g", { class: "hm-eddev", "data-sel": isSel ? "" : null, transform: `translate(${d.at[0]} ${d.at[1]})` });
      dg.append(s("circle", { r, class: "hm-eddevdot" }));
      const ic = icon(d.icon || defaultIcon(kindOf(d.entity, app.ha?.states.get(d.entity)?.attributes)), { cls: "hm-eddevico" });
      ic.setAttribute("x", -r * 0.62); ic.setAttribute("y", -r * 0.62); ic.setAttribute("width", r * 1.24); ic.setAttribute("height", r * 1.24);
      dg.append(ic);
      if (isSel) { const tx = s("text", { y: r * 2.2, class: "hm-edroomname", "font-size": 11 / view.scale }); tx.textContent = devName(d); dg.append(tx); }
      g.append(dg);
    }
    for (const p of cur().storage || []) {
      if (p.floor !== f.id) continue;
      const isSel = sel?.type === "storage" && sel.id === p.id;
      const r = 11 / view.scale;
      const pg = s("g", { class: "hm-eddev hm-edstore", "data-sel": isSel ? "" : null, transform: `translate(${p.at[0]} ${p.at[1]})` });
      pg.append(s("rect", { x: -r, y: -r, width: 2 * r, height: 2 * r, rx: r * 0.3, class: "hm-eddevdot" }));
      const ic = icon(STORAGE_KINDS[p.kind]?.icon || "box", { cls: "hm-eddevico" });
      ic.setAttribute("x", -r * 0.62); ic.setAttribute("y", -r * 0.62); ic.setAttribute("width", r * 1.24); ic.setAttribute("height", r * 1.24);
      pg.append(ic);
      if (isSel) { const tx = s("text", { y: r * 2.2, class: "hm-edroomname", "font-size": 11 / view.scale }); tx.textContent = p.name || t(STORAGE_KINDS[p.kind].name); pg.append(tx); }
      g.append(pg);
    }
    if (hover && tool === "storage") g.append(s("circle", { cx: hover.p[0], cy: hover.p[1], r: 5 / view.scale, class: "hm-edsnap", "data-kind": "free" }));
    if (hover && tool === "device" && pick) g.append(s("circle", { cx: hover.p[0], cy: hover.p[1], r: 5 / view.scale, class: "hm-edsnap", "data-kind": hover.kind }));
  }

  function tools() {
    clear(toolbar,
      TOOLS.map(([id, label, ic]) => h("button", { type: "button", class: "m-chip", "aria-pressed": String(tool === id), title: t(label), onclick: () => setTool(id) }, icon(ic, { cls: "" }), h("span", { class: "hm-edtlabel" }, t(label)))),
      h("span", { class: "hm-edsep", "aria-hidden": "true" }),
      h("button", { type: "button", class: "m-circle", "data-size": "xs", "aria-label": t("Undo"), title: t("Undo"), disabled: !hist.canUndo || null, onclick: undo }, icon("undo", { cls: "" })),
      h("button", { type: "button", class: "m-circle", "data-size": "xs", "aria-label": t("Redo"), title: t("Redo"), disabled: !hist.canRedo || null, onclick: redo }, icon("redo", { cls: "" })),
      h("button", { type: "button", class: "m-btn hm-edsave", disabled: !app.dirty || null, onclick: () => app.saveHouse() }, app.dirty ? t("Save") : t("Saved")),
      h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: () => app.exitEditor() }, t("Done")));
    hint.textContent = tool === "device" && pick ? t(HINT.devicePlace, { name: pick.name }) : t(HINT[tool]);
    clear(bottom,
      h("div", { class: "m-floors", "data-row": "", role: "radiogroup", "aria-label": t("Floor") },
        [...living()].reverse().map((f) => h("button", { type: "button", role: "radio", "aria-checked": String(f.id === floorId), onclick: () => setFloor(f.id) }, t(f.name)))));
  }

  function setTool(id) {
    tool = id; hover = null; pick = null;
    if (id !== "select") sel = null;
    tools(); panel(); draw();
    canvas.dataset.tool = id;
  }
  function setFloor(id) { floorId = id; sel = null; fitted = false; app.state.floor = id; tools(); panel(); draw(); }
  function undo() { preview = null; hist.undo(); sel = null; app.setHouse(hist.current, { dirty: true }); tools(); panel(); draw(); }
  function redo() { preview = null; hist.redo(); sel = null; app.setHouse(hist.current, { dirty: true }); tools(); panel(); draw(); }

  // ── side panel ──
  const num = (label, value, onSet, { step = 0.01, min = 0, unit = "m", placeholder } = {}) => {
    const inp = h("input", { class: "m-input", type: "number", inputmode: "decimal", step, min, value: value ?? "", placeholder });
    inp.addEventListener("change", () => { const v = inp.value === "" ? null : Number(inp.value); if (v == null || Number.isFinite(v)) onSet(v); });
    return h("label", { class: "m-field" }, h("span", { class: "m-label" }, unit ? `${label} (${unit})` : label), inp);
  };
  const text = (label, value, onSet, attrs = {}) => {
    const inp = h("input", { class: "m-input", type: "text", value: value || "", ...attrs });
    inp.addEventListener("change", () => onSet(inp.value.trim()));
    return h("label", { class: "m-field" }, h("span", { class: "m-label" }, label), inp);
  };
  const title = (x) => h("h2", { class: "hm-edtitle" }, x);
  const btn = (label, onclick, variant = "ghost", extra = {}) => h("button", { type: "button", class: "m-btn", "data-variant": variant, onclick, ...extra }, label);
  /** A delete button that asks once inline (no confirm()): first tap arms it for 4 s. */
  const dangerBtn = (label, armed, onConfirm) => {
    const b = h("button", { type: "button", class: "m-btn hm-eddanger", "data-variant": "ghost" }, label);
    let timer = null;
    b.onclick = () => {
      if (b.dataset.armed) { clearTimeout(timer); onConfirm(); return; }
      b.dataset.armed = "true"; b.textContent = armed;
      timer = setTimeout(() => { delete b.dataset.armed; b.textContent = label; }, 4000);
    };
    return b;
  };

  function panel() {
    const f = floor();
    if (!f) { clear(side, title(t("No Floor Yet")), h("p", { class: "m-hint" }, t("The house has no floors. Load a house file."))); return; }
    if (sel?.type === "device") { const d = cur().devices.find((x) => x.id === sel.id); if (d) return clear(side, devicePanel(f, d)); }
    if (sel?.type === "storage") { const p = (cur().storage || []).find((x) => x.id === sel.id); if (p) return clear(side, storagePanel(f, p)); }
    if (tool === "storage") return clear(side, title(t("Storage")), h("p", { class: "m-hint" }, t(HINT.storage)));
    if (tool === "device") return clear(side, entityPanel(f));
    clear(side, overviewPanel(f));
  }

  function overviewPanel(f) {
    const houseFile = h("input", { type: "file", accept: ".json,application/json", hidden: true, onchange: (e) => importHouse(e.target.files[0], e.target) });
    const n = cur().devices.filter((d) => d.floor === f.id).length;
    const ns = (cur().storage || []).filter((p) => p.floor === f.id).length;
    return [
      title(t("Place Pins")),
      h("p", { class: "m-hint" }, t("{n} devices on {floor}.", { n, floor: t(f.name) })),
      h("p", { class: "m-hint" }, t("{n} storage places on {floor}.", { n: ns, floor: t(f.name) })),
      h("div", { class: "hm-edrow" }, btn(t("Add Device"), () => setTool("device"), ""), btn(t("Add Storage"), () => setTool("storage"))),
      h("div", { class: "m-sep" }),
      h("div", { class: "m-section-title" }, t("House File")),
      h("p", { class: "m-hint" }, t("The whole house (all floors, rooms and devices) as a file: to keep a copy or to load a prepared plan. Loading replaces the plan; Undo brings it back.")),
      h("div", { class: "hm-edrow" }, btn(t("Load House File"), () => houseFile.click()), btn(t("Save as File"), exportHouse), houseFile),
    ];
  }

  /** A house file (JSON in the data model) replaces the plan; it is an undoable edit like any other. */
  async function importHouse(file, input) {
    if (!file) return;
    input.value = "";
    try {
      const raw = JSON.parse(await file.text());
      // a plain house, or home-api's stored house.json ({ version, savedAt, savedBy, house })
      const next = normalizeHouse(raw && raw.house && Array.isArray(raw.house.floors) ? raw.house : raw);
      if (!next.floors.length) throw new Error("no floors");
      floorId = (next.floors.find((x) => !x.shell) || next.floors[0]).id;
      fitted = false; sel = null;
      commit(next);
      toast(t("House file loaded: {n} floors. Save to keep it.", { n: next.floors.length }));
    } catch { toast(t("This is not a house file."), { error: true }); }
  }
  function exportHouse() {
    const blob = new Blob([JSON.stringify(hist.current, null, 1)], { type: "application/json" });
    const a = h("a", { href: URL.createObjectURL(blob), download: "mace-home.json" });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ── devices ──
  const devName = (d) => d.label || entityName(d.entity, app.ha?.states.get(d.entity), app.haNames);

  /** The entity list (grouped by HA area, searchable) for the device tool. */
  function entityPanel(f) {
    const ha = app.ha;
    const ready = ha?.status === "ready";
    const manual = h("input", { class: "m-input", type: "text", placeholder: "light.kitchen", spellcheck: "false", autocomplete: "off" });
    const manualRow = h("form", { class: "hm-edrow", onsubmit: (e) => { e.preventDefault(); const id = manual.value.trim(); if (/^[a-z_]+\.[\w-]+$/.test(id)) choose({ id, name: id }); else toast(t("An entity id looks like light.kitchen.")); } },
      manual, btn(t("Place"), null, "ghost", { type: "submit" }));
    if (!ready) {
      return [title(t("Device")),
        h("p", { class: "m-hint" }, t("Connect Home Assistant (Profile › Connection) to list its entities. You can also type an entity id.")),
        h("label", { class: "m-field" }, h("span", { class: "m-label" }, t("Entity Id")), manualRow)];
    }
    const list = h("div", { class: "hm-entlist", role: "list" });
    const search = h("input", { class: "m-input", type: "search", value: query, placeholder: t("Search Entities"), "aria-label": t("Search Entities"), "data-autofocus": "" });
    const reg = app.haRegistry;
    const placed = new Set(cur().devices.map((d) => d.entity));
    const ents = [...ha.states.keys()].filter((id) => PLACEABLE.has(domainOf(id)) && !reg?.hidden.has(id))
      .map((id) => ({ id, name: entityName(id, ha.states.get(id), app.haNames), area: reg?.entityArea.get(id) || null }));
    const fill = () => {
      const groups = groupByArea(ents, reg?.areas || [], query);
      list.replaceChildren(...(groups.length ? groups.map((g) => h("section", { class: "hm-entgroup", role: "listitem" },
        h("div", { class: "m-section-title" }, g.area ? g.area.name : t("No Area")),
        g.items.map((e) => h("button", { type: "button", class: "hm-ent", "data-entity": e.id, "aria-pressed": String(pick?.id === e.id), onclick: () => choose(e) },
          icon(defaultIcon(kindOf(e.id, ha.states.get(e.id)?.attributes)), { cls: "hm-ico hm-ico-sm" }),
          h("span", { class: "hm-entname" }, e.name),
          placed.has(e.id) ? h("span", { class: "m-chip hm-entplaced" }, t("Placed")) : null))))
        : [h("p", { class: "m-hint" }, t("No entity matches."))]));
    };
    search.addEventListener("input", () => { query = search.value; fill(); });
    fill();
    return [title(t("Device")),
      h("p", { class: "m-hint" }, t("{n} entities from Home Assistant.", { n: ents.length })),
      search, list,
      h("details", { class: "hm-edmanual" }, h("summary", {}, t("Entity Id")), manualRow)];
  }

  function choose(e) {
    pick = e;
    // an HA area with the name of a room on this floor: start in that room's centre (one tap less)
    const area = app.haAreas?.get(app.haRegistry?.entityArea.get(e.id));
    const m = area ? roomForArea({ floors: [floor()] }, area) : null;
    pick.suggest = m ? labelPoint(m.room.polygon) : null;
    tools(); panel(); draw();
    if (pick.suggest) { hover = { p: pick.suggest, kind: "free" }; draw(); }
  }

  function placeDevice(p) {
    const kind = kindOf(pick.id, app.ha?.states.get(pick.id)?.attributes);
    const z = { light: 2.3, presence: 2.3, motion: 2.3, door: 2.0, window: 1.6, temperature: 1.5, humidity: 1.5, climate: 0.5 }[kind] ?? 1.2;
    const r = E.addDevice(hist.current, floorId, pick.id, p, { z });
    pick = null; hover = null;
    if (r.id) { commit(r.house); sel = { type: "device", id: r.id }; tool = "select"; canvas.dataset.tool = tool; tools(); panel(); draw(); }
  }

  function devicePanel(f, d) {
    const up = (patch) => commit(E.updateDevice(hist.current, d.id, patch), { keepSel: true });
    const ent = app.ha?.states.get(d.entity);
    const missing = app.ha?.status === "ready" && !ent;
    const auto = defaultIcon(kindOf(d.entity, ent?.attributes));
    return [
      title(t("Device")),
      h("p", { class: "hm-mono hm-edentid" }, d.entity),
      missing ? h("p", { class: "m-notice", "data-level": "warn" }, t("Home Assistant does not know this entity (renamed or removed).")) : null,
      text(t("Label"), d.label, (v) => up({ label: v }), { placeholder: entityName(d.entity, ent, app.haNames) }),
      h("label", { class: "m-field" }, h("span", { class: "m-label" }, t("Icon")),
        h("select", { class: "m-select", onchange: (e) => up({ icon: e.target.value }) },
          h("option", { value: "", selected: !d.icon || null }, t("Automatic ({name})", { name: t(ICON_NAMES[auto] || auto) })),
          ICONS.map((i) => h("option", { value: i, selected: d.icon === i || null }, t(ICON_NAMES[i] || i))))),
      num(t("Height Above Floor"), d.z, (v) => v != null && up({ z: v }), { step: 0.1 }),
      h("p", { class: "m-hint" }, t("Drag the device on the plan to move it.")),
      dangerBtn(t("Remove Device"), t("Remove? Tap Again"), () => commit(E.deleteDevice(hist.current, d.id))),
    ];
  }

  function storagePanel(f, p) {
    const up = (patch) => commit(updatePin(hist.current, p.id, patch), { keepSel: true });
    const n = p.items.length;
    return [
      title(t("Storage")),
      text(t("Name"), p.name, (v) => up({ name: v }), { placeholder: t(STORAGE_KINDS[p.kind].name) }),
      h("label", { class: "m-field" }, h("span", { class: "m-label" }, t("Kind")),
        h("select", { class: "m-select", onchange: (e) => up({ kind: e.target.value }) },
          Object.entries(STORAGE_KINDS).map(([k, v]) => h("option", { value: k, selected: p.kind === k || null }, t(v.name))))),
      num(t("Height Above Floor"), p.z, (v) => v != null && up({ z: v }), { step: 0.1 }),
      h("p", { class: "m-hint" }, t("Drag the pin on the plan to move it. Fill it in the Storage layer.")),
      dangerBtn(t("Remove Storage"), n ? t("Remove it and its {n} items? Tap Again", { n }) : t("Remove? Tap Again"), () => commit(deletePin(hist.current, p.id))),
    ];
  }

  function placeStorage(p) {
    const r = addPin(hist.current, floorId, p, { kind: "cabinet", z: 1 });
    hover = null;
    commit(r.house); sel = { type: "storage", id: r.id }; tool = "select"; canvas.dataset.tool = tool; tools(); panel(); draw();
  }

  // ── pointer input ──
  const pointers = new Map();
  let press = null, pinch = null;

  const hit = (p) => {
    const f = floor();
    if (!f) return null;
    const dv = E.deviceAt(cur(), f.id, p, tol(13));
    if (dv) return { type: "device", id: dv.id };
    let best = null, bd = tol(13);
    for (const q of cur().storage || []) if (q.floor === f.id) { const d = Math.hypot(q.at[0] - p[0], q.at[1] - p[1]); if (d <= bd) { bd = d; best = q; } }
    return best ? { type: "storage", id: best.id } : null;
  };

  svg.addEventListener("pointerdown", (e) => {
    canvas.focus({ preventScroll: true, focusVisible: false });
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    svg.setPointerCapture(e.pointerId);
    if (pointers.size === 2) { press = null; pinch = null; return; }
    const p = toPlan(e);
    press = { x: e.clientX, y: e.clientY, p, moved: false, drag: null };
    if (e.button === 1 || e.button === 2) { press.drag = { kind: "pan" }; return; }
    if (tool === "select") {
      const hh = hit(p);
      if (hh) { sel = hh; press.drag = { kind: hh.type, id: hh.id, target: hh }; panel(); draw(); }
      else press.drag = { kind: "pan", target: null };
    }
  });

  svg.addEventListener("pointermove", (e) => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]), c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      if (pinch) { const r = svg.getBoundingClientRect(); zoomAt(d / pinch.d, c[0] - r.left, c[1] - r.top); view.ox += c[0] - pinch.c[0]; view.oy += c[1] - pinch.c[1]; draw(); }
      pinch = { d, c };
      return;
    }
    const p = toPlan(e);
    if (press) {
      if (!press.moved && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 4) press.moved = true;
      if (press.moved && press.drag) {
        if (press.drag.kind === "pan") { view.ox += e.movementX; view.oy += e.movementY; draw(); return; }
        if (press.drag.kind === "device") { preview = E.updateDevice(hist.current, press.drag.id, { at: E.snapGrid(p, GRID) }); draw(); return; }
        if (press.drag.kind === "storage") { preview = updatePin(hist.current, press.drag.id, { at: E.snapGrid(p, GRID) }); draw(); return; }
      }
    }
    if (tool === "device") { hover = pick ? { p, kind: "free" } : null; draw(); }
    if (tool === "storage") { hover = { p, kind: "free" }; draw(); }
  });

  const end = (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    const pr = press;
    press = null;
    if (!pr) return;
    if (pr.moved) { if ((pr.drag?.kind === "device" || pr.drag?.kind === "storage") && preview) commit(preview, { keepSel: true }); return; }
    if (e.type === "pointercancel") return;
    click(pr.p, pr.drag?.target);
  };
  svg.addEventListener("pointerup", end);
  svg.addEventListener("pointercancel", end);
  svg.addEventListener("contextmenu", (e) => e.preventDefault());
  svg.addEventListener("wheel", (e) => { e.preventDefault(); const r = svg.getBoundingClientRect(); zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - r.left, e.clientY - r.top); draw(); }, { passive: false });

  function zoomAt(k, cx, cy) {
    const sc = Math.max(2, Math.min(800, view.scale * k));
    const f = sc / view.scale;
    view = { scale: sc, ox: cx - (cx - view.ox) * f, oy: cy - (cy - view.oy) * f };
  }

  function click(p, target) {
    if (!floor()) return;
    if (tool === "select") { const hh = target === undefined ? hit(p) : target; sel = hh; panel(); draw(); return; }
    if (tool === "device") { if (pick) placeDevice(p); else toast(t("Pick an entity in the list first.")); }
    if (tool === "storage") placeStorage(E.snapGrid(p, GRID));
  }

  canvas.addEventListener("keydown", (e) => {
    if (e.target.closest("input, select, textarea")) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); return; }
    if (e.key === "Escape") { if (pick) { pick = null; tools(); } else sel = null; hover = null; panel(); draw(); return; }
    if ((e.key === "Delete" || e.key === "Backspace") && sel) { e.preventDefault(); commit(sel.type === "storage" ? deletePin(hist.current, sel.id) : E.deleteDevice(hist.current, sel.id)); return; }
    const step = 40;
    if (e.key === "ArrowLeft") view.ox += step; else if (e.key === "ArrowRight") view.ox -= step;
    else if (e.key === "ArrowUp") view.oy += step; else if (e.key === "ArrowDown") view.oy -= step;
    else if (e.key === "+" || e.key === "=") zoomAt(1.2, canvas.clientWidth / 2, canvas.clientHeight / 2);
    else if (e.key === "-") zoomAt(1 / 1.2, canvas.clientWidth / 2, canvas.clientHeight / 2);
    else return;
    e.preventDefault(); draw();
  });

  const ro = new ResizeObserver(() => { if (!fitted) fit(); draw(); });
  ro.observe(canvas);

  canvas.dataset.tool = tool;
  tools(); panel(); draw();

  return {
    /** the house changed outside (saved, reloaded after a conflict) */
    reset(house) { hist.reset(house); preview = null; sel = null; tools(); panel(); draw(); },
    refresh() { tools(); if (tool === "device" && !sel && !side.contains(document.activeElement)) panel(); draw(); },
    get floorId() { return floorId; },
    destroy() { ro.disconnect(); },
  };
}
