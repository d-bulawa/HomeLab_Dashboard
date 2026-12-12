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
const MIME = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml", ".wasm": "application/wasm" };

// a house file made here from the sample house (never a real floor plan): the ground floor as a shell
import { SAMPLE_HOUSE } from "../js/model/sample-house.js";
// wrapped like home-api's stored house.json, which Load House File must accept too
const SHELL_HOUSE = Buffer.from(JSON.stringify({ version: 1, savedBy: "test", house: { ...SAMPLE_HOUSE, floors: SAMPLE_HOUSE.floors.map((f) => f.id === "gf" ? { ...f, shell: true } : f) } }));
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
  // the older checks need every device button: room clusters off unless a check asks for them (group=1)
  await page.goto(`${base}?mock=1${q}${q.includes("group=") ? "" : "&group=0"}`);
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
    // the turn pivots on the building centre: after panning, the centre keeps its place on screen
    for (const k of ["ArrowRight", "ArrowRight", "ArrowUp"]) await page.keyboard.press(`Shift+${k}`);
    await page.waitForTimeout(100);
    const c0 = await page.evaluate(() => window.__hm.view.centreOnScreen);
    await page.click(".hm-turn button:last-child");
    await page.waitForTimeout(600);
    const c1 = await page.evaluate(() => window.__hm.view.centreOnScreen);
    check(Math.abs(c0[0] - c1[0]) <= 2 && Math.abs(c0[1] - c1[1]) <= 2, `turning a panned view keeps the building centre in place (${c0} → ${c1})`);
    await page.click(".hm-turn button:first-child");
    await page.waitForTimeout(600);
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
  // 4. device placement mode: no plan tools; a house file replaces the plan (undoable), save, shell floor
  {
    const { page, ctx, errors } = await open();
    await page.click(".hm-editbtn");
    await page.waitForSelector(".hm-edsvg");
    await page.waitForTimeout(200);
    const chips = await page.$$eval(".hm-edtools .m-chip", (e) => e.map((x) => x.textContent.trim()));
    check(chips.join(",") === "Select,Device,Storage", `only Select, Device and Storage, no plan tools (${chips.join(", ")})`);
    await shot(page, "editor-desktop");
    await page.setInputFiles('.hm-edside input[type=file]', { name: "house.json", mimeType: "application/json", buffer: SHELL_HOUSE });
    await page.waitForFunction(() => window.__hm.app.house.floors.some((f) => f.shell));
    check(true, "house file loaded");
    check(await page.$('.hm-edbottom button:has-text("Ground Floor")') === null, "the shell floor is not in the editor's floor row");
    await page.click('.hm-edtools [aria-label="Undo"]');
    check(await page.evaluate(() => !window.__hm.app.house.floors.some((f) => f.shell)), "undo brings the old plan back");
    await page.click('.hm-edtools [aria-label="Redo"]');
    await page.click('.hm-edtools button:has-text("Save")');
    await page.waitForSelector('.hm-edtools button:has-text("Saved")');
    check(true, "save to the (mock) backend");
    await page.click('.hm-edtools button:has-text("Done")');
    await page.waitForSelector(".hm-view[data-renderer]");
    check(await page.$('[data-floor="gf"]') === null, "shell floor is not in the floor choice");
    const labels = await visibleLabels(page);
    check(!labels.includes("Kitchen") && labels.includes("Bedroom"), `shell floor has no room names; upper floor chosen (${labels.join(", ")})`);
    await shot(page, "desktop-shell");
    check(errors.length === 0, `no console errors ${errors.join(" | ")}`);
    await ctx.close();
  }
  // 5. device placement on a phone (layout only)
  {
    const { page, ctx, errors } = await open("", { width: 390, height: 844 }, "dark");
    await page.click(".hm-editbtn");
    await page.waitForSelector(".hm-edsvg");
    await page.waitForTimeout(200);
    await shot(page, "editor-phone-dark");
    check(errors.length === 0, `phone editor without errors ${errors.join(" | ")}`);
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
    await page.goto(`${base}?mock=1&group=0`);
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
    check(await page.$(".hm-toggles .hm-status .hm-statuschip") !== null, "status chips sit in the left button column");
    // the start view fills the free area: the house spans most of the width between the button columns
    const span = await page.evaluate(() => {
      const r = [...document.querySelectorAll(".m-roomlabel")].map((e) => e.getBoundingClientRect()).filter((b) => b.width);
      const v = document.querySelector(".hm-view").getBoundingClientRect();
      return { w: (Math.max(...r.map((b) => b.right)) - Math.min(...r.map((b) => b.left))) / v.width, h: (Math.max(...r.map((b) => b.bottom)) - Math.min(...r.map((b) => b.top))) / v.height, inside: r.every((b) => b.left >= v.left && b.right <= v.right && b.top >= v.top && b.bottom <= v.bottom) };
    });
    check((span.w > 0.55 || span.h > 0.6) && span.inside, `start view fills the screen, names stay inside (${span.w.toFixed(2)} × ${span.h.toFixed(2)})`);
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
    await page.click(".hm-listbtn");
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
    await page.click(".hm-listbtn");
    await page.waitForSelector(".hm-list");
    await shot(page, "phone-list-dark");
    check(errors.length === 0, `phone 2D/list without errors ${errors.join(" | ")}`);
    await ctx.close();
  }
  // 13. room clusters (0.8.0): one button per room until the room is big enough on screen; a tap zooms in
  for (const q of ["&group=1", "&group=1&gl=0"]) {
    const { page, ctx, errors } = await open(q);
    const tag = q.includes("gl=0") ? "2D" : "3D";
    await page.waitForFunction(() => window.__hm.app.ha?.status === "ready");
    await page.waitForTimeout(300);
    const state = () => page.evaluate(() => ({
      clusters: [...document.querySelectorAll(".hm-cluster")].filter((e) => !e.hidden).map((e) => e.dataset.room),
      living: [...document.querySelectorAll('.m-device[data-entity^="light.living"]')].filter((e) => !e.hidden).length,
    }));
    const s0 = await state();
    check(s0.clusters.length > 0, `${tag}: start view groups devices per room (${s0.clusters.join(", ")})`);
    const living = s0.clusters.includes("gf:living");
    if (living) check(s0.living === 0, `${tag}: a grouped room hides its own device buttons`);
    const label = await page.getAttribute('.hm-cluster[data-room="gf:living"]', "aria-label").catch(() => "");
    if (living) check(/Living Room: 7 devices, \d+ on/.test(label || ""), `${tag}: cluster names room, count and how many are on (${label})`);
    await page.click(`.hm-cluster[data-room="${living ? "gf:living" : s0.clusters[0]}"]`);
    await page.waitForTimeout(800);
    const s1 = await state();
    check(!s1.clusters.includes(living ? "gf:living" : s0.clusters[0]), `${tag}: tapping a cluster zooms in until the room shows its devices`);
    if (living) check(s1.living > 0, `${tag}: the living room's lights are buttons again (${s1.living})`);
    await shot(page, `desktop-clusters-${tag}`);
    check(errors.length === 0, `${tag}: clusters without errors ${errors.join(" | ")}`);
    await ctx.close();
  }
  // 14. light moods (0.9.0): the bar sets the mood, lamps that are on glow, the choice is kept
  {
    const { page, ctx, errors } = await open();
    await page.waitForFunction(() => window.__hm.app.ha?.status === "ready");
    await page.waitForTimeout(300);
    check(await page.$(".hm-moodbar button[data-mood='auto'][aria-pressed='true']") !== null, "mood bar starts on Auto");
    await page.click(".hm-moodbar button[data-mood='night']");
    await page.waitForTimeout(300);
    const night = await page.evaluate(() => ({ mood: window.__hm.view.mood, attr: document.querySelector(".hm-view").dataset.mood, lamps: window.__hm.view.lampCount }));
    check(night.mood === "night" && night.attr === "night", `Night sets the 3D light and the background (${night.mood}/${night.attr})`);
    check(night.lamps === 2, `the two lamps that are on in the ground floor glow (${night.lamps})`);
    await shot(page, "desktop-mood-night");
    await page.evaluate(() => window.__hm.app.ha.call("light", "turn_off", {}, "light.office_desk"));
    await page.waitForFunction(() => window.__hm.view.lampCount === 1, null, { timeout: 3000 }).catch(() => {});
    check(await page.evaluate(() => window.__hm.view.lampCount) === 1, "a lamp switched off in HA stops glowing");
    await page.reload();
    await page.waitForSelector(".hm-view[data-renderer]");
    await page.waitForTimeout(300);
    check(await page.evaluate(() => window.__hm.view.mood) === "night", "the chosen mood is kept after a reload");
    await page.click(".hm-moodbar button[data-mood='auto']");
    check(await page.evaluate(() => localStorage.getItem("hm-mood")) === null || await page.evaluate(() => localStorage.getItem("hm-mood")) === "", "Auto clears the stored mood");
    const fu = await page.evaluate(() => window.__hm.view.furnitureCount);
    check(fu >= 15, `the ground floor is furnished (${fu} pieces)`);
    await page.click('[data-floor="at"]');
    await page.waitForTimeout(400);
    const low = await page.evaluate(() => [window.__hm.view.sloped("at"), window.__hm.view.sloped("uf")]);
    check(low[0] > 20 && low[1] === 0, `the attic's walls follow its sloped ceiling (${low.join(" / ")} corners lowered)`);
    check(errors.length === 0, `moods without errors ${errors.join(" | ")}`);
    await ctx.close();
  }
  // 15. storage layer (0.16.0): pins instead of devices, a pin's items, add/count/remove, list search, placing in the editor
  {
    const { page, ctx, errors } = await open();
    await page.click('.hm-layerseg button[data-v="storage"]');
    await page.waitForSelector(".m-device.hm-store");
    const pins = await page.$$eval(".hm-layer .m-device", (els) => els.filter((e) => !e.hidden && getComputedStyle(e).display !== "none").map((e) => e.classList.contains("hm-store")));
    check(pins.length === 2 && pins.every(Boolean), `storage layer: only the ground floor's storage pins (${pins.length})`);
    check(await page.$eval('.hm-store[data-pin="st-utility"]', (e) => e.textContent) === "4", "a pin shows how many things it holds");
    await page.click('.hm-store[data-pin="st-utility"]');
    await page.waitForSelector(".hm-storepop");
    const cats = await page.$$eval(".hm-storepop .hm-scattitle", (e) => e.map((x) => x.textContent));
    check(cats.join() === "Tools,Cables,Supplies", `items grouped by category in a fixed order (${cats.join()})`);
    await page.fill('.hm-storepop input[data-key="add-name"]', "Spirit level");
    await page.selectOption(".hm-storepop .hm-sadd select", "tools");
    await page.press('.hm-storepop input[data-key="add-name"]', "Enter");
    await page.waitForFunction(() => document.querySelector(".hm-storepop")?.textContent.includes("Spirit level"));
    check(await page.evaluate(() => document.activeElement?.dataset.key) === "add-name", "after adding, focus is back in the name field for the next item");
    check(await page.$eval('.hm-store[data-pin="st-utility"]', (e) => e.textContent) === "5", "the pin's count follows");
    const saved = await page.evaluate(async () => (await window.__hm.app.store.load()).house.storage.find((p) => p.id === "st-utility").items.length);
    check(saved === 5, `the new item is saved at once (${saved} items stored)`);
    await page.click('.hm-storepop .hm-sitem:has-text("Screw assortment") button[aria-label="More"]');
    await page.waitForFunction(() => document.querySelector('.hm-storepop .hm-sitem:nth-child(n)') && [...document.querySelectorAll(".hm-storepop .hm-sitem")].some((e) => e.textContent.includes("Screw") && e.querySelector(".hm-sqtyn").textContent === "4"));
    check(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")) === "More", "+ keeps the focus on the button");
    const del = '.hm-storepop .hm-sitem:has-text("Spirit level") button[aria-label^="Remove"]';
    await page.click(del);
    check(await page.$eval('.hm-storepop .hm-sitem:has-text("Spirit level") [data-armed]', () => true).catch(() => false), "remove asks once (armed)");
    await page.click('.hm-storepop .hm-sitem:has-text("Spirit level") [data-armed]');
    await page.waitForFunction(() => !document.querySelector(".hm-storepop").textContent.includes("Spirit level"));
    check(true, "a second tap removes the item");
    await shot(page, "desktop-storage-pin");
    await page.keyboard.press("Escape");
    // list: every pin, and a search over all items
    await page.click(".hm-listbtn");
    await page.waitForSelector(".hm-ssearch");
    check(await page.$$eval(".hm-lroom", (e) => e.length) === 5, "storage list: every pin of every floor");
    await page.fill(".hm-ssearch", "fairy");
    await page.waitForTimeout(100);
    const hits = await page.$$eval(".hm-shits .hm-lrow", (e) => e.map((x) => x.textContent));
    check(hits.length === 1 && hits[0].includes("Fairy lights (3)") && hits[0].includes("Christmas Boxes"), `search finds the item and where it is (${hits.join(" | ")})`);
    check(await page.evaluate(() => document.activeElement?.classList.contains("hm-ssearch")), "typing keeps the focus in the search field");
    await shot(page, "desktop-storage-list");
    await page.click(".hm-shits .hm-lrow");
    await page.waitForSelector(".hm-storepop");
    check((await page.textContent(".hm-storepop .hm-rname")) === "Christmas Boxes", "a hit opens its pin");
    await page.keyboard.press("Escape");
    await page.click(".hm-listbtn");
    await page.waitForSelector(".m-device.hm-store");
    // devices again
    await page.click('.hm-layerseg button[data-v="devices"]');
    await page.waitForTimeout(150);
    const dv = await page.$$eval(".hm-layer .m-device", (els) => els.filter((e) => !e.hidden).map((e) => e.classList.contains("hm-store")));
    check(dv.length > 5 && !dv.some(Boolean), "Devices shows the device buttons again, no storage pins");
    // editor: place a storage pin
    await page.click(".hm-editbtn");
    await page.waitForSelector(".hm-edsvg");
    await page.click('.hm-edtools button:has-text("Storage")');
    const box = await page.$eval(".hm-edsvg", (e) => { const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
    await page.mouse.click(box[0], box[1]);
    await page.waitForSelector(".hm-edside select");
    check(await page.evaluate(() => window.__hm.app.house.storage.length) === 6, "the editor places a new storage pin");
    await page.fill('.hm-edside input[type="text"]', "Test Cupboard");
    await page.press('.hm-edside input[type="text"]', "Tab");
    await page.click('.hm-edtools button:has-text("Save")');
    await page.waitForSelector('.hm-edtools button:has-text("Saved")');
    await page.click('.hm-edtools button:has-text("Done")');
    await page.click('.hm-layerseg button[data-v="storage"]');
    await page.waitForTimeout(200);
    check(await page.evaluate(() => [...document.querySelectorAll(".hm-store")].some((e) => e.getAttribute("aria-label").startsWith("Test Cupboard"))), "the new pin shows in the storage layer");
    check(errors.length === 0, `storage without errors ${errors.join(" | ")}`);
    await ctx.close();
  }
  {
    const { page, ctx, errors } = await open("&gl=0", { width: 390, height: 844 }, "dark");
    await page.click('.hm-layerseg button[data-v="storage"]');
    await page.waitForSelector(".m-device.hm-store");
    await page.click(".hm-store");
    await page.waitForSelector(".hm-sheet .hm-storepop");
    await shot(page, "phone-storage-sheet-dark");
    check(errors.length === 0, `phone storage sheet without errors ${errors.join(" | ")}`);
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}
console.log(failed ? `${failed} check(s) failed` : "all browser checks passed");
process.exit(failed ? 1 : 0);
