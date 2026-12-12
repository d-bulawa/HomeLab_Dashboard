// Every English UI string in js/ has a German entry in js/i18n-de.js, and no entry is stale. Names of the
// sample house reach t() as data, so they are checked against sample-house.js instead.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DE } from "../js/i18n-de.js";
import { SAMPLE_HOUSE } from "../js/model/sample-house.js";
import { WORDS, BINARY_WORDS, ICON_NAMES } from "../js/ha/entities.js";
import { MOOD_NAMES } from "../js/view/moods.js";
import { STORAGE_KINDS, CATEGORIES } from "../js/model/storage.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "js");
const S = String.raw`"((?:[^"\\]|\\.)*)"`;
function strings() {
  const out = new Set();
  const walk = (d) => fs.readdirSync(d).forEach((f) => {
    const p = path.join(d, f);
    if (fs.statSync(p).isDirectory()) return walk(p);
    if (!p.endsWith(".js") || p.endsWith("i18n-de.js")) return;
    const src = fs.readFileSync(p, "utf8");
    for (const m of src.matchAll(new RegExp(String.raw`\bt\(\s*` + S, "g"))) out.add(m[1]);
    for (const m of src.matchAll(new RegExp(String.raw`\btn\([^,]+,\s*` + S + String.raw`\s*,\s*` + S, "g"))) { out.add(m[1]); out.add(m[2]); }
  });
  walk(root);
  // strings that reach t() through tables: the editor's TOOLS and HINT, main.js LOAD_ERRORS
  for (const f of ["editor/editor.js", "main.js", "ui/details.js"]) {
    const src = fs.readFileSync(path.join(root, f), "utf8");
    for (const m of src.matchAll(/\["\w+", "([^"]+)", "\w+"\]/g)) out.add(m[1]);
    for (const m of src.matchAll(/^\s+\w+: "([^"]+)",$/gm)) out.add(m[1]);
  }
  // state words and icon names (ha/entities.js) reach t() as data
  for (const w of [...Object.values(WORDS), ...Object.values(BINARY_WORDS).flat(), ...Object.values(ICON_NAMES), ...Object.values(MOOD_NAMES), ...Object.values(STORAGE_KINDS).map((k) => k.name), ...Object.values(CATEGORIES), "Unknown Entity"]) out.add(w);
  for (const m of fs.readFileSync(path.join(root, "ha/entities.js"), "utf8").matchAll(/label: "(Hold to [^"]+)"/g)) out.add(m[1]);
  out.add(SAMPLE_HOUSE.name);
  for (const f of SAMPLE_HOUSE.floors) { out.add(f.name); for (const r of f.rooms) out.add(r.name); }
  return out;
}

test("German dictionary covers every UI string", () => {
  const used = strings();
  const missing = [...used].filter((s) => !(s in DE));
  if (missing.length) console.log(JSON.stringify(missing, null, 1));
  assert.deepEqual(missing, []);
  assert.deepEqual(Object.keys(DE).filter((k) => !used.has(k)), []);
});
