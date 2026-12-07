// Enrichment, user side: link a Paperless-ngx document to a booking (popover) and import PayPal / Amazon files
// to add what the bank text lacks to the note of a booking. Logic lives in ../enrich/*, this file only draws it.
//
// The Paperless address and token are kept in this browser only (mn-pl-url, mn-pl-token). In the sample mode the
// documents are invented.

import { h, icon, btn, clear } from "./dom.js";
import { openPopover, closePopover } from "./popover.js";
import { t, tn } from "../i18n.js";
import { money, date } from "./fmt.js";
import * as S from "../settings.js";
import { HttpPaperless, MockPaperless, mockDocs, matchDocuments, makeLink } from "../enrich/paperless.js";
import { readEnrichFile, matchExternal, noteText, withNote, EnrichError } from "../enrich/external.js";
import { allTxns } from "../model/select.js";

/** The Paperless client for this session, or null when none is set up. */
export function paperlessClient(app) {
  if (app.mock) return app.paperlessMock || (app.paperlessMock = new MockPaperless(mockDocs()));
  const c = new HttpPaperless({ url: S.get("pl-url", ""), token: S.get("pl-token", "") });
  return c.configured ? c : null;
}

const WHY = { amount: "Amount fits", date: "Date fits", correspondent: "Sender fits" };

/** Popover: the linked document (open, remove) or suggestions for this booking. */
export function openDocLink(app, txn, anchor) {
  const client = paperlessClient(app);
  const editable = app.can(app.store.get().docs[txn.account]?.role, "write");
  openPopover({
    id: "doclink", anchor, label: t("Linked Document"), width: 400,
    content: () => {
      const box = h("div", { class: "mn-doclink" });
      const setLink = async (link) => {
        closePopover();
        await app.act(() => app.update(txn.account, (d) => { const x = d.txns[txn.id]; if (!x) return; if (link) x.link = link; else delete x.link; }, link ? "Document linked" : "Document link removed"));
      };
      const draw = (state) => {
        const link = txn.link;
        const url = link && client?.docUrl(link.id);
        clear(box,
          h("p", { class: "mn-pnote" }, h("b", {}, txn.payee || txn.purpose || t("(no name)")), ` · ${money(txn.amount, txn.currency, { sign: true })} · ${date(txn.date)}`),
          link ? h("div", { class: "mn-linked" },
            icon("clip", { cls: "mn-ico" }),
            h("div", {}, h("b", {}, link.title || t("Document")), h("span", { class: "m-hint" }, ` ${t("in Paperless")}`)),
            url ? h("a", { class: "m-btn mn-small", "data-variant": "ghost", href: url, target: "_blank", rel: "noopener noreferrer" }, h("span", {}, t("Open"))) : null,
            editable ? btn(t("Remove Link"), () => setLink(null), { variant: "ghost", cls: "mn-small" }) : null) : null,
          !link && !client ? h("p", { class: "m-hint" }, t("Add the Paperless address and token under Profile and Settings to find documents.")) : null,
          !link && client && editable ? h("div", { class: "mn-suggest", role: "status" },
            state.loading ? h("span", { class: "mn-reading" }, h("span", { class: "mn-spinner", "aria-hidden": "true" }), t("Looking for documents…")) : null,
            state.error ? h("div", { class: "m-notice", "data-level": "error", role: "alert" }, t(state.error)) : null,
            !state.loading && !state.error && !state.list.length ? h("p", { class: "m-hint" }, t("No matching document found.")) : null,
            ...state.list.map((m) => h("div", { class: "mn-sug" },
              h("div", { class: "mn-sugtext" }, h("b", {}, m.doc.title), h("span", { class: "m-hint" }, [m.doc.correspondent, date(m.doc.created)].filter(Boolean).join(" · ")),
                h("span", { class: "mn-chips" }, m.why.map((w) => h("span", { class: "m-tag" }, t(WHY[w]))))),
              btn(t("Link"), () => setLink(makeLink(m.doc)), { cls: "mn-small", iconName: "clip" })))) : null);
      };
      const state = { loading: false, error: "", list: [] };
      draw(state);
      if (!txn.link && client && editable) {
        state.loading = true; draw(state);
        client.candidates(txn).then((docs) => { state.list = matchDocuments(txn, docs).slice(0, 5); }, (e) => { state.error = e?.message || "Paperless is not reachable"; }).finally(() => { state.loading = false; draw(state); });
      }
      return box;
    },
  });
}

