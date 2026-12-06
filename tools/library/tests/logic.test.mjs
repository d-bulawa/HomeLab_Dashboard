// node --test tools/library/tests/   (pure modules only, no browser)
import test from "node:test";
import assert from "node:assert/strict";
import * as C from "../js/logic/catalog.js";
import * as P from "../js/logic/pages.js";
import * as M from "../js/logic/mode.js";
import * as R from "../js/logic/progress.js";
import { LruCache } from "../js/logic/lru.js";
import { isAppleMobile, opdsUrls } from "../js/logic/device.js";

const S = (o) => ({ id: o.id, title: o.title, titleSort: o.titleSort, libraryId: o.lib || "L1", booksCount: 4, unread: 4, read: 0, inProgress: 0,
  publisher: "", genres: [], tags: [], status: "ONGOING", language: "en", ageRating: null, releaseDate: null, created: "2024-01-01T00:00:00Z", lastRead: null, ...o });

const list = [
  S({ id: "a", title: "Ánimo", genres: ["drama"], publisher: "Zeta", releaseDate: "2020-03-01", unread: 2, read: 2, lastRead: "2026-01-02T10:00:00Z" }),
  S({ id: "b", title: "beta", genres: ["drama", "sci-fi"], tags: ["space"], publisher: "Alpha", status: "ENDED", releaseDate: "2018-01-01", created: "2025-05-01T00:00:00Z" }),
  S({ id: "c", title: "Gamma 10", unread: 0, read: 4, language: "ja", ageRating: 16, lastRead: "2026-02-01T10:00:00Z" }),
  S({ id: "d", title: "Gamma 9", inProgress: 1, unread: 3, publisher: "Alpha", lib: "L2" }),
  S({ id: "e", title: "007 Files", genres: ["sci-fi"] }),
];

test("readStatusOf", () => {
  assert.equal(C.readStatusOf(list[0]), "progress");
  assert.equal(C.readStatusOf(list[1]), "unread");
  assert.equal(C.readStatusOf(list[2]), "read");
  assert.equal(C.readStatusOf(list[3]), "progress");
});

test("tabOf: library setting wins, then media profile", () => {
  const ebooks = new Set(["b"]);
  assert.equal(C.tabOf(list[1], {}, ebooks), "ebooks");
  assert.equal(C.tabOf(list[0], {}, ebooks), "comics");
  assert.equal(C.tabOf(list[1], { L1: "comics" }, ebooks), "comics");
  assert.equal(C.tabOf(list[0], { L1: "ebooks" }, ebooks), "ebooks");
  assert.equal(C.tabOf(list[1], { L1: "auto" }, ebooks), "ebooks");
});

test("filterSeries: OR within a filter, AND across, diacritic-free search", () => {
  const f = C.emptyFilters();
  assert.equal(C.filterSeries(list, f).length, 5);
  assert.deepEqual(C.filterSeries(list, { ...f, genres: ["drama", "sci-fi"] }).map((s) => s.id), ["a", "b", "e"]);
  assert.deepEqual(C.filterSeries(list, { ...f, genres: ["drama"], publishers: ["Alpha"] }).map((s) => s.id), ["b"]);
  assert.deepEqual(C.filterSeries(list, { ...f, readStatus: ["progress"] }).map((s) => s.id), ["a", "d"]);
  assert.deepEqual(C.filterSeries(list, { ...f, q: "animo" }).map((s) => s.id), ["a"]);
  assert.deepEqual(C.filterSeries(list, { ...f, q: "space beta" }).map((s) => s.id), ["b"]);
  assert.deepEqual(C.filterSeries(list, { ...f, ageRatings: ["16"] }).map((s) => s.id), ["c"]);
  assert.deepEqual(C.filterSeries(list, { ...f, status: ["ENDED"], languages: ["en"] }).map((s) => s.id), ["b"]);
  assert.equal(C.activeFilterCount({ ...f, genres: ["x"], tags: ["y", "z"] }), 3);
});

test("sortSeries: natural titles, empty values last in both directions", () => {
  assert.deepEqual(C.sortSeries(list, "title").map((s) => s.id), ["e", "a", "b", "d", "c"]);
  assert.deepEqual(C.sortSeries(list, "title", "desc").map((s) => s.id), ["c", "d", "b", "a", "e"]);
  assert.deepEqual(C.sortSeries(list, "lastRead", "desc").map((s) => s.id).slice(0, 2), ["c", "a"]);
  assert.deepEqual(C.sortSeries(list, "lastRead", "asc").map((s) => s.id).slice(0, 2), ["a", "c"]);
  assert.deepEqual(C.sortSeries(list, "release", "asc").map((s) => s.id).slice(0, 2), ["b", "a"]);
  assert.equal(C.sortSeries(list, "added", "desc")[0].id, "b");
  assert.deepEqual(C.sortSeries(list, "unread", "desc").map((s) => s.id).slice(0, 3), ["e", "b", "d"]);
  assert.notEqual(C.sortSeries(list, "title"), list);
});

