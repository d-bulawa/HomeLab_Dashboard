// Storage layer model (0.16.0): pins with categorised items, operations, search.
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeHouse } from "../js/model/house.js";
import { SAMPLE_HOUSE } from "../js/model/sample-house.js";
import { addPin, updatePin, deletePin, addItem, updateItem, deleteItem, itemsByCategory, pinRoom, searchItems, normalizeStorage } from "../js/model/storage.js";

const base = () => normalizeHouse(SAMPLE_HOUSE);

test("normalize: pins need a known floor and a point; bad kinds, categories and quantities are fixed", () => {
  const s = normalizeStorage([
    { id: "a", floor: "gf", at: [1, 1], kind: "spaceship", items: [{ name: "  Drill ", category: "tools", qty: 0 }, { name: "", category: "tools" }, { name: "Glue", category: "magic", qty: 3.6 }] },
    { floor: "nope", at: [1, 1] }, { floor: "gf" },
  ], new Set(["gf"]));
  assert.equal(s.length, 1);
  assert.equal(s[0].kind, "other");
  assert.deepEqual(s[0].items.map((i) => [i.name, i.category, i.qty]), [["Drill", "tools", 1], ["Glue", "other", 4]]);
  assert.deepEqual(normalizeHouse({ floors: [{ id: "x", walls: [] }], storage: "junk" }).storage, []);
});

test("operations return new houses: add, update, move, fill, count, remove", () => {
  const h0 = base();
  const { house: h1, id } = addPin(h0, "gf", [5, 7], { name: "Hall Cupboard", kind: "cabinet" });
  assert.equal(h0.storage.length, 0);
  assert.equal(h1.storage[0].id, id);
  const h2 = updatePin(h1, id, { at: [5.2, 7.1], kind: "shelf", z: 9 });
  assert.deepEqual([h2.storage[0].at, h2.storage[0].kind, h2.storage[0].z], [[5.2, 7.1], "shelf", 4]);
  assert.equal(updatePin(h1, id, { kind: "rocket" }).storage[0].kind, "cabinet");
  const a = addItem(h2, id, { name: "Drill", category: "tools" });
  const b = addItem(a.house, id, { name: "Christmas lights", category: "seasonal", qty: 2 });
  const c = addItem(b.house, id, { name: "Bits", category: "tools" });
  assert.equal(addItem(c.house, id, { name: "   " }).id, null);
  const pin = c.house.storage[0];
  assert.deepEqual(itemsByCategory(pin).map((g) => [g.category, g.items.map((i) => i.name)]), [["tools", ["Bits", "Drill"]], ["seasonal", ["Christmas lights"]]]);
  const d = updateItem(c.house, id, a.id, { qty: 5 });
  assert.equal(d.storage[0].items.find((i) => i.id === a.id).qty, 5);
  assert.equal(updateItem(c.house, id, a.id, { name: "" }).storage[0].items.find((i) => i.id === a.id).name, "Drill");
  assert.equal(deleteItem(d, id, a.id).storage[0].items.length, 2);
  assert.equal(deletePin(d, id).storage.length, 0);
  // survives a save (normalizeHouse)
  assert.equal(normalizeHouse(structuredClone(d)).storage[0].items.length, 3);
  assert.equal(pinRoom(d, d.storage[0]).name, "Hall");
});

test("search: every word in name, note, category or pin name; accents and case ignored", () => {
  let { house, id } = addPin(base(), "uf", [2, 2], { name: "Wardrobe" });
  house = addItem(house, id, { name: "Bohrmaschine", category: "tools", note: "Akku im Koffer" }).house;
  house = addItem(house, id, { name: "Crème brûlée Förmchen", category: "household" }).house;
  assert.deepEqual(searchItems(house, "bohr").map((r) => r.item.name), ["Bohrmaschine"]);
  assert.deepEqual(searchItems(house, "creme formchen").map((r) => r.item.name), ["Crème brûlée Förmchen"]);
  assert.equal(searchItems(house, "koffer")[0].room.name, "Bedroom");
  assert.equal(searchItems(house, "wardrobe").length, 2);
  assert.equal(searchItems(house, "Werkzeug", (c) => ({ tools: "Werkzeuge" })[c] || c).length, 1);
  assert.equal(searchItems(house, "nichts").length, 0);
});
