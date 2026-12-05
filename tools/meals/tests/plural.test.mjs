// Singular/plural of counted ingredients (node --test, no dependencies).
import { test } from "node:test";
import assert from "node:assert/strict";
import { inflect, countOf, nameFor } from "../js/model/plural.js";

test("German: by count, both directions, compounds and adjectives", () => {
  assert.equal(inflect("Zwiebel", 3), "Zwiebeln");
  assert.equal(inflect("Zwiebeln", 1), "Zwiebel");
  assert.equal(inflect("Ei", 2), "Eier");
  assert.equal(inflect("Eier", 1), "Ei");
  assert.equal(inflect("Paprikaschote", 2), "Paprikaschoten");
  assert.equal(inflect("Knoblauchzehen", 1), "Knoblauchzehe");
  assert.equal(inflect("Walnuss", 4), "Walnüsse");
  assert.equal(inflect("Lorbeerblatt", 2), "Lorbeerblätter");
  assert.equal(inflect("große Zwiebel", 2), "große Zwiebeln");
  assert.equal(inflect("Roma-Tomate", 3), "Roma-Tomaten");
  assert.equal(inflect("Apfel", 2), "Äpfel");
  assert.equal(inflect("Kartoffel", 0.5), "Kartoffel");
  assert.equal(inflect("Zwiebel", 1.5), "Zwiebeln");
});

test("unknown words and short-word look-alikes stay", () => {
  assert.equal(inflect("Blumenkohl", 2), "Blumenkohl");
  assert.equal(inflect("Kartoffelbrei", 2), "Kartoffelbrei");
  assert.equal(inflect("Zucchini", 1), "Zucchini");
  assert.equal(inflect("Eigelb", 3), "Eigelb");
  assert.equal(inflect("", 2), "");
  assert.equal(inflect("Zwiebel", null), "Zwiebel");
});

test("English", () => {
  assert.equal(inflect("egg", 2, "en"), "eggs");
  assert.equal(inflect("eggs", 1, "en"), "egg");
  assert.equal(inflect("large tomato", 3, "en"), "large tomatoes");
  assert.equal(inflect("bay leaf", 2, "en"), "bay leaves");
  assert.equal(inflect("egg yolks", 1, "en"), "egg yolk");
});

test("only counted ingredients follow the amount, scaled", () => {
  assert.equal(countOf({ amount: { min: 1 }, unit: "" }, 3), 3);
  assert.equal(countOf({ amount: { min: 1, max: 2 }, unit: "piece" }), 2);
  assert.equal(countOf({ amount: { min: 400 }, unit: "g" }), null);
  assert.equal(countOf({ amount: { text: "etwas" }, unit: "" }), null);
  assert.equal(countOf({ amount: null, unit: "" }), null);
  assert.equal(nameFor({ name: "Zwiebel", amount: { min: 1 }, unit: "" }, { factor: 2 }), "Zwiebeln");
  assert.equal(nameFor({ name: "Kartoffeln", amount: { min: 400 }, unit: "g" }), "Kartoffeln");
  assert.equal(nameFor({ name: "Tomaten", amount: { min: 2 }, unit: "can" }), "Tomaten");
});
