// Browser tests for Mace Meals against the mock store (?mock=1), with screenshots for
// desktop and phone, light and dark. No dependencies in the repo: uses the Playwright that
// is installed on the machine (global), and serves the repo files through request
// interception, so no web server is needed.
//
//   NODE_PATH=$(npm root -g) node tools/meals/tests/e2e.mjs [screenshot-dir]
//
// Not picked up by `node --test "tools/meals/tests/*.test.mjs"` (unit tests only).

import { createRequire } from "node:module";
import { readFile, mkdir } from "node:fs/promises";
import { extname, join, normalize, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const { chromium, devices } = createRequire(import.meta.url)("playwright");
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const OUT = process.argv[2] || join(process.env.TMPDIR || "/tmp", "meals-shots");
const BASE = "http://dash.test";
const APP = `${BASE}/tools/meals/index.html?mock=1`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };

const browser = await chromium.launch();
await mkdir(OUT, { recursive: true });
let failed = 0, passed = 0;

async function context({ phone = false, dark = false, lang = "en", reducedMotion } = {}) {
  const ctx = await browser.newContext({ ...(phone ? devices["iPhone 13"] : { viewport: { width: 1360, height: 900 } }), reducedMotion });
  await ctx.route(`${BASE}/**`, async (route) => {
    const p = normalize(decodeURIComponent(new URL(route.request().url()).pathname));
    try { await route.fulfill({ status: 200, body: await readFile(join(ROOT, p)), contentType: TYPES[extname(p)] || "application/octet-stream" }); }
    catch { await route.fulfill({ status: 404, body: "" }); }
  });
  await ctx.addInitScript(([d, l]) => { localStorage.setItem("theme-mode", d ? "dark" : "light"); localStorage.setItem("np-lang", l); }, [dark, lang]);
  return ctx;
}
async function open(ctx, hash = "", query = "") {
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") page.errors.push(m.text()); });
  await page.goto(`${APP}${query}${hash}`);
  await page.waitForFunction(() => window.mealsApp?.store.get().status !== "loading" || new URLSearchParams(location.search).get("state") === "loading");
  await page.waitForTimeout(250);
  return page;
}
async function test(name, fn, opts) {
  const ctx = await context(opts);
  try {
    const page = await fn(ctx);
    if (page?.errors?.length) throw new Error(`console errors: ${page.errors.join(" | ")}`);
    passed++; console.log(`ok   ${name}`);
  } catch (err) {
    failed++; console.log(`FAIL ${name}\n     ${err.message.split("\n")[0]}`);
  } finally { await ctx.close(); }
}
const text = (page, sel) => page.locator(sel).first().innerText();
const ingQty = (page, name) => page.locator(".ml-ingcard .m-ing li", { hasText: name }).first().locator(".m-qty").innerText();

// ── overview ──
await test("overview: 15 cards in category groups, group by cuisine", async (ctx) => {
  const page = await open(ctx);
  assert.equal(await page.locator(".ml-rcard").count(), 15);
  assert.match(await text(page, ".ml-subtitle"), /15 Recipes · 5 Favorites/);
  assert.match(await text(page, ".ml-group h2"), /^Breakfast\s*3 Recipes$/);
  await page.click(".ml-groupby button:has-text('Cuisine')");
  const heads = await page.locator(".ml-group h2").allInnerTexts();
  assert.ok(heads.some((h) => h.startsWith("Italian")), heads.join(","));
  assert.ok(await page.locator(".ml-tabs .m-tab").count() > 3);
  return page;
});

await test("search finds recipes by ingredient in any word form", async (ctx) => {
  const page = await open(ctx);
  await page.click(".ml-searchbtn");
  await page.fill(".ml-search-input", "zwiebeln");
  await page.waitForTimeout(150);
  const titles = await page.locator(".ml-rcard .m-card-title").allInnerTexts();
  assert.ok(titles.includes("Rindergulasch") && titles.includes("Schwäbischer Kartoffelsalat"), titles.join(","));
  assert.ok(!titles.includes("Tiramisu"));
  await page.fill(".ml-search-input", "kein-treffer-xyz");
  await page.waitForSelector("text=No Matching Recipes");
  return page;
});

