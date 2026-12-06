#!/usr/bin/env node
// Design-Tokens: eine Quelle (tools/design/tokens.json), zwei Ausgaben.
//   tools/design/tokens.css   wird komplett aus tokens.json erzeugt (nicht von Hand ändern)
//   config/custom.css         Werte der gemeinsamen Tokens in :root / html.dark werden angeglichen
//
//   node scripts/sync-design.mjs           prüfen (Exit 1 bei Abweichung)
//   node scripts/sync-design.mjs --write   tokens.css erzeugen und custom.css angleichen
//
// Kein Build, keine Abhängigkeiten. Nach einer Token-Änderung zusätzlich das Design-System-Artifact
// (project/tokens.json) nachziehen, siehe CLAUDE.md.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const JSON_PATH = path.join(ROOT, "tools/design/tokens.json");
const TOKENS_CSS = path.join(ROOT, "tools/design/tokens.css");
const CUSTOM_CSS = path.join(ROOT, "config/custom.css");
const WRITE = process.argv.includes("--write");

const tokens = JSON.parse(fs.readFileSync(JSON_PATH, "utf8"));
const problems = [];

// ── tokens.css erzeugen ──────────────────────────────────────────────────────
function groupBy(entries, keyOf) {
  const groups = new Map();
  for (const [k, v] of entries) {
    const g = keyOf(k);
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(`--${k}: ${v};`);
  }
  return [...groups.values()];
}

function buildTokensCss() {
  const col = Object.entries(tokens.color);
  const light = [
    `--font-sans: ${tokens.font.sans};`, "",
    ...col.map(([k, v]) => `--${k}: ${v.light};`), "",
    ...groupBy(Object.entries(tokens.size), (k) => k.split("-")[0]).map((g) => g.join(" ")), "",
    ...Object.entries(tokens.shadow).map(([k, v]) => `--shadow-${k}: ${v.light};`),
    "", "color-scheme: light;",
  ];
  const dark = [
    ...col.filter(([, v]) => v.dark).map(([k, v]) => `--${k}: ${v.dark};`), "",
    ...Object.entries(tokens.shadow).map(([k, v]) => `--shadow-${k}: ${v.dark};`),
    "", "color-scheme: dark;",
  ];
  const ind = (lines) => lines.map((l) => (l ? `  ${l}` : "")).join("\n");
  return `/* Mace design tokens. GENERATED from tokens.json by scripts/sync-design.mjs: do not edit by hand.
   Change tokens.json, then run \`node scripts/sync-design.mjs --write\` (also updates config/custom.css).
   Light is the default; dark applies with data-theme="dark" or class "dark" on <html>. */
:root {
${ind(light)}
}

[data-theme="dark"], html.dark {
${ind(dark)}
}
`;
}

const wantedCss = buildTokensCss();
const haveCss = fs.existsSync(TOKENS_CSS) ? fs.readFileSync(TOKENS_CSS, "utf8") : "";
if (haveCss !== wantedCss) {
  if (WRITE) { fs.writeFileSync(TOKENS_CSS, wantedCss); console.log("tokens.css erzeugt"); }
  else problems.push("tools/design/tokens.css weicht von tokens.json ab (--write erzeugt sie neu)");
}

// ── Farben vergleichen ───────────────────────────────────────────────────────
function parseColor(s) {
  s = s.trim();
  let m = s.match(/^#([0-9a-f]{3,8})$/i);
  if (m) {
    let h = m[1];
    if (h.length === 3) h = [...h].map((c) => c + c).join("");
    if (h.length !== 6 && h.length !== 8) return null;
    const n = (i) => parseInt(h.slice(i, i + 2), 16);
    return [n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1];
  }
  m = s.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/i);
  if (m) return [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]];
  return null;
}
const sameColor = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && Math.abs(a[3] - b[3]) < 0.006;
function fmtColor([r, g, b, a], like) {
  if (a < 0.999 || /^rgba/i.test(like)) return `rgba(${r}, ${g}, ${b}, ${+a.toFixed(2)})`;
  return "#" + [r, g, b].map((x) => x.toString(16).padStart(2, "0")).join("").toUpperCase();
}
const norm = (s) => s.replace(/\s+/g, " ").trim().toLowerCase();

