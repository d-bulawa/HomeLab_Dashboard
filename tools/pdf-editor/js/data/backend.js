// The optional PDF backend (Stirling-PDF REST API) behind one interface, with a mock for ?mock=1.
// Only what the browser cannot do goes there: Office/ODF → PDF and signing with a certificate.
//
// Checked against Stirling-PDF 3.5.0 (Docker image stirlingtools/stirling-pdf, December 2026), see
// CLAUDE.md "Backend":
//   GET  {base}/api/v1/info/status          → { version: "3.5.0", status: "UP" }
//   POST {base}/api/v1/convert/file/pdf     multipart fileInput              → application/pdf
//   POST {base}/api/v1/security/cert-sign   multipart fileInput, certType (PKCS12 | PEM), p12File or
//        certFile + privateKeyFile, password, showSignature, showLogo (both required), reason,
//        location, name, pageNumber                                            → application/pdf
//   Errors: JSON { status, title, detail } (e.g. 400 "the PKCS12 keystore password is incorrect").
// Header X-API-KEY when a key is set (Stirling with login enabled; not tested yet).
//
// Interface: { mode, status() → { state: "online"|"offline"|"unset"|"demo", version, error },
//              officeToPdf(file) → Uint8Array, certSign(pdfBytes, opts) → Uint8Array }

import { serviceBase } from "../../../shared/net.js";
import { loadPdfLib } from "../pdf/lib.js";
import { textToPdf } from "../pdf/make.js";

const TIMEOUT_STATUS = 6000;
const TIMEOUT_WORK = 180_000;

export function createBackend({ mock = false, demo = false, state = "", url = "", key = "" } = {}) {
  if (mock) return mockBackend(state);
  if (demo) return disabled("demo");
  const base = serviceBase(url);
  if (!base) return disabled("unset");
  return stirling(base, key);
}

function disabled(state) {
  const no = async () => { throw Object.assign(new Error("No backend"), { code: state }); };
  return { mode: state, status: async () => ({ state }), officeToPdf: no, certSign: no };
}

async function call(url, opts, timeoutMs) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...opts, signal: ctl.signal, credentials: "omit" });
    if (!res.ok) {
      let msg = `HTTP ${res.status}`;
      try { const j = await res.json(); msg = j.detail || j.message || j.error || j.title || msg; } catch { /* not JSON */ }
      throw Object.assign(new Error(msg), { status: res.status });
    }
    return res;
  } catch (e) {
    if (e.name === "AbortError") throw Object.assign(new Error("Timed out"), { code: "timeout" });
    throw e;
  } finally { clearTimeout(timer); }
}

function stirling(base, key) {
  const headers = key ? { "X-API-KEY": key } : {};
  const post = async (path, form) => {
    const res = await call(`${base.http}${path}`, { method: "POST", body: form, headers }, TIMEOUT_WORK);
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (!isPdfBytes(bytes)) throw Object.assign(new Error("The backend did not return a PDF"), { code: "notpdf" });
    return bytes;
  };
  return {
    mode: "stirling",
    async status() {
      if (base.blocked) return { state: "offline", error: "blocked" };
      try {
        const res = await call(`${base.http}/api/v1/info/status`, { headers }, TIMEOUT_STATUS);
        const j = await res.json().catch(() => ({}));
        return { state: "online", version: j.version || "" };
      } catch (e) {
        return { state: "offline", error: e.status === 401 || e.status === 403 ? "auth" : "unreachable" };
      }
    },
    officeToPdf(file) {
      const f = new FormData();
      f.append("fileInput", file, file.name);
      return post("/api/v1/convert/file/pdf", f);
    },
    certSign(pdfBytes, o) {
      const f = new FormData();
      f.append("fileInput", new Blob([pdfBytes], { type: "application/pdf" }), o.fileName || "document.pdf");
      f.append("certType", o.certType || "PKCS12");
      if (o.certType === "PEM") { f.append("privateKeyFile", o.keyFile); f.append("certFile", o.certFile); }
      else f.append("p12File", o.certFile);
      f.append("password", o.password || "");
      f.append("showSignature", String(!!o.showSignature));
      f.append("showLogo", "false");
      if (o.reason) f.append("reason", o.reason);
      if (o.location) f.append("location", o.location);
      if (o.name) f.append("name", o.name);
      if (o.showSignature) f.append("pageNumber", String(o.pageNumber || 1));
      return post("/api/v1/security/cert-sign", f);
    },
  };
}

function isPdfBytes(b) { return b.length > 4 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46; }

// ?mock=1: online after a short delay; &state=offline → unreachable, &state=loading → never answers.
function mockBackend(state) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const never = () => new Promise(() => {});
  return {
    mode: "mock",
    async status() {
      if (state === "loading") return never();
      await wait(250);
      return state === "offline" ? { state: "offline", error: "unreachable" } : { state: "online", version: "mock" };
    },
    async officeToPdf(file) {
      if (state === "offline") throw new Error("unreachable");
      await wait(700);
      const lib = await loadPdfLib();
      const text = `${file.name}\n\nSample conversion (mock backend).\nA real Stirling-PDF backend would convert the document here.`;
      return (await textToPdf(lib, text, { size: "a4", orientation: "portrait" }, file.name)).bytes;
    },
    async certSign(pdfBytes, o) {
      if (state === "offline") throw new Error("unreachable");
      if (!o.certFile) throw new Error("No certificate");
      await wait(700);
      const lib = await loadPdfLib();
      const doc = await lib.PDFDocument.load(pdfBytes);
      doc.setKeywords(["mock-signed"]);
      return doc.save();
    },
  };
}
