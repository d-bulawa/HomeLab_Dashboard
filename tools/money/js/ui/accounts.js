// Accounts: list with role, period and statement history; add, rename and delete (owner only).
// Sharing with other Home Assistant users comes with the sharing dialog (stage 5).

import { h, icon, btn, select, clear } from "./dom.js";
import { t, tn } from "../i18n.js";
import { money, date, maskIban } from "./fmt.js";
import { openShareDialog, loadUsers } from "./sharing.js";
import { people } from "../model/sharing.js";

export const KIND_LABELS = { giro: "Checking Account", savings: "Savings Account", card: "Credit Card", depot: "Securities Account" };
export const ROLE_LABELS = { owner: "Owner", edit: "Can Edit", read: "Read Only" };

export function mountAccounts(app, root) {
  const { store } = app;
  let adding = false, editing = null, deleting = null, users = [];
  loadUsers(app).then((u) => { users = u; draw(); });
  const wrap = h("div", { class: "mn-accounts" });
  clear(root, wrap);

  function draw() {
    const accounts = store.get().accounts;
    clear(wrap, h("div", { class: "mn-toolrow" }, btn(t("Add Account"), () => { adding = !adding; draw(); }, { iconName: "plus", variant: adding ? "ghost" : undefined })));
    if (adding) wrap.append(accountForm({ title: t("New Account"), onSave: async (meta) => { await app.act(async () => { await app.createAccount(meta); adding = false; draw(); }); }, onCancel: () => { adding = false; draw(); } }));
    if (!accounts.length && !adding) wrap.append(h("div", { class: "mn-empty" }, icon("bank", { cls: "mn-emptyico" }), h("b", {}, t("No accounts yet")), h("p", {}, t("Import a statement to create your first account, or add an account here.")), btn(t("Import a Statement"), () => app.setTab("import"), { iconName: "upload" })));
    for (const a of accounts) wrap.append(card(store.get().docs[a.id] || a));
  }

  function card(doc) {
    const owner = doc.role === "owner";
    const n = Object.keys(doc.txns || {}).length;
    const dates = Object.values(doc.txns || {}).map((x) => x.date).sort();
    const el = h("section", { class: "mn-card mn-acct", "aria-label": doc.name },
      h("div", { class: "mn-accthead" },
        h("div", { class: "mn-itemtitle" }, h("b", {}, doc.name),
          h("span", { class: "m-hint" }, [t(KIND_LABELS[doc.kind] || KIND_LABELS.giro), doc.bank ? doc.bank[0].toUpperCase() + doc.bank.slice(1) : null, doc.iban ? maskIban(doc.iban) : null, doc.currency].filter(Boolean).join(" · "))),
        h("span", { class: "m-tag", "data-accent": owner ? "" : null }, t(ROLE_LABELS[doc.role] || "Read Only"))),
      h("div", { class: "mn-chips" },
        h("span", { class: "m-tag" }, tn(n, "{n} booking", "{n} bookings")),
        dates.length ? h("span", { class: "m-tag" }, `${date(dates[0])} – ${date(dates[dates.length - 1])}`) : null,
        !owner && doc.ownerName ? h("span", { class: "m-tag" }, t("Shared by {name}", { name: doc.ownerName })) : null),
      owner ? access(doc) : null);
    const hist = (doc.statements || []).slice().sort((a, b) => (b.to || "").localeCompare(a.to || ""));
    if (hist.length) {
      el.append(h("details", { class: "mn-hist" }, h("summary", {}, tn(hist.length, "{n} imported statement", "{n} imported statements")),
        h("ul", { class: "mn-histlist" }, hist.map((s) => h("li", {}, h("span", {}, s.from && s.to ? `${date(s.from)} – ${date(s.to)}` : t("Unknown period")),
          h("span", { class: "m-hint" }, `${tn(s.added, "{n} booking added", "{n} bookings added")} · ${s.check === "ok" ? t("Sum check passed") : s.check === "mismatch" ? t("Sum check failed") : t("Not checked")}`))))));
    }
    if (owner) {
      if (editing === doc.id) el.append(accountForm({ title: t("Account Details"), doc, onSave: async (meta) => { await app.act(async () => { await app.patchAccount(doc.id, meta); editing = null; draw(); }); }, onCancel: () => { editing = null; draw(); } }));
      if (deleting === doc.id) el.append(h("div", { class: "m-notice", "data-level": "warn", role: "alertdialog", "aria-label": t("Confirm delete") },
        h("span", {}, t("Delete {name} with all its {n} bookings? The server keeps a copy in its trash folder.", { name: doc.name, n })),
        h("div", { class: "mn-problemacts" }, btn(t("Delete Account"), async () => { await app.act(async () => { await app.deleteAccount(doc.id); deleting = null; }); draw(); }, { cls: "mn-small", iconName: "trash" }), btn(t("Cancel"), () => { deleting = null; draw(); }, { variant: "ghost", cls: "mn-small" }))));
      el.append(h("div", { class: "mn-acctacts" },
        btn(t("Edit"), () => { editing = editing === doc.id ? null : doc.id; draw(); }, { variant: "ghost", cls: "mn-small", iconName: "edit" }),
        btn(t("Delete"), () => { deleting = doc.id; draw(); }, { variant: "ghost", cls: "mn-small", iconName: "trash" })));
    }
    return el;
  }

  /** Who has access (owner view): names with roles, and the Share button. */
  function access(doc) {
    const list = people(doc.shares, users);
    return h("div", { class: "mn-access" },
      h("span", { class: "m-hint" }, list.length ? `${t("Shared with")}: ${list.map((p) => `${p.name} (${t(ROLE_LABELS[p.role] || "Read Only")})`).join(", ")}` : t("Not shared with anyone yet.")),
      h("button", { type: "button", class: "m-btn mn-small", "data-variant": "ghost", "aria-haspopup": "dialog", onclick: (e) => openShareDialog(app, doc.id, e.currentTarget, users) }, icon("share", { cls: "" }), h("span", {}, t("Share"))));
  }

  function accountForm({ title, doc, onSave, onCancel }) {
    const name = h("input", { class: "m-input", type: "text", value: doc?.name || "", maxlength: 80, required: true, "aria-label": t("Account name") });
    const bank = h("input", { class: "m-input", type: "text", value: doc?.bank || "", maxlength: 40, placeholder: t("e.g. sparkasse"), "aria-label": t("Bank") });
    const iban = h("input", { class: "m-input", type: "text", value: doc?.iban || "", maxlength: 40, placeholder: "DE00 0000 0000 0000 0000 00", "aria-label": "IBAN", spellcheck: "false", autocomplete: "off" });
    const kind = select(Object.entries(KIND_LABELS).map(([k, l]) => [k, t(l)]), doc?.kind || "giro", () => {}, t("Type"));
    const cur = h("input", { class: "m-input", type: "text", value: doc?.currency || "EUR", maxlength: 3, "aria-label": t("Currency"), disabled: !!doc });
    const err = h("div", { class: "m-notice", "data-level": "error", role: "alert", hidden: true });
    const f = (label, input) => h("label", { class: "m-field" }, h("span", { class: "m-label" }, label), input);
    const form = h("form", { class: "mn-card mn-form mn-acctform" }, h("h3", { class: "mn-h3" }, title),
      h("div", { class: "mn-formgrid" }, f(t("Name"), name), f(t("Type"), kind), f(t("Bank"), bank), f("IBAN", iban), f(t("Currency"), cur)), err,
      h("div", { class: "mn-endrow" }, btn(t("Cancel"), onCancel, { variant: "ghost" }), h("button", { type: "submit", class: "m-btn", text: t("Save") })));
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (!name.value.trim()) { err.hidden = false; err.textContent = t("The account needs a name."); return; }
      onSave({ name: name.value.trim(), bank: bank.value.trim().toLowerCase(), kind: kind.value, iban: iban.value, ...(doc ? {} : { currency: cur.value.trim().toUpperCase() || "EUR" }) });
    });
    return form;
  }

  draw();
  const unsub = store.subscribe((changed) => { if (changed.has("docs") || changed.has("accounts")) draw(); });
  return { destroy: unsub };
}
