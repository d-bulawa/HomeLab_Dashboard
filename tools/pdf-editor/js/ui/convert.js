// "Convert & Sign": the two things that need the PDF backend (Stirling-PDF).
//   Office to PDF: Word, Excel, PowerPoint, OpenDocument, RTF … → PDF, added to the document.
//   Certificate signature: the current document is created, sent with the certificate (.p12/.pfx
//   or PEM key + certificate) and comes back signed; it is downloaded right away, because any
//   later change would break the signature. Certificate and password are only kept in this
//   form (memory) and are cleared after use; nothing is stored.
// Without a backend both are shown disabled with a hint; the rest of the editor works.

import { h, icon, btn, switchRow, clear, saveBytes } from "./dom.js";
import { toast } from "./popover.js";
import { picker } from "./files.js";
import { t, tn } from "../i18n.js";
import { OFFICE_EXT } from "../model/classify.js";
import { openProfile } from "./profile.js";

export function mountConvert(app, root) {
  const { store } = app;
  let cert = null, keyFile = null;       // File objects, only in memory
  const officeInput = picker(async (files) => {
    for (const f of files) {
      const bytes = await app.busy(t("Converting {name}…", { name: f.name }), () => app.backend.officeToPdf(f));
      if (bytes) { await app.addPdfBytes(bytes, f.name.replace(/\.[^.]+$/, "") + ".pdf"); toast(t("{name} converted and added.", { name: f.name })); }
    }
  }, { accept: OFFICE_EXT.map((e) => `.${e}`).join(",") });
  const certInput = picker((f) => { cert = f[0]; render(); }, { multiple: false, accept: ".p12,.pfx,.pem,.crt,.cer" });
  const keyInput = picker((f) => { keyFile = f[0]; render(); }, { multiple: false, accept: ".pem,.key" });
  const pass = h("input", { class: "m-input", type: "password", autocomplete: "off", "aria-label": t("Certificate Password") });
  const reason = h("input", { class: "m-input", type: "text", placeholder: t("e.g. Approved") });
  const place = h("input", { class: "m-input", type: "text", placeholder: t("e.g. Berlin") });
  const signer = h("input", { class: "m-input", type: "text" });
  let visible = false;
  const body = h("div", { class: "pe-convert" });
  clear(root, body, officeInput, certInput, keyInput);

  function statusNotice() {
    const b = store.get().backend;
    if (b.state === "loading") return h("div", { class: "m-notice", role: "status" }, h("span", { text: t("Checking the PDF backend…") }));
    if (b.state === "online") return h("div", { class: "m-notice", role: "status" }, h("span", { text: b.version ? t("PDF backend connected (Stirling-PDF {v}).", { v: b.version }) : t("PDF backend connected.") }));
    if (b.state === "demo") return h("div", { class: "m-notice", dataset: { level: "warn" } }, h("span", { text: t("Online demo: these functions need the PDF backend in the home network and are off here.") }));
    const msg = b.state === "unset" ? t("No PDF backend set up. Enter its address in the profile menu.")
      : b.error === "blocked" ? t("The backend address uses http on an https page; the browser blocks that. Use /pdf through the gateway.")
      : b.error === "auth" ? t("The backend refused access: check the API key.")
      : t("The PDF backend is not reachable.");
    return h("div", { class: "m-notice", dataset: { level: "warn" } }, h("span", { text: msg }),
      app.mock || app.demo ? null : btn(t("Set Up"), () => openProfile(app, document.querySelector(".m-avatar")), { variant: "ghost", cls: "pe-noticebtn" }));
  }

  async function sign() {
    const d = app.doc();
    if (!d.pages.length || !cert) return;
    const isPem = /\.(pem|crt|cer)$/i.test(cert.name);
    if (isPem && !keyFile) { toast(t("A PEM certificate also needs its private key file.")); return; }
    const pdf = await app.busy(t("Creating PDF…"), () => app.exportBytes(d));
    if (!pdf) return;
    const out = await app.busy(t("Signing…"), () => app.backend.certSign(pdf, {
      fileName: app.fileName(), certType: isPem ? "PEM" : "PKCS12", certFile: cert, keyFile, password: pass.value,
      showSignature: visible, reason: reason.value.trim(), location: place.value.trim(), name: signer.value.trim(), pageNumber: 1,
    }));
    // never keep the certificate or its password longer than needed
    pass.value = ""; cert = null; keyFile = null;
    render();
    if (!out) return;
    const name = app.fileName().replace(/\.pdf$/, "-signed.pdf");
    saveBytes(out, name);
    toast(t("Signed and saved as {name}. Do not edit it any more: changes break the signature.", { name }));
  }

  function render() {
    const online = store.get().backend.state === "online";
    const n = app.doc().pages.length;
    const fileBtn = (label, file, input) => h("div", { class: "m-field" }, h("span", { class: "m-label", text: label }),
      h("div", { class: "pe-filepick" }, btn(file ? t("Change") : t("Choose File"), () => input.click(), { variant: "ghost", disabled: !online }),
        h("span", { class: "pe-filepickname", text: file ? file.name : t("No file chosen") })));
    const field = (label, input) => { input.disabled = !online; return h("label", { class: "m-field" }, h("span", { class: "m-label", text: label }), input); };
    clear(body,
      statusNotice(),
      h("div", { class: "pe-convgrid" },
        h("section", { class: "pe-card pe-pane", "aria-disabled": String(!online) },
          h("h2", { class: "pe-h2" }, icon("convert", { cls: "pe-h2ico" }), h("span", { text: t("Office to PDF") })),
          h("p", { class: "m-hint", text: t("Word, Excel, PowerPoint, OpenDocument (Writer, Calc, Impress, Draw), RTF and more. The file is sent to your PDF backend, converted and added to the document.") }),
          btn(t("Choose Office Files"), () => officeInput.click(), { iconName: "plus", disabled: !online })),
        h("section", { class: "pe-card pe-pane", "aria-disabled": String(!online) },
          h("h2", { class: "pe-h2" }, icon("lock", { cls: "pe-h2ico" }), h("span", { text: t("Certificate Signature") })),
          h("p", { class: "m-hint", text: t("Signs the whole document ({pages}) with your certificate, so readers can check it was not changed. A drawn signature (Edit › Signature) can be added before.", { pages: tn(n, "{n} page", "{n} pages") }) }),
          fileBtn(t("Certificate (.p12, .pfx or .pem)"), cert, certInput),
          cert && /\.(pem|crt|cer)$/i.test(cert.name) ? fileBtn(t("Private Key (.pem, .key)"), keyFile, keyInput) : null,
          field(t("Certificate Password"), pass),
          field(t("Reason"), reason), field(t("Location"), place), field(t("Name"), signer),
          switchRow(t("Show Signature Box on Page 1"), visible, (v) => { visible = v; }, { disabled: !online }),
          h("p", { class: "m-hint", text: t("The certificate and password are only used for this signature and are not stored.") }),
          btn(t("Sign and Download"), sign, { iconName: "download", disabled: !online || !cert || !n }))));
  }
  const unsub = store.subscribe((changed) => { if (changed.has("backend") || changed.has("doc")) render(); });
  render();
  return { destroy() { unsub(); cert = null; keyFile = null; pass.value = ""; } };
}