test("groupSeries", () => {
  const sorted = C.sortSeries(list, "title");
  const letters = C.groupSeries(sorted, "letter");
  assert.deepEqual(letters.map((g) => g.key), ["A", "B", "G", "#"]);
  const genres = C.groupSeries(sorted, "genre");
  assert.deepEqual(genres.map((g) => [g.key, g.items.length]), [["drama", 2], ["sci-fi", 2], ["", 2]]);
  const years = C.groupSeries(sorted, "year");
  assert.deepEqual(years.map((g) => g.key), ["2020", "2018", ""]);
  const libs = C.groupSeries(sorted, "library", { libraryNames: { L1: "Comics", L2: "Manga" } });
  assert.deepEqual(libs.map((g) => g.key), ["Comics", "Manga"]);
  assert.deepEqual(C.groupSeries(sorted, "readStatus").map((g) => g.key), ["progress", "unread", "read"]);
  assert.deepEqual(C.groupSeries(sorted, "status").map((g) => g.key), ["ONGOING", "ENDED"]);
  assert.equal(C.groupSeries(sorted, "none")[0].items.length, 5);
});

test("facets and normalizeView", () => {
  const f = C.facets(list);
  assert.deepEqual(f.genres, [{ value: "drama", n: 2 }, { value: "sci-fi", n: 2 }]);
  assert.deepEqual(f.publishers.map((x) => x.value), ["Alpha", "Zeta"]);
  assert.deepEqual(f.readStatus.map((x) => x.n), [2, 2, 1]);
  const v = C.normalizeView({ sort: "bogus", group: "genre", filters: { genres: ["x"], q: 3 } });
  assert.equal(v.sort, "title"); assert.equal(v.group, "genre"); assert.equal(v.filters.q, ""); assert.deepEqual(v.filters.tags, []);
  assert.equal(C.letterOf("  ...Élan"), "E");
});

test("buildSpreads: cover alone, wide pages alone, odd leftovers alone", () => {
  const p = (w, h) => ({ w, h });
  const pages = [p(800, 1200), p(800, 1200), p(800, 1200), p(1600, 1200), p(800, 1200), p(800, 1200), p(800, 1200)];
  assert.deepEqual(P.buildSpreads(pages), pages.map((_, i) => [i]));
  assert.deepEqual(P.buildSpreads(pages, { double: true }), [[0], [1, 2], [3], [4, 5], [6]]);
  assert.deepEqual(P.buildSpreads(pages, { double: true, coverAlone: false }), [[0, 1], [2], [3], [4, 5], [6]]);
  const sp = P.buildSpreads(pages, { double: true });
  assert.equal(P.spreadIndexOf(sp, 5), 3);
  assert.deepEqual(P.preloadPages(sp, 1, 3), [4, 5, 6, 1]);
});

test("fitSize keeps the aspect ratio in every mode", () => {
  for (const mode of ["screen", "width", "height"]) {
    for (const [w, h] of [[800, 1200], [1600, 1200], [800, 3200]]) {
      const r = P.fitSize(w, h, 1280, 800, mode);
      assert.ok(Math.abs(r.w / r.h - w / h) < 0.01, `${mode} ${w}x${h}`);
    }
  }
  const s = P.fitSize(800, 1200, 1280, 800, "screen");
  assert.equal(s.h, 800); assert.ok(s.w < 1280);
  assert.equal(P.fitSize(800, 1200, 1280, 800, "width").w, 1280);
  assert.equal(P.fitSize(1600, 1200, 390, 844, "height").h, 844);
  assert.deepEqual(P.spreadSize([{ w: 800, h: 1200 }, { w: 400, h: 600 }]), { w: 1600, h: 1200 });
  assert.ok(P.looksLikeWebtoon([{ w: 800, h: 3200 }, { w: 800, h: 3000 }, { w: 800, h: 1200 }]));
  assert.ok(!P.looksLikeWebtoon([{ w: 800, h: 1200 }, { w: 800, h: 1200 }]));
});

test("pickMode: format, Komga direction, strips, remembered choices", () => {
  const comic = { mediaProfile: "DIVINA" }, pdf = { mediaProfile: "PDF" };
  const text = { mediaProfile: "EPUB", epubDivinaCompatible: false }, fixed = { mediaProfile: "EPUB", epubDivinaCompatible: true };
  assert.equal(M.pickMode(comic), "paged");
  assert.equal(M.pickMode(comic, { series: { readingDirection: "WEBTOON" } }), "webtoon");
  assert.equal(M.pickMode(comic, { pages: [{ w: 800, h: 3200 }, { w: 800, h: 3200 }] }), "webtoon");
  assert.equal(M.pickMode(comic, { pages: [{ w: 800, h: 3200 }, { w: 800, h: 3200 }], seriesMode: "paged" }), "paged");
  assert.equal(M.pickMode(pdf), "paged");
  assert.equal(M.pickMode(text), "scroll");
  assert.equal(M.pickMode(text, { bookMode: "paged" }), "scroll", "text EPUB has no page images");
  assert.equal(M.pickMode(fixed), "paged");
  assert.equal(M.pickMode(fixed, { bookMode: "scroll" }), "scroll");
  assert.deepEqual(M.availableModes(text), ["scroll"]);
  assert.deepEqual(M.availableModes(pdf), ["paged", "webtoon"]);
  assert.equal(M.pickDirection({ readingDirection: "RIGHT_TO_LEFT" }), "rtl");
  assert.equal(M.pickDirection({ readingDirection: "" }, "rtl"), "rtl");
  assert.ok(M.doubleFits(1280, 800)); assert.ok(!M.doubleFits(390, 844));
});

