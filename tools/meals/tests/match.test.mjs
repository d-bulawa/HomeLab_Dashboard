import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRefs, serialize, plainText, stem, fold, segmentStep, suggestions, linkSegment, usedIn, findMatches, buildMatcher } from "../js/model/match.js";

const ING = [
  { id: "mehl", name: "Mehl", aliases: ["Weizenmehl"] },
  { id: "eier", name: "Eier", aliases: ["Ei"] },
  { id: "zw", name: "Zwiebeln", aliases: ["Zwiebel", "Zwiebelringe", "Röstzwiebeln"] },
  { id: "rz", name: "rote Zwiebel" },
  { id: "salz1", name: "Salz" },
  { id: "salz2", name: "Salz und Pfeffer", aliases: ["Salz"] },
  { id: "kaese", name: "Bergkäse", aliases: ["Käse"] },
];
const refs = (segs) => segs.filter((s) => s.ref).map((s) => `${s.text}>${s.ref}${s.auto ? "*" : ""}`);

test("links round-trip through markup", () => {
  const m = "Die [Butter](ing:b1) erhitzen.";
  assert.deepEqual(parseRefs(m), [{ text: "Die " }, { text: "Butter", ref: "b1" }, { text: " erhitzen." }]);
  assert.equal(serialize(parseRefs(m)), m);
  assert.equal(plainText(m), "Die Butter erhitzen.");
});

test("word forms: German plural and case endings, umlauts folded", () => {
  assert.equal(stem("Zwiebeln"), stem("Zwiebel"));
  assert.equal(stem("Tomaten"), stem("Tomate"));
  assert.equal(stem("Äpfel"), "apfel");
  assert.equal(fold("Größe"), "grosse");
  assert.equal(stem("onions", "en"), "onion");
  assert.equal(stem("berries", "en"), "berry");
  assert.equal(stem("tomatoes", "en"), "tomato");
  assert.equal(stem("dishes", "en"), "dish");
});

test("plural, alias and several steps all highlight the same ingredient", () => {
  const s1 = segmentStep("Die Zwiebel schälen.", ING);
  const s2 = segmentStep("Die Zwiebelringe rösten, dann die Röstzwiebeln darauf.", ING);
  assert.deepEqual(refs(s1), ["Zwiebel>zw*"]);
  assert.deepEqual(refs(s2), ["Zwiebelringe>zw*", "Röstzwiebeln>zw*"]);
});

test("longest phrase wins: “rote Zwiebel” is not “Zwiebel”", () => {
  assert.deepEqual(refs(segmentStep("Eine rote Zwiebel hacken.", ING)), ["rote Zwiebel>rz*"]);
  assert.deepEqual(refs(segmentStep("Mit Salz und Pfeffer würzen.", ING)), ["Salz und Pfeffer>salz2*"]);
});

test("compounds are not guessed (Salzwasser is not Salz)", () => {
  assert.deepEqual(refs(segmentStep("In Salzwasser kochen.", ING)), []);
});

test("a word that fits two ingredients is ambiguous until linked", () => {
  const segs = segmentStep("Das Salz zugeben.", ING);
  assert.deepEqual(segs.find((s) => s.ambiguous)?.ambiguous.sort(), ["salz1", "salz2"]);
  const sug = suggestions("Das Salz zugeben.", ING);
  assert.equal(sug.length, 1);
  const linked = linkSegment("Das Salz zugeben.", ING, sug[0].index, "salz1");
  assert.equal(linked, "Das [Salz](ing:salz1) zugeben.");
  assert.deepEqual(refs(segmentStep(linked, ING)), ["Salz>salz1"]);
});

test("stored links win and survive renames; links to removed ingredients fall back to text", () => {
  const renamed = ING.map((i) => (i.id === "kaese" ? { ...i, name: "Emmentaler", aliases: [] } : i));
  assert.deepEqual(refs(segmentStep("Den [Käse](ing:kaese) reiben.", renamed)), ["Käse>kaese"]);
  assert.deepEqual(refs(segmentStep("Den [Käse](ing:gone) reiben.", ING)), ["Käse>kaese*"]);
});

test("words marked as not an ingredient are skipped", () => {
  assert.deepEqual(refs(segmentStep("Das Mehl sieben.", ING, { noLink: ["mehl"] })), []);
});

test("usedIn lists the ingredients of a step; English word forms", () => {
  assert.deepEqual(usedIn("Mehl und [Eier](ing:eier) verrühren, Käse dazu.", ING).sort(), ["eier", "kaese", "mehl"]);
  const en = [{ id: "on", name: "onion" }, { id: "be", name: "berries" }];
  const m = findMatches("Chop the onions, add a berry.", buildMatcher(en, "en"));
  assert.deepEqual(m.map((x) => x.text), ["onions", "berry"]);
});
