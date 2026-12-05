// Recipe editor: every field saves as you type (one undo step per field while typing),
// ingredient rows (amount, unit, name, note; aliases, optional, whole, group behind "More"),
// steps with title, time and text. In the text, "@" opens an ingredient picker; the link is
// stored as [word](ing:id). Words that match an ingredient are offered as "Link Ingredient?"
// (link, pick one of several, or "Not an Ingredient"). Photo upload with 2:1 crop.

import { h, icon, iconButton, clear, nextId } from "./dom.js";
import { openPopover, closePopover, isOpen, toast } from "./popover.js";
import { openDialog, confirmInline, openCrop } from "./dialogs.js";
import { heroOf } from "./card.js";
import { t, getLang, num } from "../i18n.js";
import { checkFile, ACCEPT, MAX_FILE_MB } from "../data/store.js";
import { CATEGORIES, CATEGORY_LABELS, LEVELS, YIELD_UNITS, newIngredient, newStep, parseMinutes, vocabulary } from "../model/recipe.js";
import { amountInput, parseAmount, parseLine, parseNumber } from "../model/quantity.js";
import { UNIT_CODES, unitLabel, isKnownUnit } from "../model/units.js";
import { parseRefs, segmentStep, serialize, fold } from "../model/match.js";

const csv = (s) => s.split(",").map((x) => x.trim()).filter(Boolean);

