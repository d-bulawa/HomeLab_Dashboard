// Pure reading-progress logic (no DOM, timers injectable): where a book opens, what is written
// back to Komga, and a debouncer so page flips do not hammer the NAS.

/** 1-based page to open: the saved page, page 1 for unread or finished books. */
export function startPage(book) {
  const n = book.pagesCount || 0;
  if (!book.page || book.completed) return 1;
  return Math.min(Math.max(1, book.page), Math.max(1, n));
}

/** Body for PATCH /books/{id}/read-progress: completed once the last page is reached. */
export function pageProgress(page, pagesCount) {
  const p = Math.max(1, Math.min(page, pagesCount || page));
  return { page: p, completed: pagesCount > 0 && p >= pagesCount };
}

/** Percent read for progress bars. */
export function bookPercent(book) {
  if (book.completed) return 100;
  if (!book.page || !book.pagesCount) return 0;
  return Math.round((Math.min(book.page, book.pagesCount) / book.pagesCount) * 100);
}

/** "unread" | "progress" | "read" for a book. */
export function bookState(book) {
  if (book.completed) return "read";
  return book.page > 0 ? "progress" : "unread";
}

/**
 * Readium progression for PUT /books/{id}/progression (reflowable EPUB). Komga recomputes
 * totalProgression and the page from its position list, so the Komga apps see the same place.
 */
export function epubProgression({ href, type = "application/xhtml+xml", progression, totalProgression }, device, now = new Date()) {
  const clamp = (x) => Math.max(0, Math.min(1, Number(x) || 0));
  return {
    device: { id: device.id, name: device.name },
    modified: now.toISOString(),
    locator: { href, type, locations: { progression: clamp(progression), totalProgression: clamp(totalProgression), fragments: [] } },
  };
}

/** Chapter index and in-chapter progression from a saved locator (href may be absolute or relative). */
export function locateChapter(readingOrder, locator) {
  if (!locator?.href) return { index: 0, progression: 0 };
  const tail = (u) => decodeURIComponent(String(u).split("#")[0]).replace(/^.*\/resource\//, "");
  const want = tail(locator.href);
  const index = readingOrder.findIndex((r) => tail(r.href) === want || tail(r.href).endsWith("/" + want) || want.endsWith("/" + tail(r.href)));
  return { index: Math.max(0, index), progression: Number(locator.locations?.progression) || 0 };
}

/**
 * Komga accepts a progression only where its position list has a position (1.30.2 answers
 * "400 Invalid progression" past the last position of a chapter). Snap to the last position at or
 * before the reading point; atEnd picks the book's very last position, which marks it read.
 * positions: [{ href, locations: { progression, totalProgression } }] from /books/{id}/positions.
 */
export function snapToPosition(positions, { href, progression }, atEnd = false) {
  if (!positions?.length) return null;
  const pick = (p) => ({ href: p.href, type: p.type || "application/xhtml+xml", progression: p.locations?.progression || 0, totalProgression: p.locations?.totalProgression || 0 });
  if (atEnd) return pick(positions[positions.length - 1]);
  const tailOf = (u) => decodeURIComponent(String(u).split("#")[0]).replace(/^.*\/resource\//, "");
  const same = positions.filter((p) => tailOf(p.href) === tailOf(href));
  if (!same.length) return null;
  let best = same[0];
  for (const p of same) if ((p.locations?.progression || 0) <= progression + 1e-6) best = p;
  return pick(best);
}

/** Overall progression through the book from the chapter in view. */
export const totalOf = (index, progression, count) => (count > 0 ? (index + Math.max(0, Math.min(1, progression))) / count : 0);

/**
 * debounce(fn, ms) → { push(value), flush(), cancel(), pending }: the last pushed value is written
 * ms after the last push; flush writes it now (reader closed, tab hidden). Equal values are skipped.
 */
export function createDebouncer(fn, ms = 1500, timers = { set: (f, t) => setTimeout(f, t), clear: (id) => clearTimeout(id) }) {
  let timer = null, value, has = false, last;
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const run = () => {
    timer = null;
    if (!has) return undefined;
    has = false;
    if (same(value, last)) return undefined;
    last = value;
    return fn(value);
  };
  return {
    push(v) { value = v; has = true; if (timer) timers.clear(timer); timer = timers.set(run, ms); },
    flush() { if (timer) { timers.clear(timer); timer = null; } return run(); },
    cancel() { if (timer) timers.clear(timer); timer = null; has = false; },
    /** Treat v as already written (e.g. the page the book opened on). */
    seed(v) { last = v; },
    get pending() { return has; },
  };
}
