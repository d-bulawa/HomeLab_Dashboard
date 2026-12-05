// Shopping list, week plan and recipe import (node --test, no dependencies).
import { test } from "node:test";
import assert from "node:assert/strict";
import { itemsFromRecipe, addItems, groupItems, sectionOf, unitFactor, itemKey, openCount, listText, normalizeItem } from "../js/model/shopping.js";
import { isoDay, parseDay, addDays, weekStart, weekDays, weekNumber, entriesByDay, toShop, normalizeEntry } from "../js/model/plan.js";
import { fromHtml, fromText, fromSchema, isoMinutes, parseYield, jsonLdNodes, recipeNode, cleanText, detectLang, looksLikeHtml } from "../js/model/importer.js";
import { validateBook, newRecipe, emptyBook } from "../js/model/recipe.js";
import { diff, rebase } from "../js/model/history.js";

let n = 0;
const newId = (p) => `${p}_${++n}`;

const soup = newRecipe({
  id: "r_soup", lang: "de", title: "Suppe", yield: { amount: 4, unit: "servings" },
  ingredients: [
    { id: "a", amount: { min: 200 }, unit: "g", name: "Mehl" },
    { id: "b", amount: { min: 2 }, unit: "tbsp", name: "Olivenöl" },
    { id: "c", amount: { min: 3 }, unit: "", name: "Eier", whole: true },
    { id: "d", amount: { text: "nach Geschmack" }, unit: "", name: "Salz" },
    { id: "e", amount: { min: 1 }, unit: "l", name: "Wasser" },
    { id: "f", amount: { min: 1 }, unit: "bunch", name: "Petersilie", optional: true },
    { id: "g", amount: { min: 1 }, unit: "pinch", name: "Muskat" },
    { id: "h", amount: { min: 1 }, unit: "cup", name: "Milch" },
  ],
});

test("items from a recipe: scaled, optional and water left out, whole items round up, fixed units stay", () => {
  const items = itemsFromRecipe(soup, 6);
  assert.deepEqual(items.map((i) => i.name), ["Mehl", "Olivenöl", "Eier", "Salz", "Muskat", "Milch"]);
  assert.deepEqual(items[0].amount, { min: 300 });
  assert.deepEqual(items[2].amount, { min: 5 }, "4.5 eggs → 5");
  assert.deepEqual(items[3].amount, { text: "nach Geschmack" });
  assert.deepEqual(items[4].amount, { min: 1 }, "a pinch does not scale");
  assert.equal(items[0].recipeId, "r_soup");
});

test("adding merges the same ingredient in a compatible unit", () => {
  const list = {};
  addItems(list, itemsFromRecipe(soup, 4), { newId, by: "Jonas" });
  const r = addItems(list, [
    { name: "Mehl", amount: { min: 0.15 }, unit: "kg", recipeId: "r_cake" },
    { name: "Olivenöl", amount: { min: 100 }, unit: "ml" },
    { name: "Milch", amount: { min: 200 }, unit: "ml" },
    { name: "Ei", amount: { min: 2 }, unit: "" },
    { name: "Salz", amount: { min: 1 }, unit: "tsp" },
  ], { newId });
  assert.deepEqual(r, { added: 1, merged: 4 });
  const by = (name) => Object.values(list).filter((x) => x.name === name);
  assert.deepEqual(by("Mehl")[0].amount, { min: 350 });
  assert.deepEqual(by("Mehl")[0].recipes, ["r_soup", "r_cake"]);
  assert.equal(Math.round(by("Olivenöl")[0].amount.min), 9, "2 Tbsp + 100 ml in Tbsp");
  assert.equal(by("Milch").length, 2, "cups never merge with millilitres");
  assert.deepEqual(by("Eier")[0].amount, { min: 5 }, "Ei and Eier are the same item");
  assert.deepEqual(by("Salz")[0].amount, { min: 1 }, "a number replaces 'to taste'");
  assert.equal(by("Mehl")[0].by, "Jonas");
});

test("done items are not merged into; groups by section, open first", () => {
  const list = {};
  addItems(list, [{ name: "Zwiebeln", amount: { min: 2 }, unit: "" }], { newId });
  Object.values(list)[0].done = true;
  addItems(list, [{ name: "Zwiebel", amount: { min: 1 }, unit: "" }, { name: "Butter", amount: { min: 250 }, unit: "g" }, { name: "Spülmittel", amount: null, unit: "" }], { newId });
  assert.equal(openCount(list), 3);
  const groups = groupItems(list);
  assert.deepEqual(groups.map((g) => g.key), ["produce", "dairy", "other"]);
  assert.deepEqual(groups[0].items.map((x) => x.done), [false, true]);
  const text = listText(groups, { label: (k) => k, amountText: (it) => (it.amount?.min ? String(it.amount.min) : "") });
  assert.equal(text, "produce:\n- 1 Zwiebel\n\ndairy:\n- 250 Butter\n\nother:\n- Spülmittel");
});

