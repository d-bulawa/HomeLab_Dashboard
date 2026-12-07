// Dates are ISO strings "YYYY-MM-DD" everywhere (no time zones, no Date objects stored).

const pad = (n) => String(n).padStart(2, "0");

export function validIso(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || "");
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

/** "01.02.2024", "1.2.24", "2024-02-01" → ISO, or null. `year` fills in "01.02." (statements without a year). */
export function parseDate(text, { year = null } = {}) {
  const s = String(text ?? "").trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/.exec(s);
  if (m) return validIso(`${m[1]}-${m[2]}-${m[3]}`) ? `${m[1]}-${m[2]}-${m[3]}` : null;
  m = /^(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})?$/.exec(s);
  if (!m) return null;
  let y = m[3] ? Number(m[3]) : year;
  if (y == null) return null;
  if (y < 100) y += y >= 70 ? 1900 : 2000;
  const iso = `${y}-${pad(+m[2])}-${pad(+m[1])}`;
  return validIso(iso) ? iso : null;
}

export const toDate = (iso) => { const [y, m, d] = iso.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)); };
export const fromDate = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
export const addDays = (iso, n) => fromDate(new Date(toDate(iso).getTime() + n * 86400000));
export const diffDays = (a, b) => Math.round((toDate(a) - toDate(b)) / 86400000);
export const monthOf = (iso) => iso.slice(0, 7);

/** Add whole months, clamping the day ("2024-01-31" + 1 → "2024-02-29"). */
export function addMonths(iso, n) {
  const [y, m, d] = iso.split("-").map(Number);
  const t = y * 12 + (m - 1) + n;
  const ny = Math.floor(t / 12), nm = (t % 12) + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${pad(nm)}-${pad(Math.min(d, last))}`;
}

export const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

/** "2024-02" → "Feb 2024" / "Feb. 2024" in the interface locale (display only). */
export function monthLabel(ym, lang = "en", style = "short") {
  const [y, m] = ym.split("-").map(Number);
  return new Intl.DateTimeFormat(lang === "de" ? "de-DE" : "en-US", { month: style, year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, 1)));
}

/** ISO → "01.02.2024" (de) / "Feb 1, 2024" (en). */
export function fmtDate(iso, lang = "en") {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  if (lang === "de") return `${pad(d)}.${pad(m)}.${y}`;
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d)));
}
