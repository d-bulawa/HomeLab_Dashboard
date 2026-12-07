// Pure logic: page operations, ranges, history, geometry, form model, classification, text.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as P from "../js/model/pages.js";
import { createHistory } from "../js/model/history.js";
import * as G from "../js/model/geometry.js";
import * as F from "../js/model/forms.js";
import * as I from "../js/model/items.js";
import { classify, imageType, isPdf } from "../js/model/classify.js";
import { jpegOrientation } from "../js/model/exif.js";
import * as T from "../js/model/text.js";

const keys = (pages) => pages.map((p) => `${p.src}${p.index}`).join(" ");
const sample = () => P.pagesFromSources([{ id: "a", pageCount: 3 }, { id: "b", pageCount: 2 }]);

test("pages from sources keep source order", () => {
  assert.equal(keys(sample()), "a0 a1 a2 b0 b1");
  assert.equal(new Set(sample().map((p) => p.key)).size, 5);
});

test("move, moveBy, rotate, delete, duplicate, keep", () => {
  const s = sample();
  assert.equal(keys(P.movePages(s, [s[3].key, s[0].key], 1)), "a1 a0 b0 a2 b1");
  assert.equal(keys(P.movePages(s, s[4].key, 0)), "b1 a0 a1 a2 b0");
  assert.equal(keys(P.movePages(s, s[0].key, 99)), "a1 a2 b0 b1 a0");
  assert.equal(keys(P.moveBy(s, s[0].key, 1)), "a1 a0 a2 b0 b1");
  assert.equal(P.moveBy(s, s[0].key, -1), s);
  const r = P.rotatePages(s, [s[1].key], 90);
  assert.equal(r[1].rot, 90);
  assert.equal(P.rotatePages(r, s[1].key, -180)[1].rot, 270);
  assert.equal(P.rotatePages(r, s[1].key, 270)[1].rot, 0);
  assert.equal(s[1].rot, 0, "original untouched");
  assert.equal(keys(P.deletePages(s, [s[0].key, s[4].key])), "a1 a2 b0");
  const d = P.duplicatePages(s, [s[1].key, s[3].key]);
  assert.equal(keys(d.pages), "a0 a1 a1 a2 b0 b0 b1");
  assert.equal(d.added.length, 2);
  assert.notEqual(d.pages[1].key, d.pages[2].key);
  assert.equal(keys(P.keepPages(s, [s[4].key, s[2].key])), "a2 b1");
});

test("parseRange and formatRange", () => {
  assert.deepEqual(P.parseRange("1-3, 5", 6), { ok: true, indices: [0, 1, 2, 4] });
  assert.deepEqual(P.parseRange("4-", 6).indices, [3, 4, 5]);
  assert.deepEqual(P.parseRange("-2", 6).indices, [0, 1]);
  assert.deepEqual(P.parseRange("3-1", 6).indices, [2, 1, 0]);
  assert.deepEqual(P.parseRange("2, 2; 2–3", 6).indices, [1, 2]);
  assert.equal(P.parseRange("", 3).ok, false);
  assert.equal(P.parseRange("0", 3).ok, false);
  assert.equal(P.parseRange("4", 3).error, "Pages must be between 1 and {n}");
  assert.equal(P.parseRange("a-b", 3).ok, false);
  assert.equal(P.formatRange([4, 0, 1, 2, 7]), "1-3, 5, 8");
});

test("history: push, undo, redo, limit, labels", () => {
  const h = createHistory({ n: 0 }, 3);
  assert.equal(h.canUndo, false);
  for (let i = 1; i <= 5; i++) h.push({ n: i }, `step ${i}`);
  assert.equal(h.state.n, 5);
  assert.equal(h.undoLabel, "step 5");
  assert.equal(h.undo().n, 4);
  assert.equal(h.redoLabel, "step 5");
  assert.equal(h.undo().n, 3);
  assert.equal(h.undo().n, 2);
  assert.equal(h.undo(), null, "limited to 3 steps");
  assert.equal(h.redo().n, 3);
  h.push({ n: 9 });
  assert.equal(h.canRedo, false);
  const st = h.state;
  assert.equal(h.push(st), false, "same state is no step");
  h.replace({ n: 10 });
  assert.equal(h.undo().n, 3);
});

