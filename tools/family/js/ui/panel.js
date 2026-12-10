// Detail panel: right side on desktop, bottom sheet on phones. View mode shows only
// fields that have values; edit mode saves every field on change (autosave).

import { h, icon, iconButton, clear, isPhone, nextId } from "./dom.js";
import { relationTag } from "../model/kinship.js";
import { translateText } from "../model/glossary.js";
import { confirmInline, openCrop, openLightbox } from "./dialogs.js";
import { field, input, textarea, select, dateInput, keyDate } from "./forms.js";
import { attachmentsSection, attachmentImages } from "./attachments.js";
import { immichSection } from "./immich-ui.js";
import { photo } from "./person.js";
import { t, getLang, formatStamp } from "../i18n.js";
import {
  displayName, fullName, firstName, genderOf, GENDERS, isDeceased, partnersOf, childrenOf, parentsOf, siblingsOf, stepParentsOf,
  anomaliesOf, updatePerson, deletePerson, removeUnion, unlinkChild, setChildRel, multipleBirthOf, UNION_KINDS, CHILD_RELS,
} from "../model/model.js";
import { formatDate, formatYear, isDate, age, today, yearOf } from "../model/dates.js";
import { aroundBirth } from "../model/events.js";
import { genderedLabel } from "../model/focus.js";
import { checkFile } from "../data/store.js";

export const GENDER_LABEL = { female: "Female", male: "Male", diverse: "Diverse" };
const KIND = { married: "Married", partner: "Partners", divorced: "Divorced", separated: "Separated", unknown: "Unknown" };
const REL = { biological: "Biological", adopted: "Adopted", foster: "Foster", step: "Step" };