await test("filters: with these ingredients (any, sorted), favorites, time", async (ctx) => {
  const page = await open(ctx);
  await page.click(".ml-filterbtn");
  await page.fill(".ml-havebox input", "Mehl, Eier");
  await page.click("text=Show Recipes");
  await page.waitForTimeout(150);
  assert.match(await text(page, ".ml-group h2"), /^Best Matches/);
  const first = await page.locator(".ml-rcard").first().innerText();
  assert.match(first, /Uses 2 of 2/);
  await page.click(".ml-activechips button:has-text('With:')");
  await page.click(".ml-toolbar button:has-text('Favorites')");
  assert.equal(await page.locator(".ml-rcard").count(), 5);
  return page;
});

await test("favorite toggle on a card updates the subtitle and can be undone", async (ctx) => {
  const page = await open(ctx);
  await page.locator(".ml-rcard", { hasText: "Hummus" }).locator(".m-fav").click();
  assert.match(await text(page, ".ml-subtitle"), /6 Favorites/);
  await page.click(".ml-undo");
  assert.match(await text(page, ".ml-subtitle"), /5 Favorites/);
  return page;
});

// ── recipe ──
await test("recipe: scaling, fixed amounts, original on tap, reset, aria-live", async (ctx) => {
  const page = await open(ctx, "#/r/r_pfannkuchen");
  assert.equal(await ingQty(page, "Mehl"), "250 g");
  await page.click(".ml-inghead .m-stepper button[aria-label='More']");
  await page.click(".ml-inghead .m-stepper button[aria-label='More']");
  await page.click(".ml-inghead .m-stepper button[aria-label='More']");
  await page.click(".ml-inghead .m-stepper button[aria-label='More']");
  assert.equal(await ingQty(page, "Mehl"), "500 g");
  assert.equal(await ingQty(page, "Milch"), "1 l");
  assert.equal(await ingQty(page, "Eier"), "6");
  assert.equal(await ingQty(page, "Salz"), "1 pinch", "a pinch stays");
  assert.match(await text(page, ".ml-timehint"), /Times stay as written/);
  await page.waitForTimeout(100);
  assert.match(await page.locator("#ml-live").innerText(), /Amounts for 8 Servings/);
  await page.locator(".ml-ingcard .m-ing li", { hasText: "Mehl" }).locator(".m-qty").click();
  assert.equal(await ingQty(page, "Mehl"), "250 g", "tap shows the original");
  await page.fill(".ml-inghead .m-stepper input", "3");
  await page.press(".ml-inghead .m-stepper input", "Enter");
  assert.equal(await ingQty(page, "Eier"), "2", "whole items round");
  await page.click(".ml-reset");
  assert.equal(await ingQty(page, "Mehl"), "250 g");
  return page;
});

await test("recipe: highlighted ingredients, popover with scaled amount, ambiguous word plain", async (ctx) => {
  let page = await open(ctx, "#/r/r_kartoffelsalat");
  const refs = await page.locator(".m-ing-ref").allInnerTexts();
  assert.ok(refs.includes("Zwiebel") && refs.includes("Gurken") && refs.includes("Öl"), refs.join(","));
  assert.ok(!refs.includes("Salz"), "Salz is ambiguous and stays plain");
  await page.click(".ml-inghead .m-stepper button[aria-label='More']");
  await page.locator(".m-ing-ref", { hasText: "Brühe" }).click();
  assert.match(await text(page, ".m-ing-pop"), /290 ml/);
  assert.ok(await page.locator(".m-ing li[data-hl]").count() === 1);
  await page.keyboard.press("Escape");
  assert.equal(await page.locator(".m-ing-pop").count(), 0);
  await page.close();
  page = await open(ctx, "#/r/r_pancakes");
  const refs2 = await page.locator(".m-ing-ref").allInnerTexts();
  assert.ok(refs2.includes("flour") && refs2.includes("buttermilk"), refs2.join(","));
  return page;
});

