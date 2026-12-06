// Every English UI string in js/ has a German entry in js/i18n-de.js, and no entry is stale.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DE } from "../js/i18n-de.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "js");
const S = String.raw`"((?:[^"\\]|\\.)*)"`;
function strings() {
  const out = new Set();
  const walk = (d) => fs.readdirSync(d).forEach((f) => {
    const p = path.join(d, f);
    if (fs.statSync(p).isDirectory()) return walk(p);
    if (!p.endsWith(".js") || p.includes("mock-server") || p.endsWith("i18n-de.js")) return;
    const src = fs.readFileSync(p, "utf8");
    for (const m of src.matchAll(new RegExp(String.raw`\bt\(\s*` + S, "g"))) out.add(m[1]);
    for (const m of src.matchAll(new RegExp(String.raw`\btn\([^,]+,\s*` + S + String.raw`\s*,\s*` + S, "g"))) { out.add(m[1]); out.add(m[2]); }
    if (p.endsWith("labels.js")) for (const m of src.matchAll(/^(?:export )?const [A-Z_]+ = \{(.*)\};$/gm)) for (const v of m[1].matchAll(/:\s*"([^"]+)"/g)) out.add(v[1]);
  });
  walk(root);
  return out;
}

test("German dictionary covers every UI string", () => {
  const used = strings();
  assert.deepEqual([...used].filter((s) => !(s in DE)), []);
  assert.deepEqual(Object.keys(DE).filter((k) => !used.has(k)), []);
});
