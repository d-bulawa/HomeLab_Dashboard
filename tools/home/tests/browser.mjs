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
import zlib from "node:zlib";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const shots = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
const { chromium } = createRequire(import.meta.url)(path.join(execSync("npm root -g", { encoding: "utf8" }).trim(), "playwright"));
const MIME = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml", ".wasm": "application/wasm" };

// test files made here (never a real floor plan): a grey PNG, a one-page PDF with a line, a DXF with a wall
function png(w, h) {
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const l = Buffer.alloc(4); l.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 0;
  const raw = Buffer.alloc((w + 1) * h, 200); for (let y = 0; y < h; y++) raw[y * (w + 1)] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
function pdf() {
  const content = "2 w 72 72 m 500 72 l S";
  const objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 420] /Contents 4 0 R >>", `<< /Length ${content.length} >>\nstream\n${content}\nendstream`];
  let out = "%PDF-1.4\n"; const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("") + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}
const DXF = ["0", "SECTION", "2", "HEADER", "9", "$INSUNITS", "70", "4", "0", "ENDSEC", "0", "SECTION", "2", "ENTITIES",
  "0", "LINE", "10", "0", "20", "0", "11", "4000", "21", "0", "0", "LINE", "10", "0", "20", "-300", "11", "4000", "21", "-300", "0", "ENDSEC", "0", "EOF"].join("\n");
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
const visibleLabels = (page) => page.$$eval(".m-roomlabel", (els) => els.filter((e) => !e.hidden).map((e) => (e.firstElementChild || e).textContent));

