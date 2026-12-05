// Changes and backups (change log, backups with restore after an inline confirmation),
// export (one JSON file with every recipe and its photos) and import (adds new recipes;
// for recipes that exist with different content you pick per recipe).

import { h, icon, clear } from "./dom.js";
import { openDialog, confirmInline } from "./dialogs.js";
import { toast } from "./popover.js";
import { t, tn, formatStamp, formatBytes } from "../i18n.js";
import { exportArchive as buildArchive, readArchive, compareBooks } from "../data/archive.js";

export function openHistory(app) {
  const body = h("div", { class: "ml-dialogbody" });
  const tabs = h("div", { class: "m-tabs", role: "group", "aria-label": t("Show") });
  let tab = "changes";
  const renderTabs = () => clear(tabs, [["changes", t("Changes")], ["backups", t("Backups")]].map(([v, l]) =>
    h("button", { type: "button", class: "m-tab", "aria-current": String(tab === v), onclick: () => { tab = v; renderTabs(); load(); } }, l)));
  renderTabs();
  async function load() {
    clear(body, h("div", { class: "m-skel ml-skelrow" }), h("div", { class: "m-skel ml-skelrow" }));
    try {
      if (tab === "changes") {
        const list = await app.data.changes({ limit: 100 });
        clear(body, list.length ? h("div", { class: "m-history" }, list.map((c) => h("div", { class: "m-history-item ml-logitem" },
          h("b", {}, formatStamp(c.at)), h("span", {}, c.code ? t(c.code, c.vars) : c.summary, c.user ? h("small", { class: "ml-logwho" }, ` · ${c.user}`) : null))))
          : h("p", { class: "m-pop-empty" }, t("No changes yet.")));
      } else {
        const list = await app.data.listBackups();
        clear(body, h("p", { class: "m-hint" }, app.local ? t("A backup is made on this device on every save. Kept: the last 20, then one per day for 60 days.") : t("A backup is made on every save. Kept: all from the last 7 days, one per day for 90 days, then one per month.")),
          list.length ? h("div", { class: "ml-backups" }, list.map((b) => {
            const btn = h("button", { type: "button", class: "m-pill" }, t("Restore"));
            btn.addEventListener("click", () => confirmInline(btn, {
              text: t("Restore the backup from {date}? The current state is backed up first.", { date: formatStamp(b.at) }), confirm: t("Restore"),
              onConfirm: async () => {
                try {
                  await app.ctl.flush();
                  app.ctl.adopt(await app.data.restoreBackup(b.id));
                  toast(t("Backup from {date} restored.", { date: formatStamp(b.at) }));
                  load();
                } catch (err) { toast(t("Restore Failed: {msg}", { msg: t(err?.message || "") }), { error: true }); }
              },
            }));
            return h("div", { class: "m-attach ml-backup" }, h("span", { class: "m-attach-text" }, formatStamp(b.at),
              h("span", {}, [b.recipes != null ? tn(b.recipes, "{n} Recipe", "{n} Recipes") : "", formatBytes(b.size)].filter(Boolean).join(" · "))), btn);
          })) : h("p", { class: "m-pop-empty" }, t("No backups yet.")));
      }
    } catch (err) {
      clear(body, h("div", { class: "m-notice", "data-level": "error", role: "alert" }, t("Could Not Load: {msg}", { msg: t(err?.message || "") })));
    }
  }
  openDialog({ title: t("Changes and Backups"), wide: true, content: () => [h("div", { class: "ml-dialogtabs" }, tabs), body] });
  load();
}

