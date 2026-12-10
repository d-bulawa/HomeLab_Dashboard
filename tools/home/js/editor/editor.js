// Floor plan editor (2D, SVG): load a plan picture (image or PDF page), calibrate the scale, trace walls
// (grid, right angles, corners pulled together), put doors and windows on walls, draw and name rooms,
// set floor heights, add floors and align them. Undo/redo, save to the backend. All edits go through the
// pure operations in ops.js; this module is input handling and drawing.

import { h, clear, icon } from "../ui/dom.js";
import { t } from "../i18n.js";
import { toast } from "../ui/popover.js";
import { dist, projectOnWall, wallFrame, pointInPolygon, area, labelPoint, bounds, fitView } from "../model/geometry.js";
import { normalizeHouse } from "../model/house.js";
import * as E from "./ops.js";
import { parseDXF, parseSVG, proposeWalls, placeAt, guessUnits } from "./import.js";
import { isPdf, openPdf, renderPdfPage, imageSize } from "./picture.js";
import { ICONS, ICON_NAMES, PLACEABLE, domainOf, kindOf, defaultIcon, entityName, groupByArea, roomForArea } from "../ha/entities.js";

const NS = "http://www.w3.org/2000/svg";
const s = (tag, attrs = {}) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) if (v != null) e.setAttribute(k, v); return e; };
const TOOLS = [
  ["select", "Select", "cursor"], ["wall", "Wall", "wall"], ["door", "Door", "door"], ["window", "Window", "window"],
  ["room", "Room", "room"], ["device", "Device", "device"], ["calibrate", "Calibrate", "ruler"], ["move", "Move Plan", "hand"],
];
const HINT = {
  select: "Tap a wall, door, window or room to edit it. Drag a corner or an opening to move it. Drag empty space to pan.",
  wall: "Tap to start, tap for each corner. Double-tap or Enter ends the wall; tapping the first corner closes it.",
  door: "Tap on a wall to put a door there.",
  window: "Tap on a wall to put a window there.",
  room: "Tap the corners of the room. Tap the first corner or press Enter to finish.",
  device: "Pick a Home Assistant entity in the list, then tap where the device is.",
  devicePlace: "Tap on the plan where {name} is.",
  calibrate: "Tap two points on the plan whose real distance you know, then enter it.",
  move: "Drag the plan picture to line it up with the walls or the floor below.",
};

/**
 * mountEditor(app, host) → { destroy }
 * app: { house, version, store, state, setHouse(house, { dirty }), saveHouse(), exitEditor() }
 */
