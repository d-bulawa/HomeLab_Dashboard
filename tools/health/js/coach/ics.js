// Training plan → iCalendar file (RFC 5545) for a one-time import into the calendar "Sport" (Apple Calendar,
// iCloud, Google, Outlook). Times are floating local times (no zone), so a session at 18:00 stays at 18:00.
// The browser cannot write to iCloud (CalDAV, no CORS); a direct sync would go through the backend.

const pad = (n) => String(n).padStart(2, "0");
const stamp = (d) => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
const local = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;

/** Escape TEXT values: backslash, semicolon, comma, newline. */
export const escapeText = (s) => String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** Fold lines longer than 75 octets (UTF-8), continuation lines start with a space. */
export function fold(line) {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out = [];
  let cur = "", bytes = 0, limit = 75;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (bytes + b > limit) { out.push(cur); cur = ""; bytes = 0; limit = 74; }
    cur += ch; bytes += b;
  }
  out.push(cur);
  return out.join("\r\n ");
}

/**
 * buildIcs(plan, { text, calName, now, planId }) → string with CRLF line ends.
 * text(L) turns a stored { s, vars } into the current language.
 */
export function buildIcs(plan, { text, calName = "Sport", now = new Date(), planId = "plan" } = {}) {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Mace Toolbox//Mace Health//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", `X-WR-CALNAME:${escapeText(calName)}`];
  const dtstamp = stamp(now);
  for (const w of plan.weeks) {
    w.sessions.forEach((s, k) => {
      const [y, m, d] = s.date.split("-").map(Number);
      const [hh, mm] = (s.time || "18:00").split(":").map(Number);
      const start = new Date(y, m - 1, d, hh, mm);
      const end = new Date(start.getTime() + (s.minutes || 45) * 60000);
      const desc = [text(s.detail), ...(s.exercises || []).map((e) => `- ${text(e.name)}: ${e.sets} × ${e.reps}`)].filter(Boolean).join("\n");
      lines.push("BEGIN:VEVENT",
        `UID:${planId}-${s.date}-${k}@mace-health`,
        `DTSTAMP:${dtstamp}`,
        `DTSTART:${local(start)}`,
        `DTEND:${local(end)}`,
        `SUMMARY:${escapeText(text(s.title))}`,
        `DESCRIPTION:${escapeText(desc)}`,
        "CATEGORIES:Sport",
        "TRANSP:OPAQUE",
        "END:VEVENT");
    });
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

/** Offer the file as a download (no popup, no navigation). */
export function downloadIcs(content, filename = "mace-health-plan.ics") {
  const url = URL.createObjectURL(new Blob([content], { type: "text/calendar;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
