// "Edit": one page at a time, with
//   - the page's own form fields (fill in; panel on the right, boxes on the page),
//   - new form fields (text, checkbox, dropdown, radio group, button): place, move, resize, name,
//     required, options,
//   - text boxes, images, signatures and stamps,
//   - "Replace Text": cover a piece of existing text with a white box and write new text on it.
// Placed things are buttons on the page: drag to move, the corner to resize; with the keyboard
// arrows move (Shift: 10 pt), Alt+arrows resize, Delete removes (with Undo).
// Coordinates are view space in points (see model/geometry.js); k = screen pixels per point.

import { h, icon, iconButton, btn, seg, switchRow, clear } from "./dom.js";
import { toast } from "./popover.js";
import { picker } from "./files.js";
import { openSignature, openStamp } from "./sigpad.js";
import { t, tn } from "../i18n.js";
import { viewSize, toViewRect, clampRect } from "../model/geometry.js";
import { FIELD_LABELS, newField, nameError, parseOptions, existingFields, valueKey } from "../model/forms.js";
import { wrapLine } from "../model/text.js";
import { INKS, newText, newImage, newCover, moveRect, resizeRect } from "../model/items.js";
import { addImage } from "../data/sources.js";
import { renderInto, textRuns } from "../pdf/render.js";

const FIELD_TOOLS = [["text", "field"], ["checkbox", "checkbox"], ["dropdown", "dropdown"], ["radio", "radio"], ["button", "button"]];
const INK_CSS = Object.fromEntries(Object.entries(INKS).map(([k, c]) => [k, `rgb(${c.map((x) => Math.round(x * 255)).join(",")})`]));

