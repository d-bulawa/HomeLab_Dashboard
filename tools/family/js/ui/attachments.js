// Attachments of a person: PDFs, text files and photos, each with title, date and tag.
// Preview in the lightbox; upload with type and size checks (also enforced by the server).

import { h, icon } from "./dom.js";
import { openLightbox, confirmInline } from "./dialogs.js";
import { toast } from "./popover.js";
import { field, input, dateInput } from "./forms.js";
import { t, tn, getLang, formatBytes } from "../i18n.js";
import { formatDate, isDate, sortKey } from "../model/dates.js";
import { checkFile, ACCEPT, MAX_FILE_MB } from "../data/store.js";
import { displayName } from "../model/model.js";

const kindOf = (type) => (type?.startsWith("image/") ? "image" : type === "application/pdf" ? "pdf" : "text");
const TAGS = ["Certificate", "Photo", "Letter", "Document"];

// Attachments of a person as stored files, oldest first (the order of the list and the lightbox).
const filesOf = (app, person) => (person.attachments || []).map((id) => app.ctl.tree.files[id]).filter(Boolean)
  .sort((a, b) => (sortKey(a.date) ?? 9999) - (sortKey(b.date) ?? 9999));
const itemOf = (app, f) => ({ kind: kindOf(f.type), title: f.title || f.name, sub: [isDate(f.date) ? formatDate(f.date, getLang()) : "", formatBytes(f.size)].filter(Boolean).join(" · "), load: () => app.ctl.files.get(f.id) });

// Lightbox items of a person's image attachments (the profile photo gallery continues with them).
export const attachmentImages = (app, person) => filesOf(app, person).filter((f) => kindOf(f.type) === "image").map((f) => itemOf(app, f));