try {
  // 1. WebGL with software rendering
  {
    const { page, ctx, errors } = await open();
    check(await page.$eval(".hm-view", (e) => e.dataset.renderer) === "webgl", "WebGL renderer in the test browser");
    const labels = await visibleLabels(page);
    check(labels.includes("Kitchen") && !labels.includes("Bedroom"), `ground floor labels only (${labels.length})`);
    const info = await page.evaluate(() => window.__hm.view.info);
    check(info.pixelRatio <= 1.75 && info.calls > 0 && info.calls < 60, `draw calls ${info.calls}, triangles ${info.triangles}, pixel ratio ${info.pixelRatio}`);
    // keyboard: left/right turn the iso view by 90°, the labels move
    const before = await page.$eval(".m-roomlabel", (e) => e.style.transform);
    await page.focus(".hm-view");
    await page.keyboard.press("ArrowLeft");
    await page.waitForTimeout(600);
    check(before !== await page.$eval(".m-roomlabel", (e) => e.style.transform), "arrow key turns the view (labels move)");
    check(await page.evaluate(() => window.__hm.view.quarter) === 3, "turned one quarter to the left");
    await shot(page, "desktop-3d-turned");
    await page.click(".hm-turn button:last-child");
    await page.waitForTimeout(600);
    check(await page.evaluate(() => window.__hm.view.quarter) === 0, "the Turn Right button turns back");
    await page.keyboard.press("+");
    // timing: 30 camera steps, each a render plus overlay update
    const ms = await page.evaluate(async () => {
      const v = window.__hm.view, t0 = performance.now();
      for (let i = 0; i < 30; i++) { v.key({ key: i % 2 ? "ArrowLeft" : "ArrowRight", shiftKey: true }); await new Promise((r) => requestAnimationFrame(r)); }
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
  // 4. editor: draw walls, door, room; undo/redo; picture + calibrate; PDF page at 1:50; DXF proposal; save
  {
    const { page, ctx, errors } = await open();
    await page.click(".hm-editbtn");
    await page.waitForSelector(".hm-edsvg");
    await page.waitForTimeout(200);
    const box = await page.$eval(".hm-edsvg", (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
    const at = (fx, fy) => [box.x + box.w * fx, box.y + box.h * fy];
    const floor0 = () => page.evaluate(() => { const f = window.__hm.app.house.floors[0]; return { walls: f.walls.length, openings: f.openings.length, rooms: f.rooms.length, plan: f.plan }; });
    const start = await floor0();
    await page.click('.hm-edtools .m-chip:has-text("Wall")');
    for (const [fx, fy] of [[0.3, 0.35], [0.5, 0.35], [0.5, 0.55]]) await page.mouse.click(...at(fx, fy));
    await page.keyboard.press("Enter");
    check((await floor0()).walls === start.walls + 2, "wall tool adds a chain of two walls");
    await page.click('.hm-edtools .m-chip:has-text("Door")');
    await page.mouse.click(...at(0.4, 0.35));
    check((await floor0()).openings === start.openings + 1, "door tool puts a door on the wall");
    check(await page.$(".hm-edside .m-seg") !== null, "the new door is selected (kind switch shown)");
    await page.click('.hm-edtools [aria-label="Undo"]');
    await page.click('.hm-edtools [aria-label="Undo"]');
    check((await floor0()).walls === start.walls && (await floor0()).openings === start.openings, "undo twice removes door and walls");
    await page.click('.hm-edtools [aria-label="Redo"]');
    check((await floor0()).walls === start.walls + 2, "redo brings the walls back");
    await page.click('.hm-edtools .m-chip:has-text("Room")');
    for (const [fx, fy] of [[0.3, 0.37], [0.48, 0.37], [0.48, 0.53]]) await page.mouse.click(...at(fx, fy));
    await page.mouse.click(...at(0.3, 0.37));
    check((await floor0()).rooms === start.rooms + 1, "room tool closes the room on the first corner");
    await page.fill(".hm-edside input[type=text]", "Pantry");
    await page.keyboard.press("Enter");
    check(await page.evaluate(() => window.__hm.app.house.floors[0].rooms.some((r) => r.name === "Pantry")), "room is named");
    await page.keyboard.press("Escape");
    // plan picture, then calibrate two points 5 m apart
    await page.click('.hm-edtools .m-chip:has-text("Select")');
    await page.focus(".hm-edcanvas");
    await page.keyboard.press("Escape");
    await page.setInputFiles('.hm-edside input[type=file][accept*="pdf"]', { name: "plan.png", mimeType: "image/png", buffer: png(400, 300) });
    await page.waitForFunction(() => !!window.__hm.app.house.floors[0].plan);
    check(await page.$eval(".hm-edside .m-chip, .hm-edtools .m-chip[aria-pressed=true]", (e) => e.textContent.includes("Calibrate")), "a picture without scale opens Calibrate");
    await page.mouse.click(...at(0.2, 0.5)); await page.mouse.click(...at(0.6, 0.5));
    const before = (await floor0()).plan.scale;
    await page.fill('.hm-edside input[type=number]', "5");
    await page.click('.hm-edside button:has-text("Apply")');
    const p1 = await page.evaluate(() => window.__hm.app.house.floors[0].plan);
    check(p1.scale !== before, `calibrate changes the scale (${before.toFixed(5)} → ${p1.scale.toFixed(5)} m/px)`);
    await shot(page, "editor-desktop");
    // PDF page at 1:50 on a new floor
    await page.click('.hm-edbottom button:has-text("Add Floor")');
    const pdfInput = '.hm-edside input[type=file][accept*="pdf"]';
    await page.setInputFiles(pdfInput, { name: "test.pdf", mimeType: "application/pdf", buffer: pdf() });
    await page.waitForSelector('.hm-edpdf', { timeout: 10000 });
    await page.click('.hm-edpdf button:has-text("Use This Page")');
    await page.waitForFunction(() => window.__hm.app.house.floors.some((f) => f.plan?.ratio === 50), null, { timeout: 15000 });
    const pp = await page.evaluate(() => window.__hm.app.house.floors.find((f) => f.plan?.ratio === 50).plan);
    // 595 pt wide at 1:50 = 595 / 72 * 25.4 mm * 50 = 10.49 m
    check(Math.abs(pp.width * pp.scale - 10.495) < 0.02, `PDF page at 1:50 is ${(pp.width * pp.scale).toFixed(2)} m wide (expected 10.50)`);
    // DXF proposal
    await page.setInputFiles('.hm-edside input[type=file][accept*="dxf"]', { name: "plan.dxf", mimeType: "application/dxf", buffer: Buffer.from(DXF) });
    await page.waitForSelector('.hm-edside button:has-text("Add These Walls")');
    check(await page.$$eval(".hm-edproposal", (e) => e.length) === 1, "DXF double line becomes one proposed wall");
    await page.click('.hm-edside button:has-text("Add These Walls")');
    const fw = await page.evaluate(() => window.__hm.app.house.floors.find((f) => f.plan?.ratio === 50).walls);
    check(fw.length === 1 && Math.abs(fw[0].thickness - 0.3) < 1e-9, "proposal accepted: one wall 30 cm thick");
    await page.click('.hm-edtools button:has-text("Save")');
    await page.waitForSelector('.hm-edtools button:has-text("Saved")');
    check(true, "save to the (mock) backend");
    await page.click('.hm-edtools button:has-text("Done")');
    await page.waitForSelector(".hm-view[data-renderer]");
    check(await page.$$eval("[data-floor]", (e) => e.length) === 5, "viewer shows the new floor in the floor choice");
    check(errors.length === 0, `no console errors ${errors.join(" | ")}`);
    await ctx.close();
  }
  // 5. editor on a phone (layout only)
  {
    const { page, ctx, errors } = await open("", { width: 390, height: 844 }, "dark");
    await page.click(".hm-editbtn");
    await page.waitForSelector(".hm-edsvg");
    await page.waitForTimeout(200);
    await shot(page, "editor-phone-dark");
    check(errors.length === 0, `phone editor without errors ${errors.join(" | ")}`);
    await ctx.close();
  }
  // 6. shell floor: the ground floor as a neutral shell, not in the floor choice, no room names
  {
    const { page, ctx, errors } = await open();
    await page.click(".hm-editbtn");
    await page.waitForSelector(".hm-edsvg");
    await page.click('.hm-edbottom button:has-text("Ground Floor")');
    await page.click('.hm-edside button:has-text("Shell Only")');
    await page.click('.hm-edtools button:has-text("Done")');
    await page.waitForSelector(".hm-view[data-renderer]");
    check(await page.$('[data-floor="gf"]') === null, "shell floor is not in the floor choice");
    const labels = await visibleLabels(page);
    check(!labels.includes("Kitchen") && labels.includes("Bedroom"), `shell floor has no room names; upper floor chosen (${labels.join(", ")})`);
    await shot(page, "desktop-shell");
    check(errors.length === 0, `no console errors ${errors.join(" | ")}`);
    await ctx.close();
  }
  // 7. devices (mock HA): live state, tap, rejection, details for critical ones, problems, failure modes
  {
    const { page, ctx, errors } = await open();
    await page.waitForSelector('.m-device[data-entity="light.living_ceiling"][data-on]', { timeout: 4000 }).catch(() => {});
    const shown = await page.$$eval(".m-device", (els) => els.filter((e) => !e.hidden).length);
    check(shown >= 20 && shown <= 26, `ground floor device buttons shown (${shown})`);
    check(await page.$('.m-device[data-entity="light.living_ceiling"][data-on]') !== null, "light that is on shows data-on");
    check((await page.$eval('.m-device[data-entity="sensor.living_temperature"]', (e) => e.textContent)).includes("21.4"), "temperature value on the button");
    await page.click('.m-device[data-entity="light.kitchen_ceiling"]', { force: true });
    await page.waitForSelector('.m-device[data-entity="light.kitchen_ceiling"][data-on]', { timeout: 3000 }).catch(() => {});
    check(await page.$('.m-device[data-entity="light.kitchen_ceiling"][data-on]') !== null, "tap toggles the light (state from the mock HA)");
    await page.click('.m-device[data-entity="switch.broken_plug"]', { force: true });
    await page.waitForTimeout(300);
    check((await page.textContent("#hm-toast").catch(() => "")).includes("rejected"), "a rejected call shows a toast");
    check(await page.$('.m-device[data-entity="switch.broken_plug"][data-on]') === null, "rejected: state stays as HA reports it");
    await page.click('.m-device[data-entity="lock.front_door"]', { force: true });
    await page.waitForSelector(".hm-details", { timeout: 2000 }).catch(() => {});
    check(await page.$(".hm-details") !== null, "a lock opens the details instead of acting on a tap");
    check(await page.evaluate(() => window.__hm.app.ha.states.get("lock.front_door").state) === "locked", "the lock was not touched");
    await shot(page, "desktop-devices");
    await page.keyboard.press("Escape");
    await page.click('[data-floor="uf"]');
    await page.waitForTimeout(200);
    check(await page.$('.m-device[data-entity="light.removed_lamp"][data-problem="missing"]:not([hidden])') !== null, "unknown entity marked missing");
    await page.click('[data-floor="at"]');
    await page.waitForTimeout(200);
    check(await page.$('.m-device[data-entity="sensor.attic_temperature"][data-problem="unavailable"]:not([hidden])') !== null, "unavailable entity marked");
    check(errors.length === 0, `no console errors ${errors.join(" | ")}`);
    await ctx.close();
  }
  for (const mode of ["auth", "offline"]) {
    const { page, ctx } = await open(`&ha=${mode}`);
    await page.waitForSelector(`.m-notice[data-ha="${mode}"]`, { timeout: 3000 }).catch(() => {});
    check(await page.$(`.m-notice[data-ha="${mode}"]`) !== null, `HA ${mode}: notice shown`);
    check(await page.$(".m-device[data-on]") === null, `HA ${mode}: no state shown as on`);
    if (mode === "auth") await shot(page, "desktop-ha-auth");
    await ctx.close();
  }
  // 8. editor: place a device from the entity list
  {
    const { page, ctx, errors } = await open();
    await page.waitForFunction(() => window.__hm.app.ha?.status === "ready");
    await page.click(".hm-editbtn");
    await page.waitForSelector(".hm-edsvg");
    const n0 = await page.evaluate(() => window.__hm.app.house.devices.length);
    await page.click('.hm-edtools button:has-text("Device")');
    await page.waitForSelector(".hm-ent");
    await page.fill('.hm-edside input[type="search"]', "coffee");
    const items = await page.$$eval(".hm-ent", (e) => e.map((x) => x.dataset.entity));
    check(items.length === 1 && items[0] === "switch.coffee_machine", `search filters the entity list (${items.join(", ")})`);
    await shot(page, "editor-devices");
    await page.click(".hm-ent");
    const box = await page.$eval(".hm-edsvg", (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width * 0.6, y: r.y + r.height * 0.5 }; });
    await page.mouse.click(box.x, box.y);
    await page.waitForTimeout(150);
    const n1 = await page.evaluate(() => window.__hm.app.house.devices.length);
    check(n1 === n0 + 1, `device placed (${n0} → ${n1})`);
    check(await page.$('.hm-edside select') !== null && (await page.textContent(".hm-edside")).includes("switch.coffee_machine"), "device panel with icon choice");
    await page.keyboard.press("Delete");
    await page.waitForTimeout(100);
    check(await page.evaluate(() => window.__hm.app.house.devices.length) === n0, "Delete removes the device");
    check(errors.length === 0, `no console errors ${errors.join(" | ")}`);
    await ctx.close();
  }
  // 9. performance with about 100 more buttons (desktop and phone size)
  for (const [vp, name] of [[{ width: 1280, height: 800 }, "desktop"], [{ width: 390, height: 844 }, "phone"]]) {
    const { page, ctx } = await open("&devices=100", vp);
    await page.waitForFunction(() => window.__hm.app.ha?.status === "ready");
    await page.waitForTimeout(300);
    const r = await page.evaluate(async () => {
      const v = window.__hm.view, t0 = performance.now();
      for (let i = 0; i < 30; i++) { v.key({ key: i % 2 ? "ArrowLeft" : "ArrowRight", shiftKey: true }); await new Promise((r) => requestAnimationFrame(r)); }
      const step = (performance.now() - t0) / 30;
      const t1 = performance.now();
      window.__hm.devices.refresh();
      return { step, refresh: performance.now() - t1, buttons: [...document.querySelectorAll(".m-device")].filter((e) => !e.hidden).length };
    });
    console.log(`     ${name}: ${r.buttons} device buttons in view, camera step ${r.step.toFixed(1)} ms, repaint of all buttons ${r.refresh.toFixed(1)} ms`);
    check(r.step < 120, `${name}: camera step with ~100 buttons under 120 ms (software rendering)`);
    if (name === "phone") await shot(page, "phone-100-devices");
    await ctx.close();
  }
  // 10. control: details by right click and long press, slider, stepper, cover, hold-to-confirm, rejection
  {
    const { page, ctx, errors } = await open();
    await page.waitForFunction(() => window.__hm.app.ha?.status === "ready");
    const st = (id) => page.evaluate((i) => { const e = window.__hm.app.ha.states.get(i); return { s: e.state, a: e.attributes }; }, id);
    await page.click('.m-device[data-entity="light.living_ceiling"]', { button: "right", force: true });
    await page.waitForSelector('.hm-details [data-ctl="brightness"]');
    const sl = await page.$('.hm-details [data-ctl="brightness"]');
    await sl.focus();
    await sl.evaluate((e) => { e.value = 30; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); });
    await page.waitForFunction(() => Math.round(window.__hm.app.ha.states.get("light.living_ceiling").attributes.brightness / 2.55) === 30, null, { timeout: 3000 }).catch(() => {});
    check(Math.round((await st("light.living_ceiling")).a.brightness / 2.55) === 30, "brightness slider sets 30 % in HA");
    check(await page.evaluate(() => document.activeElement?.dataset?.ctl) === "brightness", "focus stays on the slider after the redraw");
    check((await page.$eval('.m-device[data-entity="light.living_ceiling"]', (e) => e.textContent)).includes("30"), "button shows the new brightness");
    await shot(page, "desktop-control-light");
    await page.keyboard.press("Escape");
    // thermostat +
    await page.click('.m-device[data-entity="climate.living_thermostat"]', { force: true });
    await page.click('.hm-details [data-ctl="up"]');
    await page.waitForTimeout(200);
    check((await st("climate.living_thermostat")).a.temperature === 22, "thermostat + raises the target to 22");
    await page.keyboard.press("Escape");
    // lock: a short press does nothing, holding unlocks
    await page.click('.m-device[data-entity="lock.front_door"]', { force: true });
    await page.waitForSelector('.hm-details [data-ctl="hold-unlock"]');
    const hb = await page.$('.hm-details [data-ctl="hold-unlock"]');
    const bb = await hb.boundingBox();
    await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
    await page.mouse.down(); await page.waitForTimeout(400); await page.mouse.up();
    await page.waitForTimeout(300);
    check((await st("lock.front_door")).s === "locked", "short press on the hold button does not unlock");
    await shot(page, "desktop-control-lock");
    await page.mouse.down(); await page.waitForTimeout(1400); await page.mouse.up();
    await page.waitForTimeout(300);
    check((await st("lock.front_door")).s === "unlocked", "holding 1.2 s unlocks");
    check(await page.$('.hm-details [data-ctl="hold-lock"]') !== null, "details now offer Hold to Lock");
    // keyboard hold
    await page.focus('.hm-details [data-ctl="hold-lock"]');
    await page.keyboard.down("Space"); await page.waitForTimeout(1400); await page.keyboard.up("Space");
    await page.waitForTimeout(300);
    check((await st("lock.front_door")).s === "locked", "holding Space locks again");
    await page.keyboard.press("Escape");
    // rejection shown inline in the details
    await page.click('.m-device[data-entity="switch.broken_plug"]', { button: "right", force: true });
    await page.click('.hm-details [data-ctl="toggle"]');
    await page.waitForSelector('.hm-details .m-notice[data-level="error"]:not([hidden])', { timeout: 2000 }).catch(() => {});
    check(await page.$('.hm-details .m-notice[data-level="error"]:not([hidden])') !== null, "rejection shown inline in the details");
    await page.keyboard.press("Escape");
    check(errors.length === 0, `no console errors ${errors.join(" | ")}`);
    await ctx.close();
  }
  // 11. phone: long press opens the controls as a sheet; cover position
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
    await ctx.addInitScript(() => { localStorage.setItem("np-lang", "de"); localStorage.setItem("hm-floor", "uf"); });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto(`${base}?mock=1`);
    await page.waitForFunction(() => window.__hm?.app?.ha?.status === "ready");
    await page.waitForTimeout(300);
    const el = await page.$('.m-device[data-entity="cover.kids_blind"]');
    const b = await el.boundingBox();
    const cdp = await ctx.newCDPSession(page);
    const pt = [{ x: b.x + b.width / 2, y: b.y + b.height / 2 }];
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pt });
    await page.waitForTimeout(700);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForSelector(".hm-sheet .hm-details", { timeout: 2000 }).catch(() => {});
    check(await page.$(".hm-sheet .hm-details") !== null, "phone: long press opens the details as a sheet");
    await page.$eval('.hm-details [data-ctl="position"]', (e) => { e.value = 60; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); }).catch(() => {});
    await page.waitForTimeout(300);
    check(await page.evaluate(() => window.__hm.app.ha.states.get("cover.kids_blind").attributes.current_position) === 60, "phone: blind position set to 60");
    await shot(page, "phone-control-sheet-de");
    check(errors.length === 0, `no console errors ${errors.join(" | ")}`);
    await ctx.close();
  }
  // 12. rooms: label → room popover, Lights Off, status chips, temperature colours, list view (keyboard)
  {
    const { page, ctx, errors } = await open();
    await page.waitForFunction(() => window.__hm.app.ha?.status === "ready");
    await page.waitForTimeout(200);
    const chips = await page.$$eval(".hm-statuschip", (e) => e.map((x) => x.textContent));
    check(chips.some((c) => c === "2 Windows Open"), `status chip counts open windows (${chips.join(", ")})`);
    check((await page.$eval('.m-roomlabel[data-interactive]:has-text("Living Room") .m-roomlabel-val', (e) => e.textContent)).includes("21"), "room label shows the temperature");
    await page.click('.m-roomlabel[data-interactive]:has-text("Living Room")');
    await page.waitForSelector(".hm-room");
    check((await page.textContent(".hm-room .hm-rfacts")).includes("1 of 2 lights on"), "room popover shows the facts");
    await shot(page, "desktop-room");
    await page.click('.hm-room button:has-text("Lights Off")');
    await page.waitForFunction(() => window.__hm.app.ha.states.get("light.living_ceiling").state === "off", null, { timeout: 3000 }).catch(() => {});
    check(await page.evaluate(() => window.__hm.app.ha.states.get("light.living_ceiling").state) === "off", "Lights Off turns the room's lights off");
    check(!(await page.textContent(".hm-room")).includes("Lights Off"), "the room popover updates (no lights left on)");
    await page.keyboard.press("Escape");
    await page.click('.hm-toggles .m-chip:has-text("Temperature")');
    await page.waitForTimeout(150);
    await shot(page, "desktop-temperature");
    // list view
    await page.click('.hm-viewseg button[data-v="list"]');
    await page.waitForSelector(".hm-list");
    const rooms = await page.$$eval(".hm-lroom", (e) => e.length);
    check(rooms >= 12, `list view shows the rooms (${rooms})`);
    const sw = '.hm-lroom:has-text("Kitchen") .m-switch[aria-label="Coffee Machine"]';
    await page.focus(sw);
    await page.keyboard.press("Space");
    await page.waitForFunction(() => window.__hm.app.ha.states.get("switch.coffee_machine").state === "on", null, { timeout: 3000 }).catch(() => {});
    check(await page.evaluate(() => window.__hm.app.ha.states.get("switch.coffee_machine").state) === "on", "list view: Space on a switch toggles the device");
    await page.waitForTimeout(100);
    check(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")) === "Coffee Machine", "list view: focus stays on the switch after the update");
    check(await page.$eval(sw, (e) => e.getAttribute("aria-checked")) === "true", "list view: switch shows HA's new state");
    await shot(page, "desktop-list");
    await page.click('.hm-viewseg button[data-v="3d"]');
    await page.waitForSelector(".hm-view[data-renderer]");
    check(errors.length === 0, `no console errors ${errors.join(" | ")}`);
    await ctx.close();
  }
  {
    const { page, ctx, errors } = await open("&gl=0", { width: 390, height: 844 }, "dark");
    await page.waitForFunction(() => window.__hm.app.ha?.status === "ready");
    await page.click('.hm-toggles .m-chip:has-text("Temperature")');
    await page.waitForTimeout(200);
    await shot(page, "phone-2d-temperature-dark");
    await page.click('.hm-viewseg button[data-v="list"]');
    await page.waitForSelector(".hm-list");
    await shot(page, "phone-list-dark");
    check(errors.length === 0, `phone 2D/list without errors ${errors.join(" | ")}`);
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}
console.log(failed ? `${failed} check(s) failed` : "all browser checks passed");
process.exit(failed ? 1 : 0);
