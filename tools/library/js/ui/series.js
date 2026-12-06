// Series view: cover, metadata, Continue/Start, mark the whole series read or unread, and the
// list of books with their progress (open, mark one book read or unread).

import { h, icon, clear, asyncImg, iconButton } from "./dom.js";
import { t, tn, num, fmtDate } from "../i18n.js";
import { readStatusOf } from "../logic/catalog.js";
import { bookPercent, bookState } from "../logic/progress.js";
import { statusLabel, languageName, ageLabel } from "./labels.js";

export function mountSeries(app, root, seriesId) {
  const { store } = app;
  const wrap = h("div", { class: "lb-series" });
  clear(root, wrap);
  let books = null, series = store.get().series.find((s) => s.id === seriesId) || null, failed = false, alive = true;

  async function load() {
    if (!app.client || store.get().conn.status !== "online") { draw(); return; }
    try {
      const [s, b] = await Promise.all([app.client.series(seriesId), app.client.seriesBooks(seriesId)]);
      if (!alive) return;
      const known = store.get().series.find((x) => x.id === seriesId);
      series = { ...s, tab: known?.tab || s.tab, lastRead: known?.lastRead || null };
      books = b;
      failed = false;
    } catch { failed = true; }
    draw();
  }

  function next() {
    if (!books?.length) return null;
    return books.find((b) => b.page > 0 && !b.completed) || books.find((b) => !b.completed) || books[0];
  }

  function draw() {
    const back = h("button", { type: "button", class: "m-pill lb-backpill", onclick: () => app.back() }, icon("back"), t("Library"));
    if (!series) {
      clear(wrap, back, failed ? h("p", { class: "m-notice", "data-level": "error", text: t("This series could not be loaded.") }) : h("div", { class: "lb-seriesskel" }, h("span", { class: "m-skel lb-skelcover" }), h("span", { class: "m-skel lb-skelline" })));
      return;
    }
    document.title = `${series.title} · Mace ${t("Library")}`;
    const st = readStatusOf(series);
    const nb = next();
    const meta = [series.publisher, series.releaseDate?.slice(0, 4), series.status ? statusLabel(series.status) : null, series.language ? languageName(series.language) : null,
      series.ageRating != null ? ageLabel(String(series.ageRating)) : null].filter(Boolean);
    const startLabel = !nb ? null : nb.page > 0 && !nb.completed ? t("Continue {title}", { title: nb.title }) : st === "read" ? t("Read Again") : t("Start {title}", { title: nb.title });
    clear(wrap,
      back,
      h("section", { class: "m-card lb-serieshead" },
        h("span", { class: "lb-seriescover" }, asyncImg(app.client?.seriesCover(series.id))),
        h("div", { class: "lb-seriesinfo" },
          h("h2", { class: "lb-seriestitle", text: series.title }),
          h("p", { class: "lb-seriesmeta", text: meta.join(" · ") }),
          h("p", { class: "lb-seriescount", text: `${tn(series.booksCount, "{n} book", "{n} books")} · ${series.unread ? tn(series.unread, "{n} unread", "{n} unread") : series.inProgress ? tn(series.inProgress, "{n} in progress", "{n} in progress") : t("All Read")}` }),
          series.genres.length || series.tags.length ? h("div", { class: "lb-taglist" }, [...series.genres, ...series.tags].map((g) => h("span", { class: "lb-tag", text: g }))) : null,
          series.summary ? h("p", { class: "lb-summary", text: series.summary }) : null,
          h("div", { class: "lb-actions" },
            nb ? h("button", { type: "button", class: "m-btn", onclick: () => app.openBook(nb.id) }, icon("play"), startLabel) : null,
            h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: () => markSeries(st !== "read") }, icon(st === "read" ? "eyeOff" : "check"), st === "read" ? t("Mark Series as Unread") : t("Mark Series as Read"))))),
      h("h3", { class: "m-heading lb-heading", text: t("Books") }),
      books ? h("ol", { class: "lb-books" }, books.map(bookRow)) : h("div", { class: "lb-skelrows" }, [1, 2, 3].map(() => h("span", { class: "m-skel lb-skelrow" }))));
  }

  function bookRow(b) {
    const state = bookState(b);
    const pct = bookPercent(b);
    const status = state === "read" ? t("Read") : state === "progress" ? t("Page {p} of {n}", { p: b.page, n: b.pagesCount }) : t("Unread");
    const kind = { DIVINA: t("Comic"), PDF: "PDF", EPUB: "EPUB" }[b.mediaProfile] || b.mediaProfile;
    return h("li", { class: "lb-book", dataset: { state } },
      h("button", { type: "button", class: "lb-bookopen", onclick: () => app.openBook(b.id), "aria-label": `${t("Read")}: ${b.title}. ${status}` },
        h("span", { class: "lb-bookcover" }, asyncImg(app.client.bookCover(b.id)), state === "progress" ? h("span", { class: "lb-bar", style: { "--p": `${pct}%` } }) : null),
        h("span", { class: "lb-booktext" },
          h("b", { text: b.title }),
          h("small", { text: [b.number && b.title !== b.number ? `#${b.number}` : null, kind, b.pagesCount ? tn(b.pagesCount, "{n} page", "{n} pages") : null, b.releaseDate ? fmtDate(b.releaseDate) : null].filter(Boolean).join(" · ") }),
          h("span", { class: "lb-bookstate", text: status }))),
      iconButton(state === "read" ? "eyeOff" : "check", state === "read" ? t("Mark as Unread") : t("Mark as Read"), () => markBook(b, state !== "read"), { size: "sm", cls: "lb-markbtn" }));
  }

  async function markBook(b, read) {
    await app.act(() => app.client.markBook(b.id, read), read ? t("Marked as read.") : t("Marked as unread."));
    await load();
    app.refreshSoon();
  }
  async function markSeries(read) {
    await app.act(() => app.client.markSeries(seriesId, read), read ? t("Series marked as read.") : t("Series marked as unread."));
    await load();
    app.refreshSoon();
  }

  const unsub = store.subscribe((changed) => { if (changed.has("conn") && store.get().conn.status === "online" && !books) load(); });
  draw();
  load();
  return { destroy() { alive = false; unsub(); }, reload: load };
}
