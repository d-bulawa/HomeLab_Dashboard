import { test } from "node:test";
import assert from "node:assert/strict";
import { UNITS, UNIT_CODES, unitFromWord, unitLabel } from "../js/model/units.js";

test("every offered code is known", () => {
  for (const c of UNIT_CODES) if (c) assert.ok(UNITS[c], c);
});

test("unit words in German and English", () => {
  assert.equal(unitFromWord("EL"), "tbsp");
  assert.equal(unitFromWord("Esslöffel"), "tbsp");
  assert.equal(unitFromWord("tl"), "tsp");
  assert.equal(unitFromWord("Tassen"), "cup");
  assert.equal(unitFromWord("Pck."), "pack");
  assert.equal(unitFromWord("Bund"), "bunch");
  assert.equal(unitFromWord("Zehen"), "clove");
  assert.equal(unitFromWord("Mehl"), null);
});

test("labels follow the interface language and the amount", () => {
  assert.equal(unitLabel("tbsp", "en"), "Tbsp");
  assert.equal(unitLabel("tbsp", "de"), "EL");
  assert.equal(unitLabel("cup", "en", 2), "cups");
  assert.equal(unitLabel("cup", "en", 1), "cup");
  assert.equal(unitLabel("clove", "de", 3), "Zehen");
  assert.equal(unitLabel("Becher", "de", 3), "Becher");
  assert.equal(unitLabel("", "de"), "");
});
