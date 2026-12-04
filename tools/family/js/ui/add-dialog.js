// Add a person, or a relationship between two people who are already in the tree.
// Relations: parent, partner, child, sibling (through the shared parents), or none.

import { h, clear } from "./dom.js";
import { openDialog } from "./dialogs.js";
import { field, input, select, dateInput, optionGroup } from "./forms.js";
import { t } from "../i18n.js";
import { genderField } from "./panel.js";
import {
  addPerson, addParent, ensureUnion, findUnion, linkChild, displayName, firstName,
  partnersOf, parentUnionsOf, wouldCycle, UNION_KINDS, CHILD_RELS, buildIndex,
} from "../model/model.js";

const REL_LABEL = { biological: "Biological", adopted: "Adopted", foster: "Foster", step: "Step" };
const KIND_LABEL = { married: "Married", partner: "Partners", divorced: "Divorced", separated: "Separated", unknown: "Unknown" };

export function openAddDialog(app, anchorId = null, rel = null) {
  
  const tree = app.ctl.tree;
  const people = Object.values(tree.people).sort((a, b) => displayName(a).localeCompare(displayName(b)));
  const empty = !people.length;
  let anchor = anchorId && tree.people[anchorId] ? anchorId : tree.meta.homeId;
  let relation = empty ? "none" : rel || "child";
  let mode = "new";
  const st = { kind: "married", relType: "biological", other: "", parents: "" };

  const given = input("", { "data-autofocus": "", autocomplete: "off" });
  const surname = input("");
  const birthName = input("");
  const birthPlace = input("");
  let gender = "";
  const genderEl = genderField("", (g) => { gender = g; });
  const birth = dateInput(null, { label: t("Born") });
  const start = dateInput(null, { label: t("Since") });
  const error = h("div", { class: "fam-formerror", role: "alert" });
  const relBox = h("div", { class: "fam-relbox" });
  const personBox = h("div", { class: "fam-personbox" });
  const filter = input("", { type: "search", placeholder: t("Type a name") });
  const existing = select([], "", { size: "6", class: "m-select fam-pick", "aria-label": t("Person in the tree") });

  const anchorSel = select(people.map((p) => [p.id, displayName(p)]), anchor || "", { "aria-label": t("Relative of") });
  anchorSel.addEventListener("change", () => { anchor = anchorSel.value; st.other = ""; st.parents = ""; renderRel(); fillExisting(); });

  function fillExisting() {
    const q = filter.value.toLowerCase().trim();
    clear(existing, people.filter((p) => p.id !== anchor && (!q || displayName(p).toLowerCase().includes(q))).map((p) => h("option", { value: p.id }, displayName(p))));
    if (existing.options.length) existing.selectedIndex = 0;
  }
  filter.addEventListener("input", fillExisting);

  function renderPerson() {
    if (mode === "new") {
      clear(personBox,
        h("div", { class: "fam-grid2" }, field(t("First name"), given), field(t("Surname"), surname)),
        field(t("Birth name"), birthName, { hint: t("If the surname changed") }),
        genderEl,
        birth.el, field(t("Birthplace"), birthPlace));
    } else {
      fillExisting();
      clear(personBox, field(t("Find a person"), filter), existing);
    }
  }

  function renderRel() {
    const ix = app.ctl.ix;
    const a = tree.people[anchor];
    const parts = [];
    if (relation !== "none" && a) {
      if (relation === "parent") {
        parts.push(field(t("Relationship to {name}", { name: firstName(a) }), select(CHILD_RELS.map((r) => [r, t(REL_LABEL[r])]), st.relType, { onchange: (e) => (st.relType = e.target.value) })));
        if (ix.asChild.get(anchor)?.length && parentUnionsOf(ix, anchor).every((u) => u.partners.filter(Boolean).length === 2))
          parts.push(h("p", { class: "m-notice" }, t("{name} already has two parents. Add this person as an adoptive, foster or step-parent.", { name: firstName(a) })));
      } else if (relation === "partner") {
        parts.push(field(t("Relationship"), select(UNION_KINDS.map((k) => [k, t(KIND_LABEL[k])]), st.kind, { onchange: (e) => (st.kind = e.target.value) })), start.el);
        // children of the anchor without a second parent: is the new partner their other parent?
        const lone = parentUnionsLone(ix, anchor);
        if (lone.length) {
          st.coParent ||= new Set();
          parts.push(h("fieldset", { class: "fam-coparent" },
            h("legend", { class: "m-label" }, t("Is this person also a parent of …")),
            lone.map(({ id: c }) => h("label", { class: "m-check fam-check" },
              h("input", { type: "checkbox", checked: st.coParent.has(c) || null, onchange: (e) => { if (e.target.checked) st.coParent.add(c); else st.coParent.delete(c); } }),
              h("span", {}, displayName(tree.people[c])))),
            h("p", { class: "m-hint" }, t("Ticked children get both as parents instead of a second, separate link."))));
        }
      } else if (relation === "child") {
        const ps = partnersOf(ix, anchor);
        const opts = [...ps.map((p) => [p.union.id, t("With {name}", { name: displayName(tree.people[p.id]) })]), ["single", t("Other parent unknown or not in the tree")]];
        if (!st.other) st.other = opts[0][0];
        parts.push(field(t("Other parent"), select(opts, st.other, { onchange: (e) => (st.other = e.target.value) })),
          field(t("Relationship to {name}", { name: firstName(a) }), select(CHILD_RELS.map((r) => [r, t(REL_LABEL[r])]), st.relType, { onchange: (e) => (st.relType = e.target.value) })));
      } else if (relation === "sibling") {
        const us = parentUnionsOf(ix, anchor);
        if (!us.length) parts.push(h("p", { class: "m-notice" }, t("Siblings are linked through their parents. An unknown parent will be added for both, which you can fill in later.")));
        else {
          const opts = us.map((u) => [u.id, u.partners.filter(Boolean).length === 2
            ? t("Same parents: {a} and {b}", { a: firstName(tree.people[u.partners[0]]), b: firstName(tree.people[u.partners[1]]) })
            : t("Only {a}", { a: firstName(tree.people[u.partners.find(Boolean)]) })]);
          for (const u of us) for (const p of u.partners.filter(Boolean)) if (u.partners.filter(Boolean).length === 2) opts.push([`half:${p}`, t("Half-sibling through {a}", { a: firstName(tree.people[p]) })]);
          if (!st.parents) st.parents = opts[0][0];
          parts.push(field(t("Parents"), select(opts, st.parents, { onchange: (e) => (st.parents = e.target.value) })));
        }
      }
    }
    clear(relBox, parts);
  }

  const relOptions = [["parent", t("Parent")], ["partner", t("Partner")], ["child", t("Child")], ["sibling", t("Sibling")], ["none", t("No relationship yet")]];

  function submit(close) {
    error.textContent = "";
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
    let newId = null;
    try {
      newId = app.ctl.edit(label, (d) => {
        let id = target;
        if (mode === "new") {
          const bd = birth.value();
          id = addPerson(d, {
            given: given.value.trim(), surname: surname.value.trim(), birthName: birthName.value.trim(), gender,
            birth: { date: bd, place: birthPlace.value.trim() }, updatedBy: app.userName,
          }).id;
        }
        if (relation === "none" || !anchor) return id;
        if (relation === "parent") addParent(d, anchor, id, st.relType);
        else if (relation === "partner") {
          const u = ensureUnion(d, anchor, id); u.kind = st.kind; u.start = start.value();
          for (const c of st.coParent || []) {
            // keep how the child relates to the anchor (birth, adoptive, ...); linkChild drops the lone link
            const lone = Object.values(d.unions).find((x) => x.partners.filter(Boolean).length === 1 && x.partners.includes(anchor) && x.children.some((k) => k.id === c));
            const rel = lone?.children.find((k) => k.id === c)?.rel?.[anchor];
            linkChild(d, u.id, c, rel ? { [anchor]: rel } : {});
          }
        }
        else if (relation === "child") {
          const u = st.other === "single" || !d.unions[st.other] ? ensureUnion(d, anchor) : d.unions[st.other];
          const relMap = {};
          if (st.relType !== "biological") relMap[anchor] = st.relType;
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
    title: empty ? t("Add the first person") : t("Add person or relationship"), wide: true,
    content: (close) => {
      const modeSeg = empty ? null : h("div", { class: "m-seg fam-modeseg", role: "group", "aria-label": t("Who") },
        [["new", t("New person")], ["existing", t("Person in the tree")]].map(([v, label]) => h("button", { type: "button", "aria-pressed": String(mode === v),
          onclick: (e) => { mode = v; for (const b of e.currentTarget.parentNode.children) b.setAttribute("aria-pressed", String(b === e.currentTarget)); renderPerson(); } }, label)));
      const relGroup = empty ? null : optionGroup(t("Relationship"), relOptions.map(([v, l]) => [v, l]), relation, (v) => { relation = v; renderRel(); });
      renderPerson(); renderRel();
      const form = h("form", { class: "fam-dialogbody fam-addform", novalidate: true },
        empty ? h("p", { class: "m-hint" }, t("Start with yourself or anyone you know well. Everyone else is added from there.")) : null,
        empty ? null : h("div", { class: "fam-grid2 fam-addtop" }, field(t("Relative of"), anchorSel), h("div", { class: "m-field" }, h("span", { class: "m-label" }, t("Add")), modeSeg)),
        relGroup, relBox,
        h("div", { class: "m-section-title" }, mode === "new" ? t("Person") : ""),
        personBox, error,
        h("div", { class: "fam-dialogbar" },
          h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: () => close() }, t("Cancel")),
          h("button", { type: "submit", class: "m-btn" }, t("Add"))));
      form.addEventListener("submit", (e) => { e.preventDefault(); submit(close); });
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