test("geometry: view ↔ pdf for every rotation", () => {
  for (const rot of [0, 90, 180, 270]) {
    const page = { w: 600, h: 800, x0: 10, y0: 20, rot };
    const vs = G.viewSize(page);
    assert.deepEqual(vs, rot % 180 ? { w: 800, h: 600 } : { w: 600, h: 800 });
    for (const [u, v] of [[0, 0], [50, 70], [vs.w, vs.h]]) {
      const p = G.toPdfPoint(page, u, v);
      const back = G.toViewPoint(page, p.x, p.y);
      assert.ok(Math.abs(back.u - u) < 1e-9 && Math.abs(back.v - v) < 1e-9, `rot ${rot} ${u},${v}`);
    }
    const r = { x: 30, y: 40, w: 100, h: 20 };
    const pr = G.toPdfRect(page, r);
    assert.deepEqual(G.toViewRect(page, pr), r);
    assert.deepEqual([pr.width, pr.height], rot % 180 ? [20, 100] : [100, 20]);
  }
  // top-left of the view is the PDF's top-left at 0°, bottom-left at 90°
  assert.deepEqual(G.toPdfPoint({ w: 600, h: 800, rot: 0 }, 0, 0), { x: 0, y: 800 });
  assert.deepEqual(G.toPdfPoint({ w: 600, h: 800, rot: 90 }, 0, 0), { x: 0, y: 0 });
  assert.deepEqual(G.uprightAnchor({ w: 600, h: 800, rot: 0 }, { x: 10, y: 10, w: 50, h: 20 }), { x: 10, y: 770, rotate: 0 });
  assert.deepEqual(G.clampRect({ x: -5, y: 790, w: 50, h: 20 }, { w: 600, h: 800 }), { x: 0, y: 780, w: 50, h: 20 });
});

test("form model: names, options, problems, existing fields", () => {
  assert.equal(F.uniqueName("a", ["a", "a_2"]), "a_3");
  assert.equal(F.uniqueName("b", ["a"]), "b");
  const f1 = F.newField("text", "k1", 100, 100, []);
  assert.equal(f1.name, "text_1");
  assert.deepEqual(f1.rect, { x: 10, y: 88, w: 180, h: 24 });
  const f2 = F.newField("text", "k1", 0, 0, ["text_1"]);
  assert.equal(f2.name, "text_2");
  assert.deepEqual(F.newField("radio", "k", 0, 0, []).options, ["Option 1", "Option 2"]);
  assert.equal(F.newField("checkbox", "k", 0, 0, []).value, false);
  assert.throws(() => F.newField("slider", "k", 0, 0, []));
  assert.equal(F.nameError("", []), "Enter a name");
  assert.equal(F.nameError("a.b", []), "Names cannot contain a dot");
  assert.equal(F.nameError("x", ["x"]), "Another field already has this name");
  assert.equal(F.nameError("ok", ["x"]), null);
  assert.deepEqual(F.parseOptions(" A\n\nB\r\nA \n C"), ["A", "B", "C"]);
  assert.deepEqual(F.fieldProblems({ ...F.newField("dropdown", "k", 0, 0, []), options: [] }, []), ["Add at least one option"]);
  const inspected = new Map([["s", { fields: [
    { name: "n", widgets: [{ pageIndex: 0 }] },
    { name: "m", widgets: [{ pageIndex: 2 }] },
  ] }]]);
  const pages = [{ src: "s", index: 0 }, { src: "s", index: 0 }, { src: "s", index: 1 }];
  const ex = F.existingFields(pages, inspected);
  assert.deepEqual(ex.map((f) => f.name), ["n"], "field on a deleted page is gone, duplicate listed once");
  assert.equal(ex[0].key, F.valueKey("s", "n"));
});