// Name in custom.css → Quelle in tokens.json
const MAP = {};
for (const n of ["bg", "bg-top", "surface", "border", "line", "text", "text-2", "muted", "ink", "on-ink",
  "accent", "accent-deep", "accent-text", "accent-ink", "accent-soft", "seg-track", "chip-bg", "warn"]) MAP[n] = ["color", n];
Object.assign(MAP, {
  surface2: ["color", "surface-2"], "accent-2": ["color", "accent-from"], teal: ["color", "online"], red: ["color", "alert"],
  r: ["size", "radius-md"], "r-inner": ["size", "radius-lg"], "r-card": ["size", "radius-xl"],
  "shadow-soft": ["shadow", "soft"], "shadow-pop": ["shadow", "pop"],
});

function valueFor(name, mode) {
  const [kind, key] = MAP[name];
  if (kind === "size") return tokens.size[key];
  const t = tokens[kind][key];
  return mode === "dark" ? t.dark ?? t.light : t.light;
}

let css = fs.readFileSync(CUSTOM_CSS, "utf8");
const blocks = [
  { mode: "light", re: /(^|\n)(:root \{)([\s\S]*?\n\})/ },
  { mode: "dark", re: /(\nhtml\.dark \{)([\s\S]*?\n\})/ },
];
for (const { mode, re } of blocks) {
  const m = css.match(re);
  if (!m) { problems.push(`custom.css: Block für ${mode} nicht gefunden`); continue; }
  const bodyIdx = m.index + m[0].length - m[m.length - 1].length;
  let body = m[m.length - 1];
  const seen = new Set();
  for (const name of Object.keys(MAP)) {
    const dre = new RegExp(`(--${name.replace(/[-]/g, "\\-")}:\\s*)([^;]+?)(;)`);
    const dm = body.match(dre);
    if (!dm) continue;
    seen.add(name);
    const want = valueFor(name, mode);
    const have = dm[2];
    const [kind] = MAP[name];
    let same;
    let out = want;
    if (kind === "color") {
      const a = parseColor(have), b = parseColor(want);
      same = a && b && sameColor(a, b);
      if (b) out = fmtColor(b, have);
    } else same = norm(have) === norm(want);
    if (!same) {
      if (WRITE) body = body.replace(dre, `$1${out}$3`);
      else problems.push(`custom.css (${mode}) --${name}: ${have} ≠ ${want} (tokens.json)`);
    }
  }
  if (mode === "dark") {
    // Tokens mit eigenem Dark-Wert in tokens.json, die im Dark-Block von custom.css fehlen
    for (const name of Object.keys(MAP)) {
      const [kind, key] = MAP[name];
      if (kind === "size" || seen.has(name)) continue;
      const t = tokens[kind][key];
      if (t.dark && norm(t.dark) !== norm(t.light)) {
        problems.push(`custom.css (dark): --${name} fehlt, tokens.json hat einen Dark-Wert (${t.dark}); von Hand in html.dark ergänzen`);
      }
    }
  }
  css = css.slice(0, bodyIdx) + body + css.slice(bodyIdx + m[m.length - 1].length);
}

// Verlauf aus den Akzentfarben
{
  const from = tokens.color["accent-from"].light.slice(0, 7).toUpperCase();
  const to = tokens.color["accent-to"].light.slice(0, 7).toUpperCase();
  const re = /(--accent-grad:\s*)([^;]+)(;)/;
  const m = css.match(re);
  const want = `linear-gradient(135deg, ${from} 0%, ${to} 100%)`;
  if (m && norm(m[2]) !== norm(want)) {
    if (WRITE) css = css.replace(re, `$1${want}$3`);
    else problems.push(`custom.css --accent-grad: ${m[2]} ≠ ${want}`);
  }
}

if (WRITE) {
  fs.writeFileSync(CUSTOM_CSS, css);
  console.log("custom.css angeglichen");
}
if (problems.length) {
  console.error("Design-Tokens nicht synchron:\n- " + problems.join("\n- "));
  process.exit(1);
}
console.log(WRITE ? "ok (geschrieben)" : "ok: tokens.json, tokens.css und custom.css stimmen überein");
