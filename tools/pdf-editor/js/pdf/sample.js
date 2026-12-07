// A sample PDF made here (no third-party files): a cover page, a form page with every field
// type, and a landscape page. Used by ?mock=1, the "Try a Sample" button and the tests.

export async function makeSample(lib, { title = "Mace PDF Editor Sample" } = {}) {
  const { PDFDocument, StandardFonts, rgb, degrees } = lib;
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.07, 0.07, 0.08), soft = rgb(0.4, 0.42, 0.46), band = rgb(1, 0.54, 0.12);

  const p1 = doc.addPage([595.28, 841.89]);
  p1.drawRectangle({ x: 0, y: 760, width: 595.28, height: 82, color: band });
  p1.drawText("Sample Document", { x: 56, y: 790, size: 28, font: bold, color: rgb(1, 1, 1) });
  const lines = [
    "This file was created by the editor itself, so you can try every function.",
    "Move, rotate, duplicate or delete pages, fill in the form on page 2,",
    "add text, images or a signature, and download the result.",
    "",
    "Everything happens in this browser: the file never leaves your device.",
  ];
  lines.forEach((l, i) => p1.drawText(l, { x: 56, y: 700 - i * 20, size: 13, font, color: ink }));
  p1.drawText("Page 1", { x: 56, y: 40, size: 10, font, color: soft });

  const p2 = doc.addPage([595.28, 841.89]);
  p2.drawText("Registration Form", { x: 56, y: 770, size: 22, font: bold, color: ink });
  const form = doc.getForm();
  const label = (t, y) => p2.drawText(t, { x: 56, y, size: 12, font, color: ink });
  label("Name", 712);
  const name = form.createTextField("name");
  name.addToPage(p2, { x: 160, y: 704, width: 300, height: 24 });
  name.enableRequired();
  label("Email", 672);
  form.createTextField("email").addToPage(p2, { x: 160, y: 664, width: 300, height: 24 });
  label("Country", 632);
  const country = form.createDropdown("country");
  country.addOptions(["Germany", "Austria", "Switzerland", "Other"]);
  country.addToPage(p2, { x: 160, y: 624, width: 200, height: 24 });
  label("Size", 592);
  const size = form.createRadioGroup("size");
  ["S", "M", "L"].forEach((o, i) => {
    size.addOptionToPage(o, p2, { x: 160 + i * 60, y: 588, width: 14, height: 14 });
    p2.drawText(o, { x: 180 + i * 60, y: 591, size: 11, font, color: ink });
  });
  label("Newsletter", 552);
  form.createCheckBox("newsletter").addToPage(p2, { x: 160, y: 548, width: 16, height: 16 });
  label("Notes", 512);
  const notes = form.createTextField("notes");
  notes.enableMultiline();
  notes.addToPage(p2, { x: 160, y: 420, width: 300, height: 100 });
  p2.drawText("Page 2", { x: 56, y: 40, size: 10, font, color: soft });

  const p3 = doc.addPage([841.89, 595.28]);
  p3.drawText("Landscape Page", { x: 56, y: 520, size: 22, font: bold, color: ink });
  for (let r = 0; r < 6; r++) {
    p3.drawRectangle({ x: 56, y: 440 - r * 40, width: 730, height: 32, color: r % 2 ? rgb(0.95, 0.95, 0.97) : rgb(1, 0.93, 0.85) });
    p3.drawText(`Row ${r + 1}`, { x: 70, y: 452 - r * 40, size: 12, font, color: ink });
  }
  p3.drawText("Page 3", { x: 56, y: 40, size: 10, font, color: soft });
  p3.drawText("draft", { x: 600, y: 100, size: 40, font: bold, color: rgb(0.85, 0.85, 0.88), rotate: degrees(20) });
  return doc.save();
}
