// Reads what the editor needs from a PDF with pdf-lib (no DOM): page boxes and rotation, and the
// AcroForm fields with their widgets. Errors: err.code = "encrypted" | "broken".

/** → { pageCount, pages: [{ w, h, x0, y0, rot }], fields: [...], formError } */
export async function inspectPdf(lib, bytes) {
  let doc;
  try {
    doc = await lib.PDFDocument.load(bytes, { updateMetadata: false });
  } catch (e) {
    const err = new Error(String(e?.message || e));
    err.code = /encrypt/i.test(err.message) ? "encrypted" : "broken";
    throw err;
  }
  const pages = doc.getPages().map((p) => {
    const b = p.getCropBox();
    return { w: b.width, h: b.height, x0: b.x, y0: b.y, rot: ((p.getRotation().angle % 360) + 360) % 360 };
  });
  let fields = [], formError = false;
  if (doc.catalog.get(lib.PDFName.of("AcroForm"))) {
    try { fields = readFields(lib, doc); } catch { formError = true; }
  }
  return { pageCount: pages.length, pages, fields, formError };
}

function readFields(lib, doc) {
  // annotation ref → page index (widgets do not always carry /P)
  const annotPage = new Map();
  doc.getPages().forEach((p, i) => {
    const annots = p.node.Annots();
    if (!annots) return;
    for (let k = 0; k < annots.size(); k++) {
      const ref = annots.get(k);
      if (ref instanceof lib.PDFRef) annotPage.set(ref.toString(), i);
    }
  });
  const pageIndexOf = (w) => {
    const ref = doc.context.getObjectRef(w.dict);
    if (ref && annotPage.has(ref.toString())) return annotPage.get(ref.toString());
    const P = w.P();
    if (P) { const i = doc.getPages().findIndex((p) => p.ref === P); if (i >= 0) return i; }
    return -1;
  };
  const out = [];
  for (const f of doc.getForm().getFields()) {
    const type = f instanceof lib.PDFTextField ? "text"
      : f instanceof lib.PDFCheckBox ? "checkbox"
      : f instanceof lib.PDFDropdown || f instanceof lib.PDFOptionList ? "dropdown"
      : f instanceof lib.PDFRadioGroup ? "radio"
      : f instanceof lib.PDFButton ? "button"
      : f instanceof lib.PDFSignature ? "signature" : "other";
    const widgets = f.acroField.getWidgets().map((w) => {
      const r = w.getRectangle();
      return { pageIndex: pageIndexOf(w), rect: { x: r.x, y: r.y, width: r.width, height: r.height } };
    }).filter((w) => w.pageIndex >= 0);
    const info = { name: f.getName(), type, required: safe(() => f.isRequired(), false), readOnly: safe(() => f.isReadOnly(), false), widgets, options: [], value: "" };
    if (type === "text") { info.value = safe(() => f.getText(), "") || ""; info.multiline = safe(() => f.isMultiline(), false); info.maxLength = safe(() => f.getMaxLength(), undefined); }
    else if (type === "checkbox") info.value = safe(() => f.isChecked(), false);
    else if (type === "dropdown") { info.options = safe(() => f.getOptions(), []); info.value = safe(() => f.getSelected()[0], "") || ""; }
    else if (type === "radio") { info.options = safe(() => f.getOptions(), []); info.value = safe(() => f.getSelected(), "") || ""; }
    out.push(info);
  }
  return out;
}

function safe(fn, fallback) { try { return fn(); } catch { return fallback; } }