export function mountEditor(app, host) {
  const hist = E.createHistory(app.house);
  let floorId = app.state.floor !== "all" && app.house.floors.some((f) => f.id === app.state.floor) ? app.state.floor : app.house.floors[0]?.id;
  let tool = "select", sel = null, draft = [], cal = [], hover = null, preview = null, proposal = null, pdf = null;
  let grid = 0.05, ortho = true, thickness = 0.24;
  let pick = null, query = "";             // device tool: the entity to place, the list's search text
  let view = { scale: 40, ox: 0, oy: 0 }, fitted = false;
  const planUrls = new Map();

  const cur = () => preview || hist.current;
  const floor = () => cur().floors.find((f) => f.id === floorId) || null;
  const below = () => { const f = floor(); return f ? [...cur().floors].reverse().find((x) => x.elevation < f.elevation) : null; };

  // ── layout ──
  const svg = s("svg", { class: "hm-edsvg", "aria-label": t("Floor plan editor"), role: "img" });
  const canvas = h("div", { class: "hm-edcanvas", tabindex: "0" }, svg);
  const toolbar = h("div", { class: "hm-edtools m-toolbar", role: "toolbar", "aria-label": t("Tools") });
  const side = h("aside", { class: "m-card hm-edside", "aria-label": t("Properties") });
  const bottom = h("div", { class: "hm-edbottom" });
  const hint = h("p", { class: "m-hint hm-edhint", role: "status", "aria-live": "polite" });
  const root = h("div", { class: "hm-editor" }, h("div", { class: "hm-edstage" }, canvas, toolbar, hint, bottom), side);
  clear(host, root);

  // ── coordinates ──
  const toPlan = (e) => { const r = svg.getBoundingClientRect(); return [(e.clientX - r.left - view.ox) / view.scale, (e.clientY - r.top - view.oy) / view.scale]; };
  const tol = (px = 10) => px / view.scale;

  function fit() {
    const f = floor();
    const pts = f ? [...f.walls.flatMap((w) => [w.a, w.b]), ...f.rooms.flatMap((r) => r.polygon)] : [];
    if (f?.plan) { const p = f.plan; pts.push(p.origin, [p.origin[0] + p.width * p.scale, p.origin[1] + p.height * p.scale]); }
    const b = pts.length ? bounds(pts) : { minX: 0, minY: 0, maxX: 12, maxY: 10, w: 12, h: 10, cx: 6, cy: 5 };
    // leave room for the toolbar on top and the floor row at the bottom
    const H = canvas.clientHeight || 600;
    view = fitView(b, canvas.clientWidth || 800, Math.max(120, H - 130), 36);
    view.oy += 62;
    fitted = true;
  }

  // ── commit ──
  function commit(next, { keepSel = false } = {}) {
    preview = null;
    if (next === hist.current) return draw();
    hist.push(normalizeKeep(next));
    if (!keepSel) sel = null;
    app.setHouse(hist.current, { dirty: true });
    draw(); panel(); tools();
  }
  // keep the editor's own ids and shapes; only fill defaults (normalizeHouse never drops valid parts)
  const normalizeKeep = (x) => normalizeHouse(x);

  // ── drawing ──
  function draw() {
    if (!fitted && canvas.clientWidth) fit();
    const f = floor();
    svg.replaceChildren();
    const g = s("g", { transform: `translate(${view.ox} ${view.oy}) scale(${view.scale})` });
    svg.append(g);
    if (!f) return;
    // plan picture
    if (f.plan) {
      const p = f.plan;
      const img = s("image", { x: p.origin[0], y: p.origin[1], width: p.width * p.scale, height: p.height * p.scale, opacity: p.opacity, preserveAspectRatio: "none", class: "hm-edplan" });
      const url = planUrls.get(p.file);
      if (url) img.setAttribute("href", url);
      else app.store.fileUrl(p.file).then((u) => { planUrls.set(p.file, u); draw(); }).catch(() => {});
      g.append(img);
    }
    // floor below as a ghost (to align floors)
    const lo = below();
    if (lo) for (const w of lo.walls) g.append(s("line", { x1: w.a[0], y1: w.a[1], x2: w.b[0], y2: w.b[1], class: "hm-edghost", "stroke-width": w.thickness }));
    // rooms
    for (const r of f.rooms) {
      g.append(s("polygon", { points: r.polygon.map((q) => q.join(",")).join(" "), class: "hm-edroom", "data-tint": r.tint, "data-sel": sel?.type === "room" && sel.id === r.id ? "" : null }));
      if (r.name) { const [x, y] = labelPoint(r.polygon); const tx = s("text", { x, y, class: "hm-edroomname", "font-size": 12 / view.scale }); tx.textContent = t(r.name); g.append(tx); }
    }
    // walls
    for (const w of f.walls) {
      const isSel = sel?.type === "wall" && sel.id === w.id;
      g.append(s("line", { x1: w.a[0], y1: w.a[1], x2: w.b[0], y2: w.b[1], class: "hm-edwall", "data-sel": isSel ? "" : null, "stroke-width": w.thickness }));
    }
    // openings
    for (const o of f.openings) {
      const w = f.walls.find((x) => x.id === o.wall);
      const { dir } = wallFrame(w);
      const a = [w.a[0] + dir[0] * (o.offset - o.width / 2), w.a[1] + dir[1] * (o.offset - o.width / 2)];
      const b = [w.a[0] + dir[0] * (o.offset + o.width / 2), w.a[1] + dir[1] * (o.offset + o.width / 2)];
      g.append(s("line", { x1: a[0], y1: a[1], x2: b[0], y2: b[1], class: `hm-edopen hm-ed${o.kind}`, "data-sel": sel?.type === "opening" && sel.id === o.id ? "" : null, "stroke-width": w.thickness * 1.15 }));
    }
    // devices: a dot with the icon, the label below while selected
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
    // handles of the selected wall
    if (sel?.type === "wall") {
      const w = f.walls.find((x) => x.id === sel.id);
      if (w) for (const q of [w.a, w.b]) g.append(s("circle", { cx: q[0], cy: q[1], r: 7 / view.scale, class: "hm-edhandle" }));
    }
    // wall proposals from an import
    if (proposal) for (const w of proposal.walls) g.append(s("line", { x1: w.a[0], y1: w.a[1], x2: w.b[0], y2: w.b[1], class: "hm-edproposal", "stroke-width": w.thickness }));
    // draft (wall chain or room polygon) with the rubber band to the pointer
    const pts = hover && draft.length ? [...draft, hover.p] : draft;
    if (pts.length) {
      if (tool === "room") g.append(s("polygon", { points: pts.map((q) => q.join(",")).join(" "), class: "hm-eddraftroom" }));
      else g.append(s("polyline", { points: pts.map((q) => q.join(",")).join(" "), class: "hm-eddraft", "stroke-width": thickness }));
      for (const q of draft) g.append(s("circle", { cx: q[0], cy: q[1], r: 4 / view.scale, class: "hm-eddot" }));
      if (hover && draft.length) {
        const last = draft[draft.length - 1], m = [(last[0] + hover.p[0]) / 2, (last[1] + hover.p[1]) / 2];
        const tx = s("text", { x: m[0], y: m[1] - 8 / view.scale, class: "hm-edlen", "font-size": 12 / view.scale });
        tx.textContent = `${dist(last, hover.p).toFixed(2)} m`;
        g.append(tx);
      }
    }
    // calibration points
    if (cal.length) {
      const cp = cal.length === 1 && hover ? [...cal, hover.p] : cal;
      if (cp.length === 2) g.append(s("line", { x1: cp[0][0], y1: cp[0][1], x2: cp[1][0], y2: cp[1][1], class: "hm-edcal" }));
      for (const q of cal) g.append(s("circle", { cx: q[0], cy: q[1], r: 5 / view.scale, class: "hm-edcaldot" }));
    }
    // snap indicator
    if (hover && (["wall", "room", "door", "window"].includes(tool) || (tool === "device" && pick))) g.append(s("circle", { cx: hover.p[0], cy: hover.p[1], r: 5 / view.scale, class: "hm-edsnap", "data-kind": hover.kind }));
  }

  // ── tools, hint, floors, snapping ──
  function tools() {
    clear(toolbar,
      TOOLS.map(([id, label, ic]) => h("button", { type: "button", class: "m-chip", "aria-pressed": String(tool === id), title: t(label), onclick: () => setTool(id) }, icon(ic, { cls: "" }), h("span", { class: "hm-edtlabel" }, t(label)))),
      h("span", { class: "hm-edsep", "aria-hidden": "true" }),
      h("button", { type: "button", class: "m-circle", "data-size": "xs", "aria-label": t("Undo"), title: t("Undo"), disabled: !hist.canUndo || null, onclick: undo }, icon("undo", { cls: "" })),
      h("button", { type: "button", class: "m-circle", "data-size": "xs", "aria-label": t("Redo"), title: t("Redo"), disabled: !hist.canRedo || null, onclick: redo }, icon("redo", { cls: "" })),
      h("button", { type: "button", class: "m-btn hm-edsave", disabled: !app.dirty || null, onclick: () => app.saveHouse() }, app.dirty ? t("Save") : t("Saved")),
      h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: () => app.exitEditor() }, t("Done")));
    hint.textContent = tool === "device" && pick ? t(HINT.devicePlace, { name: pick.name }) : t(HINT[tool]);
    const fl = [...cur().floors].reverse();
    clear(bottom,
      h("div", { class: "m-floors", "data-row": "", role: "radiogroup", "aria-label": t("Floor") },
        fl.map((f) => h("button", { type: "button", role: "radio", "aria-checked": String(f.id === floorId), onclick: () => setFloor(f.id) }, t(f.name))),
        h("button", { type: "button", onclick: addFloor }, icon("plus", { cls: "hm-ico hm-ico-sm" }), t("Add Floor"))),
      h("label", { class: "hm-edsnapopt" }, h("span", {}, t("Grid")),
        h("select", { class: "m-select", onchange: (e) => { grid = Number(e.target.value); } },
          [[0, t("Off")], [0.01, "1 cm"], [0.05, "5 cm"], [0.1, "10 cm"], [0.25, "25 cm"]].map(([v, l]) => h("option", { value: v, selected: v === grid || null }, l)))),
      h("button", { type: "button", class: "m-chip", "aria-pressed": String(ortho), onclick: (e) => { ortho = !ortho; e.currentTarget.setAttribute("aria-pressed", String(ortho)); } }, t("Right Angles")));
  }

  function setTool(id) {
    tool = id; draft = []; cal = []; hover = null; pick = null;
    if (id !== "select") sel = null;
    tools(); panel(); draw();
    canvas.dataset.tool = id;
  }
  function setFloor(id) { floorId = id; sel = null; draft = []; cal = []; fitted = false; app.state.floor = id; tools(); panel(); draw(); }
  function undo() { preview = null; hist.undo(); sel = null; app.setHouse(hist.current, { dirty: true }); tools(); panel(); draw(); }
  function redo() { preview = null; hist.redo(); sel = null; app.setHouse(hist.current, { dirty: true }); tools(); panel(); draw(); }
  function addFloor() { const r = E.addFloor(hist.current, t("New Floor")); floorId = r.id; commit(r.house); fitted = false; draw(); }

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
    if (!f) { clear(side, title(t("No Floor Yet")), btn(t("Add Floor"), addFloor, "")); return; }
    if (proposal) return clear(side, proposalPanel());
    if (tool === "calibrate") return clear(side, calibratePanel(f));
    if (sel?.type === "wall") { const w = f.walls.find((x) => x.id === sel.id); if (w) return clear(side, wallPanel(f, w)); }
    if (sel?.type === "opening") { const o = f.openings.find((x) => x.id === sel.id); if (o) return clear(side, openingPanel(f, o)); }
    if (sel?.type === "room") { const r = f.rooms.find((x) => x.id === sel.id); if (r) return clear(side, roomPanel(f, r)); }
    if (sel?.type === "device") { const d = cur().devices.find((x) => x.id === sel.id); if (d) return clear(side, devicePanel(f, d)); }
    if (tool === "device") return clear(side, entityPanel(f));
    clear(side, floorPanel(f));
  }

  function floorPanel(f) {
    const up = (patch) => commit(E.updateFloor(hist.current, f.id, patch));
    const planFile = h("input", { type: "file", accept: "image/png,image/jpeg,image/webp,application/pdf,.pdf", hidden: true, onchange: (e) => loadPicture(e.target.files[0], e.target) });
    const houseFile = h("input", { type: "file", accept: ".json,application/json", hidden: true, onchange: (e) => importHouse(e.target.files[0], e.target) });
    const vecFile = h("input", { type: "file", accept: ".svg,.dxf,image/svg+xml", hidden: true, onchange: (e) => importVector(e.target.files[0], e.target) });
    const p = f.plan;
    return [
      title(t("Floor")),
      text(t("Name"), f.name, (v) => v && up({ name: v })),
      h("div", { class: "hm-edgrid" },
        num(t("Floor Level"), f.elevation, (v) => up({ elevation: v ?? 0 }), { min: -10 }),
        num(t("Storey Height"), f.height, (v) => v > 0 && up({ height: v })),
        num(t("Wall Height"), f.wallHeight, (v) => v > 0 && up({ wallHeight: v }))),
      h("button", { type: "button", class: "m-chip hm-edshell", "aria-pressed": String(!!f.shell), onclick: () => up({ shell: !f.shell }) }, t("Shell Only (Not Our Floor)")),
      f.shell ? h("p", { class: "m-hint" }, t("Only the outer walls are shown, in a neutral colour, without rooms or devices.")) : null,
      h("div", { class: "m-sep" }),
      h("div", { class: "m-section-title" }, t("Plan Picture")),
      pdf ? pdfPanel(f) : null,
      h("div", { class: "hm-edrow" }, btn(p ? t("Replace Plan") : t("Load Plan"), () => planFile.click(), p ? "ghost" : ""), planFile),
      p ? h("label", { class: "m-field" }, h("span", { class: "m-label" }, t("Opacity")),
        h("input", { type: "range", class: "hm-range", min: 0.1, max: 1, step: 0.05, value: p.opacity, onchange: (e) => up({ plan: { ...p, opacity: Number(e.target.value) } }) })) : null,
      p ? h("p", { class: "m-hint" }, p.ratio ? t("Scale from the drawing: 1:{n}. Check it with Calibrate.", { n: p.ratio }) : t("Calibrate the scale before tracing walls.")) : null,
      p ? dangerBtn(t("Remove Plan"), t("Remove? Tap Again"), () => up({ plan: null })) : null,
      h("div", { class: "m-sep" }),
      h("div", { class: "m-section-title" }, t("Walls From a Drawing")),
      h("p", { class: "m-hint" }, t("An SVG or DXF export of the plan: the walls are offered as a proposal to confirm.")),
      h("div", { class: "hm-edrow" }, btn(t("Import SVG or DXF"), () => vecFile.click()), vecFile),
      h("div", { class: "m-sep" }),
      h("div", { class: "m-section-title" }, t("House File")),
      h("p", { class: "m-hint" }, t("The whole house (all floors, rooms and devices) as a file: to keep a copy or to load a prepared plan. Loading replaces the plan; Undo brings it back.")),
      h("div", { class: "hm-edrow" }, btn(t("Load House File"), () => houseFile.click()), btn(t("Save as File"), exportHouse), houseFile),
      h("div", { class: "m-sep" }),
      h("p", { class: "m-hint" }, t("{w} walls, {o} doors and windows, {r} rooms", { w: f.walls.length, o: f.openings.length, r: f.rooms.length })),
      cur().floors.length > 1 ? dangerBtn(t("Delete Floor"), t("Delete Floor? Tap Again"), () => { const nh = E.deleteFloor(hist.current, f.id); floorId = nh.floors[0]?.id; fitted = false; commit(nh); }) : null,
    ];
  }

  /** A house file (JSON in the data model) replaces the plan; it is an undoable edit like any other. */
  async function importHouse(file, input) {
    if (!file) return;
    input.value = "";
    try {
      const raw = JSON.parse(await file.text());
      const next = normalizeHouse(raw);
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

  function pdfPanel(f) {
    const pageSel = h("select", { class: "m-select" }, Array.from({ length: pdf.pages }, (_, i) => h("option", { value: i + 1, selected: i + 1 === pdf.page || null }, t("Page {n}", { n: i + 1 }))));
    const ratio = h("input", { class: "m-input", type: "number", min: 1, step: 1, value: pdf.ratio || 50 });
    return h("div", { class: "hm-edpdf" },
      h("p", { class: "m-hint" }, t("{name}: {n} pages. Pick the page of this floor and the drawing scale.", { name: pdf.name, n: pdf.pages })),
      h("div", { class: "hm-edgrid" },
        h("label", { class: "m-field" }, h("span", { class: "m-label" }, t("Page")), pageSel),
        h("label", { class: "m-field" }, h("span", { class: "m-label" }, t("Drawing Scale 1:")), ratio)),
      h("div", { class: "hm-edrow" },
        btn(t("Use This Page"), async () => {
          pdf.page = Number(pageSel.value); pdf.ratio = Number(ratio.value) || null;
          try {
            const r = await renderPdfPage(pdf.doc, pdf.page);
            await placePicture(f, r.blob, `${pdf.name} p${pdf.page}`, r.width, r.height, { ratio: pdf.ratio, renderScale: r.renderScale });
            pdf = null; panel();
          } catch (err) { toast(t("Could not read the PDF: {msg}", { msg: err.message }), { error: true }); }
        }, ""),
        btn(t("Cancel"), () => { pdf = null; panel(); })));
  }

  async function loadPicture(file, input) {
    input.value = "";
    if (!file) return;
    try {
      if (isPdf(file)) { const d = await openPdf(file); pdf = { ...d, page: 1, ratio: 50, name: file.name }; panel(); return; }
      const { width, height } = await imageSize(file);
      await placePicture(floor(), file, file.name, width, height, {});
    } catch (err) { toast(t("Could not load the plan: {msg}", { msg: err.message }), { error: true }); }
  }

  async function placePicture(f, blob, name, width, height, { ratio = null, renderScale = null }) {
    const up = await app.store.upload(blob, name);
    planUrls.set(up.id, URL.createObjectURL(blob));
    const scale = ratio && renderScale ? E.scaleFromRatio(renderScale, ratio) : 10 / Math.max(width, height) * 1.5; // without a scale: about 15 m wide
    const nh = E.clone(hist.current);
    nh.files = { ...(nh.files || {}), [up.id]: { id: up.id, name, type: up.type || blob.type } };
    const target = nh.floors.find((x) => x.id === f.id);
    const old = target.plan;
    target.plan = { file: up.id, name, width, height, scale, origin: old?.origin || [0, 0], rotation: 0, opacity: old?.opacity ?? 0.6, ratio, renderScale };
    fitted = false;
    commit(nh);
    toast(ratio ? t("Plan loaded at 1:{n}. Check the scale with Calibrate.", { n: ratio }) : t("Plan loaded. Calibrate the scale next."));
    if (!ratio) setTool("calibrate");
  }

  async function importVector(file, input) {
    input.value = "";
    if (!file) return;
    const txt = await file.text();
    const dxf = /\.dxf$/i.test(file.name) || /^\s*0\s*\r?\n\s*SECTION/.test(txt);
    const parsed = dxf ? parseDXF(txt) : parseSVG(txt);
    if (!parsed.segments.length) { toast(t("No lines found in {name}.", { name: file.name }), { error: true }); return; }
    const unit = dxf ? parsed.unitsToMetres : guessUnits(parsed.segments);
    proposal = { name: file.name, segments: parsed.segments, unit, walls: [] };
    buildProposal();
    panel(); draw();
  }
  function buildProposal() {
    const f = floor();
    const b = f && f.walls.length ? bounds(f.walls.flatMap((w) => [w.a, w.b])) : { minX: 0, minY: 0 };
    proposal.walls = placeAt(proposeWalls(proposal.segments, proposal.unit), b.minX, b.minY);
  }
  function proposalPanel() {
    const unitSel = h("select", { class: "m-select", onchange: (e) => { proposal.unit = Number(e.target.value); buildProposal(); panel(); draw(); } },
      [[1, t("Metres")], [0.01, t("Centimetres")], [0.001, t("Millimetres")]].map(([v, l]) => h("option", { value: v, selected: Math.abs(v - proposal.unit) < 1e-9 || null }, l)));
    return [
      title(t("Wall Proposal")),
      h("p", { class: "m-hint" }, t("{n} walls found in {name}. They are shown dashed; check them against the plan.", { n: proposal.walls.length, name: proposal.name })),
      h("label", { class: "m-field" }, h("span", { class: "m-label" }, t("Drawing Unit")), unitSel),
      h("div", { class: "hm-edrow" },
        btn(t("Add These Walls"), () => {
          let nh = hist.current;
          for (const w of proposal.walls) nh = E.addWalls(nh, floorId, [w.a, w.b], { thickness: w.thickness }).house;
          proposal = null; commit(nh); toast(t("Walls added. Undo takes them back."));
        }, ""),
        btn(t("Discard"), () => { proposal = null; panel(); draw(); })),
    ];
  }

  function calibratePanel(f) {
    const len = h("input", { class: "m-input", type: "number", min: 0.01, step: 0.01, placeholder: "4.50", "data-autofocus": "" });
    const apply = () => {
      const m = Number(len.value);
      if (cal.length !== 2 || !(m > 0) || !f.plan) return;
      const p = f.plan;
      const now = dist(cal[0], cal[1]);
      const k = m / now;                       // grow the picture by k around the first point
      const origin = [cal[0][0] + (p.origin[0] - cal[0][0]) * k, cal[0][1] + (p.origin[1] - cal[0][1]) * k];
      cal = [];
      commit(E.updateFloor(hist.current, f.id, { plan: { ...p, scale: p.scale * k, origin } }));
      toast(t("Scale set: 1 m = {px} pixels of the plan.", { px: (1 / (p.scale * k)).toFixed(1) }));
      setTool("wall");
    };
    len.addEventListener("keydown", (e) => { if (e.key === "Enter") apply(); });
    return [
      title(t("Calibrate")),
      !f.plan ? h("p", { class: "m-hint" }, t("Load a plan picture first.")) : null,
      h("p", { class: "m-hint" }, cal.length < 2 ? t("Point {n} of 2: tap a point on the plan.", { n: cal.length + 1 }) : t("Distance on the plan now: {m} m.", { m: dist(cal[0], cal[1]).toFixed(3) })),
      h("label", { class: "m-field" }, h("span", { class: "m-label" }, t("Real Length (m)")), len),
      h("div", { class: "hm-edrow" }, btn(t("Apply"), apply, "", { disabled: cal.length !== 2 || null }), btn(t("Start Over"), () => { cal = []; panel(); draw(); })),
    ];
  }

  function wallPanel(f, w) {
    const up = (patch) => commit(E.updateWall(hist.current, f.id, w.id, patch), { keepSel: true });
    return [
      title(t("Wall")),
      h("p", { class: "m-hint" }, t("Length {m} m", { m: wallFrame(w).length.toFixed(2) })),
      h("div", { class: "hm-edgrid" },
        num(t("Thickness"), w.thickness, (v) => v > 0 && (thickness = v, up({ thickness: v }))),
        num(t("Height"), w.height, (v) => up({ height: v && v > 0 ? v : null }), { placeholder: String(f.wallHeight) })),
      dangerBtn(t("Delete Wall"), t("Delete? Tap Again"), () => commit(E.deleteWall(hist.current, f.id, w.id))),
    ];
  }

  function openingPanel(f, o) {
    const up = (patch) => commit(E.updateOpening(hist.current, f.id, o.id, patch), { keepSel: true });
    const kinds = h("div", { class: "m-seg", role: "group", "aria-label": t("Kind") },
      [["door", t("Door")], ["window", t("Window")], ["passage", t("Passage")]].map(([k, l]) => h("button", { type: "button", "aria-pressed": String(o.kind === k), onclick: () => up({ kind: k }) }, l)));
    return [
      title(o.kind === "window" ? t("Window") : o.kind === "passage" ? t("Passage") : t("Door")),
      kinds,
      h("div", { class: "hm-edgrid" },
        num(t("Width"), o.width, (v) => v > 0 && up({ width: v })),
        num(t("Height"), o.height, (v) => v > 0 && up({ height: v })),
        o.kind === "window" ? num(t("Sill Height"), o.sill, (v) => up({ sill: Math.max(0, v || 0) })) : null),
      dangerBtn(t("Delete"), t("Delete? Tap Again"), () => commit(E.deleteOpening(hist.current, f.id, o.id))),
    ];
  }

  function roomPanel(f, r) {
    const up = (patch) => commit(E.updateRoom(hist.current, f.id, r.id, patch), { keepSel: true });
    return [
      title(t("Room")),
      text(t("Name"), r.name, (v) => up({ name: v }), { "data-autofocus": "", placeholder: t("Kitchen") }),
      h("p", { class: "m-hint" }, t("Area {a} m²", { a: area(r.polygon).toFixed(1) })),
      h("div", { class: "m-field" }, h("span", { class: "m-label" }, t("Colour")),
        h("div", { class: "hm-edtints", role: "radiogroup", "aria-label": t("Colour") },
          [0, 1, 2, 3, 4, 5, 6, 7].map((i) => h("button", { type: "button", role: "radio", class: "hm-edtint", "data-tint": i, "aria-checked": String(r.tint === i), "aria-label": i ? t("Colour {n}", { n: i }) : t("No Colour"), onclick: () => up({ tint: i }) })))),
      dangerBtn(t("Delete Room"), t("Delete? Tap Again"), () => commit(E.deleteRoom(hist.current, f.id, r.id))),
    ];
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

  // ── pointer input ──
  const pointers = new Map();
  let press = null, pinch = null;

  function snapped(raw) {
    const f = floor();
    const from = tool === "wall" || tool === "room" ? draft[draft.length - 1] || null : null;
    return E.snapPoint(raw, { floor: f, from, grid, ortho, radius: tol(14) });
  }

  function hit(p) {
    const f = floor();
    if (!f) return null;
    if (sel?.type === "wall") {
      const w = f.walls.find((x) => x.id === sel.id);
      if (w) for (const q of [w.a, w.b]) if (dist(q, p) <= tol(12)) return { type: "corner", at: q };
    }
    const dv = E.deviceAt(cur(), f.id, p, tol(13));
    if (dv) return { type: "device", id: dv.id };
    for (const o of f.openings) {
      const w = f.walls.find((x) => x.id === o.wall);
      const pr = projectOnWall(w, p);
      if (Math.abs(pr.t - o.offset) <= o.width / 2 && Math.abs(pr.d) <= w.thickness / 2 + tol(6)) return { type: "opening", id: o.id };
    }
    const wh = E.wallAt(f, p, tol(8));
    if (wh) return { type: "wall", id: wh.wall.id };
    let best = null;
    for (const r of f.rooms) if (pointInPolygon(p, r.polygon) && (!best || area(r.polygon) < best.a)) best = { type: "room", id: r.id, a: area(r.polygon) };
    return best && { type: "room", id: best.id };
  }

  svg.addEventListener("pointerdown", (e) => {
    canvas.focus({ preventScroll: true, focusVisible: false });
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    svg.setPointerCapture(e.pointerId);
    if (pointers.size === 2) { press = null; pinch = null; return; }
    const p = toPlan(e);
    press = { x: e.clientX, y: e.clientY, p, moved: false, button: e.button, drag: null };
    if (e.button === 1 || e.button === 2) { press.drag = { kind: "pan" }; return; }
    if (tool === "select") {
      const hh = hit(p);
      if (hh?.type === "corner") press.drag = { kind: "corner", from: hh.at };
      else if (hh?.type === "opening" && sel?.type === "opening" && sel.id === hh.id) press.drag = { kind: "opening", id: hh.id };
      else if (hh?.type === "device") { sel = { type: "device", id: hh.id }; press.drag = { kind: "device", id: hh.id, target: hh }; panel(); draw(); }
      else press.drag = { kind: "pan", target: hh };
    } else if (tool === "move" && floor()?.plan) press.drag = { kind: "plan", origin: [...floor().plan.origin] };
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
        const f = floor();
        if (press.drag.kind === "pan") { view.ox += e.movementX; view.oy += e.movementY; draw(); return; }
        if (press.drag.kind === "corner") { const q = E.snapPoint(p, { floor: { ...f, walls: f.walls.filter((w) => w.id !== sel.id) }, grid, ortho: false, radius: tol(14) }).p; preview = E.moveCorner(hist.current, f.id, press.drag.from, q); draw(); return; }
        if (press.drag.kind === "device") { preview = E.updateDevice(hist.current, press.drag.id, { at: grid ? E.snapGrid(p, grid) : p }); draw(); return; }
        if (press.drag.kind === "opening") { const o = f.openings.find((x) => x.id === press.drag.id); const w = f.walls.find((x) => x.id === o.wall); preview = E.updateOpening(hist.current, f.id, o.id, { offset: projectOnWall(w, p).t }); draw(); return; }
        if (press.drag.kind === "plan") { const pl = hist.current.floors.find((x) => x.id === floorId).plan; preview = E.updateFloor(hist.current, floorId, { plan: { ...pl, origin: [press.drag.origin[0] + p[0] - press.p[0], press.drag.origin[1] + p[1] - press.p[1]].map((v) => Math.round(v * 1000) / 1000) } }); draw(); return; }
      }
    }
    if (["wall", "room", "door", "window", "calibrate", "device"].includes(tool)) {
      if (tool === "door" || tool === "window") { const wh = E.wallAt(floor(), p, tol(14)); hover = wh ? { p: [wh.wall.a[0] + wallFrame(wh.wall).dir[0] * wh.t, wh.wall.a[1] + wallFrame(wh.wall).dir[1] * wh.t], kind: "wall" } : null; }
      else if (tool === "calibrate") hover = { p, kind: "free" };
      else if (tool === "device") hover = pick ? { p, kind: "free" } : null;
      else hover = snapped(p);
      draw();
    }
  });

  const end = (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    const pr = press;
    press = null;
    if (!pr) return;
    if (pr.moved) {
      if (pr.drag && pr.drag.kind !== "pan" && preview) commit(preview, { keepSel: true });
      return;
    }
    if (e.type === "pointercancel") return;
    click(pr.p, pr.drag?.target);
  };
  svg.addEventListener("pointerup", end);
  svg.addEventListener("pointercancel", end);
  svg.addEventListener("contextmenu", (e) => e.preventDefault());
  svg.addEventListener("dblclick", (e) => { e.preventDefault(); if (tool === "wall" || tool === "room") finishDraft(); });
  svg.addEventListener("wheel", (e) => { e.preventDefault(); const r = svg.getBoundingClientRect(); zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - r.left, e.clientY - r.top); draw(); }, { passive: false });

  function zoomAt(k, cx, cy) {
    const sc = Math.max(2, Math.min(800, view.scale * k));
    const f = sc / view.scale;
    view = { scale: sc, ox: cx - (cx - view.ox) * f, oy: cy - (cy - view.oy) * f };
  }

  function click(p, target) {
    const f = floor();
    if (!f) return;
    if (tool === "select") { const hh = target === undefined ? hit(p) : target; sel = hh && hh.type !== "corner" ? { type: hh.type, id: hh.id } : null; panel(); draw(); return; }
    if (tool === "wall" || tool === "room") {
      const q = snapped(p).p;
      // tapping the first point closes the chain
      if (draft.length >= 3 && dist(q, draft[0]) <= tol(14)) { finishDraft(true); return; }
      draft.push(q); draw(); return;
    }
    if (tool === "door" || tool === "window") {
      const wh = E.wallAt(f, p, tol(14));
      if (!wh) { toast(t("Tap on a wall.")); return; }
      const r = E.addOpening(hist.current, f.id, wh.wall.id, wh.t, tool);
      if (r.id) { commit(r.house); sel = { type: "opening", id: r.id }; tool = "select"; canvas.dataset.tool = tool; tools(); panel(); draw(); }
      return;
    }
    if (tool === "calibrate") { if (cal.length >= 2) cal = []; cal.push(p); panel(); draw(); }
    if (tool === "device") { if (pick) placeDevice(p); else toast(t("Pick an entity in the list first.")); }
  }

  function finishDraft(closed = false) {
    if (tool === "wall") {
      const pts = draft.filter((q, i) => i === 0 || dist(q, draft[i - 1]) >= 0.02);
      draft = []; hover = null;
      if (pts.length >= 2) commit(E.addWalls(hist.current, floorId, pts, { thickness, closed }).house);
      else draw();
    } else if (tool === "room") {
      const pts = draft; draft = []; hover = null;
      const r = E.addRoom(hist.current, floorId, pts, "", 0);
      if (r.id) { commit(r.house); sel = { type: "room", id: r.id }; tool = "select"; canvas.dataset.tool = tool; tools(); panel(); draw(); side.querySelector("[data-autofocus]")?.focus(); }
      else { toast(t("A room needs at least three corners.")); draw(); }
    }
  }

  canvas.addEventListener("keydown", (e) => {
    if (e.target.closest("input, select, textarea")) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); return; }
    if (e.key === "Escape") { if (draft.length || cal.length || pick) { draft = []; cal = []; pick = null; tools(); } else sel = null; hover = null; panel(); draw(); return; }
    if (e.key === "Enter") { finishDraft(); return; }
    if ((e.key === "Delete" || e.key === "Backspace") && sel) {
      e.preventDefault();
      const f = floor();
      if (sel.type === "device") { commit(E.deleteDevice(hist.current, sel.id)); return; }
      const op = { wall: E.deleteWall, opening: E.deleteOpening, room: E.deleteRoom }[sel.type];
      if (op) commit(op(hist.current, f.id, sel.id));
      return;
    }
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
