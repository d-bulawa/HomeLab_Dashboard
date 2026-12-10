// Browser walk-through with ?mock=1 (Playwright, Chromium): opens a gun, reveals the serial number, adds a
// gun through the sheet (storage-word guard), books ammunition, deletes and undoes, and checks the read-only
// view. Writes screenshots to the folder given as the first argument (default /tmp/guns-shots).
// Run: node tools/guns/tests/e2e.mjs [dir]   (Playwright from the global npm folder)
import { createRequire } from "node:module";
import { execSync } from "node:child_process";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const { chromium } = createRequire(import.meta.url)(path.join(execSync("npm root -g", { encoding: "utf8" }).trim(), "playwright"));
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const OUT = process.argv[2] || "/tmp/guns-shots";
fs.mkdirSync(OUT, { recursive: true });
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp" };
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "Content-Type": TYPES[path.extname(p)] || "application/octet-stream" });
  fs.createReadStream(p).pipe(res);
});
await new Promise((r) => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}/tools/guns/index.html`;
const browser = await chromium.launch();
const errors = [];
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: false });

async function run(viewport, tag, extra = "") {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: viewport.width < 700 });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`${tag}: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/fonts\.g|net::ERR_FAILED/.test(m.text())) errors.push(`${tag}: ${m.text()}`); });
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await page.goto(`${base}?mock=1${extra}`);
  return { ctx, page };
}

