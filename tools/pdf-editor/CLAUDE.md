# CLAUDE.md · PDF Editor

Loaded when you work in `tools/pdf-editor/`. Repo-wide rules (tokens only from `tools/design`, UI text English + German dictionary, tool title "Mace PDF" as a literal, relative paths, `node scripts/check-tools.mjs` before pushing) are in the root `CLAUDE.md`.

Browser PDF editor, class prefix `pe-`, localStorage prefix `pe-`. Everything runs in the browser with pdf-lib (write) and pdf.js (render, read text); files never leave the device. Only Office/ODF → PDF and certificate signatures go to an **optional** Stirling-PDF backend. Dashboard card "PDF Editor" (group Media, name kept so favorites survive), `href: /tools/pdf-editor/index.html`.

## Structure

- `index.html` (pre-paint theme, `tokens.css`, `bundle.css`, `css/pe.css`, `js/main.js`, `?v=` = `VERSION`).
- `js/main.js`: the `app` object: working document with undo/redo (`commit(next, label, {merge})`, steps with the same merge key within 1.5 s are one step), `addFiles` (phone warning above 50 MB, no hard limit; waits for a pending backend status before converting Office files; a single PDF opens directly), `combine`, `exportBytes`/`download`, `connectBackend`, global Ctrl+Z/Ctrl+Y, drop anywhere, `beforeunload` guard (not in mock).
- Sections (tabs in `js/ui/header.js` `TABS`): `files.js` (drop zone, reorderable list, Combine with Page Size A4/Letter/Fit, Orientation, Margin), `pages.js` (thumbnail grid: select, drag/Alt+arrows, rotate, duplicate, delete, extract range "Download as PDF" / "Keep Only These"; phones: grid + bottom sheet), `editor.js` (one page large: fill fields, place fields, text, image, signature, stamp, Replace Text), `convert.js` ("Convert & Sign": Office → PDF, certificate signature).
- Pure model (unit tested, no DOM): `js/model/pages.js` (page ops, `parseRange`), `history.js`, `geometry.js` (view space ⇄ PDF space), `forms.js` (field model, names, problems), `items.js` (text/image/cover objects), `classify.js` (file type by content), `exif.js`, `text.js` (WinAnsi sanitize, wrap, paginate, paper sizes).
- PDF: `js/pdf/lib.js` (loads pdf-lib), `make.js` (image/text → PDF), `inspect.js` (page boxes, AcroForm fields; `err.code` `encrypted|broken`), `export.js` (the whole document → bytes + warnings), `render.js` (pdf.js: `renderInto`, `textRuns`, thumbnail budget), `sample.js` (self-made 3-page form PDF for mock and tests).
- Data: `js/data/backend.js` (Stirling / mock / disabled behind one interface), `sources.js` (registry of files, PDF sources, images, converted files).
- Edit layout: `main.js` mirrors the tab on `body[data-tab]`; above 760px `body[data-tab="edit"]` fills the window (no page scrollbar), `.pe-editmain` and `.pe-editpanel` scroll on their own (thin scrollbar), and the page view is sized to the stage with a container query (`cqw`/`cqh`). Phones keep normal page scrolling.
- Properties pane: the panel is not rebuilt while one of its inputs has focus (caret stays), so handlers read the current object with `findObj(id)`, never the object the panel was built from; `syncPanel()` updates the other X/Y/Width/Height inputs (`data-rect`). Position/size inputs apply on `input` (live) and merge into one undo step per object (`rect:<id>`).
- Small UI helpers: `ui/dom.js`, `ui/popover.js` (shared popover with prefix `pe`), `ui/snack.js` (undo snackbar, `.m-snack` from `bundle.css`), `ui/reorder.js` (Pointer Events reorder), `ui/sigpad.js` (signature pad/upload, stamp presets).

## Data model

Working document, one snapshot per history step:
`{ files: [file ids], pages: [{ key, src, index, rot }], fields: [...], items: [...], values: {}, title }`.

- `pages[].src` is a source PDF id from the registry, `index` the page in it, `rot` extra rotation (0/90/180/270). Images and text files become one-page-per-file PDFs when added/combined (`sourceFor`, cached per settings).
- Geometry: fields and items store `rect {x,y,w,h}` in **view space** = points, origin top left, after the page's rotation (`/Rotate` + `rot`). `geometry.js` converts; `uprightAnchor` gives the view's bottom-left corner in PDF space plus the rotation. pdf-lib's widget `rotate` turns the rectangle around (x, y), so new fields get the upright anchor and the shown width/height (`at()` in `export.js`).
- `fields`: new form fields `{ id, pageKey, type: text|checkbox|dropdown|radio|button, name, rect, required, options, ... }`. Existing fields are read from the source (`inspectPdf`), their typed values live in `values` under `valueKey(src, name)` = `` `${src}\0${name}` ``.
- `items`: `{ id, type: "text"|"image"|"cover", pageKey, rect, ... }`; text includes stamps (`stamp: true`, border in ink colour), image includes signatures; `cover` = Replace Text (white box + new text).

## Export (`exportPdf`)

Values are filled into fresh copies of each source PDF, `form.updateFieldAppearances()`, then the pages are copied in document order. The AcroForm is rebuilt: the top-most parent of every widget on the copied pages is collected, duplicate names from different sources are renamed `name_2`, DA/DR/Q come from the first source (`PDFObjectCopier`). Then new fields, items and rotations are applied. Warnings (e.g. characters replaced by "?") come back to the UI.

## Limits (say so honestly in the UI, never promise more)

