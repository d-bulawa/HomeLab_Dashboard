// Immich in the detail panel: link a person to an Immich person (search by name, pick),
// show the photo count and a strip of photos; the gallery dialog pages through all of them.
// Images are fetched with the API key (through the backend) and shown as blob: URLs.

import { h, icon, clear } from "./dom.js";
import { openDialog, openLightbox, confirmInline } from "./dialogs.js";
import { input, field } from "./forms.js";
import { t, locale } from "../i18n.js";
import { displayName } from "../model/model.js";

const fmtDate = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleDateString(locale(), { day: "numeric", month: "short", year: "numeric" }); };

export function immichSection(app, person, { edit }) {
  if (app.local) return null; // Immich needs the family server
  const im = app.immich;
  const sec = h("section", { class: "fam-section", "aria-labelledby": `im-${person.id}` });
  const head = h("h3", { class: "m-section-title", id: `im-${person.id}` }, t("Photos in Immich"));
  const body = h("div", { class: "fam-imbody" });
  sec.append(head, body);

  if (!im?.configured) {
    if (!edit && !person.immichId) return null;
    clear(body, h("div", { class: "m-notice" }, h("span", {}, t("Immich is not set up. Add its address and an API key under Profile › Connection."),
      " ", h("button", { type: "button", class: "m-pill", onclick: () => app.openProfile() }, t("Set Up")))));
    return sec;
  }
  if (!person.immichId) {
    if (!edit) return null;
    clear(body, h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: () => openLinkDialog(app, person) }, icon("link"), t("Link to a Person in Immich")));
    return sec;
  }

  const web = im.webUrl(person.immichId);
  const open = web ? h("a", { class: "m-pill fam-imopen", href: web, target: "_blank", rel: "noopener noreferrer" }, t("Open in Immich"), icon("external")) : null;
  if (open) head.append(open);
  const strip = h("div", { class: "m-thumbs fam-imthumbs" }, Array.from({ length: 4 }, () => h("span", { class: "m-thumb m-skel" })));
  clear(body, strip);
  if (edit) {
    const unlink = h("button", { type: "button", class: "m-pill" }, icon("unlink"), t("Unlink"));
    unlink.addEventListener("click", () => confirmInline(unlink, {
      text: t("Unlink {name} from Immich? The photos stay in Immich.", { name: displayName(person) }), confirm: t("Unlink"),
      onConfirm: () => app.ctl.edit({ code: "Unlinked {name} from Immich", vars: { name: displayName(person) } }, (d) => { d.people[person.id].immichId = null; }),
    }));
    body.append(h("div", { class: "fam-imbar" }, h("button", { type: "button", class: "m-pill", onclick: () => openLinkDialog(app, person) }, t("Change Link")), unlink));
  }

  (async () => {
    try {
      const [count, page] = await Promise.all([im.count(person.immichId), im.assets(person.immichId, { size: 8 })]);
      head.firstChild.textContent = count != null ? t("Photos in Immich · {n}", { n: count.toLocaleString(locale()) }) : t("Photos in Immich");
      if (!page.items.length) { clear(strip); strip.replaceWith(h("p", { class: "m-hint" }, t("No photos of this person in Immich yet."))); return; }
      const shown = page.items.slice(0, count > 8 ? 7 : 8);
      const items = page.items.map((a) => ({ kind: "image", title: a.name, sub: fmtDate(a.date), load: () => im.assetThumb(a.id, "preview") }));
      clear(strip, shown.map((a, i) => {
        const b = h("button", { type: "button", class: "m-thumb fam-thumb", "aria-label": t("Photo from {date}", { date: fmtDate(a.date) }), onclick: () => openLightbox(items, i, { title: t("Photos in Immich") }) });
        im.assetThumb(a.id).then((u) => b.append(h("img", { src: u, alt: "" }))).catch(() => {});
        return b;
      }), count > 8 ? h("button", { type: "button", class: "m-thumb m-thumb-more fam-thumb", "aria-label": t("Show All {n} Photos", { n: count }), onclick: () => openGallery(app, person) }, `+${(count - 7).toLocaleString(locale())}`) : null);
    } catch (err) {
      clear(strip);
      strip.replaceWith(h("div", { class: "m-notice", "data-level": "error", role: "alert" }, h("span", {}, h("b", {}, t("Immich Unreachable")), " ", t("Check the address and the API key under Profile › Connection."))));
    }
  })();
  return sec;
}