await test("units option: US amounts and °F; cups are never converted", async (ctx) => {
  const page = await open(ctx, "#/r/r_bananenbrot");
  assert.match(await text(page, ".m-steps"), /180 °C/);
  await page.click(".m-avatar");
  await page.click(".m-popover .m-seg button:has-text('US')");
  await page.keyboard.press("Escape");
  assert.match(await text(page, ".m-steps"), /350 °F/);
  assert.equal(await ingQty(page, "Mehl"), "9 oz", "grams become ounces");
  await page.click(".m-avatar");
  await page.click(".m-popover .m-seg button:has-text('Metric')");
  await page.keyboard.press("Escape");
  await page.goto(`${APP}#/r/r_pancakes`);
  await page.waitForTimeout(400);
  assert.equal(await ingQty(page, "all-purpose flour"), "1½ cups", "cups stay cups in metric");
  assert.match(await text(page, ".m-steps"), /190 °C/);
  return page;
});

await test("rating and favorite on the recipe page", async (ctx) => {
  const page = await open(ctx, "#/r/r_hummus");
  await page.click(".ml-star >> nth=4");
  assert.equal(await page.locator(".ml-star[aria-pressed='true']").count(), 5);
  await page.click(".ml-rhead .m-fav");
  assert.equal(await page.locator(".ml-rhead .m-fav").getAttribute("aria-pressed"), "true");
  return page;
});

// ── editor ──
await test("editor: autosave, one undo step per field, redo", async (ctx) => {
  const page = await open(ctx, "#/r/r_hummus/edit");
  await page.fill("[data-k=title]", "Hummus Deluxe");
  await page.waitForFunction(() => window.mealsApp.store.get().save === "saved" && window.mealsApp.ctl.recipe("r_hummus").title === "Hummus Deluxe", null, { timeout: 4000 });
  await page.click(".ml-undo");
  assert.equal(await page.inputValue("[data-k=title]"), "Hummus");
  await page.click(".ml-redo");
  assert.equal(await page.inputValue("[data-k=title]"), "Hummus Deluxe");
  return page;
});

await test("editor: @ picker stores a link; ambiguous word can be linked", async (ctx) => {
  const page = await open(ctx, "#/r/r_kartoffelsalat/edit");
  const ed = page.locator("[data-k='step-s_kar_4-text']");
  await ed.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Dazu @Sen");
  await page.waitForSelector(".ml-mentionlist li");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(100);
  const markup = await page.evaluate(() => window.mealsApp.ctl.recipe("r_kartoffelsalat").steps[3].text);
  assert.match(markup, /\[Senf\]\(ing:i_kar_senf\)/);
  await page.locator(".ml-suggestions[data-step='s_kar_4'] button", { hasText: "Salz · Dressing" }).click();
  const markup2 = await page.evaluate(() => window.mealsApp.ctl.recipe("r_kartoffelsalat").steps[3].text);
  assert.match(markup2, /\[Salz\]\(ing:i_kar_salz2\)/);
  await page.click(".ml-donebtn");
  await page.waitForTimeout(300);
  const refs = await page.locator(".m-step >> nth=3").locator(".m-ing-ref").allInnerTexts();
  assert.ok(refs.includes("Salz") && refs.includes("Senf"), refs.join(","));
  return page;
});

await test("editor: add, paste and remove ingredients; add step; not an ingredient", async (ctx) => {
  const page = await open(ctx, "#/r/r_hummus/edit");
  const n0 = await page.locator(".ml-ingrow").count();
  await page.click("text=Paste Several");
  await page.fill(".ml-paste", "Topping:\n1 TL Paprikapulver\n2 EL Pinienkerne, geröstet");
  await page.click("text=Add Ingredients");
  assert.equal(await page.locator(".ml-ingrow").count(), n0 + 2);
  const last = await page.evaluate(() => window.mealsApp.ctl.recipe("r_hummus").ingredients.at(-1));
  assert.deepEqual([last.amount, last.unit, last.name, last.note, last.group], [{ min: 2 }, "tbsp", "Pinienkerne", "geröstet", "Topping"]);
  await page.locator(".ml-ingrow").last().locator(".ml-del").click();
  assert.equal(await page.locator(".ml-ingrow").count(), n0 + 1);
  await page.click("[data-k=step-add]");
  await page.keyboard.type("Drizzle with olive oil.");
  await page.waitForTimeout(100);
  const box = page.locator(".ml-steprow").last().locator(".ml-suggestions");
  await box.locator(".ml-chipx").first().click();
  const st = await page.evaluate(() => window.mealsApp.ctl.recipe("r_hummus").steps.at(-1));
  assert.deepEqual(st.noLink, ["olive oil"]);
  return page;
});

