// The app controller: holds the tree, runs every edit on a draft copy, keeps undo/redo,
// saves automatically (debounced, with the version check) and merges after a conflict.

import { buildIndex, displayName, tidyNames } from "./model/model.js";
import { diff, isEmpty, applyPatch, rebase, setEntity, UndoStack } from "./model/history.js";
import { ConflictError, AuthError } from "./data/store.js";
import { t } from "./i18n.js";
import { BlobUrls } from "./ui/dom.js";

const fill = (s, vars) => s.replace(/\{(\w+)\}/g, (_, k) => vars?.[k] ?? "");

export function createController({ store, data }) {
  let tree = null, ix = null, base = null, version = null;
  const undo = new UndoStack();
  let pending = [];           // change log entries not saved yet
  let timer = null, saving = false, again = false, retry = 0, retryTimer = null;
  const files = new BlobUrls((id) => data.fileBlob(id));

  function setTree(next, { keepSelection = true } = {}) {
    tree = next;
    ix = buildIndex(tree);
    const s = store.get();
    const patch = { tree, rev: s.rev + 1 };
    if (!keepSelection || (s.selected && !tree.people[s.selected])) Object.assign(patch, { selected: null, panel: false });
    if (s.focusId && !tree.people[s.focusId]) patch.focusId = null;
    patch.status = Object.keys(tree.people).length ? "ready" : "empty";
    store.set(patch);
  }

  function syncUndo() {
    store.set({ canUndo: undo.canUndo, canRedo: undo.canRedo, undoLabel: undo.peekUndo()?.label || "", redoLabel: undo.peekRedo()?.label || "" });
  }

  const ctl = {
    files,
    get tree() { return tree; },
    get ix() { return ix; },
    get version() { return version; },
    name: (id) => displayName(tree?.people[id]),

    async load() {
      store.set({ status: "loading", error: null });
      const res = await data.load();
      base = structuredClone(res.tree);
      version = res.version;
      undo.clear(); syncUndo();
      files.reset();
      // placeholder names from older versions: stored once without the word, shown per language
      const tidy = structuredClone(res.tree);
      const fixed = tidyNames(tidy);
      setTree(fixed ? tidy : res.tree, { keepSelection: false });
      store.set({ save: "saved", saveError: null, conflicts: [] });
      if (fixed) schedule();
    },

    /**
     * Change the tree. label: { code, vars } message for undo and the change log.
     * fn(draft) mutates a copy; returns whatever fn returns.
     */
    edit(label, fn) {
      const draft = structuredClone(tree);
      const out = fn(draft);
      const patch = diff(tree, draft);
      if (isEmpty(patch)) return out;
      const entry = { code: label.code, vars: label.vars || {}, label: t(label.code, label.vars), patch };
      undo.push(entry); syncUndo();
      pending.push({ summary: fill(label.code, label.vars), code: label.code, vars: label.vars || {} });
      setTree(draft);
      schedule();
      return out;
    },

    undo() {
      const e = undo.undo();
      if (!e) return;
      const next = applyPatch(structuredClone(tree), e.patch, 0);
      pending.push({ summary: `Undo: ${fill(e.code, e.vars)}`, code: "Undo: {what}", vars: { what: fill(e.code, e.vars) } });
      syncUndo(); setTree(next); schedule();
      return e;
    },
    redo() {
      const e = undo.redo();
      if (!e) return;
      const next = applyPatch(structuredClone(tree), e.patch, 1);
      pending.push({ summary: fill(e.code, e.vars), code: e.code, vars: e.vars });
      syncUndo(); setTree(next); schedule();
      return e;
    },

    /** Resolve one conflict after a merge: keep "mine" or "theirs". */
    resolve(key, choice) {
      const s = store.get();
      const c = s.conflicts.find((x) => x.key === key);
      if (!c) return;
      store.set({ conflicts: s.conflicts.filter((x) => x !== c) });
      if (choice === "mine") {
        const draft = structuredClone(tree);
        setEntity(draft, key, structuredClone(c.mine));
        pending.push({ summary: "Kept own version after a conflict", code: "Kept own version after a conflict", vars: {} });
        setTree(draft); schedule();
      }
      if (!store.get().conflicts.length && store.get().save === "conflict") store.set({ save: pending.length ? "pending" : "saved" });
    },

    flush,
    retryNow() { clearTimeout(retryTimer); retry = 0; flush(); },
    get unsaved() { return pending.length > 0 || saving; },

    /** Replace the whole tree (import, restore). */
    replace(next, label) {
      const patch = diff(tree, next);
      if (!isEmpty(patch)) { undo.push({ code: label.code, vars: label.vars || {}, label: t(label.code, label.vars), patch }); syncUndo(); }
      pending.push({ summary: fill(label.code, label.vars), code: label.code, vars: label.vars || {} });
      files.reset();
      setTree(next, { keepSelection: false });
      schedule(0);
    },

    /** After a backup restore on the server: take its tree and version as the new base. */
    adopt(res) {
      base = structuredClone(res.tree); version = res.version;
      undo.clear(); syncUndo(); pending = []; files.reset();
      setTree(res.tree, { keepSelection: false });
      store.set({ save: "saved", saveError: null, conflicts: [] });
    },
  };

  function schedule(ms = 700) {
    if (store.get().save !== "conflict") store.set({ save: "pending" });
    clearTimeout(timer);
    timer = setTimeout(flush, ms);
  }

  async function flush() {
    clearTimeout(timer);
    if (saving) { again = true; return; }
    if (!pending.length && isEmpty(diff(base, tree))) { if (store.get().save !== "conflict") store.set({ save: "saved" }); return; }
    saving = true; again = false;
    const snap = structuredClone(tree);
    const changes = pending; pending = [];
    if (store.get().save !== "conflict") store.set({ save: "saving" });
    try {
      const res = await data.save({ tree: snap, changes, version });
      version = res.version; base = snap; retry = 0;
      store.set({ saveError: null });
    } catch (err) {
      if (err instanceof ConflictError && err.remote?.tree) {
        const { merged, conflicts } = rebase(base, tree, err.remote.tree);
        base = structuredClone(err.remote.tree);
        version = err.remote.version;
        pending = [...changes, ...pending];
        files.reset();
        setTree(merged);
        const s = store.get();
        const all = [...s.conflicts.filter((c) => !conflicts.some((x) => x.key === c.key)), ...conflicts];
        store.set({ conflicts: all, save: all.length ? "conflict" : "pending" });
        again = true;
      } else {
        pending = [...changes, ...pending];
        const msg = err instanceof AuthError ? t("Not Signed In") : err?.message || String(err);
        store.set({ save: "error", saveError: msg });
        if (err instanceof AuthError) store.set({ status: "auth", error: msg });
        else {
          const wait = [5, 15, 30, 60][Math.min(retry++, 3)] * 1000;
          clearTimeout(retryTimer);
          retryTimer = setTimeout(flush, wait);
        }
      }
    } finally {
      saving = false;
    }
    if (again || pending.length) { const now = again; again = false; if (store.get().save !== "error") schedule(now ? 0 : 300); }
    else if (store.get().save !== "conflict" && store.get().save !== "error") store.set({ save: "saved" });
  }

  return ctl;
}