function openLinkDialog(app, person) {
  const im = app.immich;
  const q = input(displayName(person), { type: "search", "data-autofocus": "" });
  const results = h("ul", { class: "fam-imresults", role: "list" });
  const status = h("p", { class: "m-hint", "aria-live": "polite" });
  let timer = null, token = 0;
  const run = async () => {
    const my = ++token;
    status.textContent = t("Searching…");
    try {
      const list = await im.searchPeople(q.value.trim());
      if (my !== token) return;
      status.textContent = list.length ? t("{n} found. Pick the right person.", { n: list.length }) : t("No one with this name in Immich. Name the person in Immich first.");
      clear(results, list.map((p) => {
        const pic = h("span", { class: "m-person-photo" }, (p.name || "?").slice(0, 2).toUpperCase());
        im.personThumb(p.id).then((u) => pic.replaceChildren(h("img", { src: u, alt: "" }))).catch(() => {});
        return h("li", {}, h("button", { type: "button", class: "m-rel", onclick: () => pick(p) }, pic,
          h("span", { class: "m-rel-text" }, p.name || t("Unnamed"), h("span", {}, p.birthDate ? t("b. {date}", { date: fmtDate(p.birthDate) }) : t("No Birth Date in Immich"))),
          person.immichId === p.id ? h("span", { class: "m-tag", "data-accent": "" }, t("Linked")) : null));
      }));
    } catch (err) {
      if (my === token) { clear(results); status.textContent = ""; results.append(h("li", { class: "m-notice", "data-level": "error", role: "alert" }, t("Immich Unreachable"))); }
    }
  };
  q.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(run, 250); });
  let closeFn = null;
  const pick = (p) => {
    app.ctl.edit({ code: "Linked {name} to Immich", vars: { name: displayName(person) } }, (d) => { d.people[person.id].immichId = p.id; });
    closeFn?.();
  };
  const { close } = openDialog({
    title: t("Link {name} to Immich", { name: displayName(person) }),
    content: () => h("div", { class: "fam-dialogbody" }, field(t("Name in Immich"), q), status, results),
  });
  closeFn = close;
  run();
}

function openGallery(app, person) {
  const im = app.immich;
  const grid = h("div", { class: "m-thumbs fam-gallery" });
  const more = h("button", { type: "button", class: "m-btn", "data-variant": "ghost" }, t("Load More"));
  const items = [];
  let next = null;
  const load = async () => {
    more.disabled = true;
    try {
      const page = await im.assets(person.immichId, { size: 48, next });
      next = page.next;
      for (const a of page.items) {
        const i = items.length;
        items.push({ kind: "image", title: a.name, sub: fmtDate(a.date), load: () => im.assetThumb(a.id, "preview") });
        const b = h("button", { type: "button", class: "m-thumb fam-thumb", "aria-label": t("Photo from {date}", { date: fmtDate(a.date) }), onclick: () => openLightbox(items, i, { title: t("Photos in Immich") }) });
        im.assetThumb(a.id).then((u) => b.append(h("img", { src: u, alt: "", loading: "lazy" }))).catch(() => {});
        grid.append(b);
      }
    } catch { grid.append(h("div", { class: "m-notice", "data-level": "error", role: "alert" }, t("Immich Unreachable"))); }
    more.disabled = false;
    more.hidden = !next;
  };
  more.addEventListener("click", load);
  openDialog({ title: t("Photos of {name}", { name: displayName(person) }), wide: true, content: () => h("div", { class: "fam-dialogbody fam-galbody" }, grid, more) });
  load();
}
