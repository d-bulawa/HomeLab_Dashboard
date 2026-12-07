#!/usr/bin/env node
// Prüft alle Tools unter tools/ auf Einheitlichkeit und startet sie einmal im Browser.
//
//   node scripts/check-tools.mjs                 statisch + Browser-Rauchtest (alle Tools)
//   node scripts/check-tools.mjs family meals    nur diese Tools
//   node scripts/check-tools.mjs --static        nur die schnellen statischen Prüfungen
//   node scripts/check-tools.mjs --shots DIR     zusätzlich Screenshots (Desktop/Phone × hell/dunkel) nach DIR
//
// Statisch: Design-Tokens synchron, Tool-Seiten binden tokens.css + bundle.css ein, keine festen Farben
// im Tool-CSS (nur var(--…) aus tools/design), keine undefinierten var(--…), kein alert/confirm/prompt,
// keine Emoji. Browser (Playwright, global installiert): jede Tool-Seite mit ?mock=1 in hell/dunkel ×
// Desktop/Phone: keine JS-Fehler, keine fehlenden lokalen Dateien, kein horizontales Scrollen, Theme greift.
// Ohne Abhängigkeiten außer Playwright; Exit 1 bei Fehlern.
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { execSync, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TOOLS_DIR = path.join(ROOT, "tools");
const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const shotsDir = flag("--shots") ? args[args.indexOf("--shots") + 1] : null;
const only = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--shots");
const STATIC_ONLY = flag("--static");

const SKIP_DIRS = new Set(["design", "shared"]);
const tools = fs.readdirSync(TOOLS_DIR, { withFileTypes: true })
  .filter((d) => d.isDirectory() && !SKIP_DIRS.has(d.name) && fs.existsSync(path.join(TOOLS_DIR, d.name, "index.html")))
  .map((d) => d.name)
  .filter((n) => !only.length || only.includes(n));

if (!tools.length) { console.error("Kein Tool gefunden:", only.join(", ") || "(tools/*)"); process.exit(2); }

const errors = [];
const err = (tool, msg) => errors.push(`[${tool}] ${msg}`);

function walk(dir, exts, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    // vendor/: unveränderte Fremdbibliotheken (z. B. pdf-lib, pdf.js im PDF Editor), nicht unser Stil
    if (e.name === "node_modules" || e.name === "tests" || e.name === "vendor") continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, exts, out);
    else if (exts.some((x) => e.name.endsWith(x))) out.push(p);
  }
  return out;
}
const rel = (p) => path.relative(ROOT, p).replaceAll(path.sep, "/");

// ── 1. Tokens synchron ───────────────────────────────────────────────────────
{
  const r = spawnSync(process.execPath, [path.join(ROOT, "scripts/sync-design.mjs")], { encoding: "utf8" });
  if (r.status !== 0) err("design", (r.stderr || r.stdout).trim().replaceAll("\n", " "));
}