try {
  // ── phone, writer ──
  let { ctx, page } = await run({ width: 390, height: 844 }, "phone");
  // sessions (start tab): add one at the range, ammunition goes down, the gun's rounds go up
  await page.getByRole("heading", { name: /Sessions/ }).waitFor();
  await shot(page, "phone-sessions");
  await page.locator(".gn-tabbar").getByRole("button", { name: "Ammo" }).click();
  const stockOf = async (name) => Number((await page.getByRole("button", { name }).locator(".gn-stock b").textContent()).replace(/\D/g, ""));
  const stock0 = await stockOf(/Kestrel/);
  await page.locator(".gn-tabbar").getByRole("button", { name: "Guns" }).click();
  const rounds0 = Number((await page.getByRole("button", { name: /Nordwerk/ }).locator(".gn-rounds").textContent()).replace(/\D/g, ""));
  await page.locator(".gn-tabbar").getByRole("button", { name: "Sessions" }).click();
  await page.locator(".gn-fab").click();
  const ss = page.getByRole("dialog", { name: "Add Session" });
  await ss.getByLabel("Gun").selectOption({ label: "Nordwerk NP 9 Sport · 9 mm Luger" });
  await ss.getByRole("button", { name: "30", exact: true }).click();
  await ss.getByLabel("Series 1").fill("91");
  await ss.getByRole("button", { name: "Add Series" }).click();
  await ss.getByLabel("Series 2").fill("93,5");
  await ss.getByText("Total 184.5 · 2 series").waitFor();
  await shot(page, "phone-add-session");
  await ss.getByRole("button", { name: "Save Session" }).click();
  await page.getByText("Session saved").waitFor();
  await shot(page, "phone-session-detail");
  await page.locator(".gn-tabbar").getByRole("button", { name: "Ammo" }).click();
  assert.equal(await stockOf(/Kestrel/), stock0 - 30, "session books the ammunition out");
  await page.locator(".gn-tabbar").getByRole("button", { name: "Guns" }).click();
  assert.equal(Number((await page.getByRole("button", { name: /Nordwerk/ }).locator(".gn-rounds").textContent()).replace(/\D/g, "")), rounds0 + 30, "rounds counted");
  await page.getByRole("button", { name: /Nordwerk NP 9 Sport/ }).click();
  await page.getByText("••••••••").waitFor();
  assert.equal(await page.getByText("NW-000000-X").count(), 0, "serial hidden by default");
  await page.getByRole("button", { name: "Show Serial Number" }).click();
  await page.getByText("NW-000000-X").waitFor();
  await shot(page, "phone-gun-detail");
  await page.getByRole("button", { name: "All Guns" }).click();
  await page.getByRole("button", { name: "Add Gun" }).last().click();
  const sheet = page.getByRole("dialog", { name: "Add Gun" });
  await sheet.getByLabel("Maker").fill("Testwerk");
  await sheet.getByLabel("Model").fill("T1");
  await sheet.getByLabel("Caliber").fill("9 mm Luger");
  await sheet.getByLabel("Notes").fill("Liegt im Tresor im Keller");
  await shot(page, "phone-add-gun");
  await sheet.getByRole("button", { name: "Add Gun" }).click();
  await sheet.getByText(/looks like it names a storage place/).waitFor();
  await sheet.getByLabel("Notes").fill("Trigger 1000 g");
  await sheet.getByRole("button", { name: "Add Gun" }).click();
  await page.getByRole("heading", { name: "Testwerk T1" }).waitFor();
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByText("Gun deleted").waitFor();
  await page.locator(".m-snack-btn").click();
  await page.getByRole("heading", { name: "Testwerk T1" }).waitFor({ state: "detached" }).catch(() => {});
  await page.getByRole("button", { name: /Testwerk T1/ }).waitFor();          // back in the list after Undo
  // ammunition: purchase 500 for 165,00 → stock rises, price per shot shown
  await page.locator(".gn-tabbar").getByRole("button", { name: "Ammo" }).click();
  await page.getByRole("button", { name: /Kestrel/ }).click();
  const before = Number((await page.locator(".m-kpi b").first().textContent()).replace(/\D/g, ""));
  await page.getByRole("button", { name: "Purchase" }).click();
  const bs = page.getByRole("dialog", { name: "Book Purchase" });
  await bs.getByRole("button", { name: "500" }).click();
  await bs.getByLabel("Total Price (€)").fill("165,00");
  await bs.getByText(/per shot/).waitFor();
  await shot(page, "phone-book-purchase");
  await bs.getByRole("button", { name: "Book" }).click();
  await page.getByText("Booked", { exact: true }).waitFor();
  const after = Number((await page.locator(".m-kpi b").first().textContent()).replace(/\D/g, ""));
  assert.equal(after, before + 500);
  await page.getByRole("button", { name: "Count" }).click();
  const cs = page.getByRole("dialog", { name: "Count Stock" });
  await cs.getByLabel("Counted Rounds").fill(String(after - 3));
  await cs.getByText(/correction −3/).waitFor();
  await cs.getByRole("button", { name: "Book" }).click();
  await page.waitForFunction((n) => document.querySelector(".m-kpi b")?.textContent.replace(/\D/g, "") === String(n), after - 3);
  await shot(page, "phone-ammo-detail");
  // statistics: charts with table twins, maintenance
  await page.locator(".gn-tabbar").getByRole("button", { name: "Statistics" }).click();
  await page.locator("svg.m-chart").first().waitFor();
  assert.ok(await page.locator("svg.m-chart[role=img][aria-label]").count() >= 3, "charts with description");
  await shot(page, "phone-stats");
  await page.getByText("Show as Table").first().click();
  await page.locator(".gn-twin[open] table").waitFor();
  // log a service on the rifle (interval 1000): meter text changes
  await page.locator(".gn-tabbar").getByRole("button", { name: "Guns" }).click();
  await page.getByRole("button", { name: /Falkner/ }).click();
  await page.getByRole("button", { name: "Log Service" }).click();
  await page.getByRole("dialog", { name: "Log Service" }).getByRole("button", { name: "Log Service" }).click();
  await page.getByText(/^0 of 1,000 rounds/).waitFor();
  await ctx.close();

  // ── phone, writer: targets (sample overlay, detail, evaluate a generated photo) ──
  ({ ctx, page } = await run({ width: 390, height: 844 }, "phone-targets", "&tab=targets"));
  await page.getByRole("heading", { name: /Targets/ }).waitFor();
  await page.locator(".gn-overlay svg.m-target").waitFor();
  await shot(page, "phone-targets");
  const targets0 = await page.locator(".gn-targetcard").count();
  await page.locator(".gn-targetcard").first().click();
  await page.getByText("Group Centre").first().waitFor();
  await shot(page, "phone-target-detail");
  await page.getByRole("button", { name: "All Targets" }).click();
  // a photo of a 25 m precision target, rotated and sheared (affine), with 6 holes (mm, y up)
  const HOLES = [[4, -6], [-35, 20], [60, -15], [-90, -70], [130, 40], [10, 160]];
  const A = { a: 1.55, b: 0.22, c: 0.12, d: 1.45, e: 640, f: 470 };     // canvas = A · (x, −y) + (e, f)
  const P = (x, y) => ({ x: A.a * x + A.c * -y + A.e, y: A.b * x + A.d * -y + A.f });
  const png = await page.evaluate(({ A, HOLES }) => {
    const c = document.createElement("canvas"); c.width = 1300; c.height = 960;
    const g = c.getContext("2d");
    g.fillStyle = "#6e6e6e"; g.fillRect(0, 0, c.width, c.height);
    g.setTransform(A.a, A.b, A.c, A.d, A.e, A.f);
    g.fillStyle = "#f3f1ea"; g.fillRect(-260, -260, 520, 520);
    g.fillStyle = "#151515"; g.beginPath(); g.arc(0, 0, 100, 0, 7); g.fill();
    for (let r = 25; r <= 250; r += 25) { g.beginPath(); g.arc(0, 0, r, 0, 7); g.lineWidth = 0.5; g.strokeStyle = r <= 100 ? "#d8d8d8" : "#222"; g.stroke(); }
    for (const [x, y] of HOLES) { g.beginPath(); g.arc(x, -y, 4.6, 0, 7); g.fillStyle = Math.hypot(x, y) < 100 ? "#8c8c8c" : "#4a4a4a"; g.fill(); }
    return c.toDataURL("image/png").split(",")[1];
  }, { A, HOLES });
  await page.getByRole("button", { name: "Evaluate Target" }).first().click();
  await page.getByText("Step 1 of 3").waitFor();
  await shot(page, "phone-target-setup");
  await page.locator(".gn-editsetup input[type=file]").nth(1).setInputFiles({ name: "target.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
  await page.getByText("Step 2 of 3").waitFor();
  const cv = page.locator("canvas.gn-markcanvas");
  const box = await cv.boundingBox();
  for (const [x, y] of [[0, 100], [100, 0], [0, -100], [-100, 0]]) {       // edge of the black: top, right, bottom, left
    const q = P(x, y);
    await page.mouse.click(box.x + q.x * box.width / 1300, box.y + q.y * box.height / 960);
  }
  await page.getByText("Check that the drawn rings sit").waitFor();
  await shot(page, "phone-target-mark");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByText("Step 3 of 3").waitFor();
  await page.getByRole("button", { name: "Suggest Hits" }).click();
  await page.getByRole("button", { name: "Accept All" }).waitFor();
  await shot(page, "phone-target-suggest");
  await page.getByRole("button", { name: "Accept All" }).click();
  const hits = Number(await page.locator(".gn-editkpis .m-kpi").nth(2).locator("b").textContent());
  assert.equal(hits, HOLES.length, "every hole suggested and accepted");
  // add one by tapping on the vector target, then delete it again
  const sv = await page.locator("svg.gn-editsvg").boundingBox();
  await page.locator("svg.gn-editsvg").click({ position: { x: sv.width * 0.8, y: sv.height * 0.2 } });
  assert.equal(Number(await page.locator(".gn-editkpis .m-kpi").nth(2).locator("b").textContent()), HOLES.length + 1);
  await page.getByRole("button", { name: "Delete Hit" }).click();
  await page.getByRole("button", { name: "Save Target" }).click();
  await page.getByRole("button", { name: "Edit Hits" }).waitFor();
  await shot(page, "phone-target-saved");
  await page.getByRole("button", { name: "All Targets" }).click();
  assert.equal(await page.locator(".gn-targetcard").count(), targets0 + 1);
  assert.equal(await page.evaluate(() => [...document.querySelectorAll("canvas")].filter((c) => c.width > 1).length), 0, "no photo canvas left");
  await ctx.close();

  // ── desktop, German, read-only ──
  ({ ctx, page } = await run({ width: 1280, height: 860 }, "desktop", "&role=read"));
  await page.evaluate(() => { localStorage.setItem("np-lang", "de"); });
  await page.reload();
  await page.getByText("Nur Lesen").first().waitFor();
  assert.equal(await page.getByRole("button", { name: "Waffe hinzufügen" }).count(), 0, "no add button for readers");
  await shot(page, "desktop-de-sessions");
  await page.locator(".gn-tabs").getByRole("button", { name: "Waffen" }).click();
  await page.getByRole("button", { name: /Falkner/ }).click();
  assert.equal(await page.getByRole("button", { name: "Bearbeiten", exact: true }).count(), 0, "no edit for readers");
  await shot(page, "desktop-de-readonly");
  await ctx.close();

  // ── desktop dark, writer: edit sheet ──
  ({ ctx, page } = await run({ width: 1280, height: 860 }, "desktop-dark"));
  await page.evaluate(() => { localStorage.setItem("theme-mode", "dark"); localStorage.setItem("np-lang", "en"); });
  await page.reload();
  await page.locator(".gn-tabs").getByRole("button", { name: "Guns" }).click();
  await page.getByRole("button", { name: /Nordwerk/ }).click();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await shot(page, "desktop-dark-edit");
  await page.keyboard.press("Escape");
  await page.locator(".gn-tabs").getByRole("button", { name: "Statistics" }).click();
  await page.locator("svg.m-chart").first().waitFor();
  await shot(page, "desktop-dark-stats");
  await page.locator(".gn-tabs").getByRole("button", { name: "Targets" }).click();
  await page.locator(".gn-targetcard").first().click();
  await page.getByText("Group Centre").first().waitFor();
  await shot(page, "desktop-dark-target");
  await ctx.close();
  assert.deepEqual(errors, []);
  console.log(`ok: e2e (${OUT})`);
} finally {
  await browser.close();
  server.close();
}