test("items: new text/image/cover, move, resize", () => {
  const t = I.newText("k", 100, 100, { text: "Hi", size: 10 });
  assert.equal(t.type, "text");
  assert.ok(t.rect.w >= 60);
  const im = I.newImage("k", 100, 100, "img", 400, 200);
  assert.deepEqual([im.rect.w, im.rect.h], [180, 90]);
  assert.deepEqual(I.resizeRect(im.rect, 20, 0, { keepRatio: im.ratio }), { ...im.rect, w: 200, h: 100 });
  assert.deepEqual(I.moveRect({ x: 1, y: 2, w: 3, h: 4 }, 1, -1), { x: 2, y: 1, w: 3, h: 4 });
  assert.equal(I.resizeRect({ x: 0, y: 0, w: 10, h: 10 }, -50, -50).w, 8);
  const c = I.newCover("k", { x: 10, y: 10, w: 100, h: 12 }, "New", 12);
  assert.ok(c.rect.x < 10 && c.rect.w > 100);
});

test("classify by content and extension", () => {
  const enc = (s) => new TextEncoder().encode(s);
  assert.equal(classify("x.bin", enc("%PDF-1.7\n...")).kind, "pdf");
  assert.equal(classify("a.png", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 0])).sub, "png");
  assert.equal(imageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])), "jpeg");
  assert.equal(imageType(enc("RIFF\0\0\0\0WEBPVP8 ")), "webp");
  assert.equal(classify("notes.txt", enc("Grüße\nzweite Zeile")).kind, "text");
  assert.equal(classify("README", enc("plain words")).kind, "text");
  assert.equal(classify("letter.docx", enc("PK\u0003\u0004....")).kind, "office");
  assert.equal(classify("deck.odp", enc("PK\u0003\u0004....")).sub, "odp");
  assert.equal(classify("blob.bin", new Uint8Array([0, 1, 2, 3, 0, 0, 0, 0, 0, 0, 0, 0])).kind, null);
  assert.equal(classify("fake.txt", new Uint8Array([0x41, 0, 0x42])).kind, null);
  assert.equal(isPdf(enc("junk junk %PDF-1.4")), true);
});

test("jpeg EXIF orientation", () => {
  // SOI, APP1 Exif (big endian TIFF), one IFD entry 0x0112 = 6
  const tiff = [0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0, 0, 0];
  const app1 = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  const len = app1.length + 2;
  const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, len >> 8, len & 255, ...app1, 0xff, 0xda, 0, 2]);
  assert.equal(jpegOrientation(jpg), 6);
  assert.equal(jpegOrientation(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2])), 1);
  assert.equal(jpegOrientation(new Uint8Array([1, 2, 3])), 1);
});

test("text: sanitize, wrap, paginate, layouts", () => {
  assert.deepEqual(T.sanitize("Grüße € „ok“\tend"), { text: "Grüße € „ok“    end", replaced: 0 });
  assert.deepEqual(T.sanitize("Привет ✓"), { text: "?????? ?", replaced: 7 });
  const w = (s) => s.length;
  assert.deepEqual(T.wrapLine("aaa bbb ccc", 7, w), ["aaa bbb", "ccc"]);
  assert.deepEqual(T.wrapLine("abcdefghij", 4, w), ["abcd", "efgh", "ij"]);
  assert.deepEqual(T.wrapLine("", 4, w), [""]);
  const pages = T.paginate("a\nb\nc\nd\ne\n\n", { maxWidth: 10, linesPerPage: 2, width: w });
  assert.deepEqual(pages, [["a", "b"], ["c", "d"], ["e"]]);
  const L = T.imageLayout(4000, 3000, { size: "a4", orientation: "auto", margin: "none" });
  assert.deepEqual(L.page.map(Math.round), [842, 595], "landscape photo → landscape A4");
  assert.ok(Math.abs(L.w / L.h - 4 / 3) < 1e-9);
  const P2 = T.imageLayout(4000, 3000, { size: "letter", orientation: "portrait", margin: "small" });
  assert.deepEqual(P2.page, [612, 792]);
  assert.ok(P2.x >= 28 && P2.w <= 612 - 56 + 1e-9);
  const fit = T.imageLayout(100, 200, { size: "fit", margin: "none" });
  assert.equal(Math.round(fit.page[1]), 842);
  assert.equal(Math.round(fit.page[0]), 421);
});
