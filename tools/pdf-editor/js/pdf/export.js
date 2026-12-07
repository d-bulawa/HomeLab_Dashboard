// Assembles the working document into one PDF with pdf-lib (no DOM, also used by the tests).
//
// 1. Every source PDF is loaded fresh; values typed into its own form fields are set there and
//    their appearances drawn, so the copies below carry them.
// 2. Pages are copied in the working order (a duplicated page is copied separately, so it gets
//    its own objects) and turned by their extra rotation.
// 3. pdf-lib's copyPages does not bring the AcroForm along: the fields are collected again from
//    the widgets on the copied pages (top-most parent), names repeated by duplicates get "_2" …
// 4. New fields, then text, images and cover boxes are drawn in view coordinates (see geometry.js).

import { toPdfPoint, uprightAnchor } from "../model/geometry.js";
import { sanitize, wrapLine } from "../model/text.js";
import { uniqueName } from "../model/forms.js";
import { INKS } from "../model/items.js";

/**
 * exportPdf(lib, { sources: Map(id → { bytes }), state: { pages, fields, items, values },
 *                  images: Map(id → { bytes, type }), title })
 * → { bytes, warnings: [English messages for t()] }
 */
export async function exportPdf(lib, { sources, state, images = new Map(), title = "" }) {
  const { PDFDocument, StandardFonts, degrees, rgb } = lib;
  const warnings = new Set();
  const out = await PDFDocument.create();
  if (title) out.setTitle(title);
  if (!state.pages.length) throw Object.assign(new Error("No pages"), { code: "empty" });

  // ── 1. sources with filled values ──
  const loaded = new Map();
  const srcDoc = async (id) => {
    if (loaded.has(id)) return loaded.get(id);
    const s = sources.get(id);
    if (!s) throw new Error(`missing source ${id}`);
    const doc = await PDFDocument.load(s.bytes, { updateMetadata: false });
    fillValues(lib, doc, id, state.values || {}, warnings);
    loaded.set(id, doc);
    return doc;
  };

  // ── 2. pages ──
  const firstUse = new Map();             // src → [indices copied in one batch]
  const seen = new Set();
  for (const p of state.pages) {
    const k = `${p.src}#${p.index}`;
    if (seen.has(k)) continue;
    seen.add(k);
    if (!firstUse.has(p.src)) firstUse.set(p.src, []);
    firstUse.get(p.src).push(p.index);
  }
  const batch = new Map();                // "src#index" → copied page (first use)
  for (const [src, idx] of firstUse) {
    const doc = await srcDoc(src);
    const copies = await out.copyPages(doc, idx);
    idx.forEach((i, n) => batch.set(`${src}#${i}`, copies[n]));
  }
  const used = new Set();
  const outPages = new Map();             // page key → { page, geo }
  for (const p of state.pages) {
    const k = `${p.src}#${p.index}`;
    let page;
    if (!used.has(k)) { page = batch.get(k); used.add(k); }
    else [page] = await out.copyPages(await srcDoc(p.src), [p.index]);
    out.addPage(page);
    const rot = (((page.getRotation().angle + p.rot) % 360) + 360) % 360;
    page.setRotation(degrees(rot));
    const b = page.getCropBox();
    outPages.set(p.key, { page, geo: { w: b.width, h: b.height, x0: b.x, y0: b.y, rot } });
  }

  // ── 3. form fields of the copied pages ──
  const existingNames = collectFields(lib, out, loaded);

  // ── 4a. new fields ──
  const placed = (state.fields || []).filter((f) => outPages.has(f.pageKey));
  if (placed.length) {
    let form;
    try { form = out.getForm(); } catch { warnings.add("The document's own form could not be read; new fields were left out."); }
    if (form) {
      const names = [...existingNames];
      for (const f of placed) {
        const { page, geo } = outPages.get(f.pageKey);
        const name = uniqueName(f.name, names);
        names.push(name);
        if (name !== f.name) warnings.add("Some field names were already taken and got a number.");
        try { addField(lib, form, page, geo, { ...f, name }); }
        catch { warnings.add("A field could not be added."); }
      }
    }
  }

  // ── 4b. text, images, cover boxes ──
  const fonts = {};
  const font = async (name) => (fonts[name] ||= await out.embedFont(StandardFonts[name]));
  const embedded = new Map();
  for (const it of state.items || []) {
    const target = outPages.get(it.pageKey);
    if (!target) continue;
    const { page, geo } = target;
    if (it.type === "image") {
      const img = images.get(it.imageId);
      if (!img) continue;
      if (!embedded.has(it.imageId)) embedded.set(it.imageId, img.type === "png" ? await out.embedPng(img.bytes) : await out.embedJpg(img.bytes));
      const a = uprightAnchor(geo, it.rect);
      page.drawImage(embedded.get(it.imageId), { x: a.x, y: a.y, width: it.rect.w, height: it.rect.h, rotate: degrees(a.rotate) });
      continue;
    }
    const ink = rgb(...(INKS[it.color] || INKS.black));
    if (it.type === "cover") {
      const a = uprightAnchor(geo, it.rect);
      page.drawRectangle({ x: a.x, y: a.y, width: it.rect.w, height: it.rect.h, rotate: degrees(a.rotate), color: rgb(1, 1, 1) });
    }
    if (it.stamp) {
      const a = uprightAnchor(geo, it.rect);
      page.drawRectangle({ x: a.x, y: a.y, width: it.rect.w, height: it.rect.h, rotate: degrees(a.rotate), borderColor: ink, borderWidth: 2, opacity: 0, borderOpacity: 0.9 });
    }
    const f = await font(it.stamp ? "HelveticaBold" : "Helvetica");
    const clean = sanitize(it.stamp ? String(it.text || "").toUpperCase() : it.text);
    if (clean.replaced) warnings.add("Some characters are not available in the standard font and were replaced by \"?\".");
    drawTextBox(page, geo, it, clean.text, f, ink, degrees);
  }

  return { bytes: await out.save({ useObjectStreams: true }), warnings: [...warnings] };
}

