// Import entry: file bytes → statements. The type is decided by the content (never by the name):
// PDF magic bytes, CAMT.053 XML, otherwise CSV text. Anything else is refused with a clear message.

import { ImportError } from "./errors.js";
import { decodeText } from "./csv.js";
import { isCamt, parseCamt } from "./camt.js";
import { parseCsvStatements } from "./csv-formats.js";
import { parsePdfStatement } from "./pdf-statement.js";
import { diagnose } from "./pdf-rows.js";

export { ImportError } from "./errors.js";
export const MAX_FILE_BYTES = 25 * 1024 * 1024;

export const isPdfBytes = (u8) => u8.length > 4 && u8[0] === 0x25 && u8[1] === 0x50 && u8[2] === 0x44 && u8[3] === 0x46;

/** → { kind: "pdf" | "camt" | "csv", statements: [...], diagnosis?: string } ; throws ImportError (carries .extra.diagnosis for PDFs). */
export async function readStatementFile(bytes, { extractPdfPages } = {}) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (!u8.length) throw new ImportError("empty", "The file is empty.");
  if (u8.length > MAX_FILE_BYTES) throw new ImportError("too-large", "The file is larger than 25 MB.");
  if (isPdfBytes(u8)) {
    if (!extractPdfPages) throw new ImportError("no-pdf", "PDF reading is not available here.");
    const pages = await extractPdfPages(u8);
    const diagnosis = () => diagnose(pages);
    try { return { kind: "pdf", statements: [parsePdfStatement(pages)], diagnosis }; } catch (err) { if (err instanceof ImportError) err.extra = { ...err.extra, diagnosis }; throw err; }
  }
  if (u8.includes(0)) throw new ImportError("type", "This file type is not supported. Import a PDF statement, a CSV export or a CAMT.053 XML file.");
  const text = decodeText(u8);
  if (isCamt(text)) return { kind: "camt", statements: parseCamt(text) };
  if (/^\s*<(?:\?xml|\w+)/.test(text)) throw new ImportError("xml-not-camt", "This XML file is not a CAMT.053 statement.");
  return { kind: "csv", statements: parseCsvStatements(text) };
}
