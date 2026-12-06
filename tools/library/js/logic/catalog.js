// Pure catalog logic (no DOM): tab assignment, filtering, sorting, grouping and facets of the
// normalized series list (shape in js/data/client.js). Tested with node --test (tests/).

export const TABS = ["comics", "ebooks"];
export const READ_STATES = ["unread", "progress", "read"];
export const SERIES_STATES = ["ONGOING", "ENDED", "HIATUS", "ABANDONED"];
export const SORTS = ["title", "lastRead", "added", "release", "unread"];
export const GROUPS = ["none", "letter", "publisher", "genre", "status", "year", "library", "readStatus"];
export const FILTER_KEYS = ["readStatus", "genres", "tags", "publishers", "status", "languages", "ageRatings"];

/** "unread" | "progress" | "read" from the book counters of a series. */
export function readStatusOf(s) {
  const total = s.booksCount || 0;
  if (total > 0 && (s.read || 0) >= total) return "read";
  if ((s.read || 0) > 0 || (s.inProgress || 0) > 0) return "progress";
  return "unread";
}

/**
 * Tab of each series: the library's setting wins ("comics" | "ebooks"); otherwise ("auto" or unset)
 * a series with EPUB/PDF books is an ebook, everything else (DIVINA: CBZ/CBR/folders of images) a comic.
 * So magazines and illustrated PDFs land in Ebooks unless their library is assigned to Comics.
 */
export function tabOf(series, libraryTabs = {}, ebookSeriesIds = new Set()) {
  const set = libraryTabs[series.libraryId];
  if (set === "comics" || set === "ebooks") return set;
  return ebookSeriesIds.has(series.id) ? "ebooks" : "comics";
}

export function assignTabs(list, libraryTabs, ebookSeriesIds) {
  for (const s of list) s.tab = tabOf(s, libraryTabs, ebookSeriesIds);
  return list;
}

/** Lower case without diacritics, for search and sorting keys. */
export function fold(s) {
  return String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

/** First letter of a title for grouping: A–Z, everything else "#". Leading articles are not skipped. */
export function letterOf(title) {
  const c = fold(title).replace(/^[^\p{L}\p{N}]+/u, "").charAt(0).toUpperCase();
  return c >= "A" && c <= "Z" ? c : "#";
}

export const emptyFilters = () => ({ readStatus: [], genres: [], tags: [], publishers: [], status: [], languages: [], ageRatings: [], q: "" });

export function activeFilterCount(f) {
  return FILTER_KEYS.reduce((n, k) => n + (f?.[k]?.length || 0), 0);
}

const any = (wanted, values) => !wanted?.length || wanted.some((w) => values.includes(w));

/** Values within one filter are OR, filters are AND. q matches title, publisher, genres, tags, authors. */
export function filterSeries(list, f = emptyFilters()) {
  const q = fold(f.q);
  const words = q ? q.split(/\s+/) : [];
  return list.filter((s) => {
    if (f.readStatus?.length && !f.readStatus.includes(readStatusOf(s))) return false;
    if (!any(f.genres, s.genres || [])) return false;
    if (!any(f.tags, s.tags || [])) return false;
    if (f.publishers?.length && !f.publishers.includes(s.publisher || "")) return false;
    if (f.status?.length && !f.status.includes(s.status || "")) return false;
    if (f.languages?.length && !f.languages.includes(s.language || "")) return false;
    if (f.ageRatings?.length && !f.ageRatings.includes(ageKey(s.ageRating))) return false;
    if (words.length) {
      const hay = s._hay || (s._hay = fold([s.title, s.publisher, ...(s.genres || []), ...(s.tags || []), ...(s.authors || [])].join(" ")));
      if (!words.every((w) => hay.includes(w))) return false;
    }
    return true;
  });
}

/** Age ratings as filter keys: "12", or "" for none. */
export const ageKey = (a) => (a == null || a === "" ? "" : String(a));

const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });
const byTitle = (a, b) => collator.compare(a.titleSort || a.title || "", b.titleSort || b.title || "");
const ts = (v) => (v ? Date.parse(v) || 0 : 0);

/**
 * Sort a copy. dir "asc" | "desc"; empty values (never read, no release date) always go last.
 * Ties fall back to the title so the order is stable across loads.
 */