// ── 2. Statische Prüfungen je Tool ───────────────────────────────────────────
// Eigenschaften, die Tool-CSS selbst definiert oder per JS setzt, sind erlaubt.
const definedVars = new Set();
const allCss = walk(TOOLS_DIR, [".css"]);
const allJs = walk(TOOLS_DIR, [".js", ".html"]);
for (const f of allCss) for (const m of fs.readFileSync(f, "utf8").matchAll(/(--[a-z0-9-]+)\s*:/gi)) definedVars.add(m[1]);
for (const f of allJs) {
  const s = fs.readFileSync(f, "utf8");
  for (const m of s.matchAll(/setProperty\(\s*["'`](--[a-z0-9-]+)/gi)) definedVars.add(m[1]);
  for (const m of s.matchAll(/["'`](--[a-z0-9-]+)\s*:/gi)) definedVars.add(m[1]);
}

// Farbe in einem Wert (nicht in Selektoren wie #app oder url(#id))
const COLOR_LINE = /:[^;{}]*?(?<!url\()(?:#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla)\()/;
const EMOJI = /\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F/u;   // Pfeile und Sonderzeichen sind keine Emoji

for (const tool of tools) {
  const dir = path.join(TOOLS_DIR, tool);
  const html = fs.readFileSync(path.join(dir, "index.html"), "utf8");
  for (const need of ["../design/tokens.css", "../design/bundle.css"]) {
    if (!html.includes(need)) err(tool, `index.html bindet ${need} nicht ein`);
  }
  if (!/name="viewport"/.test(html)) err(tool, "index.html ohne viewport-Meta");

  for (const f of walk(dir, [".css"])) {
    const src = fs.readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    // Farben nur über Tokens; Ausnahmen mit "lint-ok" im Kommentar der Zeile (z. B. Fotos, Diagramme)
    const raw = fs.readFileSync(f, "utf8").split("\n");
    const bad = raw.filter((l) => COLOR_LINE.test(l.replace(/\/\*(?!.*lint-ok)[\s\S]*?\*\//g, "")) && !/lint-ok|mask(-image)?:/.test(l));
    if (bad.length) err(tool, `${rel(f)}: ${bad.length} Zeile(n) mit fester Farbe statt var(--…), z. B. «${bad[0].trim().slice(0, 70)}»`);
    for (const m of src.matchAll(/var\(\s*(--[a-z0-9-]+)/gi)) {
      if (!definedVars.has(m[1])) { err(tool, `${rel(f)}: var(${m[1]}) ist nirgends definiert`); definedVars.add(m[1]); }
    }
  }
  for (const f of walk(dir, [".js", ".html", ".css"])) {
    const s = fs.readFileSync(f, "utf8");
    if (/\b(?:window\.)?(?:alert|confirm|prompt)\(/.test(s.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, ""))) {
      err(tool, `${rel(f)}: alert/confirm/prompt (stattdessen Inline-Bestätigung)`);
    }
    if (EMOJI.test(s) && !/glossary|i18n/.test(f)) err(tool, `${rel(f)}: Emoji (Icons statt Emoji)`);
    // Dateien nur relativ laden: auf GitHub Pages liegt die Seite unter /<Repo>/, "/images/…" ginge ins Leere
    // (Logo fehlte, nur der orange Punkt blieb). Logo: ../../images/logo.png
    const abs = s.match(/(?:src|href)\s*[:=]\s*["']\/(?!\/)[A-Za-z][^"']*/);
    if (abs && !/\.md$/.test(f)) err(tool, `${rel(f)}: absoluter Pfad «${abs[0].slice(0, 60)}»: relativ laden (../../images/logo.png)`);
    // Tool-Titel ("Mace Music", "Mace Family", …) bleiben in jeder Sprache englisch
    if (/(?:["']Mace["'][^\n]{0,12}|`Mace\s)\$\{\s*t\(/.test(s) && !/i18n/.test(f)) err(tool, `${rel(f)}: Tool-Titel über t() übersetzt: "Mace <Name>" bleibt englisch`);
  }
}

// ── 3. Browser-Rauchtest ─────────────────────────────────────────────────────
async function smoke() {
  let chromium;
  try {
    const globalRoot = execSync("npm root -g", { encoding: "utf8" }).trim();
    ({ chromium } = createRequire(import.meta.url)(path.join(globalRoot, "playwright")));
  } catch {
    try { ({ chromium } = createRequire(import.meta.url)("playwright")); }
    catch { console.warn("Playwright nicht gefunden: Browser-Test übersprungen (npm i -g playwright)"); return; }
  }
  const MIME = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".webp": "image/webp", ".wasm": "application/wasm" };
  const server = http.createServer((req, res) => {
    const u = decodeURIComponent(new URL(req.url, "http://x").pathname);
    const p = path.join(ROOT, u.endsWith("/") ? u + "index.html" : u);
    if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { "content-type": MIME[path.extname(p)] || "application/octet-stream" });
    fs.createReadStream(p).pipe(res);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });
  const views = [["desktop", { width: 1280, height: 800 }], ["phone", { width: 390, height: 844 }]];
  try {
    for (const tool of tools) {
      for (const [vname, viewport] of views) {
        for (const theme of ["light", "dark"]) {
          const label = `${tool} ${vname}/${theme}`;
          const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
          await ctx.addInitScript((t) => {
            try { localStorage.setItem("theme-mode", t); localStorage.setItem("np-lang", "en"); } catch { /* ignore */ }
          }, theme);
          const page = await ctx.newPage();
          const problems = [];
          page.on("pageerror", (e) => problems.push(`JS-Fehler: ${String(e).split("\n")[0]}`));
          page.on("console", (m) => {
            if (m.type() !== "error") return;
            const t = m.text();
            if (/Failed to load resource/.test(t)) return;   // fehlende Dateien meldet response unten
            problems.push(`console.error: ${t.slice(0, 120)}`);
          });
          page.on("response", (r) => {
            const u = new URL(r.url());
            if (u.origin === base && r.status() >= 400 && !/\/config\.json$/.test(u.pathname)) problems.push(`${r.status()} ${u.pathname}`);
          });
          await page.goto(`${base}/tools/${tool}/index.html?mock=1`, { waitUntil: "load" });
          await page.waitForTimeout(1500);
          const info = await page.evaluate(() => ({
            overflow: document.documentElement.scrollWidth - innerWidth,
            theme: document.documentElement.dataset.theme || "light",
            empty: !document.body.innerText.trim(),
            bg: getComputedStyle(document.body).backgroundColor,
          }));
          if (info.overflow > 1) problems.push(`horizontales Scrollen (+${info.overflow}px)`);
          if (info.theme !== theme) problems.push(`Theme ${theme} nicht angewendet (${info.theme})`);
          if (info.empty) problems.push("Seite leer");
          if (shotsDir) await page.screenshot({ path: path.join(shotsDir, `${tool}-${vname}-${theme}.png`) });
          for (const p of [...new Set(problems)]) err(tool, `${label}: ${p}`);
          await ctx.close();
        }
      }
    }
  } finally {
    await browser.close();
    server.close();
  }
}

if (!STATIC_ONLY) await smoke();

if (errors.length) {
  console.error(`✗ ${errors.length} Problem(e):\n` + errors.map((e) => "  - " + e).join("\n"));
  process.exit(1);
}
console.log(`ok: ${tools.join(", ")} (${STATIC_ONLY ? "statisch" : "statisch + Browser"})`);
