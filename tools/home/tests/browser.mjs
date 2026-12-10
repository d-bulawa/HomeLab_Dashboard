// Browser checks beyond the shared smoke test (scripts/check-tools.mjs):
// WebGL in the test browser (software rendering), views, floors, keyboard, the 2D fallback (?gl=0 and a lost
// context) and a timing of a camera move. Run from the repo root:
//   NODE_PATH=$(npm root -g) node tools/home/tests/browser.mjs [--shots DIR]
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { execSync } from "node:child_process";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const shots = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
const { chromium } = createRequire(import.meta.url)(path.join(execSync("npm root -g", { encoding: "utf8" }).trim(), "playwright"));
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml" };
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "content-type": MIME[path.extname(p)] || "application/octet-stream" });
  fs.createReadStream(p).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}/tools/home/index.html`;
if (shots) fs.mkdirSync(shots, { recursive: true });

let failed = 0;
const check = (ok, msg) => { console.log(`${ok ? "ok  " : "FAIL"} ${msg}`); if (!ok) failed++; };
const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"] });

async function open(q = "", viewport = { width: 1280, height: 800 }, theme = "light") {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  await ctx.addInitScript((t) => { localStorage.setItem("theme-mode", t); localStorage.setItem("np-lang", "en"); }, theme);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto(`${base}?mock=1${q}`);
  await page.waitForSelector(".hm-view[data-renderer]");
  await page.waitForTimeout(300);
  return { page, ctx, errors };
}
const shot = async (page, name) => { if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`) }); };
const visibleLabels = (page) => page.$$eval(".m-roomlabel", (els) => els.filter((e) => !e.hidden).map((e) => e.textContent));

try {
  // 1. WebGL with software rendering
  {
    const { page, ctx, errors } = await open();
    check(await page.$eval(".hm-view", (e) => e.dataset.renderer) === "webgl", "WebGL renderer in the test browser");
    const labels = await visibleLabels(page);
    check(labels.includes("Kitchen") && !labels.includes("Bedroom"), `ground floor labels only (${labels.length})`);
    const info = await page.evaluate(() => window.__hm.view.info);
    check(info.pixelRatio <= 1.75 && info.calls > 0 && info.calls < 60, `draw calls ${info.calls}, triangles ${info.triangles}, pixel ratio ${info.pixelRatio}`);
    // keyboard: arrows rotate the camera, the labels move
    const before = await page.$eval(".m-roomlabel", (e) => e.style.transform);
    await page.focus(".hm-view");
    await page.keyboard.press("ArrowLeft"); await page.keyboard.press("ArrowLeft");
    await page.waitForTimeout(100);
    check(before !== await page.$eval(".m-roomlabel", (e) => e.style.transform), "arrow keys rotate (labels move)");
    await page.keyboard.press("+");
    // timing: 30 camera steps, each a render plus overlay update
    const ms = await page.evaluate(async () => {
      const v = window.__hm.view, t0 = performance.now();
      for (let i = 0; i < 30; i++) { v.key({ key: "ArrowRight", shiftKey: false }); await new Promise((r) => requestAnimationFrame(r)); }
      return (performance.now() - t0) / 30;
    });
    console.log(`     camera step incl. render: ${ms.toFixed(1)} ms (software rendering)`);
    await shot(page, "desktop-3d");
    // all floors with roof, then upper floor with ghosts
    await page.click('[data-floor="all"]');
    await page.click('.hm-toggles .m-chip:has-text("Roof")');
    await page.waitForTimeout(150);
    const la = await visibleLabels(page);
    check(la.length === 0, `All Floors with roof hides the room names (${la.join(", ")})`);
    await shot(page, "desktop-all-roof");
    await page.click('[data-floor="uf"]');
    await page.click('.hm-toggles .m-chip:has-text("Upper Floors")');
    await page.waitForTimeout(150);
    const l2 = await visibleLabels(page);
    check(l2.includes("Bedroom") && !l2.includes("Kitchen"), "single floor: only its labels");
    await shot(page, "desktop-upper-ghost");
    // top view
    await page.click('.hm-viewseg button[data-v="top"]');
    await page.waitForTimeout(150);
    await shot(page, "desktop-top");
    check(errors.length === 0, `no console errors ${errors.join(" | ")}`);
    // lost context → 2D fallback with a notice
    await page.evaluate(() => window.__hm.view.loseContext());
    await page.waitForSelector('.hm-view[data-renderer="svg"]', { timeout: 3000 }).catch(() => {});
    check(await page.$eval(".hm-view", (e) => e.dataset.renderer) === "svg", "lost WebGL context falls back to 2D");
    check(await page.$(".hm-notice button") !== null, "fallback notice offers Try 3D Again");
    await shot(page, "desktop-lost");
    await ctx.close();
  }
  // 2. forced 2D (no WebGL), phone, dark
  {
    const { page, ctx, errors } = await open("&gl=0", { width: 390, height: 844 }, "dark");
    check(await page.$eval(".hm-view", (e) => e.dataset.renderer) === "svg", "?gl=0 shows the 2D plan");
    check((await page.$$eval(".hm-plan2d polygon", (e) => e.length)) === 6, "2D plan draws the 6 ground floor rooms");
    check((await visibleLabels(page)).includes("Kitchen"), "2D plan has room labels");
    await page.click('[data-floor="uf"]');
    await page.waitForTimeout(100);
    check((await visibleLabels(page)).includes("Bedroom"), "2D floor switch");
    check(await page.$eval('.hm-viewseg button[data-v="3d"]', (b) => b.disabled), "3D button disabled in the fallback");
    await shot(page, "phone-2d-dark");
    check(errors.length === 0, `no console errors ${errors.join(" | ")}`);
    await ctx.close();
  }
  // 3. phone 3D: the house fits
  {
    const { page, ctx } = await open("", { width: 390, height: 844 });
    const out = await page.$$eval(".m-roomlabel", (els) => els.filter((e) => !e.hidden).length);
    check(out >= 5, `phone: ${out} of 6 room labels in view`);
    await shot(page, "phone-3d");
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}
console.log(failed ? `${failed} check(s) failed` : "all browser checks passed");
process.exit(failed ? 1 : 0);