- Fonts: only pdf-lib's standard fonts (WinAnsi; German umlauts and ß work). Other characters become "?" with a warning. fontkit is deliberately not bundled.
- Replace Text covers the original with a white box and writes new Helvetica text over it. **The original text stays in the file** (searchable, copyable); the UI says so. Only horizontal text runs are offered (`textRuns`). Real text replacement in content streams is not reliable and not attempted.
- Encrypted PDFs (`encrypted`) and broken ones are refused with a message.
- pdf.js cmaps are not shipped: rare CJK PDFs without embedded fonts may render with missing glyphs (export is unaffected).
- Large files: thumbnails render lazily (IntersectionObserver `rootMargin 500px`, queue of 2), at most `THUMB_BUDGET` (80) canvases are kept, older ones are cleared and redrawn on scroll. No size limit; phones warn above 50 MB.
- Delete/overwrite never asks: it acts and shows the undo snackbar. Undo/redo covers the document, not the added-file list order outside a commit.

## Backend (Stirling-PDF, optional)

Compose service `stirling-pdf` under profile `pdf` (`docker compose --profile pdf up -d stirling-pdf`), image pinned by `STIRLING_VERSION` (3.5.0), data in `./stirling-data` (gitignored). The gateway proxies `/pdf/*` to `STIRLING_UPSTREAM`, so the address in the tool is `/pdf` (same origin, no CORS). The address and an optional API key live only in localStorage `pe-backend-url` / `pe-backend-key` (Avatar › "PDF Backend (Stirling-PDF)"), never in `config.json`. Without a backend the Convert & Sign functions are disabled with a hint; on the Pages demo (`config.json` `{"demo": true}`) the backend is always off.

**Verified on 2026-12-07 against Stirling-PDF 3.5.0** (container `stirlingtools/stirling-pdf:latest` = 3.5.0, direct and through the Caddy gateway; endpoint details in the comment at the top of `js/data/backend.js`):

- `GET /api/v1/info/status` → `{"version":"3.5.0","status":"UP"}`.
- `POST /api/v1/convert/file/pdf` (`fileInput`) converts DOCX and RTF (LibreOffice inside the image; other Office/ODF formats go the same way, not each tested).
- `POST /api/v1/security/cert-sign` needs `certType` (`PKCS12` with `p12File` + `password`, or `PEM` with `certFile` + `privateKeyFile`), `showSignature` **and** `showLogo` (without `showLogo` Stirling answers "Invalid Argument"). Both cert types signed; the result validated as a valid signature covering the whole document (chain untrusted with a self-signed test certificate, as expected).
- Errors are JSON `{status, title, detail}`; a wrong password is 400 "the PKCS12 keystore password is incorrect or missing". The tool shows `detail || message || error || title`.
- CORS: without `SYSTEM_CORSALLOWEDORIGINS` Stirling reflects any origin; with it set, other origins get 403. Through the gateway a same-origin request works, a foreign origin gets 403.
- **Not yet tested:** Stirling with login enabled (`STIRLING_LOGIN=true`) and the `X-API-KEY` header; HTTPS via `tailscale serve`; very large Office files (timeout 180 s).

Certificate, key and password stay in memory only (never stored, cleared after signing). Recheck the backend functions in the tool before raising `STIRLING_VERSION`.

## Vendor libraries (`vendor/`, fixed files, no CDN)

| Library | Version | License | Files |
|---|---|---|---|
| pdf-lib | 1.17.1 | MIT (`vendor/pdf-lib/LICENSE.md`) | `pdf-lib.esm.min.js` |
| pdfjs-dist (Mozilla pdf.js) | 6.5.438 | Apache-2.0 (`vendor/pdfjs/LICENSE`) | `pdf.min.mjs`, `pdf.worker.min.mjs` |
| pdf.js standard fonts | with 6.5.438 | Foxit/PDFium (BSD-3, `LICENSE_FOXIT`), Liberation (Red Hat Liberation font license, `LICENSE_LIBERATION`) | `vendor/pdfjs/standard_fonts/` |
| pdf.js decoders (wasm) | with 6.5.438 | OpenJPEG (BSD-2), jbig2/PDFium (BSD-3), qcms (MIT); licenses in `vendor/pdfjs/wasm/` | `openjpeg.wasm`, `jbig2.wasm`, `qcms_bg.wasm` |

Left out: cmaps, the quickjs wasm (scripting), fontkit. To update: replace the files from the npm packages, keep relative paths (`render.js` sets `workerSrc`, `standardFontDataUrl`, `wasmUrl`), run all tests. `check-tools.mjs` skips `vendor/` in its lint (`walk()`).

## Tests

```bash
node --test tools/pdf-editor/tests/*.test.mjs                        # model, export round trips, dictionary
NODE_PATH=$(npm root -g) node tools/pdf-editor/tests/e2e.mjs          # Playwright run through all four tabs (mock)
NODE_PATH=$(npm root -g) node scripts/check-tools.mjs pdf-editor --shots /tmp/shots
```

Test PDFs and images are generated in the tests (`sample.js`, a zlib PNG in `e2e.mjs`); no external files. Mock: `?mock=1` loads the sample; `&state=empty|loading|offline` for the backend states. `tests/` is removed from the Pages site.

## Version

`js/version.js` (`VERSION`, pre-launch 0.MINOR.PATCH, history in its comment), shown bottom right (`.pe-verbadge`, hidden on phones). Bump it with every change to the tool and keep the `?v=` in `index.html` in step.

## Header logo

The header logo is `launcherLogo()` from `tools/shared/launcher.js`: it opens the tool overview (Dashboard tile, favorites, all tools, list from the dashboard's `np-apps`). There is no separate Home/Back-to-Dashboard button; do not add one.
