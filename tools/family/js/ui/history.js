// Changes and backups: the change log (who changed what, when) and the server's
// timestamped backups with restore (inline confirmation). Export and import of the
// full archive (ZIP: tree.json, without private people unless chosen in local mode, plus
// their files and, in local mode, changes.json with the change log).

import { h, icon, clear } from "./dom.js";
import { openDialog, confirmInline } from "./dialogs.js";
import { toast } from "./popover.js";
import { t, tn, formatStamp, formatBytes } from "../i18n.js";
import { writeZip, readZip, textBytes } from "../data/archive.js";
import { withoutPrivate, validateTree, filesOf } from "../model/model.js";
import { FILE_TYPES } from "../data/store.js";

export function openHistory(app) {
  const body = h("div", { class: "fam-dialogbody" });
  const tabs = h("div", { class: "m-tabs", role: "group", "aria-label": t("Show") });
  let tab = "changes";
  const renderTabs = () => clear(tabs, [["changes", t("Changes")], ["backups", t("Backups")]].map(([v, l]) =>
    h("button", { type: "button", class: "m-tab", "aria-current": String(tab === v), onclick: () => { tab = v; renderTabs(); load(); } }, l)));
  renderTabs();
  async function load() {
    clear(body, h("div", { class: "m-skel fam-skelrow" }), h("div", { class: "m-skel fam-skelrow" }));
    try {
      if (tab === "changes") {
        const list = await app.data.changes({ limit: 100 });
        clear(body, list.length ? h("div", { class: "m-history" }, list.map((c) => h("div", { class: "m-history-item fam-logitem" },
          h("b", {}, formatStamp(c.at)), h("span", {}, c.code ? t(c.code, c.vars) : c.summary, c.user ? h("small", { class: "fam-age" }, ` · ${c.user}`) : null))))
          : h("p", { class: "m-pop-empty" }, t("No changes yet.")));
      } else {
        const list = await app.data.listBackups();
        clear(body, h("p", { class: "m-hint" }, app.local ? t("A backup is made on this device on every save. Kept: the last 20, then one per day for 60 days.") : t("A backup is made on every save. Kept: all from the last 7 days, one per day for 90 days, then one per month.")),
          list.length ? h("div", { class: "fam-backups" }, list.map((b) => {
            const btn = h("button", { type: "button", class: "m-pill" }, t("Restore"));
            btn.addEventListener("click", () => confirmInline(btn, {
              text: t("Restore the backup from {date}? The current state is backed up first.", { date: formatStamp(b.at) }), confirm: t("Restore"),
              onConfirm: async () => {
                try {
                  await app.ctl.flush();
                  const res = await app.data.restoreBackup(b.id);
                  app.ctl.adopt(res);
                  toast(t("Backup from {date} restored.", { date: formatStamp(b.at) }));
                  load();
                } catch (err) { toast(t("Restore Failed: {msg}", { msg: err?.message || "" }), { error: true }); }
              },
            }));
            return h("div", { class: "m-attach fam-backup" }, h("span", { class: "m-attach-text" }, formatStamp(b.at),
              h("span", {}, [b.people != null ? tn(b.people, "{n} Person", "{n} People") : "", formatBytes(b.size)].filter(Boolean).join(" · "))), btn);
          })) : h("p", { class: "m-pop-empty" }, t("No backups yet.")));
      }
    } catch (err) {
      clear(body, h("div", { class: "m-notice", "data-level": "error", role: "alert" }, t("Could Not Load: {msg}", { msg: err?.message || "" })));
    }
  }
  openDialog({ title: t("Changes and Backups"), wide: true, content: () => [h("div", { class: "fam-dialogtabs" }, tabs), body] });
  load();
}

const safeName = (s) => String(s || "file").replace(/[^\w.\-]+/g, "_").slice(0, 80);

/**
 * Server mode: exports straight away, without people marked private. Local mode: asks first,
 * private people included by default (the archive is the backup and the way to move to the
 * family server), plus the change log.
 */
export function exportArchive(app) {
  if (!app.local) return writeArchive(app, { withPrivate: false });
  const nPrivate = Object.values(app.ctl.tree.people).filter((p) => p.private).length;
  const sw = h("button", { type: "button", class: "m-switch", role: "switch", "aria-checked": "true", "aria-labelledby": "fam-exp-private",
    onclick: () => sw.setAttribute("aria-checked", String(sw.getAttribute("aria-checked") !== "true")) });
  const { close } = openDialog({
    title: t("Export Archive"),
    content: (close) => [h("div", { class: "fam-dialogbody" },
      h("p", { class: "m-hint" }, t("A ZIP file with the tree, all photos and documents and the change log. Keep it somewhere safe: it is your backup and the way to move to the family server later.")),
      nPrivate ? h("div", { class: "m-row" }, h("span", { id: "fam-exp-private" }, t("Include People Marked Private ({n})", { n: nPrivate })), sw) : null,
      nPrivate ? h("p", { class: "m-hint" }, t("Only for your own backup or for moving. Do not pass such an archive on.")) : null),
      h("div", { class: "fam-dialogbar" },
        h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: () => close() }, t("Cancel")),
        h("button", { type: "button", class: "m-btn", "data-autofocus": "", onclick: () => { close(); writeArchive(app, { withPrivate: !nPrivate || sw.getAttribute("aria-checked") === "true", withLog: true }); } }, icon("download"), t("Export")))],
  });
  void close;
}