test("sections and keys", () => {
  assert.equal(sectionOf("Kokosmilch"), "pantry");
  assert.equal(sectionOf("Rindfleisch"), "meat");
  assert.equal(sectionOf("Paprikapulver"), "spices");
  assert.equal(sectionOf("red bell pepper"), "produce");
  assert.equal(sectionOf("Frischkäse"), "dairy");
  assert.equal(sectionOf("Batterien"), "other");
  assert.equal(itemKey("Zwiebeln"), itemKey("zwiebel"));
  assert.equal(unitFactor("g", "kg"), 1000);
  assert.equal(unitFactor("cup", "ml"), null);
  assert.equal(unitFactor("piece", "g"), null);
  assert.deepEqual(normalizeItem({ name: "X", amount: { min: 2, max: 2 }, section: "bogus" }, "s1").amount, { min: 2 });
});

test("calendar helpers: weeks start on Monday", () => {
  assert.equal(weekStart("2026-12-05"), "2026-11-30", "Saturday → Monday before");
  assert.equal(weekStart("2026-11-30"), "2026-11-30");
  assert.equal(weekStart("2026-12-06"), "2026-11-30", "Sunday belongs to the week before");
  assert.deepEqual(weekDays("2026-12-28").slice(-2), ["2027-01-02", "2027-01-03"]);
  assert.equal(addDays("2026-03-28", 2), "2026-03-30", "across the switch to summer time");
  assert.equal(weekNumber("2026-12-05"), 49);
  assert.equal(weekNumber("2027-01-01"), 53);
  assert.equal(parseDay("2026-02-30"), null);
  assert.equal(isoDay(parseDay("2026-12-05")), "2026-12-05");
});

test("plan entries by day and what is left to shop", () => {
  const plan = {
    p1: normalizeEntry({ date: "2026-12-01", recipeId: "r_soup", servings: 6, added: "2" }, "p1"),
    p2: normalizeEntry({ date: "2026-12-01", title: "Leftovers", added: "1" }, "p2"),
    p3: normalizeEntry({ date: "2026-12-09", recipeId: "r_soup" }, "p3"),
    p4: normalizeEntry({ date: "2026-12-02", recipeId: "r_gone" }, "p4"),
    p5: normalizeEntry({ date: "2026-12-03", recipeId: "r_soup", shopped: true }, "p5"),
  };
  const days = weekDays("2026-11-30");
  const map = entriesByDay(plan, days);
  assert.deepEqual(map.get("2026-12-01").map((e) => e.id), ["p2", "p1"]);
  assert.deepEqual(toShop(plan, days, { r_soup: soup }).map((e) => e.id), ["p1"]);
});

test("book: old books get an empty list and plan; shopping and plan merge per entry", () => {
  const old = validateBook({ schema: 1, recipes: {}, files: {} });
  assert.deepEqual(old.shopping, {});
  assert.deepEqual(old.plan, {});
  const base = emptyBook();
  base.shopping.a = normalizeItem({ name: "Mehl" }, "a");
  base.shopping.b = normalizeItem({ name: "Milch" }, "b");
  const mine = structuredClone(base); mine.shopping.a.done = true;
  const theirs = structuredClone(base); theirs.shopping.b.done = true; theirs.plan.p = normalizeEntry({ date: "2026-12-01", title: "Pizza" }, "p");
  const { merged, conflicts } = rebase(base, mine, theirs);
  assert.equal(conflicts.length, 0);
  assert.equal(merged.shopping.a.done && merged.shopping.b.done, true);
  assert.ok(merged.plan.p);
  assert.deepEqual(Object.keys(diff(base, mine)), ["shopping"]);
});

const PAGE = `<html><head><title>Beste Lasagne | Kochseite</title>
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebSite","name":"Kochseite"},
{"@type":["Recipe"],"name":"Beste Lasagne &amp; mehr","description":"Mit Bolognese und Béchamel.","inLanguage":"de-DE",
"image":[{"@type":"ImageObject","url":"https://example.org/lasagne.jpg"}],"recipeYield":["6","6 Portionen"],
"prepTime":"PT30M","cookTime":"PT1H","totalTime":"PT1H30M","recipeCategory":"Hauptgericht","recipeCuisine":"Italienisch",
"keywords":"Pasta, Ofen, Familie","recipeIngredient":["500 g Hackfleisch","2 EL Olivenöl","1 Dose Tomaten (400 g)","Salz und Pfeffer nach Geschmack"],
"recipeInstructions":[{"@type":"HowToSection","name":"Soße","itemListElement":[{"@type":"HowToStep","text":"Hackfleisch im Öl anbraten."},{"@type":"HowToStep","text":"Tomaten dazugeben."}]},
{"@type":"HowToStep","name":"Schichten","text":"Abwechselnd schichten und bei 180 °C backen."}],
"nutrition":{"@type":"NutritionInformation","calories":"620 kcal","proteinContent":"32 g"}}]}</script></head><body>x</body></html>`;

