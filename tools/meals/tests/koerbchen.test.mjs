// Körbchen export → Mace Meals book (node --test, no dependencies).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fromKoerbchen, bookFromKoerbchen, unitOf, nameNote, KOERBCHEN_FORMAT } from "../js/model/koerbchen.js";
import { validateBook } from "../js/model/recipe.js";

const PNG = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==";
const doc = {
  id: "AbC123", lang: "de", title: "Blumenkohl-Speck-Auflauf", source: "https://example.org/auflauf",
  dishes: 4, dishesTitle: "Portionen", totalTime: 50, categories: ["Hauptgericht", "Familie", "3f2a9c0e7b6d4a1f8e2c"],
  ingredientLists: [
    { title: "", ingredients: [
      { id: "i1", amount: 1, unit: null, product: { id: "p1", name: "Blumenkohl" } },
      { id: "i2", amount: 150, unit: { id: "g", name: "g" }, product: { id: "p2", name: "Speck, gewürfelt" } },
      { id: "i3", amount: 2, unit: { id: "tbsp", name: "EL" }, product: { name: "Butter" } },
      { id: "i4", amount: null, unit: null, product: { name: "Salz" } },
      { id: "i5", amount: 1, unit: { id: "x", name: "Becher" }, product: { name: "Sahne (30 %)" } },
    ] },
    { title: "Für die Soße", ingredients: [{ id: "i6", amount: 200, unit: { name: "ml" }, product: { name: "Milch" } }] },
  ],
  instructions: [{ id: "s1", title: null, text: "Blumenkohl in Röschen teilen und 5 Minuten garen." }, { id: "s2", text: "" }, { id: "s3", title: "Backen", text: "Alles 30 Minuten backen." }],
  nutrition: { calories: 520, fat: 31, carbohydrate: 18, protein: 24 },
  images: [{ url: "https://example.org/a.jpg" }], createdAt: "2024-05-23T10:00:00.000Z",
};

test("units: known words to codes, unknown kept as text", () => {
  assert.equal(unitOf({ id: "tbsp", name: "EL" }), "tbsp");
  assert.equal(unitOf({ name: "g" }), "g");
  assert.equal(unitOf({ id: "x", name: "Becher" }), "Becher");
  assert.equal(unitOf(null), "");
});

test("recipe fields", () => {
  const r = fromKoerbchen(doc, { photo: "f_kb_AbC123" });
  assert.equal(r.id, "r_kb_AbC123");
  assert.equal(r.lang, "de");
  assert.equal(r.title, "Blumenkohl-Speck-Auflauf");
  assert.equal(r.category, "mains");
  assert.deepEqual(r.tags, ["familie"]);
  assert.equal(r.time.total, 50);
  assert.deepEqual(r.yield, { amount: 4, unit: "servings" });
  assert.deepEqual(r.nutrition, { kcal: 520, protein: 24, carbs: 18, fat: 31 });
  assert.equal(r.photo, "f_kb_AbC123");
  assert.equal(r.created, "2024-05-23T10:00:00.000Z");
  assert.equal(r.rating, 0);
});

test("ingredients: groups, amounts, notes", () => {
  const ing = fromKoerbchen(doc).ingredients;
  assert.equal(ing.length, 6);
  assert.deepEqual(ing.map((i) => i.name), ["Blumenkohl", "Speck", "Butter", "Salz", "Sahne", "Milch"]);
  assert.equal(ing[1].note, "gewürfelt");
  assert.equal(ing[4].note, "30 %");
  assert.deepEqual(ing[1].amount, { min: 150 });
  assert.equal(ing[3].amount, null);
  assert.equal(ing[0].group, "");
  assert.equal(ing[5].group, "Für die Soße");
  assert.equal(ing[5].unit, "ml");
  assert.equal(ing[0].id, "i_kb_i1");
});

test("steps: empty ones dropped, titles kept", () => {
  const st = fromKoerbchen(doc).steps;
  assert.equal(st.length, 2);
  assert.equal(st[1].title, "Backen");
  assert.equal(st[0].id, "s_kb_s1");
});

