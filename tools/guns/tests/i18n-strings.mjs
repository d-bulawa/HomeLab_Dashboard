// Finds the English UI strings in js/: every string literal in the first argument of t(…) (also both sides of
// a ternary) and in the 2nd/3rd argument of tn(…). Used by i18n.test.mjs; run directly to list them.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const JS = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "js");

function args(src, start) {
  // src[start] is "("; returns the list of argument source texts
  const out = []; let depth = 0, cur = "", i = start, q = null;
  for (; i < src.length; i++) {
    const c = src[i];
    if (q) { cur += c; if (c === "\\") { cur += src[++i]; continue; } if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === "`") { q = c; cur += c; continue; }
    if ("([{".includes(c)) { depth++; if (depth === 1) continue; }
    if (")]}".includes(c)) { depth--; if (depth === 0) { out.push(cur); break; } }
    if (c === "," && depth === 1) { out.push(cur); cur = ""; continue; }
    cur += c;
  }
  return out;
}
const literals = (s) => [...s.replace(/[!=]==?\s*"(?:[^"\\]|\\.)*"/g, "").matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => JSON.parse(`"${m[1]}"`));

export function uiStrings(dir = JS) {
  const out = new Set();
  const walk = (d) => fs.readdirSync(d).forEach((f) => {
    const p = path.join(d, f);
    if (fs.statSync(p).isDirectory()) return walk(p);
    if (!p.endsWith(".js") || p.endsWith("i18n-de.js")) return;
    const src = fs.readFileSync(p, "utf8");
    for (const m of src.matchAll(/(?<![\w.$])(t|tn)\(/g)) {
      const a = args(src, m.index + m[0].length - 1);
      const parts = m[1] === "t" ? [a[0] || ""] : [a[1] || "", a[2] || ""];
      // only the condition-free parts: drop object/vars arguments, keep literals of the text argument
      for (const part of parts) for (const s of literals(part.replace(/\{[^}]*\}\s*\[[^\]]*\]/g, ""))) out.add(s);
    }
  });
  walk(dir);
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) for (const s of [...uiStrings()].sort()) console.log(JSON.stringify(s));