await test("new recipe, duplicate, delete with inline confirmation and undo", async (ctx) => {
  const page = await open(ctx);
  await page.click(".ml-addbtn");
  await page.waitForSelector("[data-k=title]");
  await page.keyboard.type("Testsuppe");
  await page.click(".ml-donebtn");
  await page.waitForSelector(".ml-rtitle:has-text('Testsuppe')");
  await page.click(".ml-rtop .m-circle[aria-haspopup=menu]");
  await page.click("text=Duplicate");
  await page.waitForSelector("[data-k=title]");
  assert.equal(await page.inputValue("[data-k=title]"), "Testsuppe (Copy)");
  await page.click(".ml-deletebtn");
  await page.click(".ml-confirm button:has-text('Delete')");
  await page.waitForSelector(".ml-overview");
  assert.equal(await page.locator(".ml-rcard").count(), 16);
  await page.click(".ml-undo");
  assert.equal(await page.locator(".ml-rcard").count(), 17);
  // an empty new recipe is not kept
  await page.click(".ml-addbtn");
  await page.waitForSelector("[data-k=title]");
  await page.click(".ml-back");
  await page.waitForSelector(".ml-overview");
  assert.equal(await page.locator(".ml-rcard").count(), 17, "empty new recipe discarded, back on the overview");
  return page;
});

// ── states ──
await test("states: empty, offline, loading, save error, conflict", async (ctx) => {
  let page = await open(ctx, "", "&state=empty");
  await page.waitForSelector("text=No Recipes Yet");
  await page.close();
  page = await open(ctx, "", "&state=offline");
  await page.waitForSelector("text=Meals Server Unreachable");
  await page.close();
  page = await open(ctx, "", "&state=loading");
  await page.waitForSelector(".ml-loading");
  await page.close();
  page = await open(ctx, "#/r/r_hummus", "&state=saveerror");
  await page.click(".ml-star >> nth=2");
  await page.waitForSelector(".ml-banner[data-level=error]", { timeout: 4000 });
  await page.close();
  page = await open(ctx, "#/r/r_gulasch", "&state=conflict");
  await page.click(".ml-star >> nth=2");
  await page.waitForSelector(".ml-conflicts", { timeout: 4000 });
  await page.click(".ml-conflicts button:has-text('Use Mine')");
  await page.waitForFunction(() => window.mealsApp.store.get().save === "saved", null, { timeout: 4000 });
  return page;
});

await test("German interface with German number format", async (ctx) => {
  const page = await open(ctx, "#/r/r_carbonara");
  assert.match(await text(page, ".ml-addbtn"), /Rezept hinzufügen/);
  assert.match(await text(page, ".ml-ingcard"), /Zutaten/i);
  await page.fill(".ml-inghead .m-stepper input", "3");
  await page.press(".ml-inghead .m-stepper input", "Enter");
  assert.equal(await ingQty(page, "spaghetti"), "300 g");
  assert.equal(await ingQty(page, "egg yolks"), "3");
  assert.match(await text(page, ".ml-taglist"), /Hauptgerichte/);
  return page;
}, { lang: "de" });

await test("phone: single column, sticky servings strip, sheet popovers", async (ctx) => {
  const page = await open(ctx, "#/r/r_gulasch");
  assert.ok(await page.locator(".ml-strip").isVisible());
  await page.click(".ml-strip button[aria-label='More']");
  assert.equal(await ingQty(page, "Rindfleisch"), "1.75 kg");
  await page.click(".m-avatar");
  assert.ok(await page.locator(".ml-sheet").isVisible());
  return page;
}, { phone: true });