test("odd values: total time in seconds, missing fields, language detection", () => {
  const r = fromKoerbchen({ id: "q", title: "Pancakes", totalTime: 5400, ingredientLists: [{ ingredients: [{ amount: 2, product: "eggs" }] }], instructions: [{ text: "Mix the flour and the eggs." }] });
  assert.equal(r.time.total, 90);
  assert.equal(r.lang, "en");
  assert.equal(r.ingredients[0].name, "eggs");
  assert.deepEqual(r.yield, { amount: 4, unit: "servings" });
  assert.equal(r.nutrition, null);
  const empty = fromKoerbchen({});
  assert.equal(empty.id, "r_kb_x");
});

test("dump → book with photos, valid and stable", () => {
  const data = { format: KOERBCHEN_FORMAT, version: 1, recipes: [doc, { id: "empty" }, null], photos: { AbC123: PNG, empty: PNG } };
  const { book, photos } = bookFromKoerbchen(data);
  assert.deepEqual(Object.keys(book.recipes), ["r_kb_AbC123"]);
  assert.deepEqual([...photos.keys()], ["f_kb_AbC123"]);
  assert.equal(book.files.f_kb_AbC123.type, "image/jpeg");
  assert.equal(book.files.f_kb_AbC123.name, "AbC123.jpg");
  // passes the normal book check unchanged, and a second read gives the same recipes
  assert.deepEqual(validateBook(book).recipes, book.recipes);
  assert.deepEqual(bookFromKoerbchen(data).book.recipes, book.recipes);
  assert.throws(() => bookFromKoerbchen({ format: "mace-meals" }));
});

test("Körbchen unit words: (n) forms, amount and optional words, plain list headings", () => {
  assert.equal(unitOf({ name: "Zehe(n)" }, 2), "clove");
  assert.equal(unitOf({ name: "Dose(n)" }), "can");
  assert.equal(unitOf({ name: "Prise(n)" }), "pinch");
  assert.equal(unitOf({ name: "Stange(n)" }, 1), "Stange");
  assert.equal(unitOf({ name: "Stange(n)" }, 3), "Stangen");
  assert.equal(unitOf({ name: "Pck." }), "pack");
  const r = fromKoerbchen({ id: "u", title: "Test", ingredientLists: [
    { title: "Zutaten", ingredients: [{ id: "a", amount: null, unit: { name: "etwas" }, product: { name: "Pfeffer" } }, { id: "b", amount: 1, unit: { name: "evtl." }, product: { name: "Chili" } }] },
    { title: "Für die Soße:", ingredients: [{ id: "c", amount: 2, unit: { name: "Kugel(n)" }, product: { name: "Mozzarella" } }] }] });
  const [a, b, c] = r.ingredients;
  assert.deepEqual([a.group, a.amount, a.unit], ["", { text: "etwas" }, ""]);
  assert.deepEqual([b.optional, b.unit, b.amount], [true, "", { min: 1 }]);
  assert.deepEqual([c.group, c.unit], ["Für die Soße", "Kugeln"]);
});

test("Körbchen categories such as Auflauf or Geflügel count as mains", () => {
  assert.equal(fromKoerbchen({ id: "c", title: "Zucchini-Auflauf", categories: ["Auflauf"] }).category, "mains");
  assert.equal(fromKoerbchen({ id: "d", title: "Käsekuchen", categories: ["Kuchen"] }).category, "baking");
});

test("plural endings in brackets follow the amount; serving headings are no group", () => {
  assert.deepEqual(nameNote({ name: "Karotte(n)" }, 2), { name: "Karotten", note: "" });
  assert.deepEqual(nameNote({ name: "Karotte(n)" }, 1), { name: "Karotte", note: "" });
  assert.deepEqual(nameNote({ name: "Ei(er), Größe M" }, 4), { name: "Eier", note: "Größe M" });
  assert.deepEqual(nameNote({ name: "Zwiebel(n), rot" }, 1), { name: "Zwiebel", note: "rot" });
  assert.deepEqual(nameNote({ name: "Sahne (30 %)" }, 1), { name: "Sahne", note: "30 %" });
  const r = fromKoerbchen({ id: "p", title: "T", ingredientLists: [{ title: "3 Personen", ingredients: [{ id: "a", amount: 2, product: { name: "Karotte(n)" } }] }] });
  assert.deepEqual([r.ingredients[0].group, r.ingredients[0].name, r.ingredients[0].note], ["", "Karotten", ""]);
});
