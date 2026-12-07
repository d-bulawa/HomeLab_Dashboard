// "Files": drop zone and file picker, the list of added files (reorder by drag and drop, buttons
// or Alt+Arrow keys; remove with Undo) and the options for combining them into one PDF.

import { h, icon, iconButton, btn, seg, clear } from "./dom.js";
import { enableReorder } from "./reorder.js";
import { t, tn, fmtSize } from "../i18n.js";
import * as S from "../settings.js";
import { OFFICE_EXT } from "../model/classify.js";

const ACCEPT = [".pdf", "image/jpeg", "image/png", "image/webp", "image/gif", "image/bmp", ".txt", ".md", ".csv", ".log", ".json", ".xml", ...OFFICE_EXT.map((e) => `.${e}`)].join(",");
const KIND = { pdf: ["PDF", "file"], image: ["Image", "image"], text: ["Text", "text"], office: ["Office", "convert"] };

export function picker(onFiles, { multiple = true, accept = ACCEPT } = {}) {
  const input = h("input", { type: "file", accept, multiple, hidden: true });
  input.addEventListener("change", () => { const f = [...input.files]; input.value = ""; if (f.length) onFiles(f); });
  return input;
}

export function mountFiles(app, root) {
  const { store, reg } = app;
  const input = picker((f) => app.addFiles(f));
  const listHost = h("div", { class: "pe-filelist-host" });
  const side = h("aside", { class: "pe-side m-panel pe-card" });

  const drop = h("div", { class: "m-dropzone pe-drop", tabindex: "-1" },
    icon("upload", { cls: "pe-dropico" }),
    h("b", { text: t("Drop Files Here") }),
    h("span", { text: t("PDFs, images (JPG, PNG, WebP) and text files. Office documents need the PDF backend.") }),
    h("div", { class: "pe-droprow" },
      btn(t("Choose Files"), () => input.click(), { iconName: "plus" }),
      btn(t("Try a Sample"), () => app.loadSample(), { variant: "ghost" })),
    input);
  drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("is-over"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("is-over"));
  drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("is-over"); if (e.dataTransfer?.files?.length) app.addFiles(e.dataTransfer.files); });

  clear(root, h("div", { class: "pe-files" }, h("section", { class: "pe-filescol" }, drop, listHost), side));

  let disposeDrag = null;
  function renderList() {
    disposeDrag?.();
    const ids = app.doc().files;
    if (!ids.length) { clear(listHost); return; }
    const move = (from, to) => {
      const d = app.doc();
      const files = d.files.slice();
      const [x] = files.splice(from, 1);
      files.splice(Math.max(0, Math.min(files.length, to)), 0, x);
      app.commit({ ...d, files }, "Move File");
    };
    const remove = (id) => {
      const d = app.doc();
      app.commit({ ...d, files: d.files.filter((f) => f !== id) }, "Remove File");
      app.undoable(t("{name} removed from the list.", { name: reg.files.get(id)?.name || "" }));
    };
    const list = h("ol", { class: "pe-filelist", "aria-label": t("Files in Order") }, ids.map((id, i) => {
      const f = reg.files.get(id);
      if (!f) return null;
      const [kindLabel, kindIcon] = KIND[f.kind] || ["File", "file"];
      const meta = f.status === "error" ? app.fileError(f)
        : [t(kindLabel), fmtSize(f.size), f.pageCount ? tn(f.pageCount, "{n} page", "{n} pages") : null].filter(Boolean).join(" · ");
      const li = h("li", { class: "pe-file", dataset: { id, error: f.status === "error" ? "true" : "" }, tabindex: "0",
        "aria-label": `${f.name}, ${meta}. ${t("Alt+Arrow keys move it.")}`,
        onkeydown: (e) => {
          if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) { e.preventDefault(); move(i, i + (e.key === "ArrowUp" ? -1 : 1)); focusFile(id); }
          else if (e.key === "Delete") { e.preventDefault(); remove(id); }
        } },
        h("span", { class: "m-grip pe-grip", "aria-hidden": "true" }, icon("grip", { cls: "" })),
        h("span", { class: "pe-fileico", "aria-hidden": "true" }, icon(kindIcon, { cls: "" })),
        h("span", { class: "pe-filetext" }, h("b", { text: f.name }), h("span", { class: f.status === "error" ? "pe-err" : "", text: meta })),
        h("span", { class: "pe-fileacts" },
          iconButton("up", t("Move Up"), () => { move(i, i - 1); focusFile(id); }, { disabled: i === 0 }),
          iconButton("down", t("Move Down"), () => { move(i, i + 1); focusFile(id); }, { disabled: i === ids.length - 1 }),
          iconButton("close", t("Remove"), () => remove(id))));
      return li;
    }));
    clear(listHost, h("div", { class: "m-section-title pe-sectitle" }, h("span", { text: tn(ids.length, "{n} file", "{n} files") }), h("span", { text: t("Drag to change the order") })), list);
    disposeDrag = enableReorder(list, {
      itemSelector: ".pe-file", touch: true, canStart: (el, e) => !!e.target.closest(".pe-grip") || e.pointerType === "mouse" && !e.target.closest("button"),
      onDrop: (at, el) => { const from = ids.indexOf(el.dataset.id); move(from, at > from ? at - 1 : at); },
    });
  }
  const focusFile = (id) => requestAnimationFrame(() => root.querySelector(`.pe-file[data-id="${id}"]`)?.focus());

  function renderSide() {
    const st = S.combineSettings();
    const d = app.doc();
    const ready = d.files.filter((id) => reg.files.get(id)?.status === "ready").length;
    const name = h("input", { class: "m-input", type: "text", value: d.title, placeholder: app.fileName().replace(/\.pdf$/, ""), "aria-label": t("File Name") });
    name.addEventListener("change", () => app.commit({ ...app.doc(), title: name.value.trim() }, "Rename"));
    const office = app.backendOnline();
    clear(side,
      h("h2", { class: "pe-h2", text: t("Combine into One PDF") }),
      h("p", { class: "m-hint", text: t("Images and text files become pages with these settings. PDFs keep their pages.") }),
      h("div", { class: "m-field" }, h("span", { class: "m-label", text: t("Page Size") }),
        seg([["a4", "A4"], ["letter", t("Letter")], ["fit", t("Fit Image")]], st.size, (v) => { S.set("page-size", v); renderSide(); }, t("Page Size"))),
      h("div", { class: "m-field" }, h("span", { class: "m-label", text: t("Orientation") }),
        seg([["auto", t("Auto")], ["portrait", t("Portrait")], ["landscape", t("Landscape")]], st.orientation, (v) => S.set("orientation", v), t("Orientation"))),
      h("div", { class: "m-field" }, h("span", { class: "m-label", text: t("Margin") }),
        seg([["none", t("None")], ["small", t("Small")]], st.margin, (v) => S.set("margin", v), t("Margin"))),
      h("label", { class: "m-field" }, h("span", { class: "m-label", text: t("File Name") }), name),
      btn(t("Combine"), () => app.combine(), { iconName: "check", disabled: !ready || !!store.get().busy, cls: "pe-wide" }),
      d.pages.length ? h("p", { class: "m-hint", text: t("Combining again replaces the current pages; Undo brings them back.") }) : null,
      h("div", { class: "m-notice", dataset: { level: office ? "" : "warn" } },
        h("span", { text: office ? t("PDF backend connected: Office documents (Word, Excel, PowerPoint, OpenDocument, RTF) are converted when added.") : t("Office documents need the PDF backend. Everything else works without it.") })));
  }

  const unsub = store.subscribe((changed) => {
    if (changed.has("doc")) { renderList(); renderSide(); }
    else if (changed.has("backend") || changed.has("busy")) renderSide();
  });
  renderList();
  renderSide();
  return { destroy() { unsub(); disposeDrag?.(); } };
}
