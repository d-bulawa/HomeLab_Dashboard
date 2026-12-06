// Display labels for catalog values (status, read state, language, age rating, group keys).
import { t, getLang } from "../i18n.js";

export const SORT_LABELS = { title: "Title", lastRead: "Last Read", added: "Recently Added", release: "Release Date", unread: "Unread Books" };
export const GROUP_LABELS = { none: "No Grouping", letter: "First Letter", publisher: "Publisher", genre: "Genre", status: "Status", year: "Year", library: "Library", readStatus: "Read Status" };
export const FILTER_LABELS = { readStatus: "Read Status", genres: "Genre", tags: "Tags", publishers: "Publisher", status: "Status", languages: "Language", ageRatings: "Age Rating" };
const STATUS = { ONGOING: "Ongoing", ENDED: "Ended", HIATUS: "Hiatus", ABANDONED: "Abandoned" };
const READ = { unread: "Unread", progress: "In Progress", read: "Read" };

let names = null, namesLang = null;
export function languageName(code) {
  if (!code) return t("Unknown");
  try {
    if (namesLang !== getLang()) { names = new Intl.DisplayNames([getLang()], { type: "language" }); namesLang = getLang(); }
    const n = names.of(code);
    return n ? n.charAt(0).toUpperCase() + n.slice(1) : code;
  } catch { return code; }
}

export const statusLabel = (s) => (STATUS[s] ? t(STATUS[s]) : t("Unknown"));
export const readLabel = (s) => t(READ[s] || s);
export const ageLabel = (a) => (a === "" || a == null ? t("Unknown") : String(a) === "0" ? t("All Ages") : `${a}+`);

/** Label of a filter value as shown on chips. */
export function valueLabel(key, v) {
  if (key === "readStatus") return readLabel(v);
  if (key === "status") return statusLabel(v);
  if (key === "languages") return languageName(v);
  if (key === "ageRatings") return ageLabel(v);
  return v;
}

/** Heading of a group in the grid. */
export function groupLabel(by, key) {
  if (key === "") return by === "year" ? t("Unknown Year") : t("Unknown");
  if (by === "status") return statusLabel(key);
  if (by === "readStatus") return readLabel(key);
  return key;
}