test("import: schema.org recipe from a page", () => {
  const { recipe: r, imageUrl, found } = fromHtml(PAGE, { url: "https://example.org/lasagne" });
  assert.equal(found, "schema");
  assert.equal(r.title, "Beste Lasagne & mehr");
  assert.equal(r.lang, "de");
  assert.equal(imageUrl, "https://example.org/lasagne.jpg");
  assert.deepEqual(r.yield, { amount: 6, unit: "servings" });
  assert.deepEqual(r.time, { prep: 30, cook: 60, total: null }, "total equal to prep + cook is not stored twice");
  assert.equal(r.category, "mains");
  assert.equal(r.cuisine, "Italienisch");
  assert.deepEqual(r.tags, ["pasta", "ofen", "familie"]);
  assert.deepEqual(r.ingredients.map((i) => [i.amount?.min ?? i.amount?.text ?? null, i.unit, i.name]), [[500, "g", "Hackfleisch"], [2, "tbsp", "Olivenöl"], [1, "can", "Tomaten"], ["nach Geschmack", "", "Salz und Pfeffer"]]);
  assert.equal(r.ingredients[2].note, "400 g");
  assert.deepEqual(r.steps.map((s) => [s.title, s.text]), [["Soße", "Hackfleisch im Öl anbraten."], ["", "Tomaten dazugeben."], ["Schichten", "Abwechselnd schichten und bei 180 °C backen."]]);
  assert.equal(r.nutrition.kcal, 620);
  assert.equal(r.source, "https://example.org/lasagne");
});

test("import: helpers", () => {
  assert.equal(isoMinutes("PT1H30M"), 90);
  assert.equal(isoMinutes("P0DT0H45M"), 45);
  assert.equal(isoMinutes("PT90S"), 2);
  assert.equal(isoMinutes("soon"), null);
  assert.deepEqual(parseYield("Makes 12 cookies"), { amount: 12, unit: "pieces" });
  assert.deepEqual(parseYield(4), { amount: 4, unit: "servings" });
  assert.equal(cleanText("<p>Hello&nbsp;<b>World</b></p><p>Two &#8211; three</p>"), "Hello World\nTwo – three");
  assert.equal(detectLang("Add the flour and stir until smooth"), "en");
  assert.equal(recipeNode(jsonLdNodes("<script type='application/ld+json'>[{\"@type\":\"Person\"}]</script>")), undefined);
  assert.equal(looksLikeHtml("<!doctype html><html>"), true);
  assert.equal(looksLikeHtml("200 g Mehl"), false);
  const s = fromSchema({ "@type": "Recipe", name: "Tea", recipeInstructions: "1. Boil water.\n2. Steep the tea." });
  assert.deepEqual(s.recipe.steps.map((x) => x.text), ["Boil water.", "Steep the tea."]);
});

test("import: pasted text with headings", () => {
  const { recipe: r } = fromText(`Omas Pfannkuchen

Für 4 Personen

Zutaten
250 g Mehl
3 Eier
500 ml Milch
1 Prise Salz

Zubereitung
1. Mehl, Eier und Milch verrühren.
2. Salz dazugeben und 20 Minuten
quellen lassen.
3. In der Pfanne ausbacken.`);
  assert.equal(r.title, "Omas Pfannkuchen");
  assert.equal(r.lang, "de");
  assert.deepEqual(r.yield, { amount: 4, unit: "servings" });
  assert.deepEqual(r.ingredients.map((i) => i.name), ["Mehl", "Eier", "Milch", "Salz"]);
  assert.deepEqual(r.steps.map((s) => s.text), ["Mehl, Eier und Milch verrühren.", "Salz dazugeben und 20 Minuten quellen lassen.", "In der Pfanne ausbacken."]);
});

test("import: pasted text without headings, ingredient groups", () => {
  const { recipe: r } = fromText(`Quick Salad
For the dressing:
- 3 tbsp olive oil
- 1 tbsp vinegar
For the salad:
- 1 head lettuce
Whisk the oil and vinegar together.

Toss with the lettuce and serve.`);
  assert.equal(r.lang, "en");
  assert.deepEqual(r.ingredients.map((i) => [i.group, i.name]), [["For the dressing", "olive oil"], ["For the dressing", "vinegar"], ["For the salad", "head lettuce"]]);
  assert.equal(r.steps.length, 2);
});

import { durationsIn } from "../js/model/durations.js";

test("durations in step text: German and English, ranges start low, hours", () => {
  assert.deepEqual(durationsIn("20 Minuten köcheln, dann 1 Stunde ruhen").map((d) => d.minutes), [20, 60]);
  assert.deepEqual(durationsIn("Roast for 80 minutes. Rest 10 min.").map((d) => d.minutes), [80, 10]);
  assert.deepEqual(durationsIn("10–12 Min. backen").map((d) => d.minutes), [10]);
  assert.deepEqual(durationsIn("1½ Stunden schmoren").map((d) => d.minutes), [90]);
  assert.deepEqual(durationsIn("3 Hühnerbeine, 200 ml Milch, 2 Minzblätter"), []);
});
