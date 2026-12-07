// Sharing dialog (owner only): who has access to an account and with which role. Every change is saved at once
// (PUT shares). The server enforces the rights; a read-only person cannot change anything even if the UI
// were bypassed.
import { h, icon, clear, select } from "./dom.js";
import { openPopover, closePopover } from "./popover.js";
import { t } from "../i18n.js";
import { nextShares, candidates, people } from "../model/sharing.js";

export const ROLE_OPTIONS = [["read", "Read Only"], ["edit", "Can Edit"]];

export async function loadUsers(app) {
  try { return (await app.backend.listUsers()) || []; } catch { return []; }
}

export function openShareDialog(app, docId, anchor, users) {
  openPopover({
    id: "share", anchor, label: t("Share Account"), width: 440,
    content: () => {
      const box = h("div", { class: "mn-share" });
      let adding = { user: "", role: "read" };
      const draw = () => {
        const doc = app.store.get().docs[docId];
        if (!doc) return closePopover();
        const shares = doc.shares || {};
        const list = people(shares, users);
        const free = candidates(users, shares, doc.owner);
        if (!free.some((u) => u.id === adding.user)) adding.user = free[0]?.id || "";
        const save = (next) => app.act(async () => { await app.setShares(docId, next); draw(); });
        clear(box,
          h("h2", { class: "mn-h3" }, t("Share {name}", { name: doc.name })),
          h("p", { class: "mn-pnote" }, t("People you add see every booking of this account. “Read Only” can look, “Can Edit” can also import and change categories. Only you can share, rename or delete it.")),
          h("ul", { class: "mn-rulelist", "aria-label": t("People with access") },
            h("li", { class: "mn-rule" }, h("span", { class: "mn-rulewhat" }, h("b", {}, doc.ownerName || t("You")), h("span", { class: "m-hint" }, ` ${t("Owner")}`))),
            list.map((p) => h("li", { class: "mn-rule" }, h("span", { class: "mn-rulewhat" }, h("b", {}, p.name)),
              select(ROLE_OPTIONS.map(([v, l]) => [v, t(l)]), p.role, (v) => save(nextShares(shares, p.id, v)), t("Role of {name}", { name: p.name })),
              h("button", { type: "button", class: "m-circle mn-rulerm", "aria-label": t("Remove access for {name}", { name: p.name }), title: t("Remove access"), onclick: () => save(nextShares(shares, p.id, null)) }, icon("trash", { cls: "" }))))),
          list.length ? null : h("p", { class: "m-hint" }, t("Not shared with anyone yet.")),
          free.length
            ? h("form", { class: "mn-form mn-shareadd", onsubmit: (e) => { e.preventDefault(); if (adding.user) save(nextShares(shares, adding.user, adding.role)); } },
              h("h3", { class: "mn-h3" }, t("Add Person")),
              h("div", { class: "mn-formgrid" },
                h("label", { class: "m-field" }, h("span", { class: "m-label" }, t("Person")), select(free.map((u) => [u.id, u.name]), adding.user, (v) => { adding.user = v; }, t("Person"))),
                h("label", { class: "m-field" }, h("span", { class: "m-label" }, t("Role")), select(ROLE_OPTIONS.map(([v, l]) => [v, t(l)]), adding.role, (v) => { adding.role = v; }, t("Role")))),
              h("div", { class: "mn-endrow" }, h("button", { type: "submit", class: "m-btn" }, icon("plus", { cls: "" }), h("span", {}, t("Share")))))
            : h("p", { class: "m-hint" }, users.length ? t("Everyone who has signed in is already added.") : t("Nobody else has signed in yet. Ask them to open Mace Money once with their own Home Assistant account; then they appear here.")),
          h("div", { class: "mn-endrow" }, h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: () => closePopover() }, h("span", {}, t("Done")))));
      };
      draw();
      const unsub = app.store.subscribe((c) => { if (c.has("docs") && box.isConnected) draw(); });
      new MutationObserver((_, o) => { if (!box.isConnected) { unsub(); o.disconnect(); } }).observe(document.body, { childList: true });
      return box;
    },
  });
}