export function mountEditor(app, root) {
  const { store, reg } = app;
  let tool = null;                 // { kind: "field", type } | { kind: "text" } | { kind: "image", imageId } | { kind: "stamp", text, color } | { kind: "replace" }
  let selected = null;             // id of a placed field or item
  let renderJob = null;
  let runs = null;                 // text runs of the page (replace mode)
  let drawnKey = "";

  const nav = h("div", { class: "pe-editnav" });
  const canvas = h("canvas", { class: "pe-stagecanvas", "aria-hidden": "true" });
  const layer = h("div", { class: "pe-layer" });
  const sheet = h("div", { class: "pe-sheetpage", tabindex: "0" }, canvas, layer);
  const stage = h("div", { class: "pe-stage" }, sheet);
  const panel = h("aside", { class: "pe-editpanel" });
  const imgInput = picker(async (f) => {
    const img = await app.busy(t("Reading image…"), () => addImage(reg, f[0]));
    if (img) arm({ kind: "image", imageId: img.id });
  }, { multiple: false, accept: "image/png,image/jpeg,image/webp,image/gif" });
  clear(root, h("div", { class: "pe-edit" }, h("section", { class: "pe-editmain" }, nav, stage), panel, imgInput));

  // ── current page ──
  const pages = () => app.doc().pages;
  const page = () => {
    const ps = pages();
    let k = store.get().editPage;
    if (!ps.some((p) => p.key === k)) { k = ps[0]?.key || null; if (k !== store.get().editPage) store.set({ editPage: k }); }
    return ps.find((p) => p.key === k) || null;
  };
  const geo = () => { const p = page(); return p ? app.geoOf(p) : null; };
  const size = () => viewSize(geo());
  const k = () => sheet.clientWidth / size().w || 1;
  const fieldsHere = () => app.doc().fields.filter((f) => f.pageKey === page()?.key);
  const itemsHere = () => app.doc().items.filter((i) => i.pageKey === page()?.key);
  const findObj = (id) => app.doc().fields.find((f) => f.id === id) || app.doc().items.find((i) => i.id === id);
  const allNames = (exceptId) => [
    ...app.doc().fields.filter((f) => f.id !== exceptId).map((f) => f.name),
    ...existingFields(pages(), new Map([...reg.sources].map(([id, s]) => [id, s.info]))).map((f) => f.name),
  ];

  function update(id, patch, label, merge) {
    const d = app.doc();
    if (d.fields.some((f) => f.id === id)) app.commit({ ...d, fields: d.fields.map((f) => (f.id === id ? { ...f, ...patch } : f)) }, label, { merge });
    else app.commit({ ...d, items: d.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) }, label, { merge });
  }
  function removeObj(id) {
    const d = app.doc();
    app.commit({ ...d, fields: d.fields.filter((f) => f.id !== id), items: d.items.filter((i) => i.id !== id) }, "Delete");
    selected = null;
    app.undoable(t("Removed from the page."));
    sheet.focus();
  }

  // ── navigation ──
  function renderNav() {
    const ps = pages();
    const p = page();
    if (!p) { clear(nav); return; }
    const i = ps.indexOf(p);
    const go = (j) => { selected = null; store.set({ editPage: ps[j].key }); };
    const select = h("select", { class: "m-select pe-pagesel", "aria-label": t("Page") },
      ps.map((x, j) => h("option", { value: String(j), selected: j === i }, t("Page {n}", { n: j + 1 }))));
    select.addEventListener("change", () => go(Number(select.value)));
    clear(nav,
      iconButton("left", t("Previous Page"), () => go(i - 1), { disabled: i === 0 }),
      select,
      h("span", { class: "pe-navof", text: t("of {n}", { n: ps.length }) }),
      iconButton("right", t("Next Page"), () => go(i + 1), { disabled: i === ps.length - 1 }));
  }

  // ── page image ──
  function drawPage(force = false) {
    const p = page();
    if (!p) return;
    const vs = size();
    sheet.style.aspectRatio = `${vs.w} / ${vs.h}`;
    sheet.style.setProperty("--pe-ratio", String(vs.w / vs.h));
    const w = Math.round(sheet.clientWidth);
    const key = `${p.src}#${p.index}#${p.rot}#${w}`;
    if (!force && key === drawnKey) return;
    renderJob?.cancel();
    const src = reg.sources.get(p.src);
    if (!src || !w) return;
    renderJob = renderInto(src, p.index, canvas, { cssWidth: w, extraRot: p.rot, maxScale: 2.5 });
    renderJob.done.then((ok) => { if (ok) drawnKey = key; });
  }

  // ── overlay ──
  const px = (r) => { const s = k(); return { left: `${r.x * s}px`, top: `${r.y * s}px`, width: `${r.w * s}px`, height: `${r.h * s}px` }; };

  function renderLayer() {
    const p = page();
    if (!p) { clear(layer); return; }
    const s = k();
    const g = geo();
    const kids = [];
    // the page's own fields
    const info = reg.sources.get(p.src)?.info;
    for (const f of info?.fields || []) {
      for (const w of f.widgets) {
        if (w.pageIndex !== p.index) continue;
        const r = toViewRect(g, w.rect);
        kids.push(h("button", { type: "button", class: "pe-widget", style: px(r), tabindex: "-1", title: f.name, "aria-hidden": "true",
          onclick: () => panel.querySelector(`[data-fill="${CSS.escape(f.name)}"]`)?.focus() }));
      }
    }
    // text runs for "Replace Text"
    if (tool?.kind === "replace") {
      if (!runs) loadRuns();
      else for (const r of runs) kids.push(h("button", { type: "button", class: "pe-run", style: px(r.rect), title: r.str, "aria-label": `${t("Replace")}: ${r.str}`,
        onclick: (e) => { e.stopPropagation(); place(newCover(p.key, r.rect, r.str, Math.round(r.size * 10) / 10)); } }));
    }
    // placed fields and items
    for (const f of fieldsHere()) kids.push(objEl(f, "field", s));
    for (const it of itemsHere()) kids.push(objEl(it, "item", s));
    const focused = layer.contains(document.activeElement) ? document.activeElement.closest(".pe-obj")?.dataset.id : null;
    clear(layer, kids);
    if (focused) layer.querySelector(`.pe-obj[data-id="${focused}"]`)?.focus({ preventScroll: true });
    sheet.classList.toggle("is-armed", !!tool && tool.kind !== "replace");
  }

  function objEl(o, kind, s) {
    let body;
    if (kind === "field") {
      const label = o.type === "button" ? o.label || o.name : o.name;
      body = h("span", { class: "pe-fieldlabel" }, icon(FIELD_TOOLS.find(([x]) => x === o.type)[1], { cls: "" }), o.rect.w * s > 60 ? h("span", { text: label }) : null);
    } else if (o.type === "image") {
      body = h("img", { src: reg.images.get(o.imageId)?.url || "", alt: "", draggable: "false" });
    } else {
      body = h("span", { class: "pe-objtext", style: { fontSize: `${(o.size || 12) * s}px`, color: INK_CSS[o.color] || INK_CSS.black }, text: o.stamp ? String(o.text).toUpperCase() : o.text });
    }
    const name = kind === "field" ? `${t(FIELD_LABELS[o.type])} ${o.name}` : o.type === "image" ? t("Image") : o.type === "cover" ? `${t("Replaced Text")}: ${o.text}` : `${t("Text")}: ${o.text}`;
    return h("div", { class: "pe-obj", role: "button", tabindex: "0", dataset: { id: o.id, kind, type: o.type, stamp: o.stamp ? "true" : "", sel: o.id === selected ? "true" : "" },
      "aria-pressed": String(o.id === selected), "aria-label": `${name}. ${t("Arrows move, Alt+arrows resize, Delete removes.")}`,
      style: { ...px(o.rect), ...(o.stamp ? { color: INK_CSS[o.color] || INK_CSS.black } : {}) } },
      body, h("span", { class: "pe-handle", "aria-hidden": "true" }));
  }

  async function loadRuns() {
    const p = page();
    const mine = p.key;
    runs = [];
    try { runs = await textRuns(reg.sources.get(p.src), p.index, p.rot); } catch { runs = []; }
    if (page()?.key !== mine || tool?.kind !== "replace") return;
    if (!runs.length) toast(t("No text found on this page (scanned pages have only pictures of text)."));
    renderLayer();
  }

  // ── placing ──
  function arm(next) {
    tool = next;
    runs = null;
    renderLayer();
    renderPanel();
    if (next && next.kind !== "replace") sheet.focus({ preventScroll: true });
  }
  function place(obj) {
    const vs = size();
    obj = { ...obj, rect: clampRect(obj.rect, vs) };
    const d = app.doc();
    if (obj.id.startsWith("f")) app.commit({ ...d, fields: [...d.fields, obj] }, "Add Field");
    else app.commit({ ...d, items: [...d.items, obj] }, obj.type === "cover" ? "Replace Text" : "Add Content");
    selected = obj.id;
    if (tool?.kind !== "replace") tool = null;
    renderLayer();
    renderPanel();
    requestAnimationFrame(() => layer.querySelector(`.pe-obj[data-id="${obj.id}"]`)?.focus());
  }
  function placeAt(u, v) {
    const p = page();
    if (!tool || !p) return;
    if (tool.kind === "field") place(newField(tool.type, p.key, u, v, allNames()));
    else if (tool.kind === "text") place(newText(p.key, u, v, { text: t("Text") }));
    else if (tool.kind === "stamp") place(newText(p.key, u, v, { text: tool.text, size: 16, stamp: true, color: tool.color }));
    else if (tool.kind === "image") {
      const img = reg.images.get(tool.imageId);
      place(newImage(p.key, u, v, img.id, img.w, img.h, tool.sign ? 160 : 200));
    }
  }

  // ── pointer: place, select, move, resize ──
  let drag = null;
  sheet.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    const obj = e.target.closest(".pe-obj");
    const r = sheet.getBoundingClientRect();
    const s = k();
    if (!obj) {
      const placing = tool && tool.kind !== "replace";
      if (!placing && e.target.closest(".pe-run, .pe-widget")) return;
      if (placing) { e.preventDefault(); placeAt((e.clientX - r.left) / s, (e.clientY - r.top) / s); }
      else if (selected) { selected = null; renderLayer(); renderPanel(); }
      return;
    }
    const o = findObj(obj.dataset.id);
    if (!o) return;
    e.preventDefault();
    if (selected !== o.id) { selected = o.id; renderPanel(); layer.querySelectorAll(".pe-obj").forEach((x) => { x.dataset.sel = x.dataset.id === o.id ? "true" : ""; x.setAttribute("aria-pressed", String(x.dataset.id === o.id)); }); }
    obj.focus({ preventScroll: true });
    obj.setPointerCapture(e.pointerId);
    drag = { el: obj, o, x: e.clientX, y: e.clientY, mode: e.target.closest(".pe-handle") ? "size" : "move", rect: o.rect, moved: false };
  });
  sheet.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const s = k();
    const dx = (e.clientX - drag.x) / s, dy = (e.clientY - drag.y) / s;
    if (!drag.moved && Math.hypot(dx * s, dy * s) < 3) return;
    drag.moved = true;
    const ratio = drag.o.type === "image" ? drag.o.ratio : 0;
    const next = drag.mode === "move" ? moveRect(drag.o.rect, dx, dy) : resizeRect(drag.o.rect, dx, dy, { keepRatio: ratio });
    drag.rect = clampRect(next, size());
    Object.assign(drag.el.style, px(drag.rect));
    if (drag.o.type !== "image" && drag.o.type !== "text" && drag.o.type !== "cover") {
      const lab = drag.el.querySelector(".pe-fieldlabel span");
      if (lab) lab.hidden = drag.rect.w * s <= 60;
    }
  });
  const endDrag = () => {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (d.moved) update(d.o.id, { rect: d.rect }, d.mode === "move" ? "Move" : "Resize");
  };
  sheet.addEventListener("pointerup", endDrag);
  sheet.addEventListener("pointercancel", endDrag);

  // ── keyboard ──
  sheet.addEventListener("keydown", (e) => {
    const obj = e.target.closest(".pe-obj");
    if (!obj) {
      if (e.target === sheet && (e.key === "Enter" || e.key === " ") && tool && tool.kind !== "replace") {
        e.preventDefault();
        const vs = size();
        placeAt(vs.w / 2, vs.h / 2);
      } else if (e.key === "Escape" && tool) { e.preventDefault(); arm(null); }
      return;
    }
    const o = findObj(obj.dataset.id);
    if (!o) return;
    const step = e.shiftKey ? 10 : 1;
    const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (dir) {
      e.preventDefault();
      const r = e.altKey ? resizeRect(o.rect, dir[0] * step, dir[1] * step, { keepRatio: o.type === "image" ? o.ratio : 0 }) : moveRect(o.rect, dir[0] * step, dir[1] * step);
      selected = o.id;
      update(o.id, { rect: clampRect(r, size()) }, e.altKey ? "Resize" : "Move", `kb:${o.id}:${e.altKey}`);
      requestAnimationFrame(() => layer.querySelector(`.pe-obj[data-id="${o.id}"]`)?.focus({ preventScroll: true }));
    } else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); removeObj(o.id); }
    else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault(); selected = o.id; renderLayer(); renderPanel();
      requestAnimationFrame(() => panel.querySelector("[data-autofocus]")?.focus());
    } else if (e.key === "Escape") { e.preventDefault(); selected = null; renderLayer(); renderPanel(); sheet.focus(); }
  });
  layer.addEventListener("focusin", (e) => {
    const obj = e.target.closest(".pe-obj");
    if (obj && selected !== obj.dataset.id) { selected = obj.dataset.id; layer.querySelectorAll(".pe-obj").forEach((x) => { x.dataset.sel = x === obj ? "true" : ""; x.setAttribute("aria-pressed", String(x === obj)); }); renderPanel(); }
  });

  // ── panel ──
  function renderPanel() {
    const p = page();
    if (!p) {
      clear(panel);
      clear(stage, h("div", { class: "m-empty pe-empty" }, icon("edit", { cls: "pe-emptyico" }), h("b", { text: t("No pages yet") }),
        h("span", { text: t("Add files and combine them, or open a PDF.") }),
        h("div", { class: "pe-droprow" }, btn(t("Go to Files"), () => app.setTab("files"), { iconName: "file" }), btn(t("Try a Sample"), () => app.loadSample(), { variant: "ghost" }))));
      return;
    }
    if (!stage.contains(sheet)) clear(stage, sheet);
    const toolBtn = (id, ic, label, onClick) => h("button", { type: "button", class: "m-chip pe-tool", "aria-pressed": String(id === toolId()), onclick: onClick }, icon(ic, { cls: "" }), h("span", {}, label));
    const o = selected ? findObj(selected) : null;
    clear(panel,
      h("section", { class: "pe-card pe-pane" },
        h("div", { class: "m-section-title", text: t("Form Fields") }),
        h("div", { class: "pe-tools" }, FIELD_TOOLS.map(([type, ic]) => toolBtn(`field:${type}`, ic, t(FIELD_LABELS[type]), () => arm(toolId() === `field:${type}` ? null : { kind: "field", type })))),
        h("div", { class: "m-section-title", text: t("Content") }),
        h("div", { class: "pe-tools" },
          toolBtn("text", "text", t("Text"), () => arm(toolId() === "text" ? null : { kind: "text" })),
          toolBtn("image", "image", t("Image"), () => (toolId() === "image" ? arm(null) : imgInput.click())),
          toolBtn("sign", "sign", t("Signature"), (e) => (toolId() === "sign" ? arm(null) : openSignature(e.currentTarget, {
            onImage: async (blob) => { const img = await addImage(reg, blob, "png"); arm({ kind: "image", imageId: img.id, sign: true }); },
            onFile: async (f) => { const img = await app.busy(t("Reading image…"), () => addImage(reg, f)); if (img) arm({ kind: "image", imageId: img.id, sign: true }); },
          }))),
          toolBtn("stamp", "stamp", t("Stamp"), (e) => (toolId() === "stamp" ? arm(null) : openStamp(e.currentTarget, { onStamp: (s) => arm({ kind: "stamp", ...s }) }))),
          toolBtn("replace", "replace", t("Replace Text"), () => arm(toolId() === "replace" ? null : { kind: "replace" }))),
        tool ? h("p", { class: "m-notice pe-armed", role: "status" }, h("span", { text: toolHint() })) : null),
      o ? propsPane(o) : null,
      fillPane(p));
  }
  const toolId = () => !tool ? "" : tool.kind === "field" ? `field:${tool.type}` : tool.kind === "image" ? (tool.sign ? "sign" : "image") : tool.kind;
  function toolHint() {
    if (tool.kind === "replace") return t("Click a piece of text to cover it and write new text in its place. The original stays in the file underneath (search and copy can still find it); fonts are replaced by Helvetica.");
    return t("Click on the page to place it, or press Enter on the page to place it in the middle. Esc cancels.");
  }

  function propsPane(o) {
    const isField = o.id.startsWith("f");
    const vs = size();
    const numIn = (label, key) => {
      const inp = h("input", { class: "m-input pe-num", type: "number", step: "1", value: String(Math.round(o.rect[key])), "aria-label": label, "data-rect": key });
      // Live while typing or using the arrows; read the current object, not the one this panel was built
      // from (the panel is not rebuilt while an input has focus). One undo step per object and edit run.
      const apply = () => {
        if (inp.value.trim() === "") return;
        const v = Number(inp.value);
        const cur = findObj(o.id);
        if (!cur || !Number.isFinite(v)) return;
        if ((key === "w" || key === "h") && v < 1) return;
        let r = { ...cur.rect, [key]: v };
        if (cur.type === "image" && key === "w") r.h = v / cur.ratio;
        if (cur.type === "image" && key === "h") r.w = v * cur.ratio;
        r = clampRect(r, vs);
        if (["x", "y", "w", "h"].every((q) => r[q] === cur.rect[q])) return;
        update(o.id, { rect: r }, key === "w" || key === "h" ? "Resize" : "Move", `rect:${o.id}`);
      };
      inp.addEventListener("input", apply);
      inp.addEventListener("change", () => { apply(); syncPanel(true); });
      return h("label", { class: "m-field" }, h("span", { class: "m-label", text: label }), inp);
    };
    const rows = [];
    if (isField) {
      const others = allNames(o.id);
      const name = h("input", { class: "m-input", type: "text", value: o.name, "data-autofocus": "", spellcheck: "false" });
      const err = h("span", { class: "m-hint pe-err", "aria-live": "polite" });
      name.addEventListener("input", () => { const e = nameError(name.value, others); err.textContent = e ? t(e) : ""; });
      name.addEventListener("change", () => { if (!nameError(name.value, others)) update(o.id, { name: name.value }, "Rename Field"); });
      rows.push(h("label", { class: "m-field" }, h("span", { class: "m-label", text: t("Field Name") }), name, err));
      if (o.type === "button") {
        const lab = h("input", { class: "m-input", type: "text", value: o.label });
        lab.addEventListener("change", () => update(o.id, { label: lab.value }, "Edit Field"));
        rows.push(h("label", { class: "m-field" }, h("span", { class: "m-label", text: t("Button Text") }), lab));
      } else rows.push(switchRow(t("Required"), o.required, (v) => update(o.id, { required: v }, "Edit Field")));
      if (o.type === "text") {
        rows.push(switchRow(t("Several Lines"), o.multiline, (v) => update(o.id, { multiline: v }, "Edit Field")));
        const val = h("input", { class: "m-input", type: "text", value: o.value || "" });
        val.addEventListener("change", () => update(o.id, { value: val.value }, "Edit Field"));
        rows.push(h("label", { class: "m-field" }, h("span", { class: "m-label", text: t("Default Value") }), val));
      }
      if (o.type === "checkbox") rows.push(switchRow(t("Checked"), !!o.value, (v) => update(o.id, { value: v }, "Edit Field")));
      if (o.type === "dropdown" || o.type === "radio") {
        const opts = h("textarea", { class: "m-textarea pe-opts", rows: "4", "aria-describedby": `pe-oh-${o.id}` }, o.options.join("\n"));
        const oh = h("span", { class: "m-hint", id: `pe-oh-${o.id}`, text: t("One option per line.") });
        opts.addEventListener("change", () => {
          const list = parseOptions(opts.value);
          if (!list.length) { oh.textContent = t("Add at least one option"); oh.classList.add("pe-err"); return; }
          oh.textContent = t("One option per line."); oh.classList.remove("pe-err");
          update(o.id, { options: list, value: list.includes(o.value) ? o.value : "" }, "Edit Field");
        });
        rows.push(h("label", { class: "m-field" }, h("span", { class: "m-label", text: t("Options") }), opts, oh));
        const def = h("select", { class: "m-select", "aria-label": t("Preselected") }, h("option", { value: "" }, t("None")), o.options.map((x) => h("option", { value: x, selected: x === o.value }, x)));
        def.addEventListener("change", () => update(o.id, { value: def.value }, "Edit Field"));
        rows.push(h("label", { class: "m-field" }, h("span", { class: "m-label", text: t("Preselected") }), def));
      }
    } else if (o.type !== "image") {
      const text = h("textarea", { class: "m-textarea pe-opts", rows: "3", "data-autofocus": "" }, o.text);
      text.addEventListener("input", () => { const cur = findObj(o.id) || o; update(o.id, { text: text.value, rect: fitText({ ...cur, text: text.value }) }, "Edit Text", `text:${o.id}`); });
      rows.push(h("label", { class: "m-field" }, h("span", { class: "m-label", text: t("Text") }), text));
      const sz = h("input", { class: "m-input pe-num", type: "number", min: "4", max: "144", step: "0.5", value: String(o.size) });
      sz.addEventListener("change", () => { const v = Number(sz.value); if (v >= 4 && v <= 144) { const cur = findObj(o.id) || o; update(o.id, { size: v, rect: fitText({ ...cur, size: v }) }, "Edit Text"); } });
      rows.push(h("label", { class: "m-field" }, h("span", { class: "m-label", text: t("Font Size (pt)") }), sz));
      if (o.type === "text") {
        rows.push(h("div", { class: "m-field" }, h("span", { class: "m-label", text: t("Ink") }),
          seg([["black", t("Black")], ["blue", t("Blue")], ["gray", t("Gray")], ["green", t("Green")]], o.color, (v) => update(o.id, { color: v }, "Edit Text"), t("Ink"))));
        rows.push(switchRow(t("Stamp Frame"), !!o.stamp, (v) => update(o.id, { stamp: v }, "Edit Text")));
      }
    }
    return h("section", { class: "pe-card pe-pane" },
      h("div", { class: "m-section-title" }, h("span", { text: isField ? t(FIELD_LABELS[o.type]) : o.type === "image" ? t("Image") : o.type === "cover" ? t("Replaced Text") : t("Text") })),
      ...rows,
      h("div", { class: "pe-xywh" }, numIn("X", "x"), numIn("Y", "y"), numIn(t("Width"), "w"), numIn(t("Height"), "h")),
      h("div", { class: "pe-endrow" }, btn(t("Remove"), () => removeObj(o.id), { iconName: "trash", variant: "ghost" })));
  }

  // Text boxes grow (and shrink) in height to fit their text at the current width, like export.js
  // wraps it (Helvetica; the canvas measures with the browser's Helvetica or Arial, close enough).
  function fitText(o) {
    const c = (fitText.ctx ||= document.createElement("canvas").getContext("2d"));
    c.font = `${o.stamp ? "bold " : ""}${o.size}px Helvetica, Arial, sans-serif`;
    const pad = o.type === "cover" ? 1 : o.stamp ? 8 : 2;
    const text = o.stamp ? String(o.text).toUpperCase() : String(o.text);
    const lines = text.split("\n").flatMap((l) => wrapLine(l, Math.max(o.size, o.rect.w - 2 * pad), (x) => c.measureText(x).width));
    const h = lines.length * o.size * 1.2 + 2 * pad + (o.stamp ? 0 : 1);
    return clampRect({ ...o.rect, h: Math.max(o.size + 2 * pad, h) }, size());
  }

  // The page's own form fields: fill in.
  function fillPane(p) {
    const info = reg.sources.get(p.src)?.info;
    const fields = (info?.fields || []).filter((f) => f.widgets.some((w) => w.pageIndex === p.index));
    if (info?.formError) return h("section", { class: "pe-card pe-pane" }, h("p", { class: "m-notice", dataset: { level: "warn" } }, h("span", { text: t("The form of this PDF could not be read.") })));
    if (!fields.length) return null;
    const d = app.doc();
    const valOf = (f) => { const key = valueKey(p.src, f.name); return key in d.values ? d.values[key] : f.value; };
    const set = (f, v) => { const cur = app.doc(); app.commit({ ...cur, values: { ...cur.values, [valueKey(p.src, f.name)]: v } }, "Fill In", { merge: `val:${p.src}:${f.name}` }); };
    const rows = fields.map((f) => {
      const req = f.required ? h("span", { class: "m-tag", dataset: { accent: "" }, text: t("Required") }) : null;
      const label = h("span", { class: "m-label pe-filllabel" }, h("span", { text: f.name }), req);
      const v = valOf(f);
      let ctl;
      if (f.type === "text") {
        ctl = f.multiline ? h("textarea", { class: "m-textarea pe-opts", rows: "3", disabled: f.readOnly }, v || "") : h("input", { class: "m-input", type: "text", value: v || "", disabled: f.readOnly, maxlength: f.maxLength || null });
        ctl.addEventListener("input", () => set(f, ctl.value));
      } else if (f.type === "checkbox") {
        ctl = h("button", { type: "button", class: "m-switch", role: "switch", "aria-checked": String(!!v), "aria-label": f.name, disabled: f.readOnly,
          onclick: () => { const nv = ctl.getAttribute("aria-checked") !== "true"; ctl.setAttribute("aria-checked", String(nv)); set(f, nv); } });
        ctl.dataset.fill = f.name;
        return h("div", { class: "pe-swrow" }, label, ctl);
      } else if (f.type === "dropdown" || f.type === "radio") {
        ctl = h("select", { class: "m-select", disabled: f.readOnly }, h("option", { value: "" }, t("None")), f.options.map((x) => h("option", { value: x, selected: x === v }, x)));
        ctl.addEventListener("change", () => set(f, ctl.value));
      } else {
        return h("p", { class: "m-hint" }, `${f.name}: ${f.type === "signature" ? t("Signature fields are signed with a certificate (Convert & Sign).") : t("Not fillable here.")}`);
      }
      ctl.dataset.fill = f.name;
      return h("label", { class: "m-field" }, label, ctl);
    });
    return h("section", { class: "pe-card pe-pane" },
      h("div", { class: "m-section-title" }, h("span", { text: t("Fill In") }), h("span", { text: tn(fields.length, "{n} field", "{n} fields") })),
      ...rows,
      h("p", { class: "m-hint", text: t("Values are written into the PDF when you download it.") }));
  }

  // While an input in the panel has focus the panel is not rebuilt (focus and caret stay); bring the
  // other position/size numbers up to date instead (clamping, image ratio, text that grows its box).
  function syncPanel(all = false) {
    const o = selected ? findObj(selected) : null;
    if (!o) return;
    panel.querySelectorAll("input[data-rect]").forEach((inp) => {
      if (!all && inp === document.activeElement) return;
      const v = String(Math.round(o.rect[inp.dataset.rect]));
      if (inp.value !== v) inp.value = v;
    });
  }

  // ── wiring ──
  const ro = new ResizeObserver(() => { drawPage(); renderLayer(); });
  ro.observe(stage);
  function all() { renderNav(); renderPanel(); drawPage(); renderLayer(); }
  const unsub = store.subscribe((changed) => {
    if (changed.has("editPage")) { runs = null; selected = null; all(); }
    else if (changed.has("doc")) {
      if (selected && !findObj(selected)) selected = null;
      renderNav(); drawPage(); renderLayer();
      if (!panel.contains(document.activeElement) || !document.activeElement.matches("input, textarea, select")) renderPanel();
      else syncPanel();
    }
  });
  all();
  return { destroy() { unsub(); ro.disconnect(); renderJob?.cancel(); } };
}
