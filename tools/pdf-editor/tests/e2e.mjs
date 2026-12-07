// Browser run through every function with ?mock=1 (Playwright, global install):
//   NODE_PATH=$(npm root -g) node tools/pdf-editor/tests/e2e.mjs [--shots DIR]
// Serves the repo, drives pages, edit, files, convert & sign, phone sheet and the mock states,
// and checks the downloaded PDFs with pdf-lib. Exit 1 on failure.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { execSync } from "node:child_process";
import assert from "node:assert/strict";
import zlib from "node:zlib";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const shots = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
const { chromium } = createRequire(import.meta.url)(path.join(execSync("npm root -g", { encoding: "utf8" }).trim(), "playwright"));
const lib = await import("../vendor/pdf-lib/pdf-lib.esm.min.js");

const MIME = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".wasm": "application/wasm" };
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "content-type": MIME[path.extname(p)] || "application/octet-stream" });
  fs.createReadStream(p).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}/tools/pdf-editor/index.html`;
const browser = await chromium.launch();
const errors = [];
let step = "";

async function open(query, { viewport = { width: 1280, height: 860 }, lang = "en" } = {}) {
  const ctx = await browser.newContext({ viewport, acceptDownloads: true, deviceScaleFactor: 1 });
  await ctx.addInitScript((l) => { localStorage.setItem("np-lang", l); }, lang);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`${step}: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(`${step}: ${m.text()}`); });
  await page.goto(`${base}${query}`);
  return { ctx, page };
}
// Valid PNG (RGB, orange to white gradient), made here.
function makePng(w, hgt) {
  const raw = Buffer.alloc((w * 3 + 1) * hgt);
  for (let y = 0; y < hgt; y++) for (let x = 0; x < w; x++) raw.set([255, 140 + Math.round(115 * x / w), Math.round(255 * x / w)], y * (w * 3 + 1) + 1 + x * 3);
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td)); return Buffer.concat([len, td, crc]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(hgt, 4); ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
const shot = async (page, name) => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, `${name}.png`) }); } };
const count = (page) => page.locator(".pe-page").count();
async function download(page, click) {
  const [dl] = await Promise.all([page.waitForEvent("download"), click()]);
  return { name: dl.suggestedFilename(), bytes: fs.readFileSync(await dl.path()) };
}

