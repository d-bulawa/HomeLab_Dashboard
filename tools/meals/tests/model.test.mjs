import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeRecipe, validateBook, groupRecipes, timeBucket, formatMinutes, parseMinutes, ingredientGroups, duplicateRecipe, totalMinutes } from "../js/model/recipe.js";
import { diff, applyPatch, rebase, UndoStack } from "../js/model/history.js";
import { filterRecipes, matchesQuery, ingredientHits } from "../js/model/search.js";

const R = (o) => normalizeRecipe({ ingredients: [], steps: [], ...o });

test("normalize fills the full shape", () => {
  const r = normalizeRecipe({ id: "r1", title: "X", ingredients: [{ name: "Mehl", amount: { min: 2, max: 2 } }], steps: [{ text: "a" }], rating: 9 });
  assert.equal(r.rating, 5);
  assert.deepEqual(r.ingredients[0].amount, { min: 2 });
  assert.equal(r.yield.amount, 4);
  assert.ok(r.steps[0].id);
  assert.throws(() => validateBook({ schema: 2 }));
});

test("minutes: parse and format", () => {
  assert.equal(parseMinutes("45"), 45);
  assert.equal(parseMinutes("1:30"), 90);
  assert.equal(parseMinutes("1 h 30"), 90);
  assert.equal(parseMinutes("1,5 Std."), 90);
  assert.equal(parseMinutes("90 Min."), 90);
  assert.equal(parseMinutes("bald"), null);
  assert.equal(formatMinutes(45), "45 min");
  assert.equal(formatMinutes(150), "2 h 30");
  assert.equal(formatMinutes(120, "de"), "2 Std.");
  assert.equal(timeBucket(25), "quick");
  assert.equal(timeBucket(60), "medium");
  assert.equal(timeBucket(null), "none");
});

test("groups follow category order, names A to Z, none last", () => {
  const list = [R({ title: "B", category: "mains" }), R({ title: "A", category: "mains" }), R({ title: "C", category: "breakfast" }), R({ title: "D", category: "" })];
  const g = groupRecipes(list, "category");
  assert.deepEqual(g.map((x) => x.key), ["breakfast", "mains", ""]);
  assert.deepEqual(g[1].items.map((r) => r.title), ["A", "B"]);
  const t = groupRecipes([R({ time: { total: 200 } }), R({ time: { prep: 10, cook: 5 } })], "time");
  assert.deepEqual(t.map((x) => x.key), ["quick", "extra"]);
});

test("ingredient groups keep list order", () => {
  const r = R({ ingredients: [{ name: "a", group: "Teig" }, { name: "b", group: "Teig" }, { name: "c", group: "Sauce" }] });
  assert.deepEqual(ingredientGroups(r).map((g) => [g.name, g.items.length]), [["Teig", 2], ["Sauce", 1]]);
});

test("duplicate gets new ids and keeps links", () => {
  const r = R({ title: "A", ingredients: [{ id: "i1", name: "Mehl" }], steps: [{ text: "[Mehl](ing:i1) sieben" }] });
  const d = duplicateRecipe(r, "A (Copy)");
  assert.notEqual(d.id, r.id);
  assert.notEqual(d.ingredients[0].id, "i1");
  assert.equal(d.steps[0].text, `[Mehl](ing:${d.ingredients[0].id}) sieben`);
});

test("patches undo, redo and rebase per recipe", () => {
  const base = { schema: 1, recipes: { a: { id: "a", t: 1 }, b: { id: "b", t: 1 } }, files: {} };
  const local = structuredClone(base); local.recipes.a.t = 2;
  const remote = structuredClone(base); remote.recipes.b.t = 3;
  const p = diff(base, local);
  assert.deepEqual(applyPatch(structuredClone(local), p, 0), base);
  const { merged, conflicts } = rebase(base, local, remote);
  assert.equal(merged.recipes.a.t, 2); assert.equal(merged.recipes.b.t, 3); assert.equal(conflicts.length, 0);
  remote.recipes.a.t = 5;
  assert.equal(rebase(base, local, remote).conflicts.length, 1);
  const u = new UndoStack(); u.push({ x: 1 }); assert.ok(u.canUndo); u.undo(); assert.ok(u.canRedo);
});

test("search and “with these ingredients”", () => {
  const sp = R({ title: "Käsespätzle", lang: "de", tags: ["Comfort Food"], ingredients: [{ name: "Bergkäse" }, { name: "Zwiebeln" }, { name: "Eier" }], time: { total: 45 }, favorite: true });
  const cu = R({ title: "Thai Green Curry", lang: "en", ingredients: [{ name: "chicken" }, { name: "onions" }], time: { total: 40 }, cuisine: "Thai" });
  assert.ok(matchesQuery(sp, "zwiebel"));
  assert.ok(matchesQuery(sp, "comfort"));
  assert.ok(matchesQuery(cu, "onion"));
  assert.ok(!matchesQuery(cu, "käse"));
  assert.equal(ingredientHits(sp, ["Käse", "Zwiebel", "Lachs"]), 2);
  assert.deepEqual(filterRecipes([sp, cu], { have: ["Käse", "Zwiebel"], haveMode: "all" }).map((x) => x.recipe.title), ["Käsespätzle"]);
  assert.deepEqual(filterRecipes([sp, cu], { have: ["onion", "Käse"], haveMode: "any" }).map((x) => x.uses), [1, 1]);
  assert.equal(filterRecipes([sp, cu], { favorites: true }).length, 1);
  assert.equal(filterRecipes([sp, cu], { cuisines: ["Thai"] }).length, 1);
  assert.equal(filterRecipes([sp, cu], { maxTime: 30 }).length, 0);
  assert.equal(totalMinutes(R({ time: { prep: 10, cook: 20 } })), 30);
});
