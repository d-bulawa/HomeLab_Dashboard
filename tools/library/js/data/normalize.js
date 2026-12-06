// Komga DTOs → the tool's shapes (pure, no DOM). Field names checked against Komga 1.30.2
// (SeriesDto, BookDto, PageDto, WPPublicationDto in /v3/api-docs).
//
// Series: { id, title, titleSort, libraryId, booksCount, unread, read, inProgress, publisher,
//           genres[], tags[], authors[], status, language, ageRating, releaseDate, created,
//           lastRead, readingDirection, summary, oneshot, tab }
// Book:   { id, seriesId, seriesTitle, libraryId, title, number, numberSort, pagesCount,
//           mediaProfile, mediaType, epubDivinaCompatible, page, completed, readDate, releaseDate, size }

const cap = (s) => String(s || "").replace(/(^|[\s-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());

export function normSeries(d) {
  const m = d.metadata || {};
  const bm = d.booksMetadata || {};
  return {
    id: d.id,
    title: m.title || d.name,
    titleSort: m.titleSort || m.title || d.name,
    libraryId: d.libraryId,
    booksCount: d.booksCount || 0,
    unread: d.booksUnreadCount || 0,
    read: d.booksReadCount || 0,
    inProgress: d.booksInProgressCount || 0,
    publisher: m.publisher || "",
    // Komga stores genres and tags in lower case; show them capitalized.
    genres: (m.genres || []).map(cap),
    tags: [...new Set([...(m.tags || []), ...(bm.tags || [])])].map(cap),
    authors: [...new Set((bm.authors || []).map((a) => a.name))],
    status: m.status || "",
    language: m.language || "",
    ageRating: m.ageRating ?? null,
    releaseDate: bm.releaseDate || null,
    created: d.created || null,
    lastRead: null,
    readingDirection: m.readingDirection || "",
    summary: m.summary || bm.summary || "",
    oneshot: !!d.oneshot,
    deleted: !!d.deleted,
    tab: "comics",
  };
}

export function normBook(d) {
  const m = d.metadata || {};
  const media = d.media || {};
  const rp = d.readProgress || null;
  return {
    id: d.id,
    seriesId: d.seriesId,
    seriesTitle: d.seriesTitle || "",
    libraryId: d.libraryId,
    title: m.title || d.name,
    number: m.number || String(d.number ?? ""),
    numberSort: m.numberSort ?? d.number ?? 0,
    pagesCount: media.pagesCount || 0,
    mediaProfile: media.mediaProfile || "",
    mediaType: media.mediaType || "",
    mediaStatus: media.status || "",
    epubDivinaCompatible: !!media.epubDivinaCompatible,
    page: rp ? rp.page || 0 : 0,
    completed: !!rp?.completed,
    readDate: rp?.readDate || null,
    releaseDate: m.releaseDate || null,
    size: d.size || "",
  };
}

export const normPages = (list) => (list || []).map((p) => ({ n: p.number, w: p.width || 0, h: p.height || 0, mediaType: p.mediaType || "" }));

/** Flatten a WebPub table of contents (children nested) into [{ title, href, depth }]. */
export function flattenToc(toc, depth = 0, out = []) {
  for (const t of toc || []) {
    out.push({ title: t.title || "", href: t.href, depth });
    if (t.children?.length) flattenToc(t.children, depth + 1, out);
  }
  return out;
}

/**
 * Komga writes absolute hrefs with the host it was reached on; behind a proxy that host can differ.
 * Keep the path from /api/ on and put it on the configured base.
 */
export function rebase(href, base) {
  const i = String(href).indexOf("/api/");
  return i < 0 ? href : base.replace(/\/+$/, "") + String(href).slice(i);
}

export function normManifest(d, base) {
  const fix = (l) => ({ ...l, href: rebase(l.href, base) });
  return {
    title: d.metadata?.title || "",
    layout: d.metadata?.rendition?.layout === "fixed" ? "fixed" : "reflowable",
    readingOrder: (d.readingOrder || []).map(fix),
    toc: flattenToc(d.toc).map(fix),
  };
}
