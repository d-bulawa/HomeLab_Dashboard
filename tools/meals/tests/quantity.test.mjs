// Run: node --test tools/meals/tests/   (no dependencies)
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseNumber, parseAmount, amountInput, toFraction, decimal, roundMetric, convert, displayAmount, originalText, parseLine, convertTemp, convertTemps } from "../js/model/quantity.js";

test("parseNumber reads decimals, commas, unicode and slash fractions", () => {
  assert.equal(parseNumber("2"), 2);
  assert.equal(parseNumber("2.5"), 2.5);
  assert.equal(parseNumber("2,5"), 2.5);
  assert.equal(parseNumber("½"), 0.5);
  assert.equal(parseNumber("1½"), 1.5);
  assert.equal(parseNumber("1 ½"), 1.5);
  assert.equal(parseNumber("1/2"), 0.5);
  assert.equal(parseNumber("1 1/2"), 1.5);
  assert.equal(parseNumber("1⁄4"), 0.25);
  assert.equal(parseNumber("1/0"), null);
  assert.equal(parseNumber("etwas"), null);
});

test("parseAmount: ranges, approximations and text that never scales", () => {
  assert.deepEqual(parseAmount("2-3"), { min: 2, max: 3 });
  assert.deepEqual(parseAmount("2 – 3"), { min: 2, max: 3 });
  assert.deepEqual(parseAmount("2 bis 3"), { min: 2, max: 3 });
  assert.deepEqual(parseAmount("1/2-1"), { min: 0.5, max: 1 });
  assert.deepEqual(parseAmount("3-3"), { min: 3 });
  assert.deepEqual(parseAmount("ca. 200"), { min: 200 });
  assert.deepEqual(parseAmount("nach Geschmack"), { text: "nach Geschmack" });
  assert.deepEqual(parseAmount("a pinch"), { text: "a pinch" });
  assert.equal(parseAmount("  "), null);
});

test("amountInput writes numbers back in the interface language", () => {
  assert.equal(amountInput({ min: 1.5 }, "de"), "1,5");
  assert.equal(amountInput({ min: 1.5 }, "en"), "1.5");
  assert.equal(amountInput({ min: 2, max: 3 }, "en"), "2-3");
  assert.equal(amountInput({ text: "nach Geschmack" }, "en"), "nach Geschmack");
});

test("fractions: nearest of ¼ ⅓ ½ ⅔ ¾ (⅛ only when asked)", () => {
  assert.equal(toFraction(0.5).text, "½");
  assert.equal(toFraction(1.5).text, "1½");
  assert.equal(toFraction(0.33).text, "⅓");
  assert.equal(toFraction(0.66).text, "⅔");
  assert.equal(toFraction(2.74).text, "2¾");
  assert.equal(toFraction(0.97).text, "1");
  assert.equal(toFraction(3).text, "3");
  assert.equal(toFraction(0.125).text, "0");
  assert.equal(toFraction(0.125, { eighths: true }).text, "⅛");
});

test("decimal separator follows the interface language", () => {
  assert.equal(decimal(1.25, "de"), "1,25");
  assert.equal(decimal(1.25, "en"), "1.25");
  assert.equal(decimal(2, "de"), "2");
});

test("metric rounding: 0.1 below 1, ½ below 5, 1 below 10, 5 below 100, 10 below 1000, then 25", () => {
  assert.equal(roundMetric(0.44), 0.4);
  assert.equal(roundMetric(3.3), 3.5);
  assert.equal(roundMetric(7.4), 7);
  assert.equal(roundMetric(62), 60);
  assert.equal(roundMetric(63), 65);
  assert.equal(roundMetric(451), 450);
  assert.equal(roundMetric(1212), 1200);
  assert.equal(roundMetric(1213), 1225);
});

test("unit conversion metric ↔ US", () => {
  assert.deepEqual(convert(400, "g", "us"), { value: 400 / 28.3495, unit: "oz" });
  assert.equal(convert(500, "g", "us").unit, "lb");
  assert.equal(convert(10, "ml", "us").unit, "tsp");
  assert.equal(convert(30, "ml", "us").unit, "tbsp");
  assert.equal(convert(250, "ml", "us").unit, "floz", "millilitres never become cups");
  assert.equal(convert(6, "tsp", "us").unit, "tbsp");
  assert.equal(convert(6, "tbsp", "us").unit, "tbsp", "tablespoons never become cups");
  assert.equal(convert(6, "tbsp", "metric").unit, "tbsp", "spoons stay spoons in metric");
  assert.deepEqual(convert(1.5, "cup", "metric"), { value: 1.5, unit: "cup" }, "cups stay cups in metric");
  assert.deepEqual(convert(0.2, "cup", "us"), { value: 0.2, unit: "cup" }, "small cup amounts stay cups in US");
  assert.equal(convert(1, "lb", "metric").unit, "g");
  assert.equal(convert(8, "floz", "metric").unit, "ml");
  assert.equal(convert(2, "bunch", "us").unit, "bunch", "count units never convert");
});

const show = (ing, o) => displayAmount(ing, o).text;

