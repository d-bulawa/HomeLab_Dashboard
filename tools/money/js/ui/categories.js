// Categories: the rule set (built-in rules are fixed, yours come first), your own categories, and a short
// list of payees that no rule recognises yet, each with a quick way to teach the rule.
import { h, icon, btn, select, clear } from "./dom.js";
import { t, tn } from "../i18n.js";
import { money } from "./fmt.js";
import { catNamer } from "./cats.js";
import { allCategories, allRules, categorize, categoryContext, countMatches, customId, payeeKey, rulesAbove, applyChoice, DEFAULT_CATEGORIES } from "../model/categories.js";
import { allTxns } from "../model/select.js";
import { can } from "../model/access.js";

const rid = () => `r_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const FIELDS = [["any", "Payee or Purpose"], ["payee", "Payee"], ["purpose", "Purpose"]];
const SIGNS = [["any", "Income and Expenses"], ["out", "Expenses"], ["in", "Income"]];

export function mountCategories(app, root) {
  const { store } = app;
  const wrap = h("div", { class: "mn-cats" });
  clear(root, wrap);
  let ruleForm = { match: "", field: "any", sign: "out", cat: "shopping", account: "" };

  function draw() {
    const s = store.get();
    const name = catNamer(s.docs);
    const cats = allCategories(s.docs);
    const writable = Object.values(s.docs).filter((d) => can(d.role, "write"));
    const rules = allRules(s.docs);
    const txns = allTxns(s.docs);
    clear(wrap);
    if (!s.accounts.length) return wrap.append(h("div", { class: "mn-empty" }, icon("tag", { cls: "mn-emptyico" }), h("b", {}, t("No accounts yet")), h("p", {}, t("Import a statement first; then you can teach the categories here."))));
    if (!ruleForm.account || !writable.some((d) => d.id === ruleForm.account)) ruleForm.account = writable[0]?.id || "";

    // ── your rules
    const ruleList = rules.length
      ? h("ul", { class: "mn-rulelist" }, rules.map((r) => {
          const doc = s.docs[r.account];
          const editable = can(doc?.role, "write");
          return h("li", { class: "mn-rule" },
            h("span", { class: "mn-rulewhat" }, h("b", {}, `“${r.match}”`), h("span", { class: "m-hint" }, ` ${t(FIELDS.find((f) => f[0] === (r.field || "any"))[1])} · ${t(SIGNS.find((x) => x[0] === (r.sign || "any"))[1])}`)),
            h("span", { class: "m-tag" }, name(r.cat)),
            s.accounts.length > 1 ? h("span", { class: "m-hint mn-ruleacct" }, doc?.name) : null,
            h("span", { class: "m-hint mn-rulecount" }, tn(countMatches(txns, r), "{n} booking", "{n} bookings")),
            editable ? h("button", { type: "button", class: "m-circle mn-rulerm", "aria-label": t("Remove rule for {name}", { name: r.match }), title: t("Remove rule"), onclick: () => app.act(() => app.update(r.account, (d) => { d.rules = d.rules.filter((x) => x.id !== r.id); }, "Rule removed")) }, icon("trash", { cls: "" })) : null);
        }))
      : h("p", { class: "m-hint" }, t("No rules of your own yet. Change a booking's category and choose “Remember for similar bookings”, or add a rule below."));

    const f = ruleForm;
    const matchInput = h("input", { class: "m-input", type: "text", value: f.match, maxlength: "120", placeholder: t("Text to look for, e.g. a shop name"), "aria-label": t("Text to look for"), oninput: (e) => { f.match = e.target.value; preview.textContent = previewText(); addBtn.disabled = !canAdd(); } });
    const previewText = () => {
      const probe = { match: f.match.toLowerCase().trim(), field: f.field, sign: f.sign };
      return f.match.trim() ? tn(countMatches(txns, probe), "{n} booking would match", "{n} bookings would match") : "";
    };
    const canAdd = () => f.match.trim().length > 0 && !!f.account;
    const preview = h("span", { class: "m-hint", role: "status" }, previewText());
    const addBtn = btn(t("Add Rule"), () => app.act(async () => {
      await app.update(f.account, (d) => { (d.rules ||= []).push({ id: rid(), cat: f.cat, match: f.match.toLowerCase().trim(), field: f.field, sign: f.sign }); }, "Rule added");
      ruleForm = { ...f, match: "" }; draw();
    }), { iconName: "plus", disabled: !canAdd() });
    const form = writable.length ? h("form", { class: "mn-form mn-ruleform", onsubmit: (e) => { e.preventDefault(); if (canAdd()) addBtn.click(); } },
      h("h3", { class: "mn-h3" }, t("Add a Rule")),
      h("div", { class: "mn-formgrid" },
        h("label", { class: "m-field" }, h("span", { class: "m-label" }, t("Text")), matchInput),
        h("label", { class: "m-field" }, h("span", { class: "m-label" }, t("Look In")), select(FIELDS.map(([v, l]) => [v, t(l)]), f.field, (v) => { f.field = v; preview.textContent = previewText(); }, t("Look In"))),
        h("label", { class: "m-field" }, h("span", { class: "m-label" }, t("Applies To")), select(SIGNS.map(([v, l]) => [v, t(l)]), f.sign, (v) => { f.sign = v; preview.textContent = previewText(); }, t("Applies To"))),
        h("label", { class: "m-field" }, h("span", { class: "m-label" }, t("Category")), select(cats.map((c) => [c.id, name(c.id)]), f.cat, (v) => { f.cat = v; }, t("Category"))),
        writable.length > 1 ? h("label", { class: "m-field" }, h("span", { class: "m-label" }, t("Save in Account")), select(writable.map((d) => [d.id, d.name]), f.account, (v) => { f.account = v; }, t("Save in Account"))) : null),
      h("div", { class: "mn-endrow" }, preview, addBtn)) : h("p", { class: "m-hint" }, t("You can only read these accounts, so rules cannot be added."));

    wrap.append(h("section", { class: "mn-card mn-pane" }, h("h2", { class: "mn-h2" }, icon("tag", { cls: "mn-h2ico" }), t("Your Rules")), h("p", { class: "m-hint" }, t("Your rules beat the built-in ones, the newest first. A category you set on a single booking beats every rule.")), ruleList, form));

    // ── payees no rule recognises
    const ctx = categoryContext(s.docs);
    const unknown = new Map();
    for (const x of txns) {
      if (x.cat || categorize(x, ctx) !== (x.amount > 0 ? "income" : "other")) continue;
      const key = payeeKey(x); if (!key) continue;
      const e = unknown.get(key) || { key, n: 0, sum: 0, sample: x };
      e.n++; e.sum += x.amount; unknown.set(key, e);
    }
    const top = [...unknown.values()].sort((a, b) => b.n - a.n || Math.abs(b.sum) - Math.abs(a.sum)).slice(0, 8);
    const cur = Object.values(s.docs)[0]?.currency || "EUR";
    wrap.append(h("section", { class: "mn-card mn-pane" }, h("h2", { class: "mn-h2" }, icon("list", { cls: "mn-h2ico" }), t("Not Recognised Yet")),
      top.length ? h("ul", { class: "mn-rulelist" }, top.map((e) => {
        const doc = s.docs[e.sample.account];
        const editable = can(doc?.role, "write");
        const sel = select([["", t("Choose Category")], ...cats.filter((c) => c.id !== "other").map((c) => [c.id, name(c.id)])], "", (v) => {
          if (!v) return;
          const above = rulesAbove(s.docs, e.sample.account);
          app.act(() => app.update(e.sample.account, (d) => applyChoice(d, e.sample, v, { remember: true, ruleId: rid(), above, own: ctx.own }), "Rule added"));
        }, t("Category for {name}", { name: e.sample.payee || e.key }));
        return h("li", { class: "mn-rule" }, h("span", { class: "mn-rulewhat" }, h("b", {}, e.sample.payee || e.sample.purpose), h("span", { class: "m-hint" }, ` ${tn(e.n, "{n} booking", "{n} bookings")} · ${money(e.sum, e.sample.currency || cur)}`)), editable ? sel : null);
      })) : h("p", { class: "m-hint" }, t("Every booking has a category. Nice.")),
    ));

    // ── own categories
    const own = cats.filter((c) => c.custom);
    const used = (id) => rules.some((r) => r.cat === id) || txns.some((x) => x.cat === id);
    const nameInput = h("input", { class: "m-input", type: "text", maxlength: "40", placeholder: t("New category"), "aria-label": t("New category") });
    wrap.append(h("section", { class: "mn-card mn-pane" }, h("h2", { class: "mn-h2" }, icon("plus", { cls: "mn-h2ico" }), t("Your Categories")),
      own.length ? h("ul", { class: "mn-rulelist" }, own.map((c) => h("li", { class: "mn-rule" }, h("b", {}, c.name),
        used(c.id) ? h("span", { class: "m-hint" }, t("In use")) : (() => { const owner = Object.values(s.docs).find((d) => (d.categories || []).some((x) => x.id === c.id)); return owner && can(owner.role, "write") ? h("button", { type: "button", class: "m-circle mn-rulerm", "aria-label": t("Remove category {name}", { name: c.name }), title: t("Remove category"), onclick: () => app.act(() => app.update(owner.id, (d) => { d.categories = d.categories.filter((x) => x.id !== c.id); }, "Category removed")) }, icon("trash", { cls: "" })) : null; })()))) : h("p", { class: "m-hint" }, t("The built-in categories cover most bookings. Add your own for anything else.")),
      writable.length ? h("form", { class: "mn-newcat", onsubmit: (e) => { e.preventDefault(); const nm = nameInput.value.trim(); if (!nm) return; app.act(async () => { await app.update(writable[0].id, (d) => { (d.categories ||= []).push({ id: customId(nm, new Set(cats.map((c) => c.id))), name: nm, color: "" }); }, "Category added"); }); } }, nameInput, h("button", { type: "submit", class: "m-btn mn-small" }, h("span", {}, t("Add")))) : null,
      h("p", { class: "m-hint" }, t("Built-in: {names}.", { names: DEFAULT_CATEGORIES.map((c) => t(c.name)).join(", ") }))));
  }

  draw();
  const unsub = store.subscribe((changed) => { if (changed.has("docs") || changed.has("accounts")) draw(); });
  return { destroy: unsub };
}