// ── phase 2: shopping list, week plan, cooking mode, import ──
await test("shopping list: add a line, check off, merge a recipe, remove checked, undo", async (ctx) => {
  const page = await open(ctx, "#/shopping");
  assert.equal(await page.locator(".ml-shopbtn .m-badge").innerText(), "5");
  await page.fill(".ml-shopadd input", "200 g Ingwer");
  await page.press(".ml-shopadd input", "Enter");
  // 30 g + 200 g ginger = one item
  const ginger = page.locator(".m-checklist li").filter({ has: page.locator(".m-checkrow-name", { hasText: /^Ingwer/ }) });
  assert.equal(await ginger.count(), 1);
  assert.equal(await ginger.locator(".m-checkrow-qty").innerText(), "230 g");
  await page.locator(".m-checkrow", { hasText: "Kaffee" }).click();
  assert.equal(await page.locator(".m-checkrow", { hasText: "Kaffee" }).getAttribute("aria-checked"), "true");
  assert.equal(await page.locator(".ml-shopbtn .m-badge").innerText(), "4");
  await page.click("button:has-text('Remove Checked')");
  assert.equal(await page.locator(".m-checkrow", { hasText: "Kaffee" }).count(), 0);
  await page.evaluate(() => window.mealsApp.undo());
  assert.equal(await page.locator(".m-checkrow", { hasText: "Kaffee" }).count(), 1);
  // sections: milk → dairy, bread → bakery
  assert.match(await page.locator(".ml-shopsec", { hasText: "Milk" }).locator("h2").innerText(), /Dairy and Eggs/i);
  return page;
});

await test("recipe → shopping list at the chosen servings; cups stay cups", async (ctx) => {
  const page = await open(ctx, "#/r/r_pancakes");
  await page.click(".ml-inghead .m-stepper button[aria-label='More']"); // 4 → 5
  await page.click(".ml-ingfoot .m-pill");
  await page.goto(`${APP}#/shopping`); await page.waitForTimeout(300);
  const flour = await page.locator(".m-checklist li", { hasText: "flour" }).first().locator(".m-checkrow-qty").innerText();
  assert.match(flour, /cups?$/, flour);
  return page;
});

await test("week plan: this week, add from the picker, add week to the shopping list", async (ctx) => {
  const page = await open(ctx, "#/plan");
  assert.equal(await page.locator(".m-day").count(), 7);
  assert.equal(await page.locator(".m-day[data-today]").count(), 1);
  const sunday = page.locator(".m-day").nth(6);
  await sunday.locator(".ml-dayadd").click();
  await page.keyboard.type("hummus");
  await page.keyboard.press("Enter");
  assert.equal(await sunday.locator(".m-plan-item", { hasText: "Hummus" }).count(), 1);
  await sunday.locator(".ml-dayadd").click();
  await page.keyboard.type("Eating Out");
  await page.locator(".ml-picktext").click();
  assert.equal(await sunday.locator(".m-plan-item[data-text]", { hasText: "Eating Out" }).count(), 1);
  const btn = page.locator(".ml-pageactions .m-btn");
  assert.match(await btn.innerText(), /\(6\)/);
  await btn.click();
  assert.match(await btn.innerText(), /Week Is on the List/);
  assert.ok(Number(await page.locator(".ml-shopbtn .m-badge").innerText()) > 20);
  await page.click(".ml-weeknav button[aria-label='Next Week']");
  assert.equal(await page.locator(".m-plan-item").count(), 0);
  return page;
});

await test("recipe page: add to week plan dialog", async (ctx) => {
  const page = await open(ctx, "#/r/r_hummus");
  await page.click(".ml-planit");
  await page.click(".ml-dialogbar .m-btn:not([data-variant])");
  await page.goto(`${APP}#/plan`); await page.waitForTimeout(300);
  assert.equal(await page.locator(".m-day[data-today] .m-plan-item", { hasText: "Hummus" }).count(), 1);
  return page;
});