try {
  // ── pages ──
  step = "pages";
  let { ctx, page } = await open("?mock=1");
  await page.waitForSelector(".pe-page canvas");
  assert.equal(await count(page), 3);
  await page.locator(".pe-page").first().click();
  await page.keyboard.press("r");
  await page.waitForSelector(".pe-page .m-tag");
  assert.equal(await page.locator(".pe-page").first().locator(".m-tag").textContent(), "90°");
  await page.keyboard.press("Control+d");
  assert.equal(await count(page), 4);
  await page.keyboard.press("Delete");
  assert.equal(await count(page), 3);
  await page.waitForSelector("#pe-snack.is-on");
  await page.click(".m-snack-btn");
  assert.equal(await count(page), 4);
  await page.locator(".pe-page").first().focus();
  await page.keyboard.press("Alt+ArrowRight");
  assert.equal(await page.locator(".pe-page").nth(1).locator(".m-tag").count(), 1, "rotated page moved right");
  await page.click(".pe-hundo[aria-label='Undo']");
  assert.equal(await page.locator(".pe-page").first().locator(".m-tag").count(), 1, "undo move");
  await page.click("button[aria-label='Extract Pages']");
  await page.fill(".pe-pop input", "2-3");
  await page.getByRole("button", { name: "Keep Only These" }).click();
  assert.equal(await count(page), 2);
  await page.click(".pe-hundo[aria-label='Undo']");
  assert.equal(await count(page), 4);
  await shot(page, "pages-desktop");

  // ── edit: fill in, new fields, text, stamp, signature, replace ──
  step = "edit";
  await page.locator(".pe-page").nth(2).dblclick();       // registration form (page 3: page 1 was duplicated)
  await page.waitForSelector(".pe-editpanel [data-fill='name']");
  await page.fill("[data-fill='name']", "Ada Lovelace");
  await page.selectOption("[data-fill='country']", "Austria");
  await page.click("[data-fill='newsletter']");
  assert.equal(await page.locator(".pe-widget").count() >= 6, true);
  await page.getByRole("button", { name: "Text Field" }).click();
  const box = await page.locator(".pe-sheetpage").boundingBox();
  await page.mouse.click(box.x + box.width * 0.6, box.y + box.height * 0.8);
  await page.waitForSelector(".pe-obj[data-kind='field']");
  await page.fill(".pe-editpanel input[data-autofocus]", "comment");
  await page.keyboard.press("Tab");
  await page.getByRole("switch", { name: "Required" }).click();
  // move with the keyboard
  const obj = page.locator(".pe-obj[data-kind='field']");
  const before = await obj.boundingBox();
  await obj.focus();
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Shift+ArrowRight");
  const after = await page.locator(".pe-obj[data-kind='field']").boundingBox();
  assert.ok(after.x > before.x + 10, "moved right");
  // drag to move
  await page.mouse.move(after.x + 20, after.y + 5);
  await page.mouse.down();
  await page.mouse.move(after.x + 20, after.y - 40, { steps: 4 });
  await page.mouse.up();
  assert.ok((await page.locator(".pe-obj[data-kind='field']").boundingBox()).y < after.y - 20, "dragged up");
  await page.getByRole("button", { name: "Text", exact: true }).click();
  await page.keyboard.press("Enter");                     // place in the middle (stage has focus)
  await page.waitForSelector(".pe-obj[data-type='text']");
  await page.fill(".pe-editpanel textarea[data-autofocus]", "Hello from the test");
  await page.getByRole("button", { name: "Stamp" }).click();
  await page.locator(".pe-stampbtn").first().click();
  await page.mouse.click(box.x + box.width * 0.7, box.y + box.height * 0.15);
  await page.waitForSelector(".pe-obj[data-stamp='true']");
  await page.getByRole("button", { name: "Signature" }).click();
  const pad = await page.locator(".pe-sigpad").boundingBox();
  await page.mouse.move(pad.x + 20, pad.y + pad.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(pad.x + 20 + i * 30, pad.y + pad.height / 2 + (i % 2 ? -20 : 20));
  await page.mouse.up();
  await page.getByRole("button", { name: "Use Signature" }).click();
  await page.waitForSelector(".pe-sheetpage.is-armed");
  await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.9);
  await page.waitForSelector(".pe-obj[data-type='image']");
  await page.getByRole("button", { name: "Replace Text" }).click();
  await page.waitForSelector(".pe-run");
  await page.locator(".pe-run").first().click();
  await page.waitForSelector(".pe-obj[data-type='cover']");
  await page.fill(".pe-editpanel textarea[data-autofocus]", "Anmeldung");
  await page.keyboard.press("Escape");
  await shot(page, "edit-desktop");
  // delete with undo
  const objs = await page.locator(".pe-obj").count();
  await page.locator(".pe-obj[data-type='text']").first().focus();
  await page.keyboard.press("Delete");
  assert.equal(await page.locator(".pe-obj").count(), objs - 1);
  await page.click(".m-snack-btn");
  assert.equal(await page.locator(".pe-obj").count(), objs);

  step = "download";
  const dl = await download(page, () => page.click(".pe-dl"));
  assert.equal(dl.name, "sample.pdf");
  const doc = await lib.PDFDocument.load(dl.bytes);
  assert.equal(doc.getPageCount(), 4);
  assert.equal(doc.getPages()[0].getRotation().angle, 90);
  const form = doc.getForm();
  const names = form.getFields().map((f) => f.getName());
  assert.ok(names.includes("comment") && names.includes("name"), names.join());
  assert.equal(form.getTextField("comment").isRequired(), true);
  assert.equal(form.getTextField("name").getText(), "Ada Lovelace");
  assert.deepEqual(form.getDropdown("country").getSelected(), ["Austria"]);
  assert.equal(form.getCheckBox("newsletter").isChecked(), true);
  assert.deepEqual(doc.getPages().map((p) => p.getRotation().angle), [90, 90, 0, 0]);
  await ctx.close();

  // ── files: image + text + combine ──
  step = "files";
  ({ ctx, page } = await open("?mock=1&state=empty"));
  await page.waitForSelector(".pe-drop");
  const png = makePng(40, 20);
  await page.setInputFiles(".pe-drop input[type=file]", [
    { name: "photo.png", mimeType: "image/png", buffer: png },
    { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("Hello\nGrüße aus dem Test\n".repeat(80)) },
    { name: "broken.png", mimeType: "image/png", buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 1, 2, 3, 4, 5]) },
    { name: "bad.bin", mimeType: "application/octet-stream", buffer: Buffer.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]) },
    { name: "letter.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", buffer: Buffer.from("PK\u0003\u0004 fake") },
  ]);
  await page.waitForSelector(".pe-file[data-error='true']");
  assert.equal(await page.locator(".pe-file").count(), 5);
  // office file was converted by the mock backend: errors only for the broken image and the unknown file
  assert.equal(await page.locator(".pe-file[data-error='true']").count(), 2);
  await page.locator(".pe-file").nth(1).focus();
  await page.keyboard.press("Alt+ArrowUp");
  assert.match(await page.locator(".pe-file").first().textContent(), /notes\.txt/);
  await page.getByRole("button", { name: "Landscape" }).click();
  await shot(page, "files-desktop");
  await page.getByRole("button", { name: "Combine" }).click();
  await page.waitForSelector(".pe-page");
  const n = await count(page);
  assert.ok(n >= 4, `combined pages ${n}`);
  await ctx.close();

  // ── convert & sign ──
  step = "convert";
  ({ ctx, page } = await open("?mock=1"));
  await page.waitForSelector(".pe-page");
  await page.getByRole("button", { name: "Convert & Sign" }).first().click();
  await page.waitForSelector(".pe-convgrid");
  await page.locator("input[type=file][accept*='.p12']").setInputFiles({ name: "me.p12", mimeType: "application/x-pkcs12", buffer: Buffer.from("not a real certificate") });
  await page.fill("input[aria-label='Certificate Password']", "secret");
  const signed = await download(page, () => page.getByRole("button", { name: "Sign and Download" }).click());
  assert.equal(signed.name, "sample-signed.pdf");
  assert.equal(await page.inputValue("input[aria-label='Certificate Password']"), "", "password cleared");
  assert.match(await page.locator(".pe-filepickname").first().textContent(), /No file chosen/);
  await page.locator("input[type=file][accept*='.docx']").setInputFiles({ name: "slides.pptx", mimeType: "application/octet-stream", buffer: Buffer.from("PK fake") });
  await page.waitForFunction(() => document.querySelector(".pe-subtitle")?.textContent.includes("4 pages"));
  await shot(page, "convert-desktop");
  await ctx.close();

  step = "offline";
  ({ ctx, page } = await open("?mock=1&state=offline"));
  await page.getByRole("button", { name: "Convert & Sign" }).first().click();
  await page.waitForSelector(".m-notice[data-level='warn']");
  assert.equal(await page.getByRole("button", { name: "Choose Office Files" }).isDisabled(), true);
  await ctx.close();

  // ── phone: sheet, German ──
  step = "phone";
  ({ ctx, page } = await open("?mock=1", { viewport: { width: 390, height: 844 }, lang: "de" }));
  await page.waitForSelector(".pe-page canvas");
  await page.locator(".pe-page").nth(1).click();
  await page.waitForSelector(".pe-sheet");
  await shot(page, "phone-sheet");
  await page.getByRole("menuitem", { name: "Nach rechts drehen" }).click();
  assert.equal(await page.locator(".pe-page").nth(1).locator(".m-tag").textContent(), "90°");
  await page.locator(".pe-tabrow").getByRole("button", { name: "Bearbeiten" }).click();
  await page.waitForSelector(".pe-sheetpage canvas");
  await shot(page, "phone-edit");
  await ctx.close();

  if (errors.length) throw new Error(`page errors:\n${errors.join("\n")}`);
  console.log("e2e ok");
} catch (e) {
  console.error(`✗ ${step}: ${e.message}`);
  if (errors.length) console.error(errors.join("\n"));
  process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
}
