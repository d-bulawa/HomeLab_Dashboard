// Form model (pure): fields the user places on pages, and the values typed into fields that the
// source PDFs already have. A placed field: { id, type, name, pageKey, rect (view space, pt),
// required, options (dropdown/radio), label (button), multiline (text), value }.

import { newKey } from "./pages.js";

export const FIELD_TYPES = ["text", "checkbox", "dropdown", "radio", "button"];

/** English label per type (translated by the UI). */
export const FIELD_LABELS = { text: "Text Field", checkbox: "Checkbox", dropdown: "Dropdown", radio: "Radio Group", button: "Button" };

const SIZES = { text: [180, 24], checkbox: [16, 16], dropdown: [160, 24], radio: [120, 54], button: [100, 26] };
const BASES = { text: "text", checkbox: "check", dropdown: "choice", radio: "radio", button: "button" };

/** "name", "name_2", "name_3" … the first one not in names. */
export function uniqueName(base, names) {
  const taken = new Set(names);
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base}_${i}`)) return `${base}_${i}`;
}

/** "text_1", "text_2" … the first one not in names. */
export function numbered(base, names) {
  const taken = new Set(names);
  for (let i = 1; ; i++) if (!taken.has(`${base}_${i}`)) return `${base}_${i}`;
}

/** New field centred on the view point (cx, cy). */
export function newField(type, pageKey, cx, cy, names) {
  if (!FIELD_TYPES.includes(type)) throw new Error(`unknown field type ${type}`);
  const [w, h] = SIZES[type];
  return {
    id: newKey("f"), type, name: numbered(BASES[type], names),
    pageKey, rect: { x: cx - w / 2, y: cy - h / 2, w, h }, required: false,
    options: type === "dropdown" || type === "radio" ? ["Option 1", "Option 2"] : [],
    label: type === "button" ? "Button" : "", multiline: false, value: type === "checkbox" ? false : "",
  };
}

/**
 * Field names: not empty, no dots (a dot makes a field hierarchy in PDF), at most 120
 * characters and unique. Returns an English message for t(), or null.
 */
export function nameError(name, otherNames) {
  const s = String(name ?? "");
  if (!s.trim()) return "Enter a name";
  if (s.includes(".")) return "Names cannot contain a dot";
  if (s.length > 120) return "Name is too long";
  if (otherNames.includes(s)) return "Another field already has this name";
  return null;
}

/** Options from a textarea: one per line, trimmed, empties and duplicates dropped. */
export function parseOptions(text) {
  const out = [];
  for (const line of String(text || "").split(/\r?\n/)) {
    const s = line.trim();
    if (s && !out.includes(s)) out.push(s);
  }
  return out;
}

/** Problems that block export of a placed field (English messages for t()). */
export function fieldProblems(f, otherNames) {
  const out = [];
  const n = nameError(f.name, otherNames);
  if (n) out.push(n);
  if ((f.type === "dropdown" || f.type === "radio") && f.options.length < 1) out.push("Add at least one option");
  return out;
}

/** All field names in use: placed fields plus the source PDFs' own fields (those on kept pages). */
export function namesInUse(fields, existing = []) {
  return [...fields.map((f) => f.name), ...existing];
}

/** Value map key for a field of a source PDF. */
export const valueKey = (src, name) => `${src}\u0000${name}`;

/** Fields of the given sources that still have a widget on one of the pages. */
export function existingFields(pages, inspected) {
  const used = new Map();
  for (const p of pages) {
    const info = inspected.get(p.src);
    if (!info) continue;
    for (const f of info.fields) {
      if (!f.widgets.some((w) => w.pageIndex === p.index)) continue;
      const k = valueKey(p.src, f.name);
      if (!used.has(k)) used.set(k, { ...f, src: p.src, key: k });
    }
  }
  return [...used.values()];
}
