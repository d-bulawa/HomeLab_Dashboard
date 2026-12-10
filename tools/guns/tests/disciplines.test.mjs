// Disciplines (BDS Teil Z Anhang 1): data file sane, caliber classes from free text, gun ↔ discipline fit.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { caliberInfo, fitOf, gunsFor } from "../js/model/disciplines.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA = JSON.parse(fs.readFileSync(path.join(ROOT, "disciplines", "bds.json"), "utf8"));
const TYPES = new Set(JSON.parse(fs.readFileSync(path.join(ROOT, "targets", "index.json"), "utf8")).types);
const D = (code) => DATA.disciplines.find((d) => d.code === code);

test("discipline file: source quoted, unique codes, targets point to existing types", () => {
  assert.match(DATA.source, /Teil Z.*Anhang 1.*27\.06\.2025/);
  const codes = DATA.disciplines.map((d) => d.code);
  assert.equal(new Set(codes).size, codes.length);
  assert.ok(codes.length >= 70);
  for (const d of DATA.disciplines) {
    assert.ok(["short", "long", "shotgun", "air", "any"].includes(d.gun), d.code);
    assert.ok(["any", "rimfire", "pistol", "centrefire"].includes(d.caliber), d.code);
    for (const z of d.targets) { assert.match(z.z, /^Z \d+$/); if (z.type) assert.ok(TYPES.has(z.type), `${d.code}: ${z.type}`); }
  }
});

test("caliber classes from free text", () => {
  assert.deepEqual(caliberInfo(".223 Remington"), { bore: 5.66, rimfire: false, pistol: false });
  assert.deepEqual(caliberInfo("9 mm Luger"), { bore: 9, rimfire: false, pistol: true });
  assert.equal(caliberInfo(".22 lr").rimfire, true);
  assert.equal(caliberInfo(".45 ACP").pistol, true);
  assert.equal(caliberInfo(".303 British").bore, 7.7);
  assert.equal(caliberInfo("6,5 Creedmoor").bore, null);       // no "mm": unknown bore, the tool asks to check
  assert.equal(caliberInfo("6.5×55 mm").bore, 6.5);
});

const ar15 = { kind: "rifle", caliber: ".223 Remington", action: "semi" };
const cz = { kind: "pistol", caliber: "9 mm Luger", action: "semi" };
test("fit: AR15 in .223 (self-loader, bore 5.7 mm)", () => {
  assert.equal(fitOf(D("3114"), ar15).fit, "yes");            // SG SL opt. b. 6,4 mm
  assert.equal(fitOf(D("3115"), ar15).fit, "no");             // ü. 6,4 mm
  assert.equal(fitOf(D("3105"), ar15).fit, "no");             // lever action
  assert.equal(fitOf(D("2101"), ar15).fit, "no");             // KW = pistol cartridge
  assert.equal(fitOf(D("2102"), ar15).fit, "no");             // KK = rimfire
  assert.equal(fitOf(D("20xx"), ar15).fit, "yes");
  assert.equal(fitOf(D("10xx / 11xx"), ar15).fit, "no");      // short guns
  assert.equal(fitOf(D("4108"), ar15).fit, "yes");            // Präzisionsgewehr b. 7 mm
});
test("fit: pistol in 9 mm, missing action → check, archived guns ignored", () => {
  assert.equal(fitOf(D("10xx / 11xx"), cz).fit, "yes");
  assert.equal(fitOf(D("3101"), cz).fit, "no");
  const r = fitOf(D("3114"), { kind: "rifle", caliber: ".223 Remington", action: "" });
  assert.deepEqual(r, { fit: "check", why: ["action"] });
  assert.equal(fitOf(D("3103"), { kind: "rifle", caliber: "Mystery", action: "bolt" }).fit, "check");
  assert.deepEqual(gunsFor(D("10xx / 11xx"), [cz, { ...cz, archived: true }]).length, 1);
});