export function mountEditor(app, root, id) {
  const { store } = app;
  let seen = "";               // JSON of the recipe as this editor last wrote or rendered it
  let writing = false;         // true while this editor's own change runs (store listeners fire inside)
  const R = () => app.ctl.recipe(id);

  /** Change this recipe. key: merge key for typing (one undo step per field). */
  function change(key, fn, code = "Edited {title}") {
    const r = R();
    if (!r) return;
    writing = true;
    try {
      app.ctl.edit({ code, vars: { title: r.title || t("Untitled Recipe") } }, (d) => {
        const x = d.recipes[id];
        fn(x, d);
        x.updated = new Date().toISOString();
      }, { merge: key ? `${id}:${key}` : undefined });
    } finally { writing = false; }
    seen = JSON.stringify(R());
  }

  // ── field builders ──
  const field = (label, control, { hint, cls = "" } = {}) => {
    if (!control.id) control.id = nextId("ml-f");
    return h("div", { class: `m-field ${cls}`.trim() }, h("label", { class: "m-label", for: control.id }, label), control, hint ? h("span", { class: "m-hint" }, hint) : null);
  };
  const text = (k, value, onInput, { multiline = false, placeholder = "", lang, attrs = {} } = {}) => {
    const el = h(multiline ? "textarea" : "input", { class: multiline ? "m-textarea" : "m-input", "data-k": k, placeholder, lang, autocomplete: "off", ...(multiline ? { rows: 3 } : { type: "text" }), ...attrs });
    el.value = value || "";
    el.addEventListener("input", () => onInput(el.value, el));
    return el;
  };
  const seg = (k, label, options, value, onPick) => h("div", { class: "m-seg", role: "group", "aria-label": label, "data-k": k },
    options.map(([v, l]) => h("button", { type: "button", "aria-pressed": String(value === v), onclick: (e) => {
      for (const b of e.currentTarget.parentNode.children) b.setAttribute("aria-pressed", String(b === e.currentTarget));
      onPick(v);
    } }, l)));
  const select = (k, options, value, onPick, label) => {
    const el = h("select", { class: "m-select", "data-k": k, "aria-label": label }, options.map(([v, l]) => h("option", { value: v, selected: v === value }, l)));
    el.addEventListener("change", () => onPick(el.value));
    return el;
  };

  // ── sections ──
  function basics(r) {
    const vocab = vocabulary(Object.values(app.ctl.book.recipes));
    const cuisineList = nextId("ml-cuisines");
    return h("section", { class: "m-card ml-esec", "aria-labelledby": "ml-e-basics" },
      h("h2", { class: "m-section-title", id: "ml-e-basics" }, t("General")),
      field(t("Title"), text("title", r.title, (v) => change("title", (x) => { x.title = v; }), { lang: r.lang, attrs: { "data-autofocus": r.title ? null : "" } })),
      field(t("Short Description"), text("description", r.description, (v) => change("description", (x) => { x.description = v; }), { multiline: true, lang: r.lang }), { hint: t("One sentence for the card.") }),
      h("div", { class: "ml-erow" },
        field(t("Recipe Language"), seg("lang", t("Recipe Language"), [["de", "Deutsch"], ["en", "English"]], r.lang, (v) => change(null, (x) => { x.lang = v; })),
          { hint: t("Used to recognize ingredients in the steps. The interface language is separate.") }),
        field(t("Category"), select("category", [["", t("No Category")], ...CATEGORIES.map((c) => [c, t(CATEGORY_LABELS[c])])], r.category, (v) => change(null, (x) => { x.category = v; }), t("Category")))),
      h("div", { class: "ml-erow" },
        field(t("Cuisine"), text("cuisine", r.cuisine, (v) => change("cuisine", (x) => { x.cuisine = v; }), { attrs: { list: cuisineList } })),
        h("datalist", { id: cuisineList }, vocab.cuisines.map((c) => h("option", { value: c }))),
        field(t("Main Ingredient"), text("main", r.mainIngredient, (v) => change("main", (x) => { x.mainIngredient = v; }), { lang: r.lang }))),
      field(t("Tags"), text("tags", r.tags.join(", "), (v) => change("tags", (x) => { x.tags = csv(v); }), { lang: r.lang, placeholder: getLang() === "de" ? "vegetarisch, schnell" : "vegetarian, quick" }), { hint: t("Separate with commas.") }),
      field(t("Source"), text("source", r.source, (v) => change("source", (x) => { x.source = v.trim(); }), { placeholder: t("Book, Person or Web Address") })));
  }

  function photo(r) {
    const fileIn = h("input", { type: "file", accept: ACCEPT, hidden: true });
    const status = h("p", { class: "m-hint", "aria-live": "polite" });
    async function take(file) {
      if (!file) return;
      const chk = await checkFile(file);
      if (!chk.ok) { status.textContent = chk.reason === "too-big" ? t("The file is larger than {n} MB.", { n: MAX_FILE_MB }) : t("Only JPEG, PNG or WebP photos."); return; }
      const blob = await openCrop(file);
      if (!blob) return;
      status.textContent = t("Uploading…");
      try {
        const meta = await app.data.uploadFile(blob, file.name || "photo.jpg");
        change(null, (x, d) => {
          const old = x.photo;
          d.files[meta.id] = { id: meta.id, name: meta.name, type: meta.type || "image/jpeg", size: meta.size };
          x.photo = meta.id;
          if (old && old !== meta.id && !Object.values(d.recipes).some((o) => o.photo === old)) delete d.files[old];
        }, "Changed the Photo of {title}");
        status.textContent = "";
        renderNow();
      } catch (err) {
        status.textContent = t("Upload failed: {msg}", { msg: t(err?.message || String(err)) });
      }
    }
    fileIn.addEventListener("change", () => { take(fileIn.files[0]); fileIn.value = ""; });
    const zone = h("div", { class: "ml-photozone" }, heroOf(app, r, { title: false, cls: "ml-ehero" }));
    zone.addEventListener("dragover", (e) => { e.preventDefault(); zone.dataset.over = ""; });
    zone.addEventListener("dragleave", () => delete zone.dataset.over);
    zone.addEventListener("drop", (e) => { e.preventDefault(); delete zone.dataset.over; take(e.dataTransfer.files[0]); });
    return h("section", { class: "m-card ml-esec", "aria-labelledby": "ml-e-photo" },
      h("h2", { class: "m-section-title", id: "ml-e-photo" }, t("Photo")),
      zone,
      h("div", { class: "ml-btnrow" },
        h("button", { type: "button", class: "m-pill", "data-k": "photo", onclick: () => fileIn.click() }, icon("crop"), r.photo ? t("Change Photo") : t("Add Photo")),
        r.photo ? h("button", { type: "button", class: "m-pill", onclick: () => { change(null, (x, d) => { const old = x.photo; x.photo = null; if (old && !Object.values(d.recipes).some((o) => o.photo === old)) delete d.files[old]; }, "Removed the Photo of {title}"); renderNow(); } }, icon("trash"), t("Remove Photo")) : null),
      h("p", { class: "m-hint" }, t("Drop a picture here or choose one. Without a photo the card shows the group's colors.")),
      status, fileIn);
  }

  function amounts(r) {
    const minutes = (k, label) => {
      const el = text(`time-${k}`, r.time[k] ? String(r.time[k]) : "", (v, inp) => {
        const m = parseMinutes(v);
        inp.toggleAttribute("aria-invalid", !!v.trim() && m == null);
        if (v.trim() && m == null) return;
        change(`time-${k}`, (x) => { x.time[k] = m; });
      }, { placeholder: k === "total" ? t("Prep + Cook") : "0", attrs: { inputmode: "text" } });
      return field(label, el, { hint: k === "prep" ? t("Minutes, or 1:30 or 1 h 30.") : null });
    };
    const yieldIn = text("yield", num(r.yield.amount, 2), (v, inp) => {
      const n = parseNumber(v);
      inp.toggleAttribute("aria-invalid", !(n > 0));
      if (n > 0) change("yield", (x) => { x.yield.amount = n; });
    }, { attrs: { inputmode: "decimal" } });
    const unitSel = select("yieldunit", Object.entries(YIELD_UNITS).map(([k, [, many]]) => [k, t(many)]), r.yield.unit, (v) => change(null, (x) => { x.yield.unit = v; }), t("Yield Unit"));
    return h("section", { class: "m-card ml-esec", "aria-labelledby": "ml-e-amounts" },
      h("h2", { class: "m-section-title", id: "ml-e-amounts" }, t("Yield and Times")),
      h("div", { class: "ml-erow" }, field(t("Makes"), h("div", { class: "ml-yield" }, yieldIn, unitSel), { hint: t("The amounts below are for this many.") })),
      h("div", { class: "ml-erow ml-erow3" }, minutes("prep", t("Prep")), minutes("cook", t("Cook")), minutes("total", t("Total"))),
      field(t("Difficulty"), seg("level", t("Difficulty"), [["easy", t(LEVELS.easy)], ["medium", t(LEVELS.medium)], ["hard", t(LEVELS.hard)], ["", t("Not Set")]], r.level, (v) => change(null, (x) => { x.level = v; }))));
  }

  // ── ingredients ──
  function unitOptions(current) {
    const lang = getLang();
    const opts = UNIT_CODES.map((c) => [c, c ? unitLabel(c, lang, 1) : t("No Unit")]);
    if (current && !isKnownUnit(current)) opts.push([current, current]);
    opts.push(["__other", t("Other…")]);
    return opts;
  }

  function ingRow(r, ing, i) {
    const k = (f) => `ing-${ing.id}-${f}`;
    const amount = text(k("amount"), amountInput(ing.amount, getLang()), () => {}, { placeholder: "–", attrs: { inputmode: "text", "aria-label": t("Amount"), size: 6 } });
    amount.addEventListener("change", () => {
      const v = amount.value.trim();
      const a = v ? parseAmount(v) : null;
      change(k("amount"), (x) => { const it = x.ingredients.find((y) => y.id === ing.id); if (it) it.amount = a; });
    });
    const unit = select(k("unit"), unitOptions(ing.unit), ing.unit, (v) => {
      if (v === "__other") { openOtherUnit(unit, ing); return; }
      change(null, (x) => { const it = x.ingredients.find((y) => y.id === ing.id); if (it) it.unit = v; });
    }, t("Unit"));
    const set = (f, fn) => (v) => change(k(f), (x) => { const it = x.ingredients.find((y) => y.id === ing.id); if (it) fn(it, v); });
    const name = text(k("name"), ing.name, set("name", (it, v) => { it.name = v; }), { lang: r.lang, placeholder: t("Ingredient"), attrs: { "aria-label": t("Ingredient") } });
    const note = text(k("note"), ing.note, set("note", (it, v) => { it.note = v; }), { lang: r.lang, placeholder: t("Note, e.g. Chopped"), attrs: { "aria-label": t("Note") } });
    const moreId = nextId("ml-more");
    const more = h("div", { class: "ml-ingmore", id: moreId, hidden: !store.get().openRows?.[ing.id] },
      field(t("Other Names"), text(k("aliases"), ing.aliases.join(", "), set("aliases", (it, v) => { it.aliases = csv(v); }), { lang: r.lang }), { hint: t("Words used for it in the steps, separated by commas.") }),
      field(t("Group"), text(k("group"), ing.group, set("group", (it, v) => { it.group = v.trim(); }), { lang: r.lang, placeholder: t("e.g. Dough, Sauce") })),
      h("div", { class: "ml-checks" },
        check(k("optional"), t("Optional"), ing.optional, (v) => change(null, (x) => { const it = x.ingredients.find((y) => y.id === ing.id); if (it) it.optional = v; })),
        check(k("whole"), t("Whole Items (Round to Whole Numbers)"), ing.whole, (v) => change(null, (x) => { const it = x.ingredients.find((y) => y.id === ing.id); if (it) it.whole = v; }))));
    const moreBtn = h("button", { type: "button", class: "m-circle", "data-size": "xs", "aria-expanded": String(!more.hidden), "aria-controls": moreId, "aria-label": t("More Fields"), title: t("More Fields"), "data-k": k("more"),
      onclick: (e) => { more.hidden = !more.hidden; e.currentTarget.setAttribute("aria-expanded", String(!more.hidden)); store.get().openRows = { ...(store.get().openRows || {}), [ing.id]: !more.hidden }; } }, icon("more", { cls: "" }));
    const del = iconButton("trash", t("Remove Ingredient"), () => {
      change(null, (x) => { x.ingredients = x.ingredients.filter((y) => y.id !== ing.id); }, "Removed an Ingredient from {title}");
      renderNow(); root.querySelector(`[data-k="ing-add"]`)?.focus();
    }, { size: "xs", cls: "ml-del" });
    return h("li", { class: "m-editrow ml-ingrow", "data-id": ing.id },
      moveButtons(i, r.ingredients.length, (to) => moveIng(i, to), t("Ingredient")),
      amount, unit, name, note, moreBtn, del, more);
  }
  function check(k, label, value, onChange) {
    const id = nextId("ml-c");
    const el = h("input", { type: "checkbox", id, "data-k": k, checked: value });
    el.addEventListener("change", () => onChange(el.checked));
    return h("label", { class: "ml-check", for: id }, el, label);
  }
  function openOtherUnit(sel, ing) {
    openDialog({ title: t("Other Unit"), content: (close) => {
      const inp = h("input", { class: "m-input", type: "text", value: isKnownUnit(ing.unit) ? "" : ing.unit, placeholder: "cm, Stange, Blatt", "data-autofocus": "" });
      const form = h("form", { class: "ml-dialogbody" }, field(t("Unit"), inp, { hint: t("Shown as written. Amounts still scale; it is not converted.") }),
        h("div", { class: "ml-dialogbar" }, h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: () => close() }, t("Cancel")), h("button", { type: "submit", class: "m-btn" }, t("Use Unit"))));
      form.addEventListener("submit", (e) => { e.preventDefault(); const v = inp.value.trim(); close(); change(null, (x) => { const it = x.ingredients.find((y) => y.id === ing.id); if (it) it.unit = v; }); renderNow(); });
      return form;
    }, onClose: () => { sel.value = R()?.ingredients.find((y) => y.id === ing.id)?.unit ?? ""; } });
  }
  function moveButtons(i, n, move, what) {
    return h("div", { class: "ml-move" },
      h("button", { type: "button", class: "ml-movebtn", disabled: i === 0, "aria-label": t("Move {what} Up", { what }), title: t("Move Up"), onclick: () => move(i - 1) }, icon("chevronUp", { cls: "" })),
      h("button", { type: "button", class: "ml-movebtn", disabled: i === n - 1, "aria-label": t("Move {what} Down", { what }), title: t("Move Down"), onclick: () => move(i + 1) }, icon("chevronDown", { cls: "" })));
  }
  function moveIng(from, to) {
    let movedId = null;
    change(null, (x) => { const [it] = x.ingredients.splice(from, 1); movedId = it.id; x.ingredients.splice(to, 0, it); }, "Reordered the Ingredients of {title}");
    renderNow();
    root.querySelector(`.ml-ingrow[data-id="${CSS.escape(movedId)}"] .ml-movebtn:not([disabled])`)?.focus();
  }
  function addIngredient(group) {
    let nid = null;
    change(null, (x) => { const last = x.ingredients[x.ingredients.length - 1]; const it = newIngredient({ group: group ?? last?.group ?? "" }); nid = it.id; x.ingredients.push(it); }, "Added an Ingredient to {title}");
    renderNow();
    root.querySelector(`[data-k="ing-${nid}-amount"]`)?.focus();
  }
  function pasteLines() {
    openDialog({ title: t("Paste Several Ingredients"), wide: true, content: (close) => {
      const ta = h("textarea", { class: "m-textarea ml-paste", rows: 9, "data-autofocus": "", placeholder: "200 g Mehl\n2–3 EL Olivenöl\n1 Prise Salz\nSoße:\n1 Dose Tomaten" });
      const form = h("form", { class: "ml-dialogbody" }, field(t("One Ingredient per Line"), ta, { hint: t("A line ending in a colon starts a group. Amount and unit are recognized; check them afterwards.") }),
        h("div", { class: "ml-dialogbar" }, h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: () => close() }, t("Cancel")), h("button", { type: "submit", class: "m-btn" }, t("Add Ingredients"))));
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        let group = R()?.ingredients.at(-1)?.group || "";
        const items = [];
        for (const raw of ta.value.split("\n")) {
          const line = raw.replace(/^[-*•\s]+/, "").trim();
          if (!line) continue;
          if (/:$/.test(line)) { group = line.slice(0, -1).trim(); continue; }
          const p = parseLine(line);
          if (p.name || p.amount) items.push(newIngredient({ ...p, group }));
        }
        close();
        if (!items.length) return;
        change(null, (x) => { x.ingredients.push(...items); }, "Added Ingredients to {title}");
        renderNow();
        toast(t("{n} Ingredients Added", { n: items.length }));
      });
      return form;
    } });
  }
  function ingredientsSection(r) {
    const rows = [];
    let lastGroup = null;
    r.ingredients.forEach((ing, i) => {
      if (ing.group !== lastGroup && (ing.group || lastGroup)) rows.push(h("li", { class: "ml-groupline", "aria-hidden": "true" }, ing.group || t("No Group")));
      lastGroup = ing.group;
      rows.push(ingRow(r, ing, i));
    });
    return h("section", { class: "m-card ml-esec", "aria-labelledby": "ml-e-ings" },
      h("h2", { class: "m-section-title", id: "ml-e-ings" }, t("Ingredients")),
      r.ingredients.length ? h("div", { class: "ml-inghdr", "aria-hidden": "true" }, h("span", {}), h("span", {}, t("Amount")), h("span", {}, t("Unit")), h("span", {}, t("Ingredient")), h("span", {}, t("Note"))) : null,
      h("ol", { class: "ml-ingrows" }, rows),
      r.ingredients.length ? null : h("p", { class: "m-hint" }, t("No ingredients yet.")),
      h("div", { class: "ml-btnrow" },
        h("button", { type: "button", class: "m-pill", "data-active": "", "data-k": "ing-add", onclick: () => addIngredient() }, icon("plus"), t("Add Ingredient")),
        h("button", { type: "button", class: "m-pill", onclick: () => addGroup() }, icon("layers"), t("Add Group")),
        h("button", { type: "button", class: "m-pill", onclick: () => pasteLines() }, icon("copy"), t("Paste Several"))),
      h("p", { class: "m-hint" }, t("Amounts like 1/2, 1½, 2–3 or “to taste” work. Fixed amounts (a pinch, to taste) never scale.")));
  }
  function addGroup() {
    openDialog({ title: t("Add Group"), content: (close) => {
      const inp = h("input", { class: "m-input", type: "text", "data-autofocus": "", lang: R()?.lang });
      const form = h("form", { class: "ml-dialogbody" }, field(t("Group Name"), inp, { hint: t("For example Dough, Filling or Topping. The next ingredient starts the group.") }),
        h("div", { class: "ml-dialogbar" }, h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: () => close() }, t("Cancel")), h("button", { type: "submit", class: "m-btn" }, t("Add Group"))));
      form.addEventListener("submit", (e) => { e.preventDefault(); const v = inp.value.trim(); close(); if (v) setTimeout(() => addIngredient(v)); });
      return form;
    } });
  }

  // ── steps ──
  function editableFor(r, st) {
    const ed = h("div", { class: "m-textarea ml-steptext", contenteditable: "true", role: "textbox", "aria-multiline": "true", "aria-label": t("Step Text"), "data-k": `step-${st.id}-text`, lang: r.lang, spellcheck: "true" });
    fillEditable(ed, r, st);
    ed.addEventListener("input", () => { onStepInput(ed, st.id); });
    ed.addEventListener("keydown", (e) => onStepKey(e, ed, st.id));
    ed.addEventListener("paste", (e) => { e.preventDefault(); const txt = e.clipboardData.getData("text/plain").replace(/\r/g, ""); document.execCommand("insertText", false, txt); });
    ed.addEventListener("blur", () => setTimeout(() => { if (!isOpen("mention")) return; if (!document.activeElement?.closest?.(".ml-mentions")) closePopover({ restoreFocus: false }); }, 120));
    return ed;
  }
  function fillEditable(ed, r, st) {
    const ids = new Set(r.ingredients.map((i) => i.id));
    const segs = segmentStep(st.text, r.ingredients, { lang: r.lang, noLink: st.noLink });
    const linked = new Set(parseRefs(st.text).filter((s) => s.ref && ids.has(s.ref)).map((s) => s.text + s.ref));
    clear(ed, segs.map((s) => {
      if (s.ref && !s.auto && linked.has(s.text + s.ref)) return mention(s.text, s.ref, r);
      if (s.ref || s.ambiguous) return h("span", { class: "m-suggest", title: t("Link Ingredient?") }, s.text);
      return document.createTextNode(s.text);
    }));
  }
  const mention = (word, ingId, r) => {
    const ing = r.ingredients.find((i) => i.id === ingId);
    return h("span", { class: "m-mention", contenteditable: "false", "data-ing": ingId, title: t("Linked to {name}", { name: ing?.name || "" }) }, word);
  };
  function readEditable(ed) {
    let out = "";
    const walk = (node) => {
      for (const n of node.childNodes) {
        if (n.nodeType === 3) out += n.nodeValue;
        else if (n.nodeType === 1 && n.classList.contains("m-mention")) out += `[${n.textContent.replace(/[[\]\n]/g, "")}](ing:${n.dataset.ing})`;
        else if (n.nodeName === "BR") out += "\n";
        else if (n.nodeType === 1) { if (/^(DIV|P)$/.test(n.nodeName) && out && !out.endsWith("\n")) out += "\n"; walk(n); }
      }
    };
    walk(ed);
    return out.replace(/\u00a0/g, " ");
  }
  function onStepInput(ed, sid) {
    const markup = readEditable(ed);
    change(`step-${sid}-text`, (x) => { const st = x.steps.find((s) => s.id === sid); if (st) st.text = markup; });
    renderSuggestions(sid);
    mentionCheck(ed, sid);
  }

  // "@" picker
  let mentionState = null;
  function mentionCheck(ed, sid) {
    const sel = window.getSelection();
    if (!sel.rangeCount || !sel.isCollapsed) return closeMention();
    const node = sel.anchorNode;
    if (!node || node.nodeType !== 3 || !ed.contains(node)) return closeMention();
    const before = node.nodeValue.slice(0, sel.anchorOffset);
    const m = /(^|[\s(])@([\p{L}\p{N}-]{0,24})$/u.exec(before);
    if (!m) return closeMention();
    const r = R();
    const q = fold(m[2]);
    const items = r.ingredients.filter((i) => i.name && (!q || fold(i.name).includes(q) || i.aliases.some((a) => fold(a).includes(q)))).slice(0, 8);
    mentionState = { ed, sid, node, start: sel.anchorOffset - m[2].length - 1, end: sel.anchorOffset, items, active: 0 };
    drawMention();
  }
  function drawMention() {
    const st = mentionState;
    const listId = "ml-mention-list";
    const content = () => h("div", { class: "ml-mentions" },
      h("div", { class: "m-pop-title" }, t("Link Ingredient")),
      st.items.length ? h("ul", { role: "listbox", id: listId, class: "ml-mentionlist", "aria-label": t("Ingredients") }, st.items.map((ing, i) => h("li", { role: "option", id: `${listId}-${i}`, "aria-selected": String(i === st.active), class: "m-item ml-menuitem",
        onmousedown: (e) => e.preventDefault(), onclick: () => pickMention(i) }, h("span", { class: "m-item-name" }, ing.name), ing.group ? h("span", { class: "m-item-state" }, ing.group) : null)))
        : h("p", { class: "m-pop-empty" }, t("No ingredient with that name.")));
    if (isOpen("mention")) {
      const box = document.querySelector(".ml-mentions");
      box?.replaceWith(content());
    } else openPopover({ id: "mention", anchor: st.ed, label: t("Link Ingredient"), role: "dialog", width: 280, sheet: false, focus: false, content, onClose: () => { mentionState = null; st.ed.removeAttribute("aria-activedescendant"); } });
    st.ed.setAttribute("aria-controls", listId);
    st.ed.setAttribute("aria-activedescendant", st.items.length ? `${listId}-${st.active}` : "");
  }
  function closeMention() { if (isOpen("mention")) closePopover({ restoreFocus: false }); mentionState = null; }
  function pickMention(i) {
    const st = mentionState;
    const ing = st?.items[i];
    if (!ing) return;
    const r = R();
    const { node, start, end, ed, sid } = st;
    const after = node.splitText(start);
    after.nodeValue = after.nodeValue.slice(end - start);
    const span = mention(ing.name, ing.id, r);
    const space = document.createTextNode(after.nodeValue.startsWith(" ") ? "" : " ");
    after.before(span, space);
    closeMention();
    ed.focus();
    const range = document.createRange();
    range.setStart(space.nodeValue ? space : after, space.nodeValue ? 1 : Math.min(1, after.nodeValue.length));
    range.collapse(true);
    const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
    onStepInput(ed, sid);
  }
  function onStepKey(e, ed) {
    if (!mentionState || !isOpen("mention")) return;
    const st = mentionState;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (!st.items.length) return; st.active = (st.active + (e.key === "ArrowDown" ? 1 : -1) + st.items.length) % st.items.length; drawMention(); }
    else if (e.key === "Enter" || e.key === "Tab") { if (st.items.length) { e.preventDefault(); pickMention(st.active); } }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeMention(); ed.focus(); }
  }

  // "Link Ingredient?" suggestions under each step
  function suggestionBox(r, st) {
    const box = h("div", { class: "ml-suggestions", "data-step": st.id, "aria-live": "polite" });
    fillSuggestions(box, r, st);
    return box;
  }
  function fillSuggestions(box, r, st) {
    const segs = segmentStep(st.text, r.ingredients, { lang: r.lang, noLink: st.noLink });
    const seenWords = new Set();
    const auto = [], ambiguous = [];
    for (const s of segs) {
      if (!((s.ref && s.auto) || s.ambiguous)) continue;
      const key = `${fold(s.text)}|${s.ref || s.ambiguous.join(",")}`;
      if (seenWords.has(key)) continue;
      seenWords.add(key);
      (s.ambiguous ? ambiguous : auto).push(s);
    }
    const name = (iid) => r.ingredients.find((i) => i.id === iid);
    const out = [];
    // words that fit several ingredients: pick one (until then they are not highlighted)
    for (const s of ambiguous) out.push(h("div", { class: "ml-suggest" },
      h("span", { class: "m-label" }, t("Link Ingredient?")),
      h("span", { class: "m-suggest", lang: r.lang }, `“${s.text}”`),
      s.ambiguous.map((iid) => { const ing = name(iid); return h("button", { type: "button", class: "m-pill", "data-active": "", title: t("Link to {name}", { name: ing?.name || "" }), onclick: () => linkWord(st.id, s.text, iid) }, icon("link"), [ing?.name, ing?.group || ing?.note].filter(Boolean).join(" · ")); }),
      h("button", { type: "button", class: "m-pill", onclick: () => notAnIngredient(st.id, s.text) }, t("Not an Ingredient"))));
    // words recognized automatically: already highlighted; link them for good or drop one
    if (auto.length) out.push(h("div", { class: "ml-suggest" },
      h("span", { class: "m-label" }, t("Recognized:")),
      auto.map((s) => h("span", { class: "m-chip ml-found", lang: r.lang, title: t("Linked to {name}", { name: name(s.ref)?.name || "" }) }, s.text,
        h("button", { type: "button", class: "ml-chipx", "aria-label": t("“{word}” Is Not an Ingredient", { word: s.text }), title: t("Not an Ingredient"), onclick: () => notAnIngredient(st.id, s.text) }, icon("x", { cls: "" })))),
      h("button", { type: "button", class: "m-pill", "data-active": "", title: t("Store these links so they stay when ingredients are renamed."), onclick: () => linkAll(st.id) }, icon("link"), t("Link All"))));
    clear(box, out);
  }
  function linkAll(sid) {
    change(null, (x) => {
      const st = x.steps.find((s) => s.id === sid);
      if (!st) return;
      const segs = segmentStep(st.text, x.ingredients, { lang: x.lang, noLink: st.noLink });
      st.text = serialize(segs.map((s) => (s.ref && s.auto ? { text: s.text, ref: s.ref } : s)));
    }, "Linked Ingredients in {title}");
    refreshStep(sid);
  }
  function renderSuggestions(sid) {
    const r = R(); const st = r?.steps.find((s) => s.id === sid);
    const box = root.querySelector(`.ml-suggestions[data-step="${CSS.escape(sid)}"]`);
    if (box && st) fillSuggestions(box, r, st);
  }
  /** Link every unlinked occurrence of this word to the ingredient. */
  function linkWord(sid, word, ingId) {
    change(null, (x) => {
      const st = x.steps.find((s) => s.id === sid);
      if (!st) return;
      const segs = segmentStep(st.text, x.ingredients, { lang: x.lang, noLink: st.noLink });
      st.text = serialize(segs.map((s) => ((s.auto || s.ambiguous) && fold(s.text) === fold(word) ? { text: s.text, ref: ingId } : s)));
    }, "Linked an Ingredient in {title}");
    refreshStep(sid);
  }
  function notAnIngredient(sid, word) {
    change(null, (x) => { const st = x.steps.find((s) => s.id === sid); if (st && !st.noLink.includes(word)) st.noLink.push(word); }, "Edited {title}");
    refreshStep(sid);
  }
  function refreshStep(sid) {
    const r = R(); const st = r?.steps.find((s) => s.id === sid);
    const ed = root.querySelector(`[data-k="step-${CSS.escape(sid)}-text"]`);
    if (!st || !ed) return;
    fillEditable(ed, r, st);
    renderSuggestions(sid);
  }

  function stepRow(r, st, i) {
    const k = (f) => `step-${st.id}-${f}`;
    const set = (f, fn) => (v, inp) => change(k(f), (x) => { const s = x.steps.find((y) => y.id === st.id); if (s) fn(s, v, inp); });
    const mins = text(k("minutes"), st.minutes ? String(st.minutes) : "", (v, inp) => {
      const m = parseMinutes(v);
      inp.toggleAttribute("aria-invalid", !!v.trim() && m == null);
      if (!v.trim() || m != null) set("minutes", (s) => { s.minutes = m; })(v);
    }, { placeholder: t("Min."), attrs: { "aria-label": t("Time for This Step"), size: 5 } });
    return h("li", { class: "m-editrow ml-steprow", "data-id": st.id },
      h("div", { class: "ml-stephead" },
        h("span", { class: "m-step-no", "aria-hidden": "true" }, String(i + 1)),
        text(k("title"), st.title, set("title", (s, v) => { s.title = v; }), { lang: r.lang, placeholder: t("Step Title (Optional)"), attrs: { "aria-label": t("Step {n} Title", { n: i + 1 }) } }),
        h("span", { class: "ml-mins" }, icon("clock"), mins),
        moveButtons(i, r.steps.length, (to) => moveStep(i, to), t("Step")),
        iconButton("trash", t("Remove Step {n}", { n: i + 1 }), (e) => {
          const btn = e.currentTarget;
          if (!st.text.trim() && !st.title.trim()) { removeStep(st.id); return; }
          confirmInline(btn, { text: t("Remove step {n}?", { n: i + 1 }), confirm: t("Remove"), onConfirm: () => removeStep(st.id) });
        }, { size: "xs", cls: "ml-del" })),
      editableFor(r, st),
      suggestionBox(r, st));
  }
  function moveStep(from, to) {
    let movedId = null;
    change(null, (x) => { const [s] = x.steps.splice(from, 1); movedId = s.id; x.steps.splice(to, 0, s); }, "Reordered the Steps of {title}");
    renderNow();
    root.querySelector(`.ml-steprow[data-id="${CSS.escape(movedId)}"] .ml-movebtn:not([disabled])`)?.focus();
  }
  function removeStep(sid) {
    change(null, (x) => { x.steps = x.steps.filter((s) => s.id !== sid); }, "Removed a Step from {title}");
    renderNow(); root.querySelector(`[data-k="step-add"]`)?.focus();
  }
  function addStep() {
    let nid = null;
    change(null, (x) => { const s = newStep(); nid = s.id; x.steps.push(s); }, "Added a Step to {title}");
    renderNow();
    root.querySelector(`[data-k="step-${nid}-text"]`)?.focus();
  }
  function stepsSection(r) {
    return h("section", { class: "m-card ml-esec", "aria-labelledby": "ml-e-steps" },
      h("h2", { class: "m-section-title", id: "ml-e-steps" }, t("Steps")),
      h("p", { class: "m-hint" }, t("Type @ to link an ingredient. Linked words show the scaled amount when cooking.")),
      h("ol", { class: "ml-steprows" }, r.steps.map((st, i) => stepRow(r, st, i))),
      h("div", { class: "ml-btnrow" }, h("button", { type: "button", class: "m-pill", "data-active": "", "data-k": "step-add", onclick: () => addStep() }, icon("plus"), t("Add Step"))));
  }

  function extras(r) {
    const nut = (key, label, unit) => {
      const el = text(`nut-${key}`, r.nutrition?.[key] != null ? num(r.nutrition[key], 1) : "", (v, inp) => {
        const n = v.trim() ? parseNumber(v) : null;
        inp.toggleAttribute("aria-invalid", !!v.trim() && n == null);
        if (v.trim() && n == null) return;
        change(`nut-${key}`, (x) => {
          const nu = x.nutrition || { kcal: null, protein: null, carbs: null, fat: null };
          nu[key] = n;
          x.nutrition = Object.values(nu).some((y) => y != null) ? nu : null;
        });
      }, { attrs: { inputmode: "decimal" } });
      return field(`${label}${unit ? ` (${unit})` : ""}`, el);
    };
    return h("section", { class: "m-card ml-esec", "aria-labelledby": "ml-e-notes" },
      h("h2", { class: "m-section-title", id: "ml-e-notes" }, t("Notes and Nutrition")),
      field(t("Notes"), text("notes", r.notes, (v) => change("notes", (x) => { x.notes = v; }), { multiline: true, lang: r.lang }), { hint: t("Tips, variations, storage.") }),
      h("div", { class: "m-label ml-subhead" }, t("Nutrition per Serving (Optional)")),
      h("div", { class: "ml-erow ml-erow4" }, nut("kcal", "kcal", ""), nut("protein", t("Protein"), "g"), nut("carbs", t("Carbs"), "g"), nut("fat", t("Fat"), "g")));
  }

  // ── page ──
  function render() {
    const r = R();
    closeMention();
    if (!r) { clear(root, h("div", { class: "m-card ml-state" }, h("div", { class: "m-empty" }, h("h2", { class: "m-dialog-title" }, t("Recipe Not Found")), h("a", { class: "m-btn", href: "#/" }, icon("arrowLeft"), t("All Recipes"))))); return; }
    seen = JSON.stringify(r);
    document.title = `${t("Edit")}: ${r.title || t("Untitled Recipe")} · Mace ${t("Meals")}`;
    const del = h("button", { type: "button", class: "m-pill ml-deletebtn" }, icon("trash"), t("Delete Recipe"));
    del.addEventListener("click", () => confirmInline(del, {
      text: t("Delete “{title}”? It stays in the backups, and Undo brings it back.", { title: r.title || t("Untitled Recipe") }),
      confirm: t("Delete"), onConfirm: () => app.deleteRecipe(id),
    }));
    clear(root, h("div", { class: "ml-editor" },
      h("div", { class: "ml-rtop" },
        h("a", { class: "m-pill ml-back", onclick: (e) => { if (isEmptyNew(R())) e.currentTarget.setAttribute("href", "#/"); }, href: `#/r/${encodeURIComponent(id)}` }, icon("arrowLeft"), t("Back to Recipe")),
        h("h1", { class: "ml-edittitle" }, t("Edit Recipe")),
        h("span", { class: "ml-flex" }),
        h("span", { class: "m-hint ml-autosave" }, t("Changes are saved automatically.")),
        h("a", { class: "m-btn ml-donebtn", onclick: (e) => { if (isEmptyNew(R())) e.currentTarget.setAttribute("href", "#/"); }, href: `#/r/${encodeURIComponent(id)}` }, icon("check"), t("Done"))),
      h("div", { class: "ml-ecols" },
        h("div", { class: "ml-ecol" }, basics(r), photo(r), amounts(r)),
        h("div", { class: "ml-ecol ml-ecolwide" }, ingredientsSection(r), stepsSection(r), extras(r),
          h("div", { class: "ml-btnrow ml-dangerrow" },
            h("button", { type: "button", class: "m-pill", onclick: () => app.duplicate(id) }, icon("copy"), t("Duplicate")), del)))));
  }
  function renderNow() {
    // keep the field with focus (and its caret) across a re-render
    const a = document.activeElement;
    const key = a?.dataset?.k || a?.closest?.("[data-k]")?.dataset.k;
    const caret = a && "selectionStart" in a ? [a.selectionStart, a.selectionEnd] : null;
    const y = window.scrollY;
    render();
    window.scrollTo({ top: y });
    if (key) {
      const el = root.querySelector(`[data-k="${CSS.escape(key)}"]`);
      if (el) { el.focus({ preventScroll: true }); if (caret && "setSelectionRange" in el) try { el.setSelectionRange(...caret); } catch { /* not a text field */ } }
    }
  }

  const unsub = store.subscribe((c) => {
    if (!c.has("rev") || writing) return;
    const r = R();
    if (!r) { render(); return; }
    // only re-render for changes this editor did not make itself (undo, redo, someone else)
    if (JSON.stringify(r) !== seen) renderNow();
  });
  render();
  window.scrollTo({ top: 0 });
  if (!R()?.title) root.querySelector('[data-k="title"]')?.focus();
  return {
    destroy() {
      unsub(); closeMention();
      // a new recipe left without anything in it is not kept
      const r = R();
      if (isEmptyNew(r)) app.ctl.edit({ code: "Discarded an Empty Recipe", vars: {} }, (d) => { delete d.recipes[id]; });
    },
  };
}

/** A recipe with nothing in it yet; leaving the editor discards it. */
const isEmptyNew = (r) => !!r && !r.title.trim() && !r.ingredients.length && !r.steps.length && !r.photo;
