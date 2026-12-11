// Disciplines (Kennziffernliste 11/2026 + Sporthandbuch): data file sane, references complete, caliber classes,
// cartridge lists, case length, gun ↔ discipline fit, grouping.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { caliberInfo, canon, caseLength, inList, fitOf, gunsFor, groupKey, gunGroup } from "../js/model/disciplines.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA = JSON.parse(fs.readFileSync(path.join(ROOT, "disciplines", "bds.json"), "utf8"));
const TYPES = new Set(JSON.parse(fs.readFileSync(path.join(ROOT, "targets", "index.json"), "utf8")).types);
const C = DATA.cartridges;
const D = (code) => DATA.disciplines.find((d) => d.code === code);
const fit = (code, gun) => fitOf(D(code), gun, C).fit;

test("discipline file: every code once, known programme and part, references with part/section/page", () => {
  assert.match(DATA.source, /Kennziffernliste.*11\/2026/);
  const codes = DATA.disciplines.map((d) => d.code);
  assert.equal(new Set(codes).size, codes.length);
  assert.ok(codes.length >= 290);
  const progs = new Map(DATA.programmes.map((p) => [p.id, p]));
  for (const p of DATA.programmes) {
    assert.ok(DATA.parts[p.part], p.id);
    assert.ok(p.course.length && p.refs.length, `${p.id}: course and references`);
    for (const z of p.targets) assert.ok(TYPES.has(z.type), `${p.id}: ${z.type}`);
  }
  for (const d of DATA.disciplines) {
    assert.ok(progs.has(d.programme), d.code);
    assert.ok(["green", "yellow", "both"].includes(d.wbk), d.code);
    assert.ok(d.kinds?.length, `${d.code}: gun kinds`);
    assert.ok(d.refs.some((r) => r.part === "KZL"), `${d.code}: Kennziffernliste reference`);
    for (const r of d.refs) { assert.ok(DATA.parts[r.part], `${d.code}: part ${r.part}`); assert.ok(r.sec && r.page, `${d.code}: section and page`); }
    for (const id of [d.cal?.list, ...(d.cal?.lists || []), d.cal?.notList].filter(Boolean)) assert.ok(C[id]?.list.length, `${d.code}: list ${id}`);
    for (const z of d.targets) { assert.match(z.z, /^Z \d+$/); if (z.type) assert.ok(TYPES.has(z.type), `${d.code}: ${z.type}`); }
  }
  // spot checks against the Kennziffernliste: precision and kombi are paired, WBK columns
  assert.equal(D("1101").pair, "1001");
  assert.equal(D("1001").wbk, "green");
  assert.equal(D("3101").wbk, "yellow");
  assert.equal(D("2109").wbk, "both");
  assert.deepEqual(D("3114").targets.map((z) => z.z), ["Z 1"]);
  assert.deepEqual(D("1401").targets.map((z) => z.type), ["bds-z10-speed"]);
  assert.deepEqual(D("1510").targets.map((z) => z.type), ["bds-z12-plate-150"]);
});

test("calibers: canonical names, lists, case length, classes", () => {
  assert.equal(canon("9x19"), canon("9 mm Luger"));
  assert.equal(canon("9mm Para"), "9 mm luger");
  assert.equal(canon(".45 ACP"), ".45 auto");
  assert.ok(inList("9mm Parabellum", C["K8-bis9"].list));
  assert.ok(!inList(".45 ACP", C["K8-bis9"].list));
  assert.ok(inList(".45 ACP", C["K8-ueber9"].list));
  assert.equal(caseLength(".223 Remington"), 44.7);
  assert.equal(caseLength(".308 Win"), 51.2);
  assert.equal(caseLength("Mystery"), null);
  assert.deepEqual(caliberInfo(".223 Remington"), { bore: 5.66, rimfire: false, pistol: false });
  assert.equal(caliberInfo(".22 lr").rimfire, true);
  assert.equal(caliberInfo(".303 British").bore, 7.7);
});

const ar15 = { kind: "rifle", caliber: ".223 Remington", action: "semi" };
const cz = { kind: "pistol", caliber: "9 mm Luger", action: "semi" };
test("fit: AR15 in .223 (self-loader, case 44.7 mm)", () => {
  assert.equal(fit("3114", ar15), "yes");            // SG SL opt. HL < 47 mm
  assert.equal(fit("3115", ar15), "no");             // HL ≥ 47 mm
  assert.equal(fit("3226", ar15), "yes");            // all centre fire except pistol cartridges
  assert.equal(fit("3105", ar15), "no");             // lever action
  assert.equal(fit("2101", ar15), "no");             // KW = pistol cartridge list L17
  assert.equal(fit("2102", ar15), "no");             // KK = rimfire
  assert.equal(fit("4905", ar15), "yes");            // LR Semi Auto .223/.308
  assert.equal(fit("4901", ar15), "no");             // F/TR: bolt or single shot
  assert.equal(fit("1101", ar15), "no");             // short guns
  assert.equal(fit("4108", { ...ar15, action: "bolt" }), "yes");   // PG 300 b. 7 mm
});
test("fit: CZ in 9 mm and others; missing details and untestable rules give check", () => {
  assert.equal(fit("1101", cz), "yes");              // Pistole bis 9 mm (K8 list)
  assert.equal(fit("1102", cz), "no");               // über 9 mm
  assert.equal(fit("1102", { kind: "pistol", caliber: ".45 ACP" }), "yes");
  assert.equal(fit("1106", cz), "no");               // revolver class
  assert.equal(fit("1114", cz), "check");            // service gun rules
  assert.equal(fit("10003", cz), "yes");             // Steel Challenge Standard Pistol
  assert.equal(fit("2101", { kind: "rifle", caliber: "9 mm Luger", action: "semi" }), "yes");
  assert.equal(fit("8401", { kind: "rifle", caliber: "9x19", action: "semi" }), "yes");
  assert.deepEqual(fitOf(D("3114"), { ...ar15, action: "" }, C), { fit: "check", why: ["action"] });
  assert.equal(fit("3104", { kind: "rifle", caliber: "Mystery", action: "bolt" }), "check");
  assert.equal(fit("3104", { kind: "rifle", caliber: ".303 British", action: "bolt" }), "yes");
  assert.equal(fit("9104", { kind: "rifle", caliber: ".357 Magnum", action: "lever" }), "check");   // historic design
  assert.equal(gunsFor(D("1101"), [cz, { ...cz, archived: true }], C).length, 1);
});
test("grouping keys", () => {
  assert.equal(groupKey(D("3114"), "distance"), "100");
  assert.equal(groupKey(D("1201"), "distance"), "several");
  assert.equal(groupKey(D("3114"), "part"), "L");
  assert.equal(gunGroup(D("1101")), "short");
  assert.equal(gunGroup(D("4301")), "shotgun");
  assert.equal(groupKey(D("2109"), "wbk"), "both");
});
