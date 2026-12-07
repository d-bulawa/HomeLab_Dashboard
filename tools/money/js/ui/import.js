// Import: drop statement files (PDF, CSV, CAMT.053 XML), see what was read, correct it and save.
// Files are parsed in this browser and never uploaded; only the bookings are sent to the server on save.
// Each statement becomes a preview card: account, sum check against opening/closing balance, what is new
// and what is already stored, and the rows to correct or skip.

import { h, icon, btn, select, clear } from "./dom.js";
import { t, tn, getLang, num } from "../i18n.js";
import { money, date, maskIban } from "./fmt.js";
import { readStatementFile, ImportError } from "../import/index.js";
import { prepareItem, planItem, mergeItem } from "../model/import-plan.js";
import { parseAmount, amountToInput } from "../model/money.js";
import { parseDate } from "../model/dates.js";
import { KIND_LABELS } from "./accounts.js";
import { mountEnrichCard } from "./enrich.js";

const MAX_SHOWN = 80;

export function mountImport(app, root) {
  const { store } = app;
  let items = [];
  let problems = [];      // { key, name, message, diagnosis }
  let reading = 0;
  let saving = false;
  const input = h("input", { type: "file", multiple: true, accept: ".pdf,.csv,.txt,.xml,application/pdf,text/csv,text/xml", hidden: true, onchange: () => { addFiles(input.files); input.value = ""; } });
  const drop = h("div", { class: "m-dropzone mn-drop", tabindex: "0", role: "button", "aria-label": t("Choose statement files") },
    icon("upload", { cls: "mn-dropico" }),
    h("b", {}, t("Drop statements here")),
    h("span", {}, t("PDF statements (Sparkasse, comdirect), CSV exports or CAMT.053 XML. Several files and accounts at once.")),
    h("span", { class: "m-hint" }, t("The files are read in this browser and are not uploaded or kept.")),
    btn(t("Choose Files"), () => input.click(), { iconName: "plus" }), input);
  drop.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.click(); } });
  for (const ev of ["dragenter", "dragover"]) drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("is-over"); });
  for (const ev of ["dragleave", "drop"]) drop.addEventListener(ev, () => drop.classList.remove("is-over"));
  drop.addEventListener("drop", (e) => { e.preventDefault(); if (e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files); });

  const list = h("div", { class: "mn-itemlist" });
  const bar = h("div", { class: "mn-savebar", hidden: true });
  const enrichBox = h("div", { class: "mn-enrichbox" });
  clear(root, h("div", { class: "mn-import" }, h("div", { class: "mn-card mn-pane" }, drop), list, bar, enrichBox));
  const enrich = mountEnrichCard(app, enrichBox);

  async function addFiles(fileList) {
    const files = [...fileList];          // a copy: the input's own list is emptied when the field is reset
    reading += files.length; drawList();
    const { extractPdfPages } = await import("../import/pdf-extract.js");
    for (const file of files) {
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const r = await readStatementFile(bytes, { extractPdfPages });
        const writable = app.writable();
        for (const st of r.statements) items.push(prepareItem(st, { name: file.name, kind: r.kind, accounts: writable }));
      } catch (err) {
        const known = err instanceof ImportError;
        problems.push({ key: `p${Date.now()}${Math.random()}`, name: file.name, message: known ? t(err.message) : t("The file could not be read."), diagnosis: known && err.extra?.diagnosis ? err.extra.diagnosis : null });
        if (!known) console.warn(err?.name);
      }
      reading--;
      drawList();
    }
  }

  const decimal = () => (getLang() === "de" ? "," : ".");
  const docOf = (item) => store.get().docs[item.accountId] || null;

  function drawList() {
    clear(list);
    if (reading) list.append(h("div", { class: "mn-reading", role: "status" }, h("span", { class: "mn-spinner", "aria-hidden": "true" }), tn(reading, "Reading {n} file…", "Reading {n} files…")));
    for (const p of problems) list.append(problemCard(p));
    for (const item of items) list.append(itemCard(item));
    drawBar();
  }

  function problemCard(p) {
    const card = h("div", { class: "m-notice mn-problem", "data-level": "error", role: "alert" },
      h("div", { class: "mn-problemtext" }, h("b", {}, p.name), h("div", {}, p.message)),
      h("div", { class: "mn-problemacts" },
        p.diagnosis ? btn(t("Show Diagnosis"), () => { const box = card.querySelector(".mn-diag"); box.hidden = !box.hidden; if (!box.hidden) box.querySelector("textarea").value = p.diagnosis(); }, { variant: "ghost", cls: "mn-small" }) : null,
        btn(t("Dismiss"), () => { problems = problems.filter((x) => x !== p); drawList(); }, { variant: "ghost", cls: "mn-small" })));
    if (p.diagnosis) {
      const ta = h("textarea", { class: "m-textarea mn-diagtext", readonly: true, rows: 10, "aria-label": t("Anonymised layout of the PDF") });
      card.append(h("div", { class: "mn-diag", hidden: true },
        h("p", { class: "m-hint" }, t("Shows only where the columns are: digits are replaced by 9, words by x. It contains no names, numbers or amounts. Send this text when you want a new layout supported.")),
        ta, btn(t("Copy"), () => { ta.select(); navigator.clipboard?.writeText(ta.value).then(() => app.toast(t("Copied"))); }, { variant: "ghost", cls: "mn-small", iconName: "copy" })));
    }
    return card;
  }

  function itemCard(item) {
    const st = item.st;
    const card = h("section", { class: "mn-card mn-item", "aria-label": item.name });
    const summary = h("div", { class: "mn-summary" });
    const rowsBox = h("div", { class: "mn-rowsbox" });
    let open = item.rows.length <= 40;

    const accountSel = select([...app.writable().map((d) => [d.id, d.name]), ["", t("New account…")]], item.accountId, (v) => { item.accountId = v; drawSummary(); drawNew(); drawBar(); }, t("Account"));
    const newBox = h("div", { class: "mn-newacct" });
    function drawNew() {
      clear(newBox);
      if (item.accountId) return;
      const name = h("input", { class: "m-input", type: "text", value: item.newAccount.name, "aria-label": t("Account name"), maxlength: 80, onchange: () => { item.newAccount.name = name.value; drawBar(); } });
      newBox.append(h("label", { class: "m-field" }, h("span", { class: "m-label" }, t("Name of the new account")), name),
        h("label", { class: "m-field" }, h("span", { class: "m-label" }, t("Type")), select(Object.entries(KIND_LABELS).map(([k, l]) => [k, t(l)]), item.newAccount.kind, (v) => { item.newAccount.kind = v; })));
    }

    function drawSummary() {
      const doc = docOf(item);
      const p = planItem(item, doc);
      item.plan = p;
      clear(summary);
      const chips = [h("span", { class: "m-tag", "data-accent": p.counts.new ? "" : null }, tn(p.counts.new, "{n} new", "{n} new"))];
      if (p.counts.duplicate) chips.push(h("span", { class: "m-tag" }, tn(p.counts.duplicate, "{n} already imported", "{n} already imported")));
      if (p.counts.skip) chips.push(h("span", { class: "m-tag" }, tn(p.counts.skip, "{n} skipped", "{n} skipped")));
      if (p.counts.invalid) chips.push(h("span", { class: "m-tag" }, tn(p.counts.invalid, "{n} to fix", "{n} to fix")));
      summary.append(h("div", { class: "mn-chips" }, chips));
      const c = p.check;
      if (c.state === "ok") summary.append(h("div", { class: "m-notice mn-check", "data-level": "ok" }, h("span", {}, h("b", {}, t("Sum check passed. ")), t("Opening balance {a} plus the bookings equals the closing balance {b}.", { a: money(st.opening, st.currency), b: money(st.closing, st.currency) }))));
      else if (c.state === "mismatch") summary.append(h("div", { class: "m-notice mn-check", "data-level": "warn", role: "alert" }, h("span", {}, h("b", {}, t("Sum check failed. ")), t("The bookings differ from the statement by {diff}. Check the amounts below, or a booking may have been missed or read twice.", { diff: money(Math.abs(c.diff), st.currency) }))));
      else summary.append(h("div", { class: "m-notice mn-check" }, t("This file has no balances, so the sum cannot be checked. Look through the bookings before saving.")));
      if (p.chain === "gap") summary.append(h("div", { class: "m-notice", "data-level": "warn" }, t("The opening balance differs from the closing balance of the previous statement of this account. A statement may be missing.")));
      for (const w of st.warnings) if (w.code !== "no-balance") summary.append(h("div", { class: "m-notice" }, t(w.text)));
      if (doc && doc.currency !== st.currency) summary.append(h("div", { class: "m-notice", "data-level": "error", role: "alert" }, t("This statement is in {a}, the account in {b}. Choose another account.", { a: st.currency, b: doc.currency })));
      for (const r of rowsBox.querySelectorAll("tr[data-key]")) {
        const e = p.rows.find((x) => x.row.key === r.dataset.key);
        const cell = r.querySelector(".mn-status");
        if (e && cell) { cell.textContent = t(STATUS[e.status]); r.dataset.status = e.status; }
      }
    }

    function drawRows() {
      clear(rowsBox);
      if (!open) return;
      const shown = item.showAll ? item.rows : item.rows.slice(0, MAX_SHOWN);
      const table = h("table", { class: "m-table mn-rows" },
        h("thead", {}, h("tr", {}, ["Date", "Payee", "Purpose", "Amount", "Status", "Skip"].map((c) => h("th", { scope: "col", class: c === "Amount" ? "m-num" : null }, t(c))))),
        h("tbody", {}, shown.map((r) => rowEl(r))));
      rowsBox.append(table);
      if (item.rows.length > shown.length) rowsBox.append(btn(t("Show all {n} bookings", { n: num(item.rows.length) }), () => { item.showAll = true; drawRows(); drawSummary(); }, { variant: "ghost", cls: "mn-small" }));
    }

    function rowEl(r) {
      const lang = getLang();
      const field = (label, value, onChange, { cls = "", mode } = {}) => h("input", { class: `m-input mn-cell ${cls}`, type: "text", value, "aria-label": label, inputmode: mode || null, spellcheck: "false", onchange: (e) => onChange(e.target) });
      const dateIn = field(t("Date"), lang === "de" ? date(r.date) : r.date, (el) => { const v = parseDate(el.value); r.invalid = v ? (r.invalid === "date" ? "" : r.invalid) : "date"; if (v) r.date = v; el.setAttribute("aria-invalid", String(!v)); drawSummary(); });
      const amtIn = field(t("Amount"), amountToInput(r.amount, lang), (el) => { const v = parseAmount(el.value, { decimal: decimal() }); r.invalid = v != null ? (r.invalid === "amount" ? "" : r.invalid) : "amount"; if (v != null) r.amount = v; el.setAttribute("aria-invalid", String(v == null)); drawSummary(); }, { cls: "m-num", mode: "decimal" });
      const payee = field(t("Payee"), r.payee, (el) => { r.payee = el.value; drawSummary(); });
      const purpose = field(t("Purpose"), r.purpose, (el) => { r.purpose = el.value; drawSummary(); });
      const skip = h("input", { type: "checkbox", checked: r.skip, "aria-label": t("Skip this booking"), onchange: (e) => { r.skip = e.target.checked; drawSummary(); } });
      return h("tr", { dataset: { key: r.key } },
        h("td", { "data-label": t("Date") }, dateIn), h("td", { "data-label": t("Payee") }, payee), h("td", { "data-label": t("Purpose") }, purpose),
        h("td", { class: "m-num", "data-label": t("Amount") }, amtIn), h("td", { class: "mn-status", "data-label": t("Status") }), h("td", { class: "mn-skip", "data-label": t("Skip") }, skip));
    }

    const toggle = btn(open ? t("Hide Bookings") : t("Show Bookings"), () => { open = !open; toggle.querySelector("span").textContent = open ? t("Hide Bookings") : t("Show Bookings"); toggle.setAttribute("aria-expanded", String(open)); drawRows(); drawSummary(); }, { variant: "ghost", cls: "mn-small", iconName: "down" });
    toggle.setAttribute("aria-expanded", String(open));
    card.append(
      h("div", { class: "mn-itemhead" },
        h("div", { class: "mn-itemtitle" }, h("b", {}, item.name), h("span", { class: "m-hint" }, [st.label, st.from && st.to ? `${date(st.from)} – ${date(st.to)}` : null, st.iban ? maskIban(st.iban) : null].filter(Boolean).join(" · "))),
        btn(t("Remove"), () => { items = items.filter((x) => x !== item); drawList(); }, { variant: "ghost", cls: "mn-small", iconName: "close" })),
      h("div", { class: "mn-acctrow" }, h("label", { class: "m-field" }, h("span", { class: "m-label" }, t("Import into")), accountSel), newBox),
      summary, toggle, rowsBox);
    drawNew(); drawRows(); drawSummary();
    return card;
  }

  const STATUS = { new: "New", duplicate: "Already imported", skip: "Skipped", invalid: "Fix this" };

  function blocking(item) {
    const doc = docOf(item);
    if (doc && doc.currency !== item.st.currency) return true;
    if (!item.accountId && !item.newAccount.name.trim()) return true;
    return !(item.plan?.counts.new || (item.plan && item.plan.counts.duplicate));
  }

  function drawBar() {
    clear(bar);
    bar.hidden = !items.length;
    if (!items.length) return;
    const total = items.reduce((a, i) => a + (i.plan?.counts.new || 0), 0);
    const bad = items.some((i) => i.plan?.check.state === "mismatch");
    bar.append(
      h("div", { class: "mn-saveinfo" }, h("b", {}, tn(total, "{n} new booking", "{n} new bookings")), h("span", { class: "m-hint" }, tn(items.length, "from {n} statement", "from {n} statements") + (bad ? ` · ${t("Some sums do not match")}` : ""))),
      btn(t("Clear"), () => { items = []; drawList(); }, { variant: "ghost" }),
      btn(saving ? t("Saving…") : tn(total, "Import {n} Booking", "Import {n} Bookings"), save, { iconName: "check", disabled: saving || items.every(blocking) }));
  }

  async function save() {
    saving = true; drawBar();
    let added = 0, dups = 0, failed = 0;
    const left = [];
    for (const item of items) {
      if (blocking(item)) { left.push(item); continue; }
      const ok = await app.act(async () => {
        let doc = docOf(item);
        if (!doc) {
          doc = await app.createAccount({ name: item.newAccount.name.trim(), bank: item.st.bank, kind: item.newAccount.kind, currency: item.st.currency, iban: item.st.iban });
          item.accountId = doc.id;
        }
        let res;
        await app.update(doc.id, (data) => { res = mergeItem(data, item, store.get().docs[doc.id] || doc, { by: app.user?.name || "" }); }, `Imported ${item.plan.counts.new} bookings`);
        added += res.added; dups += res.duplicates;
        return true;
      });
      if (!ok) { failed++; left.push(item); }
    }
    saving = false;
    items = left;
    if (added || dups) app.toast(`${tn(added, "{n} booking added", "{n} bookings added")}${dups ? ` · ${tn(dups, "{n} was already there", "{n} were already there")}` : ""}`);
    if (!left.length && !problems.length) app.setTab("transactions"); else drawList();
  }

  // what is new or already stored depends on the saved bookings
  const unsub = app.store.subscribe((changed) => { if (changed.has("docs") && !saving && items.length) drawList(); });
  drawList();
  return { destroy() { unsub(); enrich.destroy(); } };
}
