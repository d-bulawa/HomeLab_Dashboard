---
name: new-tool
description: Build a new own tool for the Mace Toolbox (tools/<name>/) in the shared design and wire it into the dashboard. Use when the user wants a new tool/app/UI for the dashboard.
---

# New Mace tool

Goal: a tool that looks and behaves like the others and costs little context. Do not read the other tools' code
wholesale: copy the skeleton of the smallest one and read only the files named below.

## 1. Read (only this)
- Root `CLAUDE.md` bullets "Own tools" and "Design system"; the design system artifact `project/README.md` for component classes (`m-*`).
- `tools/music-player/index.html` and `tools/shared/*.js` as the skeleton (`dom.js`, `prefs.js`, `popover.js`, `profile.js`, `net.js`).
- Nothing from `tools/family` or `tools/meals` unless the new tool reuses their data model or backend.

## 2. Create `tools/<slug>/`
- `index.html`: viewport meta, pre-paint theme script, `../design/tokens.css`, `../design/bundle.css`, own `css/<prefix>.css`, `<script type="module" src="js/main.js">`. Copy from music-player.
- `css/<prefix>.css`: class prefix of two letters (`fam-`, `ml-`, `mp-`: pick a free one). Colors, radii, shadows and spacing only from `var(--…)` in `tools/design/tokens.css`. A missing token goes into `tools/design/tokens.json` (then `node scripts/sync-design.mjs --write`), never as a literal in the tool.
- `js/`: plain ES modules, no build. Data behind an interface with a **mock implementation** reachable by `?mock=1` (and `&state=empty|loading|offline`), so the tool can be tested without a backend. Language and theme via `shared/prefs.js` (`np-lang`, `theme-mode`).
- UI text: English Title Case, German in `js/i18n-de.js` (exact English → German). The brand title ("Mace <Name>" in the header and `document.title`) is a literal English string, never `t()`. Header logo and favicon: `../../images/logo.png` (relative, so it also works on GitHub Pages); copy the header from music-player. The logo is `launcherLogo(logo, { current: "<Card name>", dashboardUrl: app.config.dashboardUrl })` from `../../../shared/launcher.js` (opens the tool overview, which also links the dashboard), so no Home/Back-to-Dashboard button. If the tool should appear in that overview before the dashboard was opened once, add it to `OWN` in `tools/shared/launcher.js`. No emoji, no `alert/confirm/prompt`, red only for real errors. Area charts use `areaPath()` from `../../../shared/chart.js` (gradient fill from `bundle.css` `.m-area`, colour via `--m-area`), never a flat or semi-transparent fill.
- Version: `js/version.js` (`VERSION`, pre-launch `0.MINOR.PATCH`, `?v=` in `index.html` in step), shown small at the bottom right like every tool: `main.js` appends `h("div", { class: "<prefix>-verbadge", "aria-hidden": "true", title: "Mace <Name> " + VERSION }, "v" + VERSION)` right after `initTheme()`; CSS `.<prefix>-verbadge { position: fixed; right: 12px; bottom: 5px; z-index: 1; font: 500 10px/1 var(--font-sans); letter-spacing: .04em; color: var(--text-2); opacity: .55; pointer-events: none; user-select: none; }`, hidden under 760px. Bump it with every change to the tool.
- `config.example.json` (real `config.json` is gitignored: add it to `.gitignore`), `README` section (German) and `CLAUDE.md` for the tool (structure, data model, gotchas, test commands).
- Need persistent data? Prefer the existing backend: add a collection to `family-api/server.mjs` (`DOC` table), a compose service, variables in `.env.example`, a data folder in `.gitignore`. Data never goes under `tools/` (served without login).

## 3. Integrate into the dashboard
- Card in `config/services.yaml`, group `Lifestyle` (or the group that fits; alphabetical; description English; name without "Mace" prefix), `href: /tools/<slug>/index.html`. Group name and layout in `settings.yaml` must still match.
- Text of the card needs an `I18N.de` entry in `config/custom.js`; card image `images/tiles/<slug>.webp` (slug = lowercase name, special chars → `-`; 1280×640, the name and a round icon baked in on the left like the other tool images, then add the name to `CONFIG.titledImages`; until there is one, a `.svg` placeholder); optional `CONFIG.toolColors`. No favorites icon: the favorites tile shows the left part of the card image automatically.
- Public demo/Pages: allow the tool's link in `scripts/build-demo.py` (`href_of`) and copy it in `.github/workflows/tools-pages.yml` only if it works without a backend (local mode); otherwise leave it out.

## 4. Verify before pushing
```bash
node scripts/sync-design.mjs                       # tokens in sync
NODE_PATH=$(npm root -g) node scripts/check-tools.mjs <slug> --shots /tmp/shots   # lint + light/dark × desktop/phone
```
Look at the screenshots. A shared module change needs `node scripts/check-tools.mjs` for all tools.

## 5. Finish
Update the tool's `CLAUDE.md`, add one line to the root `CLAUDE.md` index of tool files, bump the Toolbox version (a new card/tool is a feature: `node scripts/bump-version.mjs minor "New tool <Name>"` before committing; the pre-commit hook would otherwise only add a patch) and push to `main`.