export function sortSeries(list, key = "title", dir = "asc") {
  const sign = dir === "desc" ? -1 : 1;
  const val = {
    title: null,
    lastRead: (s) => ts(s.lastRead),
    added: (s) => ts(s.created),
    release: (s) => ts(s.releaseDate),
    unread: (s) => s.unread || 0,
  }[key];
  const out = list.slice();
  if (!val) return out.sort((a, b) => sign * byTitle(a, b));
  return out.sort((a, b) => {
    const va = val(a), vb = val(b);
    const ea = !va, eb = !vb;
    if (ea !== eb) return ea ? 1 : -1;
    if (va !== vb) return sign * (va - vb);
    return byTitle(a, b);
  });
}

const STATUS_ORDER = Object.fromEntries(SERIES_STATES.map((s, i) => [s, i]));
const READ_ORDER = { progress: 0, unread: 1, read: 2 };

/**
 * Group an already sorted list. Returns [{ key, items }] with key "" for "no value" (shown as
 * Unknown, always last). Genres are multi-valued: a series appears in every genre group.
 * libraryNames: { id: name } for the library grouping.
 */
export function groupSeries(list, by = "none", { libraryNames = {} } = {}) {
  if (!by || by === "none") return [{ key: null, items: list }];
  const keysOf = {
    letter: (s) => [letterOf(s.titleSort || s.title)],
    publisher: (s) => [s.publisher || ""],
    genre: (s) => (s.genres?.length ? s.genres : [""]),
    status: (s) => [s.status || ""],
    year: (s) => [s.releaseDate ? s.releaseDate.slice(0, 4) : ""],
    library: (s) => [libraryNames[s.libraryId] || s.libraryId || ""],
    readStatus: (s) => [readStatusOf(s)],
  }[by];
  if (!keysOf) return [{ key: null, items: list }];
  const map = new Map();
  for (const s of list) for (const k of keysOf(s)) {
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(s);
  }
  const cmp = {
    letter: (a, b) => (a === "#") - (b === "#") || a.localeCompare(b),
    year: (a, b) => b.localeCompare(a),
    status: (a, b) => (STATUS_ORDER[a] ?? 9) - (STATUS_ORDER[b] ?? 9),
    readStatus: (a, b) => READ_ORDER[a] - READ_ORDER[b],
  }[by] || ((a, b) => collator.compare(a, b));
  return [...map.keys()]
    .sort((a, b) => (a === "") - (b === "") || cmp(a, b))
    .map((key) => ({ key, items: map.get(key) }));
}

/** Filter options with counts, from the series of one tab. */
export function facets(list) {
  const count = (fn) => {
    const m = new Map();
    for (const s of list) for (const v of fn(s)) if (v !== "" && v != null) m.set(v, (m.get(v) || 0) + 1);
    return [...m.entries()].map(([value, n]) => ({ value, n }));
  };
  const alpha = (a, b) => collator.compare(String(a.value), String(b.value));
  return {
    readStatus: READ_STATES.map((value) => ({ value, n: list.filter((s) => readStatusOf(s) === value).length })),
    genres: count((s) => s.genres || []).sort(alpha),
    tags: count((s) => s.tags || []).sort(alpha),
    publishers: count((s) => [s.publisher]).sort(alpha),
    status: count((s) => [s.status]).sort((a, b) => (STATUS_ORDER[a.value] ?? 9) - (STATUS_ORDER[b.value] ?? 9)),
    languages: count((s) => [s.language]).sort(alpha),
    ageRatings: count((s) => [ageKey(s.ageRating)]).sort((a, b) => Number(a.value) - Number(b.value)),
  };
}

/** Saved view of a tab (sort, group, filters) with defaults filled in and unknown values dropped. */
export function normalizeView(v) {
  const f = { ...emptyFilters(), ...(v?.filters || {}) };
  for (const k of FILTER_KEYS) f[k] = Array.isArray(f[k]) ? f[k].map(String) : [];
  f.q = typeof f.q === "string" ? f.q : "";
  return {
    sort: SORTS.includes(v?.sort) ? v.sort : "title",
    dir: v?.dir === "desc" ? "desc" : "asc",
    group: GROUPS.includes(v?.group) ? v.group : "none",
    filters: f,
  };
}

/** Natural default direction when the user picks a sort: newest/most first for dates and counts. */
export const defaultDir = (sort) => (sort === "title" ? "asc" : "desc");
