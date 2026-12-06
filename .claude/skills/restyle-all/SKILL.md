---
name: restyle-all
description: Change the shared look (colors, radii, shadows, spacing, type) and propagate it to the dashboard and every tool. Use for any design change that should apply everywhere.
---

# Restyle everything

One source: `tools/design/tokens.json`. Everything else is derived or checked.

1. **Change the token** in `tools/design/tokens.json` (light and dark value; new token = new key). Do not edit `tokens.css` by hand.
2. **Propagate:** `node scripts/sync-design.mjs --write` regenerates `tools/design/tokens.css` and aligns the shared values in `config/custom.css`. Tokens that exist only in custom.css (`--accent-grad` aside) or component styling of the dashboard are changed in `config/custom.css` by hand.
3. **Component changes** (shape, spacing of `m-*` classes): edit `tools/design/bundle.css`, which mirrors the design system's `components/bundle.css`; keep both identical.
4. **Check all tools:** `NODE_PATH=$(npm root -g) node scripts/check-tools.mjs --shots /tmp/shots`. It lints for fixed colors and undefined tokens and renders every tool in light/dark × desktop/phone. Look at the screenshots of at least one tool per kind (grid, detail, dialog) and of the dashboard demo (`python3 scripts/build-demo.py /tmp/site`, then copy `images/` and `tools/` next to it).
5. **Design system artifact:** update `project/tokens.json` (and `components/bundle.css`/README when components changed) of https://claude.ai/artifact/J7wt6YkRKSU25Rg1sa4UC2 with the same values; the design canvas only if the layout itself changed.
6. Mention the change in the root `CLAUDE.md` only if a rule changed; push to `main`.

Rules that must survive any restyle: red (`--alert`) only for alerts/errors, no emoji, English Title Case UI, contrast of text tokens as documented in the design system README.