async function writeArchive(app, { withPrivate, withLog = false }) {
  const tree = withPrivate ? structuredClone(app.ctl.tree) : withoutPrivate(app.ctl.tree);
  const skipped = Object.keys(app.ctl.tree.people).length - Object.keys(tree.people).length;
  toast(t("Preparing the Archive…"));
  try {
    await app.ctl.flush();
    const entries = [];
    for (const f of Object.values(tree.files)) {
      const blob = await app.data.fileBlob(f.id);
      entries.push({ name: `files/${f.id}-${safeName(f.name)}`, data: new Uint8Array(await blob.arrayBuffer()) });
    }
    const manifest = { app: "mace-family", schema: tree.schema, exportedAt: new Date().toISOString(), people: Object.keys(tree.people).length, privateLeftOut: skipped, privateIncluded: withPrivate };
    entries.unshift({ name: "tree.json", data: textBytes(JSON.stringify(tree, null, 1)), compress: true }, { name: "manifest.json", data: textBytes(JSON.stringify(manifest, null, 1)), compress: true });
    if (withLog && app.data.allChanges) entries.push({ name: "changes.json", data: textBytes(JSON.stringify(await app.data.allChanges())), compress: true });
    const zip = await writeZip(entries);
    const a = h("a", { href: URL.createObjectURL(zip), download: `mace-family-${new Date().toISOString().slice(0, 10)}.zip` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    app.exported?.();
    toast(skipped ? t("Archive exported. {n} private people were left out.", { n: skipped }) : t("Archive exported."));
  } catch (err) {
    toast(t("Export Failed: {msg}", { msg: err?.message || "" }), { error: true });
  }
}

export function importArchive(app) {
  const fileIn = h("input", { type: "file", accept: ".zip,application/zip", class: "fam-sr" });
  const status = h("div", { "aria-live": "polite" });
  let parsed = null;
  const go = h("button", { type: "button", class: "m-btn", disabled: true }, t("Replace Tree"));
  fileIn.addEventListener("change", async () => {
    const f = fileIn.files[0];
    parsed = null; go.disabled = true;
    if (!f) return;
    try {
      const zip = await readZip(f);
      const raw = zip.get("tree.json");
      if (!raw) throw new Error(t("No tree.json in the archive"));
      const tree = validateTree(JSON.parse(new TextDecoder().decode(raw)));
      const blobs = new Map();
      for (const [name, data] of zip) {
        const m = /^files\/([^-/]+)-/.exec(name);
        if (m && tree.files[m[1]]) blobs.set(m[1], new Blob([data], { type: tree.files[m[1]].type }));
      }
      const missing = Object.keys(tree.files).filter((id) => !blobs.has(id)).length;
      let log = null;
      try { const c = zip.get("changes.json"); if (c) log = JSON.parse(new TextDecoder().decode(c)); } catch { log = null; }
      parsed = { tree, blobs, log };
      go.disabled = false;
      clear(status, h("div", { class: "m-notice", "data-level": "warn" }, h("span", {},
        t("{p} and {f} in the archive.", { p: tn(Object.keys(tree.people).length, "{n} Person", "{n} People"), f: tn(blobs.size, "{n} File", "{n} Files") }),
        missing ? ` ${t("{n} files are missing.", { n: missing })}` : "",
        " ", h("b", {}, app.local ? t("Importing replaces the whole tree. You can undo it, and a backup stays on this device.") : t("Importing replaces the whole tree. You can undo it, and the server keeps a backup.")))));
    } catch (err) {
      clear(status, h("div", { class: "m-notice", "data-level": "error", role: "alert" }, t("Not a Mace Family Archive: {msg}", { msg: err?.message || "" })));
    }
  });
  let closeDlg = null;
  go.addEventListener("click", async () => {
    if (!parsed) return;
    go.disabled = true;
    clear(status, h("p", { class: "m-hint" }, t("Uploading Files…")));
    try {
      const { tree, blobs } = parsed;
      const remap = new Map();
      for (const [id, blob] of blobs) {
        if (!FILE_TYPES[blob.type]) continue;
        const meta = await app.data.uploadFile(blob, tree.files[id].name);
        remap.set(id, meta.id);
      }
      const files = {};
      for (const [id, f] of Object.entries(tree.files)) { const nid = remap.get(id); if (nid) files[nid] = { ...f, id: nid }; }
      tree.files = files;
      for (const p of Object.values(tree.people)) {
        p.photo = p.photo ? remap.get(p.photo) || null : null;
        p.photos = (p.photos || []).map((x) => remap.get(x)).filter(Boolean);
        p.attachments = (p.attachments || []).map((x) => remap.get(x)).filter(Boolean);
        void filesOf;
      }
      if (parsed.log && app.data.importChanges) await app.data.importChanges(parsed.log);
      app.ctl.replace(tree, { code: "Imported an archive", vars: {} });
      toast(t("Archive imported."));
      closeDlg?.();
    } catch (err) {
      go.disabled = false;
      clear(status, h("div", { class: "m-notice", "data-level": "error", role: "alert" }, t("Import Failed: {msg}", { msg: err?.message || "" })));
    }
  });
  const { close } = openDialog({
    title: t("Import Archive"),
    content: (close) => [h("div", { class: "fam-dialogbody" },
      h("p", { class: "m-hint" }, t("A ZIP file exported from Mace Family.")),
      h("label", { class: "m-btn", "data-variant": "ghost", tabindex: "0", onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fileIn.click(); } } }, icon("upload"), t("Choose Archive"), fileIn),
      status),
      h("div", { class: "fam-dialogbar" }, h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: () => close() }, t("Cancel")), go)],
  });
  closeDlg = close;
}
