// Browser tests for Mace Library against the mock Komga (?mock=1): full screen black reader with
// letterboxing, page turns and double pages, wide pages alone, end card, webtoon strip, text EPUB
// scrolling with sanitized markup, PDF, RTL manga, phone tap zones, German UI.
// No dependencies in the repo: uses the globally installed Playwright and serves the repo files
// through request interception, so no web server is needed.
//
//   NODE_PATH=$(npm root -g) node tools/library/tests/e2e.mjs [screenshot-dir]
//
// Not picked up by `node --test "tools/library/tests/*.test.mjs"` (unit tests only).

import { createRequire } from "node:module";
import { readFile, mkdir } from "node:fs/promises";
import { extname, join, normalize, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const { chromium } = createRequire(import.meta.url)("playwright");
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const OUT = process.argv[2] || join(process.env.TMPDIR || "/tmp", "library-shots");
const BASE = "http://dash.test";
const APP = `${BASE}/tools/library/index.html?mock=1`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };

const browser = await chromium.launch();
await mkdir(OUT, { recursive: true });
let failed = 0, passed = 0;
const errors = [];

async function page({ phone = false, dark = false, lang = "en" } = {}) {
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 800 }, hasTouch: phone, deviceScaleFactor: 1 });
  await ctx.route(`${BASE}/**`, async (route) => {
    const p = normalize(decodeURIComponent(new URL(route.request().url()).pathname));
    try { await route.fulfill({ body: await readFile(join(ROOT, p)), contentType: TYPES[extname(p)] || "application/octet-stream" }); }
    catch { await route.fulfill({ status: 404, body: "" }); }
  });
  await ctx.addInitScript(([d, l]) => { localStorage.setItem("theme-mode", d ? "dark" : "light"); localStorage.setItem("np-lang", l); }, [dark, lang]);
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(String(e)));
  p.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  return p;
}

async function step(name, fn) {
  try { await fn(); passed++; console.log(`ok   ${name}`); }
  catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.message.split("\n")[0]}`); }
}
const shot = (p, n) => p.screenshot({ path: join(OUT, `${n}.png`) });
const label = (p) => p.textContent(".lb-rlabel");

const d = await page();
await step("library grid renders virtualized tiles", async () => {
  await d.goto(APP); await d.waitForSelector(".lb-tile");
  const tiles = await d.locator(".lb-tile").count();
  assert.ok(tiles > 10 && tiles < 400, `tiles in DOM: ${tiles}`);
  await shot(d, "library-desktop");
});
await step("paged reader: black background, double pages", async () => {
  await d.goto(APP + "#/series/S-STARFALL"); await d.waitForSelector(".lb-actions .m-btn"); await d.waitForTimeout(600);
  await d.click(".lb-actions .m-btn"); await d.waitForSelector(".lb-page", { state: "attached" }); await d.waitForTimeout(800);
  assert.equal(await d.evaluate(() => getComputedStyle(document.querySelector(".lb-reader")).backgroundColor), "rgb(0, 0, 0)");
  assert.equal(await d.getAttribute(".lb-reader", "data-mode"), "paged");
  await shot(d, "paged-desktop");
  await d.keyboard.press("ArrowRight"); await d.waitForTimeout(600);
  assert.match(await label(d), /^\d+–\d+ of 12$/);
});
await step("pages are letterboxed, never stretched", async () => {
  const r = await d.evaluate(() => [...document.querySelectorAll(".lb-page")].map((i) => ({ nat: i.naturalWidth / i.naturalHeight, box: i.getBoundingClientRect().width / i.getBoundingClientRect().height })));
  assert.ok(r.length > 0);
  for (const x of r) assert.ok(Math.abs(x.nat - x.box) < 0.02, `aspect ${x.nat} vs ${x.box}`);
});
await step("end card after the last page", async () => {
  await d.keyboard.press("End"); await d.keyboard.press("ArrowRight"); await d.waitForTimeout(500);
  assert.equal(await d.locator(".lb-endcard").count(), 1);
  await shot(d, "paged-end");
  await d.keyboard.press("Escape"); await d.waitForTimeout(800);
  assert.equal(await d.locator(".lb-reader").count(), 0);
  assert.equal(await d.evaluate(() => location.hash), "#/series/S-STARFALL");
});
await step("webtoon strip", async () => {
  await d.goto(APP + "#/read/S-LONGROAD-B1"); await d.waitForSelector(".lb-strippage"); await d.waitForTimeout(800);
  assert.equal(await d.getAttribute(".lb-reader", "data-mode"), "webtoon");
  await d.mouse.wheel(0, 3000); await d.waitForTimeout(800);
  assert.notEqual(await label(d), "1 of 6");
  await shot(d, "webtoon");
});
await step("text EPUB scrolls, markup sanitized, progress label", async () => {
  await d.goto(APP + "#/read/S-HARBOR-B1"); await d.waitForSelector(".lb-chapter"); await d.waitForTimeout(800);
  assert.equal(await d.getAttribute(".lb-reader", "data-mode"), "scroll");
  assert.equal(await d.locator(".lb-textcol script, .lb-textcol [onclick], .lb-textcol style").count(), 0);
  const before = await label(d);
  await d.evaluate(() => { const s = document.querySelector(".lb-textscroll"); s.scrollTop += s.clientHeight * 3; }); await d.waitForTimeout(600);
  assert.match(await label(d), /^Chapter \d of 6 · \d+%$/);
  assert.notEqual(await label(d), before);
  await shot(d, "text");
});
await step("PDF pages as images, RTL manga", async () => {
  await d.goto(APP + "#/read/S-FIELD-B2"); await d.waitForSelector(".lb-page"); await d.waitForTimeout(500);
  assert.equal(await d.getAttribute(".lb-reader", "data-mode"), "paged");
  await d.goto(APP + "#/read/S-MOON-B2"); await d.waitForSelector(".lb-page"); await d.waitForTimeout(500);
  assert.equal(await d.getAttribute(".lb-slider", "dir"), "rtl");
  await shot(d, "manga-rtl");
});

const ph = await page({ phone: true, dark: true });
await step("phone: dark library and tap zones", async () => {
  await ph.goto(APP); await ph.waitForSelector(".lb-tile"); await shot(ph, "library-phone-dark");
  await ph.goto(APP + "#/read/S-STARFALL-B3"); await ph.waitForSelector(".lb-page"); await ph.waitForTimeout(600);
  const a = await label(ph);
  await ph.mouse.click(370, 420); await ph.waitForTimeout(600);
  assert.notEqual(await label(ph), a);
  await shot(ph, "paged-phone");
});

const de = await page({ lang: "de", dark: true });
await step("German UI", async () => {
  await de.goto(APP); await de.waitForSelector(".lb-tile");
  assert.ok((await de.textContent("body")).includes("Weiterlesen"));
  await shot(de, "library-de-dark");
});

await step("no console errors", async () => assert.deepEqual(errors, []));
await browser.close();
console.log(`\n${passed} passed, ${failed} failed. Screenshots: ${OUT}`);
process.exit(failed ? 1 : 0);