export function mountPanel(app, root) {
  const { store } = app;
  const panel = h("aside", { class: "m-panel fam-panel", "aria-labelledby": "fam-panel-name", tabindex: "-1" });
  clear(root, panel); // remount (language change) replaces the old panel
  let lastId = null;

  function render() {
    const s = store.get();
    const p = s.selected && app.ctl?.tree?.people[s.selected];
    root.classList.toggle("is-open", !!(s.panel && p));
    document.body.classList.toggle("fam-panel-open", !!(s.panel && p));
    if (!s.panel || !p) { clear(panel); lastId = null; return; }
    const keepScroll = lastId === p.id ? panel.querySelector(".m-panel-body")?.scrollTop : 0;
    // keep keyboard focus across re-renders: by data-k, else by position among focusable controls
    const FOCUSABLE = "button, input, select, textarea, a[href], [tabindex='0']";
    const ae = document.activeElement?.closest?.(".fam-panel") ? document.activeElement : null;
    const activeKey = ae?.dataset.k || null;
    const activeIdx = ae && !activeKey && lastId === p.id ? [...panel.querySelectorAll(FOCUSABLE)].indexOf(ae) : -1;
    const edit = s.panelMode === "edit" && !app.readOnly;
    panel.classList.toggle("m-sheet", isPhone());
    clear(panel,
      isPhone() ? h("button", { type: "button", class: "fam-grip", "aria-label": t("Resize Details"), onclick: toggleSheet }, h("span", { class: "m-sheet-grip" })) : null,
      head(p, edit),
      h("div", { class: "m-panel-body" }, edit ? editBody(p) : viewBody(p)),
      bar(p, edit));
    const body = panel.querySelector(".m-panel-body");
    if (body) body.scrollTop = keepScroll || 0;
    if (activeKey) panel.querySelector(`[data-k="${CSS.escape(activeKey)}"]`)?.focus({ preventScroll: true });
    else if (activeIdx >= 0) panel.querySelectorAll(FOCUSABLE)[activeIdx]?.focus({ preventScroll: true });
    lastId = p.id;
  }

  function toggleSheet() { root.classList.toggle("is-full"); }

  // An uncropped original kept by 0.16-0.19 goes with the next photo change (file entry dropped if nobody else uses it).
  function dropOriginal(d, pid) {
    const o = d.people[pid]?.photoOriginal;
    if (!o) return;
    const used = Object.values(d.people).some((q) => q.id !== pid && (q.photo === o || q.photoOriginal === o || q.attachments?.includes(o) || q.photos?.includes(o)));
    if (!used) delete d.files[o];
  }

  // The profile photo; with a photo it opens the 640 px crop (an uncropped original from 0.16-0.19 is no longer shown),
  // as the first picture of a gallery that continues with the person's image attachments.
  function photoButton(p) {
    const img = photo(app.ctl, p, { cls: "m-panel-photo" });
    if (!p.photo) return img;
    const id = p.photo;
    return h("button", { type: "button", class: "fam-photobtn", "aria-label": t("Show the Photo of {name}", { name: fullName(p) }), title: t("Show Full Size"),
      onclick: () => {
        const more = attachmentImages(app, p);
        openLightbox([{ kind: "image", title: fullName(p), sub: t("Profile Photo"), load: () => app.ctl.files.get(id) }, ...more], 0,
          { title: more.length ? t("Photos") : t("Profile Photo") });
      } }, img);
  }

  // ── head ──
  function head(p, edit) {
    const home = app.ctl?.tree.meta.homeId === p.id;
    const rel = relationTag(app.ctl.ix, app.ctl?.tree.meta.homeId, p.id);
    const tags = [home ? h("span", { class: "m-tag", "data-accent": "" }, t("Home Person")) : rel ? h("span", { class: "m-tag" }, t(rel)) : null,
      p.private ? h("span", { class: "m-tag" }, icon("lock", { size: 11 }), t("Private")) : null,
      ...(p.tags || []).map((x) => h("span", { class: "m-tag" }, x))];
    // one button left of the close button: Edit, or Done while editing
    const modeBtn = app.readOnly ? null : h("button", { type: "button", class: "m-pill fam-modebtn", "data-k": edit ? "mode-view" : "mode-edit", "aria-pressed": String(edit),
      onclick: () => store.set({ panelMode: edit ? "view" : "edit" }) }, icon(edit ? "check" : "pencil", { size: 13 }), edit ? t("Done") : t("Edit"));
    return h("div", { class: "m-panel-head fam-panelhead" },
      photoButton(p),
      h("div", { class: "fam-headtext" },
        h("h2", { class: "m-panel-name", id: "fam-panel-name" }, fullName(p)),
        h("div", { class: "fam-tags" }, tags)),
      h("div", { class: "fam-headactions" }, modeBtn, iconButton("x", t("Close Details"), () => app.closePanel(), { size: "xs", cls: "fam-close" })));
  }

  // ── view ──
  function viewBody(p) {
    const lang = getLang();
    const out = [];
    const facts = [];
    const fact = (label, value) => { if (value) facts.push(h("dt", {}, label), h("dd", {}, value)); };
    const b = p.birth || {}, d = p.death || {};
    // free text shown in the UI language where the word list knows it; the original as a tooltip
    const tr = (v, kind) => {
      const x = translateText(v, lang, kind, genderOf(p));
      return x && x !== v ? h("span", { title: v }, x) : v;
    };
    const join = (...parts) => { const xs = parts.filter(Boolean); return xs.length ? h("span", {}, ...xs.flatMap((x, i) => (i ? [", ", x] : [x]))) : ""; };
    fact(t("Born"), join(isDate(b.date) ? formatDate(b.date, lang) : "", tr(b.place, "place")));
    if (isDeceased(p)) {
      const a = isDate(b.date) && isDate(d.date) ? age(b.date, d.date) : null;
      const died = join(isDate(d.date) ? formatDate(d.date, lang) : t("yes, date unknown"), tr(d.place, "place"));
      fact(t("Died"), a ? h("span", {}, died, h("small", {}, ` · ${a.approx ? t("aged about {n}", { n: a.years }) : t("aged {n}", { n: a.years })}`)) : died);
    } else if (isDate(b.date)) {
      const a = age(b.date, today());
      if (a) fact(t("Age"), a.approx ? t("about {n}", { n: a.years }) : String(a.years));
    }
    if (isDeceased(p)) fact(t("Cause of Death"), tr(d.cause, "cause"));
    if (p.birthName && p.birthName !== p.surname) fact(t("Birth Name"), p.birthName);
    fact(t("Nickname"), p.nickname);
    fact(t("Gender"), genderOf(p) ? t(GENDER_LABEL[genderOf(p)]) : p.gender);
    fact(t("Occupation"), tr(p.occupation, "occupation"));
    fact(t("Lives In"), isDeceased(p) ? "" : tr(p.residence, "place"));
    fact(t("Lived In"), isDeceased(p) ? tr(p.residence, "place") : "");
    const mb = multipleBirthOf(app.ctl.ix, p.id);
    if (mb.length) fact(mb.length === 1 ? t("Twin of") : t("Multiple Birth with"), mb.map((id) => displayName(app.ctl?.tree.people[id])).join(", "));
    fact(t("Notes"), p.notes ? h("span", { class: "fam-notes" }, p.notes) : "");
    if (facts.length) out.push(section(t("Details"), h("dl", { class: "m-facts" }, facts)));

    const hints = anomaliesOf(app.ctl.ix, p.id);
    if (hints.length) out.push(h("div", { class: "fam-hints" }, hints.map((x) => h("div", { class: "m-notice", "data-level": "warn" }, h("span", {}, h("b", {}, t("Please check: ")), t(x.code, x.vars))))));

    const hist = aroundBirth(b.date, isDeceased(p) ? (d.date || true) : null, lang);
    if (hist.items.length) {
      const items = hist.items.map((x) => {
        const when = x.when.from != null ? `${x.when.from}–${x.when.to}` : whenText(x.when, lang);
        const ageTxt = x.age && (x.kind === "era" || x.kind === "event")
          ? (x.age[0] === x.age[1] ? t(hist.approx ? "aged about {n}" : "aged {n}", { n: x.age[0] }) : t(hist.approx ? "aged about {a} to {b}" : "aged {a} to {b}", { a: x.age[0], b: x.age[1] }))
          : "";
        return h("div", { class: "m-history-item" }, h("b", {}, when), h("span", {}, x.text, ageTxt ? h("small", { class: "fam-age" }, ` · ${ageTxt}`) : null));
      });
      out.push(section(t("Around the Birth and Later"), h("div", { class: "m-history" }, items,
        hist.approx ? h("p", { class: "m-hint" }, t("The birth date is not exact, so only events of the year and the times are shown.")) : null)));
    }

    out.push(relationsView(p));
    const im = immichSection(app, p, { edit: false });
    if (im) out.push(im);
    const att = attachmentsSection(app, p, { edit: false });
    if (att) out.push(att);
    if (p.updatedAt) out.push(h("p", { class: "m-hint fam-changed" }, p.updatedBy ? t("Last Changed by {user} on {date}", { user: p.updatedBy, date: formatStamp(p.updatedAt) }) : t("Last Changed on {date}", { date: formatStamp(p.updatedAt) })));
    return out;
  }

  function whenText(w, lang) {
    if (w.d) return formatDate({ q: "exact", v: `${w.y}-${String(w.m).padStart(2, "0")}-${String(w.d).padStart(2, "0")}` }, lang, { style: "short" });
    if (w.m) return formatDate({ q: "exact", v: `${w.y}-${String(w.m).padStart(2, "0")}` }, lang, { style: "short" });
    return String(w.y);
  }

  function relRow(id, sub, extra) {
    const q = app.ctl?.tree.people[id];
    return h("button", { type: "button", class: "m-rel", onclick: () => app.select(id, { open: true, center: true }) },
      photo(app.ctl, q), h("span", { class: "m-rel-text" }, displayName(q), h("span", {}, sub)), extra || null);
  }

  function relationsView(p) {
    const ix = app.ctl.ix, lang = getLang();
    const rows = [];
    const yr = (id) => { const q = app.ctl?.tree.people[id]; return isDate(q.birth?.date) ? t("b. {date}", { date: formatYear(q.birth.date, lang) }) : ""; };
    for (const pr of partnersOf(ix, p.id)) {
      const u = pr.union;
      const s = isDate(u.start) ? formatYear(u.start, lang) : "", e = isDate(u.end) ? formatYear(u.end, lang) : "";
      let sub = t(genderedLabel(u.kind === "married" ? "Spouse" : u.kind === "divorced" ? "Former Spouse" : u.kind === "separated" ? "Former Partner" : "Partner", app.ctl.tree.people[pr.id]));
      if (u.kind === "married" && s) sub += ` · ${e ? t("married {a}–{b}", { a: s, b: e }) : t("married since {a}", { a: s })}`;
      else if (s || e) sub += ` · ${s || "?"}–${e || ""}`;
      rows.push(relRow(pr.id, sub));
    }
    for (const { id: c, rel } of childrenOf(ix, p.id)) {
      rows.push(relRow(c, [t(genderedLabel(rel === "biological" ? "Child" : rel === "adopted" ? "Adopted Child" : rel === "foster" ? "Foster Child" : "Stepchild", app.ctl.tree.people[c])), yr(c)].filter(Boolean).join(" · ")));
    }
    const g = (label, id) => t(genderedLabel(label, app.ctl.tree.people[id]));
    for (const par of parentsOf(ix, p.id)) rows.push(relRow(par.id, g(par.rel === "biological" ? "Parent" : par.rel === "adopted" ? "Adoptive Parent" : par.rel === "foster" ? "Foster Parent" : "Step-Parent", par.id)));
    for (const sp of stepParentsOf(ix, p.id)) rows.push(relRow(sp, g("Step-Parent", sp)));
    const sib = siblingsOf(ix, p.id);
    for (const s of sib.full) rows.push(relRow(s, [g("Sibling", s), yr(s)].filter(Boolean).join(" · ")));
    for (const s of sib.half) rows.push(relRow(s, [g("Half-Sibling", s), yr(s)].filter(Boolean).join(" · ")));
    if (!rows.length) return section(t("Relationships"), h("p", { class: "m-hint" }, t("No relationships yet.")),
      app.readOnly ? null : h("button", { type: "button", class: "m-pill", onclick: () => app.openAdd(p.id, null) }, t("Add a Relative")));
    return section(t("Relationships"), h("div", { class: "fam-rels" }, rows));
  }

  function section(title, ...content) {
    const id = nextId("fam-sec");
    return h("section", { class: "fam-section", "aria-labelledby": id }, h("h3", { class: "m-section-title", id }, title), ...content);
  }

  // ── edit ──
  function editBody(p) {
    const name = displayName(p);
    const set = (patch, label = { code: "Edited {name}", vars: { name } }) => app.ctl.edit(label, (d) => updatePerson(d, p.id, { ...patch, updatedBy: app.userName }));
    const text = (label, key, value, setter, attrs = {}, hint = "") => {
      const el = input(value || "", { "data-k": key, ...attrs });
      // deferred, so that Tab has moved focus before the panel re-renders (focus is then restored)
      el.addEventListener("change", () => setTimeout(() => setter(el.value.trim())));
      return field(label, el, hint ? { hint } : undefined);
    };
    const area = (label, key, value, setter) => {
      const el = textarea(value || "", { "data-k": key, rows: "4" });
      el.addEventListener("change", () => setTimeout(() => setter(el.value.trim())));
      return field(label, el);
    };
    const out = [];

    // photo
    const fileIn = h("input", { type: "file", accept: "image/jpeg,image/png,image/webp", class: "fam-sr", tabindex: "-1", "aria-hidden": "true" });
    const photoErr = h("div", { "aria-live": "polite" });
    fileIn.addEventListener("change", async () => {
      const f = fileIn.files[0]; fileIn.value = "";
      if (!f) return;
      const c = await checkFile(f);
      if (!c.ok || !c.type.startsWith("image/")) { clear(photoErr, h("div", { class: "m-notice", "data-level": "error", role: "alert" }, t("Choose a JPG, PNG or WebP image up to 20 MB."))); return; }
      const blob = await openCrop(f);
      if (!blob) return;
      try {
        const meta = await app.data.uploadFile(blob, `${firstName(p)}.jpg`);
        app.ctl.edit({ code: "Changed the photo of {name}", vars: { name } }, (d) => {
          d.files[meta.id] = { id: meta.id, name: meta.name, type: meta.type, size: meta.size, title: t("Profile Photo"), date: today(), tag: "Photo", uploadedAt: new Date().toISOString() };
          dropOriginal(d, p.id); updatePerson(d, p.id, { photo: meta.id, photoOriginal: null, updatedBy: app.userName }); // only the crop is kept
        });
      } catch (err) { clear(photoErr, h("div", { class: "m-notice", "data-level": "error", role: "alert" }, t("Photo Not Saved: {msg}", { msg: err?.message || "" }))); }
    });
    out.push(section(t("Profile Photo"), h("div", { class: "fam-photorow" }, photoButton(p),
      h("button", { type: "button", class: "m-pill", "data-k": "photo", onclick: () => fileIn.click() }, icon("crop"), p.photo ? t("Change Photo") : t("Add Photo")),
      p.photo ? h("button", { type: "button", class: "m-pill", "data-k": "photo-rm", onclick: () => app.ctl.edit({ code: "Removed the photo of {name}", vars: { name } }, (d) => { dropOriginal(d, p.id); updatePerson(d, p.id, { photo: null, photoOriginal: null }); }) }, t("Remove")) : null,
      fileIn), photoErr));

    // names
    out.push(section(t("Name"),
      h("div", { class: "fam-grid2" }, text(t("First Name"), "given", p.given, (v) => set({ given: v })), text(t("Middle Names"), "middle", p.middle, (v) => set({ middle: v }))),
      h("div", { class: "fam-grid2" }, text(t("Surname"), "surname", p.surname, (v) => set({ surname: v })), text(t("Birth Name"), "birthName", p.birthName, (v) => set({ birthName: v }))),
      text(t("Nickname"), "nickname", p.nickname, (v) => set({ nickname: v }), {}, t("Shown instead of the first name in the tree and the list.")),
      genderField(genderOf(p), (g) => set({ gender: g }), "gender")));
    // life
    const bd = dateInput(p.birth?.date, { label: t("Birth Date"), onChange: (v) => set({ birth: { ...p.birth, date: v } }) });
    keyDate(bd, "birth");
    const dec = h("button", { type: "button", class: "m-switch", role: "switch", "data-k": "deceased", "aria-checked": String(isDeceased(p)), "aria-labelledby": "fam-dec-l",
      onclick: () => { const on = !isDeceased(p); set(on ? { deceased: true, death: p.death || { date: null, place: "" } } : { deceased: false, death: null }); } });
    const life = [
      bd.el, h("div", {}, text(t("Birthplace"), "birthPlace", p.birth?.place, (v) => set({ birth: { ...p.birth, place: v } }))),
      h("div", { class: "m-row fam-switchrow" }, h("span", { id: "fam-dec-l" }, t("Deceased")), dec),
    ];
    if (isDeceased(p)) {
      const dd = dateInput(p.death?.date, { label: t("Date of Death"), onChange: (v) => set({ deceased: true, death: { ...(p.death || {}), date: v } }) });
      keyDate(dd, "death");
      life.push(dd.el, h("div", {}, text(t("Place of Death"), "deathPlace", p.death?.place, (v) => set({ deceased: true, death: { ...(p.death || {}), place: v } }))),
        h("div", {}, text(t("Cause of Death"), "deathCause", p.death?.cause, (v) => set({ deceased: true, death: { ...(p.death || {}), cause: v } }))));
    }
    life.push(h("div", { class: "fam-grid2" }, text(t("Occupation"), "occupation", p.occupation, (v) => set({ occupation: v })), text(isDeceased(p) ? t("Lived In") : t("Lives In"), "residence", p.residence, (v) => set({ residence: v }))));
    out.push(section(t("Life"), ...life));

    const hints = anomaliesOf(app.ctl.ix, p.id);
    if (hints.length) out.push(h("div", { class: "fam-hints" }, hints.map((x) => h("div", { class: "m-notice", "data-level": "warn" }, h("span", {}, h("b", {}, t("Please check: ")), t(x.code, x.vars))))));

    out.push(section(t("Notes and Tags"), area(t("Notes"), "notes", p.notes, (v) => set({ notes: v })),
      text(t("Tags"), "tags", (p.tags || []).join(", "), (v) => set({ tags: [...new Set(v.split(",").map((x) => x.trim()).filter(Boolean))] }), { placeholder: t("Separate with Commas") })));

    out.push(relationsEdit(p));
    const im = immichSection(app, p, { edit: true });
    if (im) out.push(im);
    out.push(attachmentsSection(app, p, { edit: true }));

    // privacy, home, delete
    const priv = h("button", { type: "button", class: "m-switch", role: "switch", "data-k": "private", "aria-checked": String(!!p.private), "aria-labelledby": "fam-priv-l", "aria-describedby": "fam-priv-h",
      onclick: () => set({ private: !p.private }) });
    const home = app.ctl?.tree.meta.homeId === p.id;
    const del = h("button", { type: "button", class: "m-btn", "data-variant": "ghost", "data-k": "delete" }, icon("trash"), t("Delete {name}", { name: firstName(p) }));
    del.addEventListener("click", () => confirmInline(del, {
      text: t("Delete {name} and all their relationships? You can undo this.", { name }), confirm: t("Delete"),
      onConfirm: () => { app.closePanel(); app.ctl.edit({ code: "Deleted {name}", vars: { name } }, (d) => deletePerson(d, p.id)); },
    }));
    out.push(section(t("Privacy and More"),
      h("div", { class: "m-row fam-switchrow" }, h("span", {}, h("span", { id: "fam-priv-l" }, t("Private")), h("span", { class: "m-hint", id: "fam-priv-h" }, app.local ? t("Left out of exports unless you choose to include them.") : t("Left out of exported archives."))), priv),
      home ? h("p", { class: "m-hint" }, t("{name} is the home person.", { name: firstName(p) })) : h("button", { type: "button", class: "m-pill", "data-k": "home", onclick: () => app.setHome(p.id) }, icon("home"), t("Make Home Person")),
      del));
    return out;
  }

  function relationsEdit(p) {
    const ix = app.ctl.ix, name = displayName(p);
    const rows = [];
    for (const pr of partnersOf(ix, p.id)) {
      const u = pr.union, other = displayName(app.ctl?.tree.people[pr.id]);
      const lab = { code: "Changed the relationship of {a} and {b}", vars: { a: name, b: other } };
      const kind = select(UNION_KINDS.map((k) => [k, t(KIND[k])]), u.kind, { "data-k": `kind-${u.id}`, "aria-label": t("Relationship with {name}", { name: other }) });
      kind.addEventListener("change", () => app.ctl.edit(lab, (d) => { d.unions[u.id].kind = kind.value; }));
      const sd = keyDate(dateInput(u.start, { label: t("From"), onChange: (v) => app.ctl.edit(lab, (d) => { d.unions[u.id].start = v; }) }), `start-${u.id}`);
      const ed = keyDate(dateInput(u.end, { label: t("Until"), onChange: (v) => app.ctl.edit(lab, (d) => { d.unions[u.id].end = v; }) }), `end-${u.id}`);
      const rm = h("button", { type: "button", class: "m-pill", "data-k": `rm-${u.id}` }, t("Remove Partnership"));
      rm.addEventListener("click", () => confirmInline(rm, {
        text: u.children.length ? t("Remove the partnership with {name}? Their children stay with each parent.", { name: other }) : t("Remove the partnership with {name}?", { name: other }),
        confirm: t("Remove"), onConfirm: () => app.ctl.edit({ code: "Removed the partnership of {a} and {b}", vars: { a: name, b: other } }, (d) => removeUnion(d, u.id)),
      }));
      rows.push(h("div", { class: "fam-reledit" }, relRow(pr.id, t("Partner")), field(t("Relationship"), kind), sd.el, ed.el, rm));
    }
    for (const par of parentsOf(ix, p.id)) {
      const other = displayName(app.ctl?.tree.people[par.id]);
      const rel = select(CHILD_RELS.map((r) => [r, t(REL[r])]), par.rel, { "data-k": `prel-${par.id}`, "aria-label": t("{a} Is a Parent of {b}: Kind", { a: other, b: name }) });
      rel.addEventListener("change", () => app.ctl.edit({ code: "Changed the relationship of {a} and {b}", vars: { a: other, b: name } }, (d) => setChildRel(d, par.union.id, p.id, par.id, rel.value)));
      const rm = h("button", { type: "button", class: "m-pill", "data-k": `prm-${par.id}` }, t("Remove Link"));
      rm.addEventListener("click", () => confirmInline(rm, {
        text: t("Remove {name} as a parent?", { name: other }), confirm: t("Remove"),
        onConfirm: () => app.ctl.edit({ code: "Removed the link between {a} and {b}", vars: { a: other, b: name } }, (d) => unlinkChild(d, par.union.id, p.id)),
      }));
      rows.push(h("div", { class: "fam-reledit" }, relRow(par.id, t("Parent")), field(t("Kind"), rel), rm));
    }
    for (const c of childrenOf(ix, p.id)) {
      const other = displayName(app.ctl?.tree.people[c.id]);
      const rel = select(CHILD_RELS.map((r) => [r, t(REL[r])]), c.rel, { "data-k": `crel-${c.id}`, "aria-label": t("{a} Is a Parent of {b}: Kind", { a: name, b: other }) });
      rel.addEventListener("change", () => app.ctl.edit({ code: "Changed the relationship of {a} and {b}", vars: { a: name, b: other } }, (d) => setChildRel(d, c.union.id, c.id, p.id, rel.value)));
      rows.push(h("div", { class: "fam-reledit" }, relRow(c.id, t("Child")), field(t("Kind"), rel)));
    }
    return section(t("Relationships"), rows.length ? h("div", { class: "fam-rels" }, rows) : h("p", { class: "m-hint" }, t("No relationships yet.")),
      h("button", { type: "button", class: "m-pill", "data-k": "addrel", onclick: () => app.openAdd(p.id, null) }, icon("plus"), t("Add a Relative or Link a Person")));
  }

  // ── bottom bar ──
  function bar(p, edit) {
    if (app.readOnly) return null;
    const focusBtn = h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: () => app.focusOn(p.id) }, icon("target"), t("Focus on {name}", { name: firstName(p) }));
    if (edit) {
      return h("div", { class: "m-panel-bar" }, h("span", { class: "m-save fam-panelsave", "data-state": store.get().save === "saved" ? "" : store.get().save === "error" ? "error" : "saving" },
        saveText(store.get().save)), h("span", { class: "fam-flex" }),
        h("button", { type: "button", class: "m-btn", onclick: () => store.set({ panelMode: "view" }) }, t("Done")));
    }
    return h("div", { class: "m-panel-bar" }, focusBtn, h("span", { class: "fam-flex" }),
      h("button", { type: "button", class: "m-btn", "data-variant": "ink", onclick: () => app.openAdd(p.id, null) }, icon("plus"), t("Add Relative")));
  }

  // phone: drag the grip to resize the sheet
  let drag = null;
  panel.addEventListener("pointerdown", (e) => {
    if (!isPhone() || !e.target.closest(".fam-grip")) return;
    drag = { y: e.clientY, h: root.getBoundingClientRect().height, moved: false };
    panel.setPointerCapture(e.pointerId);
  });
  panel.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const nh = Math.max(160, Math.min(window.innerHeight * 0.94, drag.h - (e.clientY - drag.y)));
    if (Math.abs(e.clientY - drag.y) > 4) drag.moved = true;
    root.style.height = `${nh}px`;
  });
  panel.addEventListener("pointerup", (e) => {
    if (!drag) return;
    const moved = drag.moved;
    const hNow = root.getBoundingClientRect().height;
    drag = null;
    root.style.height = "";
    if (!moved) return;
    if (hNow < window.innerHeight * 0.3) app.closePanel();
    else root.classList.toggle("is-full", hNow > window.innerHeight * 0.62);
    e.preventDefault();
  });
  panel.addEventListener("keydown", (e) => { if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); app.closePanel(); } });

  const unsub = store.subscribe((c) => {
    if (["selected", "panel", "panelMode", "rev"].some((k) => c.has(k))) render();
    else if (c.has("save") && store.get().panelMode === "edit") {
      const el = panel.querySelector(".fam-panelsave");
      if (el) { const st = store.get().save; el.dataset.state = st === "saved" ? "" : st === "error" ? "error" : "saving"; el.textContent = saveText(st); }
    }
  });
  render();
  return { destroy: unsub, focus: () => panel.focus({ preventScroll: true }) };
}

function saveText(st) {
  return st === "saved" ? t("Changes Are Saved Automatically") : st === "error" ? t("Not Saved") : st === "conflict" ? t("Conflict") : t("Saving…");
}

/** Gender as a choice of three; selecting the chosen one again clears it. */
export function genderField(value, onChange, key = "") {
  const id = nextId("fam-gender");
  let cur = value || "";
  const seg = h("div", { class: "m-seg fam-genderseg", role: "group", "aria-labelledby": id });
  const render = () => { for (const b of seg.children) b.setAttribute("aria-pressed", String(b.dataset.value === cur)); };
  for (const g of GENDERS) {
    seg.append(h("button", { type: "button", "data-value": g, "data-k": key ? `${key}-${g}` : null,
      onclick: () => { cur = cur === g ? "" : g; render(); onChange(cur); } }, t(GENDER_LABEL[g])));
  }
  render();
  return h("div", { class: "m-field" }, h("span", { class: "m-label", id }, t("Gender")), seg,
    h("span", { class: "m-hint" }, t("Optional. Used for words like aunt or uncle.")));
}