export function attachmentsSection(app, person, { edit }) {
  const files = filesOf(app, person);
  const section = h("section", { class: "fam-section", "aria-labelledby": `att-${person.id}` });
  const title = h("h3", { class: "m-section-title", id: `att-${person.id}` }, files.length ? t("Attachments · {n}", { n: files.length }) : t("Attachments"));
  const list = h("div", { class: "fam-attlist" });
  const items = files.map((f) => itemOf(app, f));

  files.forEach((f, i) => {
    const kind = kindOf(f.type);
    const thumb = h("span", { class: "m-attach-thumb", "aria-hidden": "true" }, kind === "pdf" ? "PDF" : kind === "text" ? "TXT" : "");
    if (kind === "image") { thumb.dataset.photo = ""; app.ctl.files.get(f.id).then((u) => thumb.replaceChildren(h("img", { src: u, alt: "" }))).catch(() => {}); }
    const open = h("button", { type: "button", class: "fam-attopen", onclick: () => openLightbox(items, i, { title: t("Attachments") }),
      "aria-label": t("Open {title}", { title: f.title || f.name }) },
      thumb, h("span", { class: "m-attach-text" }, f.title || f.name, h("span", {}, items[i].sub)));
    const row = h("div", { class: "m-attach" }, open, f.tag ? h("span", { class: "m-tag" }, t(f.tag)) : null);
    if (edit) {
      const editBtn = h("button", { type: "button", class: "m-circle", "data-size": "xs", "aria-label": t("Edit Details of {title}", { title: f.title || f.name }), title: t("Edit Details"),
        onclick: () => editMeta(row, f) }, icon("pencil", { cls: "" }));
      const del = h("button", { type: "button", class: "m-circle", "data-size": "xs", "aria-label": t("Remove {title}", { title: f.title || f.name }), title: t("Remove") }, icon("trash", { cls: "" }));
      del.addEventListener("click", () => confirmInline(del, {
        text: t("Remove “{title}” from {name}?", { title: f.title || f.name, name: displayName(person) }), confirm: t("Remove"),
        onConfirm: () => app.ctl.edit({ code: "Removed attachment from {name}", vars: { name: displayName(person) } }, (d) => {
          const p = d.people[person.id];
          p.attachments = p.attachments.filter((x) => x !== f.id);
          p.photos = (p.photos || []).filter((x) => x !== f.id);
          const used = Object.values(d.people).some((q) => q.photo === f.id || q.attachments?.includes(f.id) || q.photos?.includes(f.id));
          if (!used) delete d.files[f.id];
        }),
      }));
      row.append(editBtn, del);
    }
    list.append(row);
  });

  function editMeta(row, f) {
    const ti = input(f.title || "", { "data-autofocus": "" });
    const tag = input(f.tag ? t(f.tag) : "", { list: "fam-tags" });
    const dt = dateInput(f.date, { label: t("Date") });
    const form = h("form", { class: "fam-attform" },
      field(t("Title"), ti), h("div", { class: "fam-grid2" }, dt.el, field(t("Tag"), tag)),
      h("datalist", { id: "fam-tags" }, TAGS.map((x) => h("option", { value: t(x) }))),
      h("div", { class: "fam-formbar" },
        h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: () => form.replaceWith(row) }, t("Cancel")),
        h("button", { type: "submit", class: "m-btn" }, t("Save"))));
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      // store tags in English when they match a known one, so they translate
      const raw = tag.value.trim();
      const known = TAGS.find((x) => x.toLowerCase() === raw.toLowerCase() || t(x).toLowerCase() === raw.toLowerCase());
      app.ctl.edit({ code: "Edited attachment of {name}", vars: { name: displayName(person) } }, (d) => {
        Object.assign(d.files[f.id], { title: ti.value.trim(), tag: known || raw, date: dt.value() });
      });
    });
    row.replaceWith(form);
    ti.focus();
  }

  const fileInput = h("input", { type: "file", multiple: true, accept: ACCEPT, class: "fam-sr", tabindex: "-1", "aria-hidden": "true" });
  fileInput.addEventListener("change", () => { upload([...fileInput.files]); fileInput.value = ""; });
  async function upload(list) {
    const errors = [];
    for (const file of list) {
      const c = await checkFile(file);
      if (!c.ok) { errors.push(c.reason === "too-big" ? t("{name} is larger than {mb} MB.", { name: file.name, mb: MAX_FILE_MB }) : t("{name}: only PDF, TXT, JPG, PNG and WebP files are allowed.", { name: file.name })); continue; }
      toast(t("Uploading {name}…", { name: file.name }));
      try {
        const meta = await app.data.uploadFile(file, file.name);
        const base = file.name.replace(/\.[^.]+$/, "");
        app.ctl.edit({ code: "Added attachment to {name}", vars: { name: displayName(person) } }, (d) => {
          d.files[meta.id] = { id: meta.id, name: meta.name || file.name, type: meta.type, size: meta.size, title: base, date: null, tag: meta.type.startsWith("image/") ? "Photo" : "Document", uploadedAt: new Date().toISOString() };
          const p = d.people[person.id];
          if (!p.attachments.includes(meta.id)) p.attachments.push(meta.id);
        });
      } catch (err) {
        errors.push(t("{name} Was Not Uploaded: {msg}", { name: file.name, msg: err?.message || "" }));
      }
    }
    // the panel re-renders after each added file, so messages go to the page-level toast
    if (errors.length) toast(errors.join(" "), { error: true });
    else if (list.length) toast(tn(list.length, "{n} File Added", "{n} Files Added"));
  }

  const drop = edit ? h("div", { class: "m-dropzone fam-drop" },
    icon("upload"),
    h("span", {}, t("Drop Files Here or")),
    h("button", { type: "button", class: "m-pill", onclick: () => fileInput.click() }, t("Choose Files")),
    h("span", { class: "m-hint" }, t("PDF, TXT, JPG, PNG or WebP, Up to {mb} MB Each", { mb: MAX_FILE_MB })), fileInput) : null;
  if (drop) {
    drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("is-over"); });
    drop.addEventListener("dragleave", () => drop.classList.remove("is-over"));
    drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("is-over"); upload([...e.dataTransfer.files]); });
  }
  if (!files.length && !edit) return null;
  section.append(...[title, files.length ? list : null, drop].filter(Boolean));
  return section;
}