export async function exportArchive(app) {
  toast(t("Preparing the Archive…"));
  try {
    await app.ctl.flush();
    const blob = await buildArchive(app.ctl.book, (id) => app.data.fileBlob(id));
    const a = h("a", { href: URL.createObjectURL(blob), download: `mace-meals-${new Date().toISOString().slice(0, 10)}.json` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    app.exported?.();
    toast(t("Archive exported."));
  } catch (err) {
    toast(t("Export Failed: {msg}", { msg: t(err?.message || "") }), { error: true });
  }
}

export function importArchive(app) {
  const fileIn = h("input", { type: "file", accept: ".json,application/json", class: "ml-sr" });
  const status = h("div", { class: "ml-importstatus", "aria-live": "polite" });
  let parsed = null, cmp = null;
  const take = new Set(); // ids of changed recipes to replace with the archive's version
  const go = h("button", { type: "button", class: "m-btn", disabled: true }, t("Import"));
  fileIn.addEventListener("change", async () => {
    const f = fileIn.files[0];
    parsed = null; cmp = null; take.clear(); go.disabled = true;
    if (!f) return;
    try {
      parsed = await readArchive(f);
      cmp = compareBooks(app.ctl.book, parsed.book);
      go.disabled = !cmp.added.length && !cmp.changed.length;
      clear(status,
        h("div", { class: "m-notice", "data-level": "warn" }, h("span", {},
          t("{a} new, {c} changed, {s} unchanged.", { a: tn(cmp.added.length, "{n} Recipe", "{n} Recipes"), c: cmp.changed.length, s: cmp.same.length }), " ",
          t("Nothing is deleted. You can undo the import."))),
        cmp.changed.length ? [h("div", { class: "m-label" }, t("Changed Recipes: Use the Archive's Version?")),
          h("div", { class: "ml-importlist" }, cmp.changed.map(({ mine, theirs }) => {
            const sw = h("button", { type: "button", class: "m-switch", role: "switch", "aria-checked": "false", "aria-label": t("Use the Archive's Version of {title}", { title: mine.title }),
              onclick: () => { const on = sw.getAttribute("aria-checked") !== "true"; sw.setAttribute("aria-checked", String(on)); if (on) take.add(theirs.id); else take.delete(theirs.id); } });
            return h("div", { class: "m-row" }, h("span", { lang: mine.lang }, mine.title, h("small", { class: "ml-logwho" }, ` · ${formatStamp(mine.updated)} → ${formatStamp(theirs.updated)}`)), sw);
          }))] : null);
    } catch (err) {
      clear(status, h("div", { class: "m-notice", "data-level": "error", role: "alert" }, t("Not a Mace Meals Archive: {msg}", { msg: t(err?.message || "") })));
    }
  });
  let closeDlg = null;
  go.addEventListener("click", async () => {
    if (!parsed) return;
    go.disabled = true;
    clear(status, h("p", { class: "m-hint" }, t("Uploading Photos…")));
    try {
      const chosen = [...cmp.added, ...cmp.changed.filter((c) => take.has(c.theirs.id)).map((c) => c.theirs)];
      const next = structuredClone(app.ctl.book);
      const remap = new Map();
      for (const r of chosen) {
        if (r.photo && parsed.photos.has(r.photo) && !remap.has(r.photo)) {
          const meta = await app.data.uploadFile(parsed.photos.get(r.photo), parsed.book.files[r.photo]?.name || "photo.jpg");
          remap.set(r.photo, meta);
        }
      }
      for (const r of chosen) {
        const copy = structuredClone(r);
        const meta = r.photo ? remap.get(r.photo) : null;
        copy.photo = meta?.id || (r.photo && next.files[r.photo] ? r.photo : null);
        if (meta) next.files[meta.id] = { id: meta.id, name: meta.name, type: meta.type, size: meta.size };
        next.recipes[copy.id] = copy;
      }
      app.ctl.replace(next, { code: "Imported {n} Recipes", vars: { n: chosen.length } });
      toast(t("Archive imported."));
      closeDlg?.();
    } catch (err) {
      go.disabled = false;
      clear(status, h("div", { class: "m-notice", "data-level": "error", role: "alert" }, t("Import Failed: {msg}", { msg: t(err?.message || "") })));
    }
  });
  const { close } = openDialog({
    title: t("Import Archive"),
    content: (close) => [h("div", { class: "ml-dialogbody" },
      h("p", { class: "m-hint" }, t("A JSON file exported from Mace Meals, or a Körbchen export, with recipes and photos.")),
      h("label", { class: "m-btn", "data-variant": "ghost", tabindex: "0", onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fileIn.click(); } } }, icon("upload"), t("Choose Archive"), fileIn),
      status),
      h("div", { class: "ml-dialogbar" }, h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: () => close() }, t("Cancel")), go)],
  });
  closeDlg = close;
}