function drawTextBox(page, geo, it, text, font, color, degrees) {
  const size = it.size || 12;
  const pad = it.type === "cover" ? 1 : it.stamp ? 8 : 2;
  const lead = size * 1.2;
  const lines = String(text).split("\n").flatMap((l) => wrapLine(l, Math.max(size, it.rect.w - 2 * pad), (s) => font.widthOfTextAtSize(s, size)));
  const maxLines = Math.max(1, Math.floor((it.rect.h - 2 * pad + lead - size) / lead));
  lines.slice(0, maxLines).forEach((line, i) => {
    if (!line) return;
    let u = it.rect.x + pad;
    if (it.stamp) u = it.rect.x + (it.rect.w - font.widthOfTextAtSize(line, size)) / 2;
    const v = it.stamp
      ? it.rect.y + it.rect.h / 2 + size * 0.35 + (i - (Math.min(lines.length, maxLines) - 1) / 2) * lead
      : it.rect.y + pad + size * 0.85 + i * lead;
    const p = toPdfPoint(geo, u, v);
    page.drawText(line, { x: p.x, y: p.y, size, font, color, rotate: degrees(geo.rot) });
  });
}

function fillValues(lib, doc, src, values, warnings) {
  const prefix = `${src}\u0000`;
  const mine = Object.entries(values).filter(([k]) => k.startsWith(prefix));
  if (!mine.length) return;
  let form;
  try { form = doc.getForm(); } catch { warnings.add("The document's own form could not be read; new fields were left out."); return; }
  for (const [k, v] of mine) {
    const name = k.slice(prefix.length);
    try {
      const f = form.getField(name);
      if (f instanceof lib.PDFTextField) {
        const clean = sanitize(v);
        if (clean.replaced) warnings.add("Some characters are not available in the standard font and were replaced by \"?\".");
        f.setText(clean.text);
      } else if (f instanceof lib.PDFCheckBox) { if (v) f.check(); else f.uncheck(); }
      else if (f instanceof lib.PDFDropdown || f instanceof lib.PDFOptionList) { if (v) f.select(v); else f.clear(); }
      else if (f instanceof lib.PDFRadioGroup) { if (v) f.select(v); else f.clear(); }
    } catch { warnings.add("A value could not be written into its field."); }
  }
  try {
    form.updateFieldAppearances();
  } catch { warnings.add("A value could not be written into its field."); }
}

