// Add a person, or a relationship between two people who are already in the tree.
// Relations: parent, partner, child, sibling (through the shared parents), or none.

import { h, clear, icon } from "./dom.js";
import { openDialog, openCrop } from "./dialogs.js";
import { field, input, textarea, select, dateInput, optionGroup } from "./forms.js";
import { checkFile } from "../data/store.js";
import { t } from "../i18n.js";
import { genderField } from "./panel.js";
import {
  addPerson, addParent, ensureUnion, findUnion, linkChild, displayName, firstName,
  partnersOf, parentUnionsOf, wouldCycle, UNION_KINDS, CHILD_RELS, buildIndex,
} from "../model/model.js";
import { today } from "../model/dates.js";

const REL_LABEL = { biological: "Biological", adopted: "Adopted", foster: "Foster", step: "Step" };
const KIND_LABEL = { married: "Married", partner: "Partners", divorced: "Divorced", separated: "Separated", unknown: "Unknown" };
// how a new partner relates to a child the anchor has alone; "step" = no link, a step-parent through the partnership
const COPARENT = [["", "Please Choose"], ["biological", "Biological Parent"], ["adopted", "Adoptive Parent"], ["foster", "Foster Parent"], ["step", "Step-Parent Only"]];

export function openAddDialog(app, anchorId = null, rel = null) {
  
  const tree = app.ctl.tree;
  const people = Object.values(tree.people).sort((a, b) => displayName(a).localeCompare(displayName(b)));
  const empty = !people.length;
  let anchor = anchorId && tree.people[anchorId] ? anchorId : tree.meta.homeId;
  let relation = empty ? "none" : rel || "child";
  let mode = "new";
  // answers to the questions about inherited relationships; "" = not answered yet
  const st = { kind: "married", relType: "biological", other: "", parents: "", otherRel: "", together: "", stepOf: "", coParent: new Map() };
  const reset = () => { st.other = ""; st.parents = ""; st.otherRel = ""; st.together = ""; st.stepOf = ""; st.coParent = new Map(); };

  // the same fields as the edit form in the panel
  const given = input("", { "data-autofocus": "", autocomplete: "off" });
  const middle = input("");
  const surname = input("");
  const birthName = input("");
  const nickname = input("");
  const birthPlace = input("");
  const deathPlace = input("");
  const deathCause = input("");
  const occupation = input("");
  const residence = input("");
  const notes = textarea("", { rows: "3" });
  const tags = input("", { placeholder: t("Separate with Commas") });
  let gender = "", deceased = false, isPrivate = false, photoBlob = null, photoUrl = "", photoFile = null;
  const genderEl = genderField("", (g) => { gender = g; });
  const birth = dateInput(null, { label: t("Birth Date") });
  const death = dateInput(null, { label: t("Date of Death") });
  const deathBox = h("div", { class: "fam-personbox", hidden: true }, death.el, field(t("Place of Death"), deathPlace), field(t("Cause of Death"), deathCause));
  const residenceField = field(t("Lives In"), residence);
  const switchRow = (label, hint, on) => {
    const id = `fam-add-${label.length}-${Math.random().toString(36).slice(2, 7)}`;
    const sw = h("button", { type: "button", class: "m-switch", role: "switch", "aria-checked": "false", "aria-labelledby": id,
      onclick: () => { const v = sw.getAttribute("aria-checked") !== "true"; sw.setAttribute("aria-checked", String(v)); on(v); } });
    return h("div", { class: "m-row fam-switchrow" }, h("span", {}, h("span", { id }, label), hint ? h("span", { class: "m-hint" }, hint) : null), sw);
  };
  const decRow = switchRow(t("Deceased"), "", (v) => {
    deceased = v; deathBox.hidden = !v;
    residenceField.querySelector(".m-label").textContent = v ? t("Lived In") : t("Lives In");
  });
  const privRow = switchRow(t("Private"), app.local ? t("Left out of exports unless you choose to include them.") : t("Left out of exported archives."), (v) => { isPrivate = v; });
  // photo: cropped now, uploaded when the person is added
  const photoBox = h("div", { class: "fam-photorow" });
  const photoErr = h("div", { "aria-live": "polite" });
  const fileIn = h("input", { type: "file", accept: "image/jpeg,image/png,image/webp", class: "fam-sr", tabindex: "-1", "aria-hidden": "true" });
  fileIn.addEventListener("change", async () => {
    const f = fileIn.files[0]; fileIn.value = "";
    if (!f) return;
    clear(photoErr);
    const c = await checkFile(f);
    if (!c.ok || !c.type.startsWith("image/")) { clear(photoErr, h("div", { class: "m-notice", "data-level": "error", role: "alert" }, t("Choose a JPG, PNG or WebP image up to 20 MB."))); return; }
    const blob = await openCrop(f);
    if (!blob) return;
    photoFile = f; // the uncropped picture, uploaded too for the full view
    setPhoto(blob);
  });
  function setPhoto(blob) {
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    photoBlob = blob; photoUrl = blob ? URL.createObjectURL(blob) : "";
    if (!blob) photoFile = null;
    clear(photoBox,
      photoUrl ? h("img", { class: "fam-addphoto", src: photoUrl, alt: "" }) : h("span", { class: "fam-addphoto", "aria-hidden": "true" }, icon("user")),
      h("button", { type: "button", class: "m-pill", onclick: () => fileIn.click() }, icon("crop"), photoBlob ? t("Change Photo") : t("Add Photo")),
      photoBlob ? h("button", { type: "button", class: "m-pill", onclick: () => setPhoto(null) }, t("Remove")) : null,
      fileIn);
  }
  setPhoto(null);
  const start = dateInput(null, { label: t("Since") });
  const error = h("div", { class: "fam-formerror", role: "alert" });
  const relBox = h("div", { class: "fam-relbox" });
  const personBox = h("div", { class: "fam-personbox" });
  const filter = input("", { type: "search", placeholder: t("Type a Name") });
  const existing = select([], "", { size: "6", class: "m-select fam-pick", "aria-label": t("Person in the Tree") });

  const anchorSel = select(people.map((p) => [p.id, displayName(p)]), anchor || "", { "aria-label": t("Relative of") });
  anchorSel.addEventListener("change", () => { anchor = anchorSel.value; reset(); renderRel(); fillExisting(); });

  function fillExisting() {
    const q = filter.value.toLowerCase().trim();
    clear(existing, people.filter((p) => p.id !== anchor && (!q || displayName(p).toLowerCase().includes(q))).map((p) => h("option", { value: p.id }, displayName(p))));
    if (existing.options.length) existing.selectedIndex = 0;
  }
  filter.addEventListener("input", fillExisting);
  existing.addEventListener("change", () => { if (relation === "partner" || relation === "parent") { st.together = ""; st.stepOf = ""; renderRel(); } });

  function renderPerson() {
    if (mode === "new") {
      const sec = (title, ...c) => h("section", { class: "fam-section" }, h("h3", { class: "m-section-title" }, title), ...c);
      clear(personBox,
        sec(t("Name"),
          h("div", { class: "fam-grid2" }, field(t("First Name"), given), field(t("Middle Names"), middle)),
          h("div", { class: "fam-grid2" }, field(t("Surname"), surname), field(t("Birth Name"), birthName, { hint: t("If the Surname Changed") })),
          field(t("Nickname"), nickname, { hint: t("Shown instead of the first name in the tree and the list.") }),
          genderEl),
        sec(t("Profile Photo"), photoBox, photoErr),
        sec(t("Life"), birth.el, field(t("Birthplace"), birthPlace), decRow, deathBox,
          h("div", { class: "fam-grid2" }, field(t("Occupation"), occupation), residenceField)),
        sec(t("Notes and Tags"), field(t("Notes"), notes), field(t("Tags"), tags)),
        sec(t("Privacy"), privRow));
    } else {
      fillExisting();
      clear(personBox, field(t("Find a Person"), filter), existing);
    }
  }

  /** A question that has to be answered before adding. */
  function ask(label, control) {
    return h("div", { class: "fam-ask" }, field(label, control, { hint: t("Please confirm, it is not certain from the tree.") }));
  }
  function coParentAsk(children, legend) {
    return h("fieldset", { class: "fam-coparent fam-ask" },
      h("legend", { class: "m-label" }, legend),
      children.map((c) => {
        const sel = select(COPARENT.map(([v, l]) => [v, t(l)]), st.coParent.get(c) || "", { "data-ask": `co-${c}`, "aria-label": displayName(tree.people[c]),
          onchange: (e) => { if (e.target.value) st.coParent.set(c, e.target.value); else st.coParent.delete(c); } });
        return h("div", { class: "fam-corow" }, h("span", {}, displayName(tree.people[c])), sel);
      }),
      h("p", { class: "m-hint" }, t("A step-parent is not linked as a parent; the partnership is enough.")));
  }
  /** Open questions: data-ask selects that are still unanswered. */
  function unanswered() {
    return [...relBox.querySelectorAll("select[data-ask]")].filter((x) => !x.value);
  }

  function renderRel() {
    const ix = app.ctl.ix;
    const a = tree.people[anchor];
    const parts = [];
    if (relation !== "none" && a) {
      const kindField = () => field(t("Relationship"), select(UNION_KINDS.map((k) => [k, t(KIND_LABEL[k])]), st.kind, { onchange: (e) => (st.kind = e.target.value) }));
      if (relation === "parent") {
        const { lone, couple } = parentSituation(ix, anchor);
        if (couple && !st.relTouched) st.relType = "step"; // a third parent is not a birth parent
        parts.push(field(t("Relationship to {name}", { name: firstName(a) }), select(CHILD_RELS.map((r) => [r, t(REL_LABEL[r])]), st.relType, { onchange: (e) => { st.relType = e.target.value; st.relTouched = true; } })));
        const tgt = mode === "existing" ? existing.value : "";
        if (couple) {
          parts.push(h("p", { class: "m-notice" }, t("{name} already has two parents. Add this person as an adoptive, foster or step-parent.", { name: firstName(a) })));
          // a third parent is usually the new partner of one of the two
          const [x, y] = couple.partners.filter(Boolean);
          const known = tgt && [x, y].find((q) => findUnion(tree, q, tgt));
          if (known) st.stepOf = known;
          else parts.push(ask(t("Is this person the partner of one of the parents?"), select([["", t("Please Choose")], [x, t("Yes, of {name}", { name: displayName(tree.people[x]) })], [y, t("Yes, of {name}", { name: displayName(tree.people[y]) })], ["none", t("No")]], st.stepOf,
            { "data-ask": "stepOf", onchange: (e) => { st.stepOf = e.target.value; renderRel(); } })));
          if (st.stepOf && st.stepOf !== "none" && !known) parts.push(kindField());
        } else if (lone) {
          // one parent known: is the new parent their partner, and also a parent of the other children of that parent?
          const x = lone.partners.find(Boolean);
          const xName = displayName(tree.people[x]);
          const known = tgt && findUnion(tree, x, tgt);
          if (known) st.together = "yes";
          else parts.push(ask(t("Were {a} and this person a couple?", { a: xName }), select([["", t("Please Choose")], ["yes", t("Yes")], ["no", t("No, Only Parents of {name}", { name: firstName(a) })]], st.together,
            { "data-ask": "together", onchange: (e) => { st.together = e.target.value; renderRel(); } })));
          if (st.together === "yes") {
            if (!known) parts.push(kindField());
            const sibs = lone.children.map((c) => c.id).filter((c) => c !== anchor && tree.people[c]);
            if (sibs.length) parts.push(coParentAsk(sibs, t("Other children of {name}: is this person also their parent?", { name: xName })));
          }
        }
      } else if (relation === "partner") {
        parts.push(kindField(), start.el);
        // children of the anchor without a second parent: is the new partner their other parent, or a step-parent?
        const lone = parentUnionsLone(ix, anchor).map((x) => x.id).filter((c) => !(mode === "existing" && c === existing.value));
        if (lone.length) parts.push(coParentAsk(lone, t("Children of {name}: is this person also their parent?", { name: firstName(a) })));
      } else if (relation === "child") {
        const ps = partnersOf(ix, anchor);
        const opts = [...ps.map((p) => [p.union.id, t("With {name}", { name: displayName(tree.people[p.id]) })]), ["single", t("Other Parent Unknown or Not in the Tree")]];
        if (!st.other) st.other = opts[0][0];
        parts.push(field(t("Other Parent"), select(opts, st.other, { onchange: (e) => { st.other = e.target.value; st.otherRel = ""; renderRel(); } })),
          field(t("Relationship to {name}", { name: firstName(a) }), select(CHILD_RELS.map((r) => [r, t(REL_LABEL[r])]), st.relType, { onchange: (e) => (st.relType = e.target.value) })));
        const pu = ps.find((p) => p.union.id === st.other);
        if (pu) {
          // the anchor's partner is not automatically a birth parent
          parts.push(ask(t("Relationship to {name}", { name: displayName(tree.people[pu.id]) }),
            select([["", t("Please Choose")], ...CHILD_RELS.map((r) => [r, t(REL_LABEL[r])])], st.otherRel, { "data-ask": "otherRel", onchange: (e) => (st.otherRel = e.target.value) })));
        }
      } else if (relation === "sibling") {
        const us = parentUnionsOf(ix, anchor);
        if (!us.length) parts.push(h("p", { class: "m-notice" }, t("Siblings are linked through their parents. An unknown parent will be added for both, which you can fill in later.")));
        else {
          const opts = us.map((u) => [u.id, u.partners.filter(Boolean).length === 2
            ? t("Same Parents: {a} and {b}", { a: firstName(tree.people[u.partners[0]]), b: firstName(tree.people[u.partners[1]]) })
            : t("Only {a}", { a: firstName(tree.people[u.partners.find(Boolean)]) })]);
          for (const u of us) for (const p of u.partners.filter(Boolean)) if (u.partners.filter(Boolean).length === 2) opts.push([`half:${p}`, t("Half-Sibling through {a}", { a: firstName(tree.people[p]) })]);
          if (!st.parents) st.parents = opts[0][0];
          parts.push(field(t("Parents"), select(opts, st.parents, { onchange: (e) => (st.parents = e.target.value) })));
        }
      }
    }
    clear(relBox, parts);
  }

  const relOptions = [["parent", t("Parent")], ["partner", t("Partner")], ["child", t("Child")], ["sibling", t("Sibling")], ["none", t("No Relationship Yet")]];

  async function submit(close, btn) {
    error.textContent = "";
    for (const x of relBox.querySelectorAll("[aria-invalid]")) x.removeAttribute("aria-invalid");
    const open = relation === "none" ? [] : unanswered();
    if (open.length) {
      for (const x of open) x.setAttribute("aria-invalid", "true");
      error.textContent = t("Please answer the questions about the relationship.");
      open[0].focus();
      return;
    }
    let target = null;
    if (mode === "new") {
    } else {
      target = existing.value;
      if (!target) { error.textContent = t("Pick a person."); return; }
      const ix = buildIndex(tree);
      if (relation === "parent" && wouldCycle(ix, target, anchor)) { error.textContent = t("That would make someone their own ancestor."); return; }
      if (relation === "child" && wouldCycle(ix, anchor, target)) { error.textContent = t("That would make someone their own ancestor."); return; }
      if (relation === "partner" && findUnion(tree, anchor, target)) { error.textContent = t("These two are already partners."); return; }
    }
    const name = mode === "new" ? [given.value.trim(), surname.value.trim()].filter(Boolean).join(" ") || birthName.value.trim() || t("Unknown") : displayName(tree.people[target]);
    const aName = anchor ? displayName(tree.people[anchor]) : "";
    const label = mode === "new"
      ? { code: "Added {name}", vars: { name } }
      : { code: "Linked {a} and {b}", vars: { a: aName, b: name } };
    let newId = null, photoMeta = null, origMeta = null;
    if (mode === "new" && photoBlob) {
      btn.disabled = true;
      try {
        photoMeta = await app.data.uploadFile(photoBlob, `${given.value.trim() || "photo"}.jpg`);
        if (photoFile) origMeta = await app.data.uploadFile(photoFile, photoFile.name || "photo-original.jpg").catch(() => null);
      }
      catch (err) { btn.disabled = false; error.textContent = t("Photo Not Saved: {msg}", { msg: err?.message || "" }); return; }
      btn.disabled = false;
    }
    try {
      newId = app.ctl.edit(label, (d) => {
        let id = target;
        if (mode === "new") {
          const v = (el) => el.value.trim();
          if (origMeta) d.files[origMeta.id] = { id: origMeta.id, name: origMeta.name, type: origMeta.type, size: origMeta.size, title: t("Profile Photo"), date: today(), tag: "Photo", uploadedAt: new Date().toISOString() };
          if (photoMeta) d.files[photoMeta.id] = { id: photoMeta.id, name: photoMeta.name, type: photoMeta.type, size: photoMeta.size, title: t("Profile Photo"), date: today(), tag: "Photo", uploadedAt: new Date().toISOString() };
          id = addPerson(d, {
            given: v(given), middle: v(middle), surname: v(surname), birthName: v(birthName), nickname: v(nickname), gender,
            birth: { date: birth.value(), place: v(birthPlace) },
            deceased, death: deceased ? { date: death.value(), place: v(deathPlace), cause: v(deathCause) } : null,
            occupation: v(occupation), residence: v(residence), notes: v(notes),
            tags: [...new Set(v(tags).split(",").map((x) => x.trim()).filter(Boolean))],
            private: isPrivate, photo: photoMeta?.id || null, photoOriginal: origMeta?.id || null, updatedBy: app.userName,
          }).id;
        }
        if (relation === "none" || !anchor) return id;
        // how a child relates to `parent` in its lone-parent union (kept when the child moves into a couple)
        const loneRel = (parent, c) => Object.values(d.unions).find((x) => x.partners.filter(Boolean).length === 1 && x.partners.includes(parent) && x.children.some((k) => k.id === c))
          ?.children.find((k) => k.id === c)?.rel?.[parent];
        const coParents = (u, parent) => {
          for (const [c, r] of st.coParent) {
            if (r === "step") continue; // step-parent through the partnership, no link
            linkChild(d, u.id, c, { [parent]: loneRel(parent, c), [id]: r });
          }
        };
        if (relation === "parent") {
          const ix = buildIndex(d);
          const { lone, couple } = parentSituation(ix, anchor);
          if (couple && st.stepOf && st.stepOf !== "none") {
            // the child keeps its two parents; the new parent joins as the partner of one of them
            const x = st.stepOf;
            const fresh = !findUnion(d, x, id);
            const u = ensureUnion(d, x, id);
            if (fresh) u.kind = st.kind;
            const xr = couple.children.find((k) => k.id === anchor)?.rel?.[x];
            linkChild(d, u.id, anchor, { [x]: xr, [id]: st.relType });
          } else if (lone && st.together === "yes") {
            const x = lone.partners.find(Boolean);
            const fresh = !findUnion(d, x, id);
            const u = ensureUnion(d, x, id);
            if (fresh) u.kind = st.kind;
            linkChild(d, u.id, anchor, { [x]: loneRel(x, anchor), [id]: st.relType });
            coParents(u, x);
          } else if (lone && st.together === "no") {
            const u = ensureUnion(d, id);
            linkChild(d, u.id, anchor, { [id]: st.relType });
          } else addParent(d, anchor, id, st.relType);
        }
        else if (relation === "partner") {
          const u = ensureUnion(d, anchor, id); u.kind = st.kind; u.start = start.value();
          coParents(u, anchor);
        }
        else if (relation === "child") {
          const u = st.other === "single" || !d.unions[st.other] ? ensureUnion(d, anchor) : d.unions[st.other];
          const relMap = { [anchor]: st.relType };
          const other = u.partners.find((x) => x && x !== anchor);
          if (other && st.otherRel) relMap[other] = st.otherRel;
          linkChild(d, u.id, id, relMap);
        } else if (relation === "sibling") {
          let u;
          if (st.parents?.startsWith("half:")) u = ensureUnion(d, st.parents.slice(5));
          else u = d.unions[st.parents];
          if (!u) {
            const unknown = addPerson(d, { notes: t("Placeholder so that siblings can be linked.") });
            u = ensureUnion(d, unknown.id);
            linkChild(d, u.id, anchor);
          }
          linkChild(d, u.id, id);
        }
        return id;
      });
    } catch (err) {
      error.textContent = err?.message === "cycle" ? t("That would make someone their own ancestor.") : (err?.message || String(err));
      return;
    }
    close();
    if (newId) app.select(newId, { open: true, center: true, mode: mode === "new" ? "edit" : "view" });
  }

  openDialog({
    title: empty ? t("Add the First Person") : t("Add Person or Relationship"), wide: true,
    onClose: () => { if (photoUrl) URL.revokeObjectURL(photoUrl); },
    content: (close) => {
      const modeSeg = empty ? null : h("div", { class: "m-seg fam-modeseg", role: "group", "aria-label": t("Who") },
        [["new", t("New Person")], ["existing", t("Person in the Tree")]].map(([v, label]) => h("button", { type: "button", "aria-pressed": String(mode === v),
          onclick: (e) => { mode = v; for (const b of e.currentTarget.parentNode.children) b.setAttribute("aria-pressed", String(b === e.currentTarget)); renderPerson(); st.together = ""; st.stepOf = ""; renderRel(); } }, label)));
      const relGroup = empty ? null : optionGroup(t("Relationship"), relOptions.map(([v, l]) => [v, l]), relation, (v) => { relation = v; renderRel(); });
      renderPerson(); renderRel();
      const form = h("form", { class: "fam-dialogbody fam-addform", novalidate: true },
        empty ? h("p", { class: "m-hint" }, t("Start with yourself or anyone you know well. Everyone else is added from there.")) : null,
        empty ? null : h("div", { class: "fam-grid2 fam-addtop" }, field(t("Relative of"), anchorSel), h("div", { class: "m-field" }, h("span", { class: "m-label" }, t("Add")), modeSeg)),
        relGroup, relBox,
        personBox, error,
        h("div", { class: "fam-dialogbar" },
          h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: () => close() }, t("Cancel")),
          h("button", { type: "submit", class: "m-btn" }, t("Add"))));
      form.addEventListener("submit", (e) => { e.preventDefault(); submit(close, form.querySelector("button[type=submit]")); });
      return form;
    },
  });
}

/** Children the person has alone (no second parent entered): [{ id }]. */
function parentUnionsLone(ix, pid) {
  const out = [];
  for (const uid of ix.asPartner.get(pid) || []) {
    const u = ix.tree.unions[uid];
    if (u.partners.filter(Boolean).length === 1) for (const c of u.children) if (ix.tree.people[c.id]) out.push({ id: c.id });
  }
  return out;
}

/** The child's known parents: a lone parent's union and/or a couple's union. */
function parentSituation(ix, cid) {
  const us = parentUnionsOf(ix, cid);
  return {
    couple: us.find((u) => u.partners.filter(Boolean).length === 2) || null,
    lone: us.some((u) => u.partners.filter(Boolean).length === 2) ? null : us.find((u) => u.partners.filter(Boolean).length === 1) || null,
  };
}