/** Import tab card: PayPal / Amazon file → matches → write into the notes after a look. */
export function mountEnrichCard(app, root) {
  const { store } = app;
  let open = false, kind = "paypal", result = null, problem = "", busy = false;
  const body = h("div", { class: "mn-enrichbody" });
  const toggle = btn(t("Add Shop Details"), () => { open = !open; draw(); }, { variant: "ghost", iconName: "down" });
  const card = h("section", { class: "mn-card mn-pane mn-enrich", "aria-label": t("Add Shop Details") },
    h("div", { class: "mn-itemhead" }, h("div", { class: "mn-itemtitle" }, h("b", {}, t("PayPal and Amazon")), h("span", { class: "m-hint" }, t("Add what the bank text lacks: drop an export of your PayPal activity or Amazon orders."))), toggle), body);
  root.append(card);

  const input = h("input", { type: "file", accept: ".csv,.txt,text/csv", hidden: true, onchange: () => { read(input.files[0]); input.value = ""; } });

  async function read(file) {
    if (!file) return;
    problem = ""; result = null; busy = true; draw();
    try {
      const rows = readEnrichFile(kind, new Uint8Array(await file.arrayBuffer()));
      const mine = app.writable();
      const txns = allTxns(Object.fromEntries(mine.map((d) => [d.id, d])));
      const r = matchExternal(rows, txns);
      result = { ...r, total: rows.length, name: file.name };
    } catch (err) {
      problem = err instanceof EnrichError ? t(err.message) : t("The file could not be read.");
      if (!(err instanceof EnrichError)) console.warn(err?.name);
    }
    busy = false; draw();
  }

  async function apply() {
    const byAcc = new Map();
    for (const m of result.matches) { if (!byAcc.has(m.txn.account)) byAcc.set(m.txn.account, []); byAcc.get(m.txn.account).push(m); }
    busy = true; draw();
    let n = 0;
    for (const [acc, list] of byAcc) {
      const ok = await app.act(() => app.update(acc, (d) => { for (const m of list) { const x = d.txns[m.txn.id]; if (x) { const next = withNote(x.note, noteText(m.row)); if (next !== x.note) { x.note = next; n++; } } } }, "Shop details added"));
      if (ok === undefined) break;
    }
    busy = false; result = null; draw();
    app.toast(tn(n, "{n} note added", "{n} notes added"));
  }

  function draw() {
    toggle.setAttribute("aria-expanded", String(open));
    clear(body);
    body.hidden = !open;
    if (!open) return;
    body.append(
      h("div", { class: "m-toolbar mn-chiprow", role: "group", "aria-label": t("Source") },
        [["paypal", "PayPal activity (CSV)"], ["amazon", "Amazon order history (CSV)"]].map(([k, l]) => h("button", { type: "button", class: "m-chip", "aria-pressed": String(kind === k), onclick: () => { kind = k; result = null; problem = ""; draw(); } }, t(l)))),
      h("p", { class: "m-hint" }, kind === "paypal" ? t("In PayPal: Activity, Reports, then export the activity as CSV.") : t("At Amazon: request your data (order history) and drop the order CSV here.")),
      h("p", { class: "m-hint" }, t("The file is read in this browser. No sign-in to PayPal or Amazon is needed and nothing is fetched from them.")),
      btn(t("Choose File"), () => input.click(), { iconName: "upload", disabled: busy }), input);
    if (busy && !result) body.append(h("div", { class: "mn-reading", role: "status" }, h("span", { class: "mn-spinner", "aria-hidden": "true" }), t("Reading…")));
    if (problem) body.append(h("div", { class: "m-notice", "data-level": "error", role: "alert" }, problem));
    if (!result) return;
    const noWritable = !app.writable().length;
    body.append(
      h("div", { class: "mn-chips", role: "status" },
        h("span", { class: "m-tag", "data-accent": result.matches.length ? "" : null }, tn(result.matches.length, "{n} booking found", "{n} bookings found")),
        h("span", { class: "m-tag" }, tn(result.unmatched.length, "{n} entry without booking", "{n} entries without booking"))),
      result.matches.length ? h("table", { class: "m-table mn-rows mn-matchrows" },
        h("thead", {}, h("tr", {}, [t("Date"), t("Booking"), t("Will be noted"), t("Amount")].map((c, i) => h("th", { scope: "col", class: i === 3 ? "m-num" : null }, c)))),
        h("tbody", {}, result.matches.slice(0, 60).map((m) => h("tr", {},
          h("td", { "data-label": t("Date") }, date(m.txn.date)),
          h("td", { "data-label": t("Booking") }, m.txn.payee || m.txn.purpose),
          h("td", { "data-label": t("Will be noted") }, noteText(m.row)),
          h("td", { class: "m-num", "data-label": t("Amount") }, money(m.txn.amount, m.txn.currency, { sign: true })))))) : h("p", { class: "m-hint" }, t("No booking matches this file. Only bookings whose text names the service, with the same amount and a date within four days, are matched.")),
      ...(result.matches.length > 60 ? [h("p", { class: "m-hint" }, t("Showing the first 60 of {n}.", { n: result.matches.length }))] : []),
      h("div", { class: "mn-endrow" },
        btn(t("Discard"), () => { result = null; draw(); }, { variant: "ghost" }),
        btn(tn(result.matches.length, "Add {n} Note", "Add {n} Notes"), apply, { iconName: "check", disabled: busy || !result.matches.length || noWritable })));
  }

  const unsub = store.subscribe((changed) => { if (changed.has("docs") && result && !busy) { const rows = [...result.matches.map((m) => m.row), ...result.unmatched]; const mine = allTxns(Object.fromEntries(app.writable().map((d) => [d.id, d]))); result = { ...matchExternal(rows, mine), total: rows.length, name: result.name }; draw(); } });
  draw();
  return { destroy() { unsub(); } };
}
