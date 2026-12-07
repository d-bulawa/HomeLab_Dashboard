// Every English UI string in js/ has a German entry in js/i18n-de.js, and no entry is stale.
// t("…") and tn(n, "…", "…") calls are found in the source; strings the model modules return
// for t() (error messages, field labels, export warnings) are listed in EXTRA.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DE } from "../js/i18n-de.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "js");
const S = String.raw`"((?:[^"\\]|\\.)*)"`;
// Passed to t() as variables: tab and file-kind labels, FIELD_LABELS, model messages
// (parseRange, nameError, fieldProblems), export warnings, undo-step labels, stamp presets.
const EXTRA = [
  "Files", "Pages", "Edit", "Convert & Sign", "PDF", "Image", "Text", "Office", "File",
  "Text Field", "Checkbox", "Dropdown", "Radio Group", "Button",
  "Enter pages, e.g. 1-3, 5", "Use numbers and ranges, e.g. 1-3, 5", "Pages must be between 1 and {n}",
  "Enter a name", "Names cannot contain a dot", "Name is too long", "Another field already has this name", "Add at least one option",
  "The document's own form could not be read; new fields were left out.", "Some field names were already taken and got a number.",
  "A field could not be added.", "Some characters are not available in the standard font and were replaced by \"?\".", "A value could not be written into its field.",
  "Add Files", "Open File", "Combine", "Move File", "Remove File", "Rename", "Rotate Left", "Rotate Right", "Duplicate", "Delete Pages",
  "Move Pages", "Keep Pages", "Delete", "Move", "Resize", "Rename Field", "Edit Field", "Edit Text", "Fill In", "Add Field", "Add Content", "Replace Text", "Change",
  "Approved", "Draft", "Paid", "Received", "Copy", "Confidential",
];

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
  for (const x of EXTRA) out.add(x);
  return out;
}

test("German dictionary covers every UI string", () => {
  const unescape = (s) => s.replace(/\\"/g, '"');
  const used = strings();
  assert.deepEqual([...used].map(unescape).filter((s) => !(s in DE)), []);
  const usedU = new Set([...used].map(unescape));
  assert.deepEqual(Object.keys(DE).filter((k) => !usedU.has(k)), []);
});