test("scaling with sensible rounding per unit", () => {
  assert.equal(show({ amount: { min: 400 }, unit: "g" }, { factor: 1.5 }), "600 g");
  assert.equal(show({ amount: { min: 400 }, unit: "g" }, { factor: 3 }), "1.2 kg");
  assert.equal(show({ amount: { min: 400 }, unit: "g" }, { factor: 3, lang: "de" }), "1,2 kg");
  assert.equal(show({ amount: { min: 150, max: 200 }, unit: "ml" }, { factor: 1.5 }), "230–300 ml");
  assert.equal(show({ amount: { min: 1 }, unit: "tsp" }, { factor: 1.5 }), "1½ tsp");
  assert.equal(show({ amount: { min: 1 }, unit: "tsp" }, { factor: 3 }), "1 Tbsp");
  assert.equal(show({ amount: { min: 2 }, unit: "tbsp" }, { factor: 1.5, lang: "de" }), "3 EL");
  assert.equal(show({ amount: { min: 4 }, unit: "", whole: true }, { factor: 1.3 }), "5", "eggs stay whole");
  assert.equal(show({ amount: { min: 1 }, unit: "", whole: true }, { factor: 0.25 }), "1", "never below one egg");
  assert.equal(show({ amount: { min: 3 }, unit: "" }, { factor: 1.5 }), "4½");
  assert.equal(show({ amount: { min: 1 }, unit: "bunch" }, { factor: 1.5, lang: "de" }), "1½ Bund");
  assert.equal(show({ amount: { min: 2 }, unit: "Becher" }, { factor: 1.5 }), "3 Becher", "free unit text scales but does not convert");
});

test("values that never scale", () => {
  assert.equal(show({ amount: { min: 1 }, unit: "pinch" }, { factor: 3, lang: "de" }), "1 Prise");
  assert.equal(show({ amount: { text: "nach Geschmack" }, unit: "" }, { factor: 3 }), "nach Geschmack");
  const d = displayAmount({ amount: { min: 1 }, unit: "pinch" }, { factor: 3 });
  assert.equal(d.fixed, true);
  assert.equal(d.scaled, false);
});

test("US display uses fractions, pounds from 16 oz, fluid ounces; cups stay cups", () => {
  assert.equal(show({ amount: { min: 400 }, unit: "g" }, { system: "us" }), "14 oz");
  assert.equal(show({ amount: { min: 300 }, unit: "g" }, { factor: 1.5, system: "us" }), "1 lb");
  assert.equal(show({ amount: { min: 150, max: 200 }, unit: "ml" }, { factor: 1.5, system: "us" }), "7½–10 fl oz");
  assert.equal(show({ amount: { min: 150, max: 200 }, unit: "ml" }, { system: "us" }), "5–7 fl oz");
  assert.equal(show({ amount: { min: 2 }, unit: "tbsp" }, { factor: 3, system: "us" }), "6 Tbsp");
  assert.equal(show({ amount: { min: 2 }, unit: "cup" }, { factor: 0.5, lang: "de" }), "1 Tasse");
  assert.equal(show({ amount: { min: 1.5 }, unit: "cup" }, { factor: 1.5, system: "us" }), "2¼ cups");
});

test("original amount for the tooltip", () => {
  assert.equal(originalText({ amount: { min: 150, max: 200 }, unit: "ml" }), "150–200 ml");
  assert.equal(originalText({ amount: { min: 0.5 }, unit: "tsp" }, "de"), "½ TL");
  assert.equal(originalText({ amount: { min: 1.5 }, unit: "kg" }, "de"), "1,5 kg");
  assert.equal(displayAmount({ amount: { min: 1 }, unit: "tsp" }, { factor: 2 }).original, "1 tsp");
});

test("parseLine splits amount, unit, name and note", () => {
  assert.deepEqual(parseLine("200 g Mehl, gesiebt"), { amount: { min: 200 }, unit: "g", name: "Mehl", note: "gesiebt" });
  assert.deepEqual(parseLine("2-3 EL Olivenöl"), { amount: { min: 2, max: 3 }, unit: "tbsp", name: "Olivenöl", note: "" });
  assert.deepEqual(parseLine("1 Prise Salz"), { amount: { min: 1 }, unit: "pinch", name: "Salz", note: "" });
  assert.deepEqual(parseLine("Salz und Pfeffer nach Geschmack"), { amount: { text: "nach Geschmack" }, unit: "", name: "Salz und Pfeffer", note: "" });
  assert.deepEqual(parseLine("3 Zwiebeln (in Ringe geschnitten)"), { amount: { min: 3 }, unit: "", name: "Zwiebeln", note: "in Ringe geschnitten" });
  assert.deepEqual(parseLine("1 ½ cups flour"), { amount: { min: 1.5 }, unit: "cup", name: "flour", note: "" });
  assert.deepEqual(parseLine("½ TL Zimt"), { amount: { min: 0.5 }, unit: "tsp", name: "Zimt", note: "" });
  assert.deepEqual(parseLine("Schnittlauch"), { amount: null, unit: "", name: "Schnittlauch", note: "" });
});

test("oven temperatures convert with the unit system", () => {
  assert.equal(convertTemp(200, "C"), 400);
  assert.equal(convertTemp(180, "C"), 350);
  assert.equal(convertTemp(220, "C"), 425);
  assert.equal(convertTemp(350, "F"), 180);
  assert.equal(convertTemp(400, "F"), 200);
  const parts = convertTemps("Bei 200 °C backen, dann 180-190°C.", "us");
  assert.deepEqual(parts.filter((p) => p.temp).map((p) => p.text), ["400 °F", "350–375 °F"]);
  assert.equal(parts.find((p) => p.temp).original, "200 °C");
  assert.equal(convertTemps("Bake at 350°F.", "metric").find((p) => p.temp).text, "180 °C");
  assert.equal(convertTemps("200 Grad Umluft", "us")[0].text, "400 °F");
  assert.equal(convertTemps("200 °C", "metric").length, 1, "unchanged in its own system");
});