await test("cooking mode: steps by keys, amounts in the text, timer, checklist", async (ctx) => {
  const page = await open(ctx, "#/r/r_gulasch/cook");
  assert.ok(await page.locator(".ml-header").isHidden());
  assert.match(await text(page, ".m-cook-no"), /Step 1 of 4/i);
  await page.keyboard.press("ArrowRight");
  assert.match(await text(page, ".m-cook-no"), /Step 2 of 4/i);
  assert.match(await text(page, ".m-cook-text"), /Fleisch\s*1\.5 kg/);
  await page.click(".ml-cooktimers .m-pill");
  assert.match(await text(page, ".m-timer"), /Step 2/);
  await page.locator(".ml-cookings .m-checkrow").first().click();
  assert.equal(await page.locator(".ml-cookings .m-checkrow").first().getAttribute("aria-checked"), "true");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
  assert.match(page.url(), /#\/r\/r_gulasch$/);
  assert.equal(await page.locator(".m-timer").count(), 1, "timer keeps running");
  return page;
});

await test("import: web page with recipe data, preview, create, editor opens", async (ctx) => {
  const page = await open(ctx);
  await page.evaluate(() => window.mealsApp.openImport());
  await page.fill(".ml-importpane input", "https://example.com/roast-chicken");
  await page.keyboard.press("Enter");
  await page.waitForSelector(".ml-preview");
  assert.match(await text(page, ".ml-preview"), /Lemon Garlic Roast Chicken/);
  assert.match(await text(page, ".ml-preview"), /7 Ingredients · 4 Steps/);
  await page.click(".ml-dialogbar .m-btn:not([data-variant])");
  await page.waitForURL(/\/edit$/);
  assert.equal(await page.locator(".ml-ingrow").count(), 7);
  return page;
});

await test("import: local addresses refused, pasted text read", async (ctx) => {
  const page = await open(ctx);
  await page.evaluate(() => window.mealsApp.openImport());
  await page.fill(".ml-importpane input", "http://192.168.1.10/recipe");
  await page.keyboard.press("Enter");
  await page.waitForSelector(".ml-importstatus [data-level='error']");
  assert.match(await text(page, ".ml-importstatus"), /local network/);
  await page.click(".ml-dialogtabs button:has-text('Paste')");
  await page.fill(".ml-paste", "Apfelmus\n\nZutaten\n1 kg Äpfel\n50 g Zucker\n\nZubereitung\nÄpfel schälen und kochen.\n\nPürieren.");
  await page.click(".ml-importpane button[type=submit]");
  assert.match(await text(page, ".ml-preview"), /2 Ingredients · 2 Steps/);
  return page;
});

await test("phone: bottom tab bar with shopping count, hidden in cooking mode", async (ctx) => {
  const page = await open(ctx);
  assert.ok(await page.locator(".m-tabbar").isVisible());
  assert.equal(await page.locator(".m-tabbar .m-badge").innerText(), "5");
  await page.click(".m-tabbar-item:has-text('Week Plan')");
  await page.waitForSelector(".m-day");
  assert.equal(await page.locator(".m-day").count(), 7);
  await page.goto(`${APP}#/r/r_gulasch/cook`); await page.waitForTimeout(300);
  assert.ok(await page.locator(".m-tabbar").isHidden());
  return page;
}, { phone: true });

// ── screenshots ──
for (const phone of [false, true]) for (const dark of [false, true]) {
  const tag = `${phone ? "phone" : "desktop"}-${dark ? "dark" : "light"}`;
  await test(`screenshots ${tag}`, async (ctx) => {
    const page = await open(ctx);
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/${tag}-overview.png` });
    await page.goto(`${APP}#/r/r_gulasch`); await page.waitForTimeout(600);
    await page.click(phone ? ".ml-strip button[aria-label='More']" : ".ml-inghead .m-stepper button[aria-label='More']");
    await page.screenshot({ path: `${OUT}/${tag}-recipe.png`, fullPage: !phone });
    await page.goto(`${APP}#/r/r_kartoffelsalat/edit`); await page.waitForTimeout(600);
    await page.screenshot({ path: `${OUT}/${tag}-edit.png`, fullPage: !phone });
    for (const view of ["plan", "shopping"]) { await page.goto(`${APP}#/${view}`); await page.waitForTimeout(500); await page.screenshot({ path: `${OUT}/${tag}-${view}.png`, fullPage: !phone }); }
    await page.goto(`${APP}#/r/r_gulasch/cook`); await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/${tag}-cook.png` });
    return page;
  }, { phone, dark });
}

await browser.close();
console.log(`\n${passed} passed, ${failed} failed. Screenshots: ${OUT}`);
process.exit(failed ? 1 : 0);