test("progress: start page, payloads, locators", () => {
  assert.equal(R.startPage({ pagesCount: 20, page: 7 }), 7);
  assert.equal(R.startPage({ pagesCount: 20, page: 20, completed: true }), 1);
  assert.equal(R.startPage({ pagesCount: 20 }), 1);
  assert.deepEqual(R.pageProgress(20, 20), { page: 20, completed: true });
  assert.deepEqual(R.pageProgress(3, 20), { page: 3, completed: false });
  assert.equal(R.bookPercent({ page: 5, pagesCount: 20 }), 25);
  assert.equal(R.bookState({ page: 0 }), "unread");
  const body = R.epubProgression({ href: "OEBPS/ch2.xhtml", progression: 0.5, totalProgression: 1.4 }, { id: "x", name: "Mace Library" }, new Date("2026-01-01T00:00:00Z"));
  assert.equal(body.locator.locations.totalProgression, 1);
  assert.equal(body.modified, "2026-01-01T00:00:00.000Z");
  const order = [{ href: "http://k/api/v1/books/1/resource/OEBPS/ch1.xhtml" }, { href: "http://k/api/v1/books/1/resource/OEBPS/ch2.xhtml" }];
  assert.deepEqual(R.locateChapter(order, { href: "OEBPS/ch2.xhtml", locations: { progression: 0.3 } }), { index: 1, progression: 0.3 });
  assert.equal(R.totalOf(1, 0.5, 4), 0.375);
});

test("snapToPosition stays on Komga's positions", () => {
  const pos = [
    { href: "OEBPS/ch1.xhtml", locations: { progression: 0, totalProgression: 0.1 } },
    { href: "OEBPS/ch1.xhtml", locations: { progression: 0.5, totalProgression: 0.2 } },
    { href: "OEBPS/ch2.xhtml", locations: { progression: 0, totalProgression: 0.6 } },
    { href: "OEBPS/ch2.xhtml", locations: { progression: 0.8, totalProgression: 1 } },
  ];
  assert.deepEqual(R.snapToPosition(pos, { href: "OEBPS/ch1.xhtml", progression: 0.7 }), { href: "OEBPS/ch1.xhtml", type: "application/xhtml+xml", progression: 0.5, totalProgression: 0.2 });
  assert.equal(R.snapToPosition(pos, { href: "http://k/api/v1/books/1/resource/OEBPS/ch2.xhtml", progression: 0.95 }).progression, 0.8);
  assert.equal(R.snapToPosition(pos, { href: "OEBPS/ch2.xhtml", progression: 0.1 }, true).totalProgression, 1);
  assert.equal(R.snapToPosition(pos, { href: "OEBPS/ch9.xhtml", progression: 0.1 }), null);
  assert.equal(R.snapToPosition([], { href: "x", progression: 0 }), null);
});

test("debouncer writes the last value once, flush writes now, equal values skipped", () => {
  const writes = [];
  let pending = null;
  const timers = { set: (fn) => (pending = fn, 1), clear: () => { pending = null; } };
  const d = R.createDebouncer((v) => writes.push(v), 1000, timers);
  d.seed(1);
  d.push(2); d.push(3);
  assert.deepEqual(writes, []);
  pending();
  assert.deepEqual(writes, [3]);
  d.push(3); d.flush();
  assert.deepEqual(writes, [3]);
  d.push(4); d.flush();
  assert.deepEqual(writes, [3, 4]);
});

test("LRU evicts the oldest and calls onEvict", () => {
  const gone = [];
  const c = new LruCache(2, (v) => gone.push(v));
  c.set("a", 1).set("b", 2);
  c.get("a");
  c.set("c", 3);
  assert.deepEqual(gone, [2]);
  assert.ok(c.has("a") && c.has("c"));
  c.clear();
  assert.deepEqual(gone.sort(), [1, 2, 3]);
});

test("device detection incl. iPadOS desktop mode, OPDS urls", () => {
  assert.ok(isAppleMobile({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)" }));
  assert.ok(isAppleMobile({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", maxTouchPoints: 5 }));
  assert.ok(!isAppleMobile({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", maxTouchPoints: 0 }));
  assert.ok(!isAppleMobile({ userAgent: "Mozilla/5.0 (Linux; Android 14)", maxTouchPoints: 5 }));
  assert.deepEqual(opdsUrls("http://nas:25600/"), { v1: "http://nas:25600/opds/v1.2/catalog", v2: "http://nas:25600/opds/v2/catalog" });
});
