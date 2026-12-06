// Pure reader-mode heuristic (no DOM): which reader a book opens in and which modes it allows.
//
// Modes: "paged" (images page by page: comics, PDF, fixed-layout EPUB that Komga serves as
// images), "webtoon" (the same images as one endless vertical strip; labelled Continuous for
// ebooks) and "scroll" (EPUB text rendered from its XHTML, endless scrolling).
import { looksLikeWebtoon } from "./pages.js";

/** Komga can serve the book as page images (DIVINA, PDF, or an EPUB made only of images). */
export const hasPages = (book) => book.mediaProfile === "DIVINA" || book.mediaProfile === "PDF" || (book.mediaProfile === "EPUB" && !!book.epubDivinaCompatible);
/** The book has reflowable text that only the text reader can show. */
export const hasText = (book) => book.mediaProfile === "EPUB";

export function availableModes(book) {
  const m = [];
  if (hasPages(book)) m.push("paged");
  if (hasPages(book)) m.push("webtoon");
  if (hasText(book)) m.push("scroll");
  return m.length ? m : ["paged"];
}

/**
 * Default mode from format and layout, then the user's choice:
 *   bookMode   remembered per book (ebooks: paged ⇄ continuous ⇄ scroll)
 *   seriesMode remembered per series (comics: paged ⇄ webtoon)
 * readingDirection WEBTOON/VERTICAL from Komga, or long strips, open as webtoon.
 */
export function pickMode(book, { series, pages = [], bookMode, seriesMode } = {}) {
  const modes = availableModes(book);
  if (bookMode && modes.includes(bookMode)) return bookMode;
  if (book.mediaProfile === "DIVINA") {
    if (seriesMode && modes.includes(seriesMode)) return seriesMode;
    const dir = series?.readingDirection;
    if (dir === "WEBTOON" || dir === "VERTICAL" || looksLikeWebtoon(pages)) return "webtoon";
    return "paged";
  }
  if (book.mediaProfile === "EPUB") return book.epubDivinaCompatible ? "paged" : "scroll";
  return "paged";
}

/** Reading direction: Komga's series setting, else the user's default. */
export function pickDirection(series, fallback = "ltr") {
  const d = series?.readingDirection;
  if (d === "RIGHT_TO_LEFT") return "rtl";
  if (d === "LEFT_TO_RIGHT") return "ltr";
  return fallback === "rtl" ? "rtl" : "ltr";
}

/** Double pages make sense for comics and magazines on a landscape screen. */
export const doubleFits = (viewW, viewH) => viewW > viewH * 1.1 && viewW >= 700;
