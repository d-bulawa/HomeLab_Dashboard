#!/usr/bin/env node
// Versionsnummer der Toolbox-Seite (VERSION in config/custom.js, Verlauf im Kommentar darüber).
//
//   node scripts/bump-version.mjs patch "Text"   Korrektur/Kleinigkeit: 0.8.0 → 0.8.1
//   node scripts/bump-version.mjs minor "Text"   neue Funktion/Kachel/Tool: 0.8.1 → 0.9.0
//   node scripts/bump-version.mjs --auto         für den Pre-Commit-Hook (.githooks/pre-commit): zählt PATCH hoch,
//                                                wenn Dashboard-Dateien im Commit stehen und VERSION nicht schon geändert ist
//   node scripts/bump-version.mjs --check        Exit 1, wenn Dashboard-Dateien seit der letzten Erhöhung geändert wurden
//
// Als Dashboard-Änderung zählen: config/{custom.js,custom.css,services.yaml,settings.yaml,widgets.yaml,bookmarks.yaml},
// images/tiles, images/fav-icons, images/logo.png, images/vocab. Tools (tools/…) haben eigene Versionen.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FILE = "config/custom.js";
const WATCHED = [
  "config/custom.js", "config/custom.css", "config/services.yaml", "config/settings.yaml",
  "config/widgets.yaml", "config/bookmarks.yaml",
  "images/tiles", "images/fav-icons", "images/logo.png", "images/vocab",
];
const git = (...a) => execFileSync("git", a, { cwd: ROOT, encoding: "utf8" }).trim();
const VER_RE = /(const VERSION = ")(\d+)\.(\d+)\.(\d+)(")/;

function bump(kind, text) {
  const p = path.join(ROOT, FILE);
  let src = fs.readFileSync(p, "utf8");
  const m = src.match(VER_RE);
  if (!m) throw new Error("VERSION in config/custom.js nicht gefunden");
  let [maj, min, pat] = [+m[2], +m[3], +m[4]];
  if (kind === "minor") { min += 1; pat = 0; } else pat += 1;
  const next = `${maj}.${min}.${pat}`;
  src = src.replace(VER_RE, `$1${next}$5`);
  // neue Zeile ganz oben im Verlauf (vor dem ersten "// 0.x.y")
  const line = `  // ${next.padEnd(6)} ${text}`;
  src = src.replace(/^(  \/\/ \d+\.\d+\.\d+ )/m, `${line}\n$1`);
  fs.writeFileSync(p, src);
  return next;
}

const arg = process.argv[2];
if (arg === "--auto") {
  const staged = git("diff", "--cached", "--name-only", "--", ...WATCHED).split("\n").filter(Boolean);
  if (!staged.length) process.exit(0);
  const diff = git("diff", "--cached", "-U0", "--", FILE);
  if (/^\+\s*const VERSION = /m.test(diff)) process.exit(0);   // schon von Hand erhöht
  const names = [...new Set(staged.map((f) => f.replace(/^config\//, "").replace(/^images\/(tiles|fav-icons|vocab)\/.*/, "images/$1")))];
  const next = bump("patch", `Anpassungen (automatisch): ${names.join(", ")}`);
  git("add", FILE);
  console.log(`Toolbox-Version → ${next} (Dashboard-Dateien im Commit)`);
} else if (arg === "--check") {
  let base = "";
  try { base = git("log", "-1", "--format=%H", "-G", "const VERSION = ", "--", FILE); } catch { /* flache Kopie */ }
  if (!base) { console.log("Version: keine Historie gefunden, übersprungen"); process.exit(0); }
  const changed = git("diff", "--name-only", `${base}..HEAD`, "--", ...WATCHED).split("\n").filter(Boolean);
  if (changed.length) {
    const v = fs.readFileSync(path.join(ROOT, FILE), "utf8").match(VER_RE)?.slice(2, 5).join(".");
    console.error(`✗ Dashboard-Dateien seit Version ${v} geändert, aber VERSION nicht erhöht:\n  - ${changed.join("\n  - ")}\n` +
      '  node scripts/bump-version.mjs patch|minor "Text"  (oder einmal mit aktiviertem Hook committen: git config core.hooksPath .githooks)');
    process.exit(1);
  }
  console.log("ok: Toolbox-Version passt zum Stand der Dashboard-Dateien");
} else if (arg === "patch" || arg === "minor") {
  const text = process.argv.slice(3).join(" ").trim();
  if (!text) { console.error('Text für den Verlauf fehlt: node scripts/bump-version.mjs patch|minor "Text"'); process.exit(2); }
  console.log(`Toolbox-Version → ${bump(arg, text)}`);
} else {
  console.error('Aufruf: node scripts/bump-version.mjs patch|minor "Text" | --auto | --check');
  process.exit(2);
}
