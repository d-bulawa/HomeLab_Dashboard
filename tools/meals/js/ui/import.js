// Import a recipe: from a web page (the meals server fetches it; browsers cannot read other
// sites because of CORS) or from pasted text or page source. Most recipe sites carry a
// schema.org Recipe (JSON-LD); without one, the page text is read like pasted text. A preview
// shows what was found; "Create Recipe" adds it and opens the editor to check it. The photo
// of the page is fetched through the server too and cropped to 2:1 in the middle.
// In local mode and without the server's web import only pasting is offered.

import { h, icon, clear, nextId } from "./dom.js";
import { toast } from "./popover.js";
import { openDialog } from "./dialogs.js";
import { t, tn, getLang } from "../i18n.js";
import { fromHtml, fromText, looksLikeHtml } from "../model/importer.js";
import { originalText } from "../model/quantity.js";
import { CATEGORY_LABELS } from "../model/recipe.js";
import { loadImage, cropWide } from "../data/images.js";

export function openImport(app) {
  const canWeb = typeof app.data?.importPage === "function" && app.health?.webImport !== false;
  let mode = canWeb ? "web" : "paste";
  let found = null; // { recipe, imageUrl, found }
  let busy = false;

  const urlId = nextId("ml-imp"), pasteId = nextId("ml-imp");
  const url = h("input", { id: urlId, class: "m-input", type: "url", inputmode: "url", autocomplete: "off", spellcheck: "false", placeholder: "https://…", "data-autofocus": "" });
  const paste = h("textarea", { id: pasteId, class: "m-textarea ml-paste", rows: "9", spellcheck: "false", placeholder: t("Title\n\nIngredients\n200 g flour\n2 eggs\n\nInstructions\nMix everything …") });
  const status = h("div", { class: "ml-importstatus", "aria-live": "polite" });
  const usePhoto = h("input", { type: "checkbox", checked: true });
  const readBtn = h("button", { type: "submit", class: "m-btn", "data-variant": "ghost" });
  const go = h("button", { type: "button", class: "m-btn", disabled: true }, icon("plus"), t("Create Recipe"));
  const tabs = h("div", { class: "m-seg ml-dialogtabs", role: "group", "aria-label": t("Import From") });
  const pane = h("form", { class: "ml-importpane" });

  function renderTabs() {
    clear(tabs, [["web", "From a Web Page"], ["paste", "Paste Text or Page Source"]].map(([k, label]) => h("button", { type: "button", "aria-pressed": String(mode === k),
      onclick: () => { mode = k; found = null; renderTabs(); renderPane(); renderFound(); (k === "web" ? url : paste).focus(); } }, t(label))));
  }
  function renderPane() {
    clear(readBtn, icon(mode === "web" ? "globe" : "list"), mode === "web" ? t("Load Page") : t("Read Recipe"));
    if (mode === "web") {
      clear(pane, canWeb
        ? [h("div", { class: "m-field" }, h("label", { class: "m-label", for: urlId }, t("Address of the Recipe")), url,
            h("span", { class: "m-hint" }, t("The meals server loads the page. Only public websites; addresses in your network are refused."))),
          h("div", { class: "ml-btnrow" }, readBtn)]
        : h("div", { class: "m-notice" }, h("span", {}, app.local
          ? t("This version stores everything in the browser and has no server that could load web pages. Open the recipe, copy its text or the page source (Ctrl+U) and paste it.")
          : t("Web import is switched off on the meals server. Copy the recipe text or the page source and paste it."))));
    } else {
      clear(pane,
        h("div", { class: "m-field" }, h("label", { class: "m-label", for: pasteId }, t("Recipe Text or Page Source")), paste,
          h("span", { class: "m-hint" }, t("Headings such as “Ingredients” and “Instructions” help. Page source (Ctrl+U on the recipe page) finds the most."))),
        h("div", { class: "ml-btnrow" }, readBtn));
    }
  }

  function renderFound() {
    go.disabled = !found || busy;
    if (!found) { clear(status); return; }
    const r = found.recipe;
    const empty = !r.ingredients.length && !r.steps.length;
    clear(status,
      empty
        ? h("div", { class: "m-notice", "data-level": "warn", role: "alert" }, h("span", {}, h("b", {}, t("No recipe found.")), " ",
          mode === "web" ? t("This page has no recipe data. Copy the recipe text and paste it instead.") : t("Put the ingredients and the steps on separate lines, ideally under the headings “Ingredients” and “Instructions”.")))
        : h("div", { class: "m-card ml-preview" },
          h("div", { class: "ml-previewhead" },
            h("b", { lang: r.lang }, r.title || t("Untitled Recipe")),
            h("span", { class: "m-tag", "data-accent": "" }, found.found === "schema" ? t("Recipe Data Found") : t("Read from Text"))),
          h("p", { class: "m-hint" }, [tn(r.ingredients.length, "{n} Ingredient", "{n} Ingredients"), tn(r.steps.length, "{n} Step", "{n} Steps"),
            r.category ? t(CATEGORY_LABELS[r.category]) : null, r.lang === "de" ? t("German") : t("English")].filter(Boolean).join(" · ")),
          h("ul", { class: "ml-previewlist", lang: r.lang }, r.ingredients.slice(0, 6).map((i) => h("li", {}, [i.amount || i.unit ? originalText(i, getLang()) : "", i.name].filter(Boolean).join(" "))),
            r.ingredients.length > 6 ? h("li", { class: "m-hint" }, t("and {n} more", { n: r.ingredients.length - 6 })) : null),
          found.imageUrl && typeof app.data.importImage === "function" ? h("label", { class: "ml-check" }, usePhoto, t("Use the Photo of the Page")) : null),
      empty ? null : h("p", { class: "m-hint" }, t("The editor opens next so you can check amounts, units and ingredient links.")));
    go.disabled = empty || busy;
  }

  async function read() {
    if (busy) return;
    found = null;
    if (mode === "web") {
      const u = url.value.trim();
      if (!/^https?:\/\/[^\s]+\.[^\s]+/i.test(u)) { url.setAttribute("aria-invalid", "true"); clear(status, h("div", { class: "m-notice", "data-level": "error", role: "alert" }, h("span", {}, t("Enter a web address starting with https://.")))); url.focus(); return; }
      url.removeAttribute("aria-invalid");
      busy = true; readBtn.disabled = true;
      clear(status, h("p", { class: "m-hint" }, t("Loading the page…")));
      try {
        const res = await app.data.importPage(u);
        found = fromHtml(res.html, { url: res.url || u });
      } catch (err) {
        clear(status, h("div", { class: "m-notice", "data-level": "error", role: "alert" }, h("span", {}, h("b", {}, t("Could not load the page.")), " ", t(err?.message || String(err)))));
        return;
      } finally { busy = false; readBtn.disabled = false; go.disabled = true; }
    } else {
      const text = paste.value;
      if (!text.trim()) { paste.focus(); return; }
      found = looksLikeHtml(text) ? fromHtml(text) : { ...fromText(text), imageUrl: "", found: "text" };
      if (found.found === "schema" && !canWeb) found.imageUrl = "";
    }
    renderFound();
  }

  pane.addEventListener("submit", (e) => { e.preventDefault(); read(); });

  async function create(close) {
    if (!found) return;
    busy = true; go.disabled = true;
    const r = structuredClone(found.recipe);
    let photo = null;
    if (found.imageUrl && usePhoto.checked && typeof app.data.importImage === "function") {
      clear(status, h("p", { class: "m-hint" }, t("Loading the photo…")));
      try {
        const blob = await app.data.importImage(found.imageUrl);
        const { img, url: objUrl } = await loadImage(blob);
        const w = img.naturalWidth, hgt = img.naturalHeight;
        const sw = Math.min(w, hgt * 2), sh = sw / 2;
        const out = await cropWide(img, { sx: (w - sw) / 2, sy: (hgt - sh) / 2, sw, sh });
        URL.revokeObjectURL(objUrl);
        photo = await app.data.uploadFile(out, "photo.jpg");
      } catch {
        toast(t("The photo could not be loaded. The recipe is imported without it."), { error: true });
      }
    }
    app.ctl.edit({ code: "Imported {title}", vars: { title: r.title || t("Untitled Recipe") } }, (d) => {
      if (photo) { d.files[photo.id] = { id: photo.id, name: photo.name, type: photo.type, size: photo.size }; r.photo = photo.id; }
      d.recipes[r.id] = r;
    });
    busy = false;
    close();
    location.hash = `#/r/${encodeURIComponent(r.id)}/edit`;
    toast(t("Recipe imported. Check it and select Done."));
  }

  renderTabs(); renderPane();
  openDialog({
    title: t("Import Recipe"), wide: true,
    content: (close) => {
      go.addEventListener("click", () => create(close));
      return [
        h("div", { class: "ml-dialogbody" }, tabs, pane, status),
        h("div", { class: "ml-dialogbar" }, h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: () => close() }, t("Cancel")), go),
      ];
    },
  });
  (mode === "web" ? url : paste).focus();
  return { lang: getLang() };
}