// Rebuilds the AcroForm of `out` from the widgets on its pages. Returns the field names.
function collectFields(lib, out, loaded) {
  const { PDFName, PDFRef, PDFDict, PDFObjectCopier, PDFHexString } = lib;
  const ctx = out.context;
  const tops = [];
  const topSet = new Set();
  for (const page of out.getPages()) {
    const annots = page.node.Annots();
    if (!annots) continue;
    for (let k = 0; k < annots.size(); k++) {
      const ref = annots.get(k);
      if (!(ref instanceof PDFRef)) continue;
      const d = ctx.lookup(ref);
      if (!(d instanceof PDFDict) || d.get(PDFName.of("Subtype"))?.toString() !== "/Widget") continue;
      let top = ref, cur = d;
      for (let guard = 0; guard < 32; guard++) {
        const parent = cur.get(PDFName.of("Parent"));
        if (!(parent instanceof PDFRef)) break;
        top = parent;
        cur = ctx.lookup(parent);
        if (!(cur instanceof PDFDict)) break;
      }
      if (!topSet.has(top.toString())) { topSet.add(top.toString()); tops.push(top); }
    }
  }
  if (!tops.length) return [];
  const names = [];
  for (const ref of tops) {
    const d = ctx.lookup(ref);
    const T = d.lookup(PDFName.of("T"));
    const name = T?.decodeText ? T.decodeText() : "";
    if (!name) continue;
    const unique = uniqueName(name, names);
    if (unique !== name) d.set(PDFName.of("T"), PDFHexString.fromText(unique));
    names.push(unique);
  }
  const acro = ctx.obj({});
  acro.set(PDFName.of("Fields"), ctx.obj(tops));
  // default appearance and resources from the first source that has a form
  for (const doc of loaded.values()) {
    const src = doc.catalog.lookup(PDFName.of("AcroForm"));
    if (!(src instanceof PDFDict)) continue;
    const copier = PDFObjectCopier.for(doc.context, ctx);
    for (const key of ["DA", "DR", "Q"]) {
      const v = src.get(PDFName.of(key));
      if (v) acro.set(PDFName.of(key), copier.copy(v));
    }
    break;
  }
  out.catalog.set(PDFName.of("AcroForm"), ctx.register(acro));
  return names;
}

function addField(lib, form, page, geo, f) {
  const { degrees, rgb } = lib;
  const look = { borderColor: rgb(0.55, 0.57, 0.62), borderWidth: 1, backgroundColor: rgb(0.95, 0.96, 0.99), rotate: degrees(geo.rot) };
  // pdf-lib turns the widget rectangle itself around (x, y) by `rotate`: pass the upright anchor
  // (view bottom-left in PDF space) and the size as shown.
  const at = (r) => { const a = uprightAnchor(geo, r); return { x: a.x, y: a.y, width: r.w, height: r.h, ...look }; };
  let field;
  if (f.type === "text") {
    field = form.createTextField(f.name);
    if (f.multiline) field.enableMultiline();
    if (f.value) field.setText(sanitize(f.value).text);
    field.addToPage(page, at(f.rect));
  } else if (f.type === "checkbox") {
    field = form.createCheckBox(f.name);
    field.addToPage(page, at(f.rect));
    if (f.value) field.check();
  } else if (f.type === "dropdown") {
    field = form.createDropdown(f.name);
    field.addOptions(f.options.map((o) => sanitize(o).text));
    if (f.value && f.options.includes(f.value)) field.select(sanitize(f.value).text);
    field.addToPage(page, at(f.rect));
  } else if (f.type === "radio") {
    field = form.createRadioGroup(f.name);
    const n = Math.max(1, f.options.length);
    const row = f.rect.h / n;
    const box = Math.min(14, row - 2, f.rect.w);
    f.options.forEach((opt, i) => {
      const label = sanitize(opt).text;
      const r = { x: f.rect.x, y: f.rect.y + i * row + (row - box) / 2, w: box, h: box };
      field.addOptionToPage(label, page, at(r));
      const size = Math.min(11, row * 0.7);
      const p = toPdfPoint(geo, f.rect.x + box + 5, f.rect.y + i * row + row / 2 + size * 0.35);
      page.drawText(label, { x: p.x, y: p.y, size, rotate: degrees(geo.rot), color: rgb(0.1, 0.1, 0.12) });
    });
    if (f.value && f.options.includes(f.value)) field.select(sanitize(f.value).text);
  } else if (f.type === "button") {
    field = form.createButton(f.name);
    field.addToPage(sanitize(f.label || f.name).text, page, at(f.rect));
  }
  if (field && f.required && f.type !== "button") field.enableRequired();
}

