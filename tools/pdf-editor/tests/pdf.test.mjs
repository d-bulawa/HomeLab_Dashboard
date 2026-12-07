// PDF pipeline with pdf-lib in Node: sample, inspect, images/text → PDF, export with page
// operations, filled values, new fields and placed content. All PDFs are made here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadPdfLib } from "../js/pdf/lib.js";
import { makeSample } from "../js/pdf/sample.js";
import { inspectPdf } from "../js/pdf/inspect.js";
import { exportPdf } from "../js/pdf/export.js";
import { textToPdf, imageToPdf } from "../js/pdf/make.js";
import * as P from "../js/model/pages.js";
import { newField, valueKey } from "../js/model/forms.js";
import { newText, newCover } from "../js/model/items.js";

const lib = await loadPdfLib();
// 1×1 PNG (red pixel), made by hand
const PNG = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64"));

test("sample: three pages, a form with every kind of field", async () => {
  const info = await inspectPdf(lib, await makeSample(lib));
  assert.equal(info.pageCount, 3);
  assert.deepEqual(info.pages.map((p) => Math.round(p.w)), [595, 595, 842]);
  const byName = Object.fromEntries(info.fields.map((f) => [f.name, f]));
  assert.deepEqual(Object.keys(byName).sort(), ["country", "email", "name", "newsletter", "notes", "size"]);
  assert.equal(byName.name.required, true);
  assert.equal(byName.notes.multiline, true);
  assert.deepEqual(byName.country.options, ["Germany", "Austria", "Switzerland", "Other"]);
  assert.deepEqual(byName.size.options, ["S", "M", "L"]);
  assert.ok(info.fields.every((f) => f.widgets.every((w) => w.pageIndex === 1)));
});

test("text and image to PDF", async () => {
  const long = Array.from({ length: 200 }, (_, i) => `Line ${i + 1} äöü ß € 漢`).join("\n");
  const { bytes, replaced } = await textToPdf(lib, long, { size: "a4", orientation: "portrait" }, "notes.txt");
  assert.equal(replaced, 200);
  const info = await inspectPdf(lib, bytes);
  assert.ok(info.pageCount >= 3, `pages ${info.pageCount}`);
  const img = await imageToPdf(lib, { bytes: PNG, type: "png", w: 400, h: 200 }, { size: "a4", orientation: "auto", margin: "none" });
  const ii = await inspectPdf(lib, img);
  assert.deepEqual([Math.round(ii.pages[0].w), Math.round(ii.pages[0].h)], [842, 595]);
});

test("export: reorder, rotate, duplicate, delete across two sources", async () => {
  const a = await makeSample(lib);
  const b = (await textToPdf(lib, "Second file", { size: "a4" })).bytes;
  const sources = new Map([["a", { bytes: a }], ["b", { bytes: b }]]);
  let pages = P.pagesFromSources([{ id: "a", pageCount: 3 }, { id: "b", pageCount: 1 }]);
  pages = P.movePages(pages, pages[3].key, 0);               // b0 a0 a1 a2
  pages = P.rotatePages(pages, pages[1].key, 90);            // a0 turned
  pages = P.duplicatePages(pages, pages[2].key).pages;       // b0 a0 a1 a1 a2
  pages = P.deletePages(pages, pages[4].key);                // b0 a0 a1 a1
  const { bytes, warnings } = await exportPdf(lib, { sources, state: { pages, fields: [], items: [], values: {} } });
  assert.deepEqual(warnings, []);
  const info = await inspectPdf(lib, bytes);
  assert.equal(info.pageCount, 4);
  assert.deepEqual(info.pages.map((p) => p.rot), [0, 90, 0, 0]);
  const names = info.fields.map((f) => f.name).sort();
  assert.equal(names.length, 12, "form page duplicated: every field twice");
  assert.ok(names.includes("name") && names.includes("name_2"), names.join());
  assert.ok(info.fields.every((f) => f.widgets.length >= 1 && f.widgets.every((w) => w.pageIndex === 2 || w.pageIndex === 3)));
});

test("export: filled values, new fields on a rotated page, text and cover boxes", async () => {
  const a = await makeSample(lib);
  const sources = new Map([["a", { bytes: a }]]);
  let pages = P.pagesFromSources([{ id: "a", pageCount: 3 }]);
  pages = P.rotatePages(pages, pages[0].key, 90);
  const values = {
    [valueKey("a", "name")]: "Jördis Müller",
    [valueKey("a", "newsletter")]: true,
    [valueKey("a", "country")]: "Austria",
    [valueKey("a", "size")]: "M",
  };
  const f1 = { ...newField("text", pages[0].key, 200, 100, []), name: "name", required: true, value: "pre" };
  const f2 = { ...newField("radio", pages[2].key, 300, 300, []), options: ["Yes", "No"], value: "No" };
  const f3 = newField("dropdown", pages[2].key, 300, 200, ["radio_1"]);
  const f4 = newField("checkbox", pages[2].key, 50, 50, []);
  const f5 = newField("button", pages[2].key, 400, 50, []);
  const items = [
    newText(pages[0].key, 300, 300, { text: "Hello\nsecond line ✓" }),
    newText(pages[1].key, 300, 300, { text: "Approved", stamp: true, color: "green" }),
    newCover(pages[2].key, { x: 56, y: 60, w: 160, h: 24 }, "Replaced", 22),
    { ...newText("gone", 0, 0), text: "on a deleted page" },
  ];
  const { bytes, warnings } = await exportPdf(lib, { sources, state: { pages, fields: [f1, f2, f3, f4, f5], items, values } });
  assert.ok(warnings.some((w) => /already taken/.test(w)), warnings.join());
  assert.ok(warnings.some((w) => /replaced by/.test(w)), warnings.join());
  const doc = await lib.PDFDocument.load(bytes);
  const form = doc.getForm();
  assert.equal(form.getTextField("name").getText(), "Jördis Müller");
  assert.equal(form.getTextField("name_2").getText(), "pre");
  assert.equal(form.getTextField("name_2").isRequired(), true);
  assert.equal(form.getCheckBox("newsletter").isChecked(), true);
  assert.deepEqual(form.getDropdown("country").getSelected(), ["Austria"]);
  assert.equal(form.getRadioGroup("size").getSelected(), "M");
  assert.equal(form.getRadioGroup("radio_1").getSelected(), "No");
  assert.deepEqual(form.getDropdown("choice_1").getOptions(), ["Option 1", "Option 2"]);
  assert.ok(form.getCheckBox("check_1"));
  assert.ok(form.getButton("button_1"));
  // new text field on the page turned by 90°: widget rect is swapped (24 wide, 180 high in user space)
  const w = form.getTextField("name_2").acroField.getWidgets()[0].getRectangle();
  assert.ok(Math.abs(w.width - 24) <= 1 && Math.abs(w.height - 180) <= 1, `${w.width} × ${w.height}`);   // + half the border
  assert.equal(doc.getPages()[0].getRotation().angle, 90);
});

test("export of nothing fails clearly", async () => {
  await assert.rejects(exportPdf(lib, { sources: new Map(), state: { pages: [], fields: [], items: [], values: {} } }), /No pages/);
});
