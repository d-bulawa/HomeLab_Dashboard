// The app controller: holds the book, runs every edit on a draft copy, keeps undo/redo,
// saves automatically (debounced, with the version check) and merges after a conflict.
// Same pattern as Mace Family (tools/family/js/app.js), over the maps recipes and files.

import { diff, isEmpty, applyPatch, rebase, setEntity, UndoStack } from "./model/history.js";
import { validateBook } from "./model/recipe.js";
import { ConflictError, AuthError } from "./data/store.js";
import { t } from "./i18n.js";
import { BlobUrls } from "./ui/dom.js";

const fill = (s, vars) => s.replace(/\{(\w+)\}/g, (_, k) => vars?.[k] ?? "");

export function createController({ store, data }) {
  let book = null, base = null, version = null;
  const undo = new UndoStack();
  let pending = [];
  let timer = null, saving = false, again = false, retry = 0, retryTimer = null;
  const files = new BlobUrls((id) => data.fileBlob(id));

  function setBook(next) {
    book = next;
    const s = store.get();
    store.set({ book, rev: s.rev + 1, status: Object.keys(book.recipes).length ? "ready" : "empty" });
  }
  function syncUndo() {
    store.set({ canUndo: undo.canUndo, canRedo: undo.canRedo, undoLabel: undo.peekUndo()?.label || "", redoLabel: undo.peekRedo()?.label || "" });
  }
  const entry = (label, patch) => ({ code: label.code, vars: label.vars || {}, label: t(label.code, label.vars), patch });

  const ctl = {
    files,
    get book() { return book; },
    get version() { return version; },
    recipe: (id) => book?.recipes[id] || null,

    async load() {
      store.set({ status: "loading", error: null });
      const res = await data.load();
      const b = validateBook(res.book);
      base = structuredClone(b);
      version = res.version;
      undo.clear(); syncUndo(); files.reset();
      setBook(b);
      store.set({ save: "saved", saveError: null, conflicts: [] });
    },

    /** Change the book. label: { code, vars } for undo and the change log; fn(draft) mutates a copy. */
    edit(label, fn, { merge } = {}) {
      const draft = structuredClone(book);
      const out = fn(draft);
      const patch = diff(book, draft);
      if (isEmpty(patch)) return out;
      // typing in one field: fold into the previous undo step of the same kind
      const top = undo.peekUndo();
      if (merge && top?.merge === merge && !undo.canRedo) {
        for (const [m, ids] of Object.entries(patch)) for (const [id, pair] of Object.entries(ids)) {
          (top.patch[m] ||= {});
          top.patch[m][id] = [top.patch[m][id] ? top.patch[m][id][0] : pair[0], pair[1]];
        }
      } else {
        undo.push({ ...entry(label, patch), merge }); syncUndo();
        pending.push({ summary: fill(label.code, label.vars), code: label.code, vars: label.vars || {} });
      }
      setBook(draft);
      schedule();
      return out;
    },

    undo() {
      const e = undo.undo();
      if (!e) return null;
      const next = applyPatch(structuredClone(book), e.patch, 0);
      pending.push({ summary: `Undo: ${fill(e.code, e.vars)}`, code: "Undo: {what}", vars: { what: fill(e.code, e.vars) } });
      syncUndo(); setBook(next); schedule();
      return e;
    },
    redo() {
      const e = undo.redo();
      if (!e) return null;
      const next = applyPatch(structuredClone(book), e.patch, 1);
      pending.push({ summary: fill(e.code, e.vars), code: e.code, vars: e.vars });
      syncUndo(); setBook(next); schedule();
      return e;
    },

    resolve(key, choice) {
      const s = store.get();
      const c = s.conflicts.find((x) => x.key === key);
      if (!c) return;
      store.set({ conflicts: s.conflicts.filter((x) => x !== c) });
      if (choice === "mine") {
        const draft = structuredClone(book);
        setEntity(draft, key, structuredClone(c.mine));
        pending.push({ summary: "Kept Own Version after a Conflict", code: "Kept Own Version after a Conflict", vars: {} });
        setBook(draft); schedule();
      }
      if (!store.get().conflicts.length && store.get().save === "conflict") store.set({ save: pending.length ? "pending" : "saved" });
    },

    flush,
    retryNow() { clearTimeout(retryTimer); retry = 0; flush(); },
    get unsaved() { return pending.length > 0 || saving; },

    /** Replace the whole book (import), as one undo step. */
    replace(next, label) {
      const patch = diff(book, next);
      if (isEmpty(patch)) return;
      undo.push(entry(label, patch)); syncUndo();
      pending.push({ summary: fill(label.code, label.vars), code: label.code, vars: label.vars || {} });
      setBook(next); schedule(0);
    },

    /** After a backup restore on the server: its book and version are the new base. */
    adopt(res) {
      const b = validateBook(res.book);
      base = structuredClone(b); version = res.version;
      undo.clear(); syncUndo(); pending = []; files.reset();
      setBook(b);
      store.set({ save: "saved", saveError: null, conflicts: [] });
    },
  };

  function schedule(ms = 800) {
    if (store.get().save !== "conflict") store.set({ save: "pending" });
    clearTimeout(timer);
    timer = setTimeout(flush, ms);
  }

  async function flush() {
    clearTimeout(timer);
    if (saving) { again = true; return; }
    if (!pending.length && isEmpty(diff(base, book))) { if (store.get().save !== "conflict") store.set({ save: "saved" }); return; }
    saving = true; again = false;
    const snap = structuredClone(book);
    const changes = pending; pending = [];
    if (store.get().save !== "conflict") store.set({ save: "saving" });
    try {
      const res = await data.save({ book: snap, changes, version });
      version = res.version; base = snap; retry = 0;
      store.set({ saveError: null });
    } catch (err) {
      if (err instanceof ConflictError && err.remote?.book) {
        const remote = validateBook(err.remote.book);
        const { merged, conflicts } = rebase(base, book, remote);
        base = structuredClone(remote);
        version = err.remote.version;
        pending = [...changes, ...pending];
        setBook(merged);
        const s = store.get();
        const all = [...s.conflicts.filter((c) => !conflicts.some((x) => x.key === c.key)), ...conflicts];
        store.set({ conflicts: all, save: all.length ? "conflict" : "pending" });
        again = true;
      } else {
        pending = [...changes, ...pending];
        const msg = err instanceof AuthError ? t("Not Signed In") : t(err?.message || String(err));
        store.set({ save: "error", saveError: msg });
        if (err instanceof AuthError) store.set({ status: "auth", error: msg });
        else {
          const wait = [5, 15, 30, 60][Math.min(retry++, 3)] * 1000;
          clearTimeout(retryTimer);
          retryTimer = setTimeout(flush, wait);
        }
      }
    } finally { saving = false; }
    if (again || pending.length) { const now = again; again = false; if (store.get().save !== "error") schedule(now ? 0 : 300); }
    else if (store.get().save !== "conflict" && store.get().save !== "error") store.set({ save: "saved" });
  }

  return ctl;
}
