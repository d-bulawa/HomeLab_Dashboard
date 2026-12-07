// Message with an "Undo" button after deleting or replacing something (instead of asking first).
// One at a time; disappears after 7 s. role=status, so screen readers announce it.

import { h } from "./dom.js";
import { t } from "../i18n.js";

let timer = null;

export function snack(text, onUndo) {
  let el = document.getElementById("pe-snack");
  if (!el) { el = h("div", { id: "pe-snack", class: "m-snack", role: "status", "aria-live": "polite" }); document.body.append(el); }
  el.replaceChildren(h("span", { class: "pe-snacktext", text }));
  if (onUndo) el.append(h("button", { type: "button", class: "m-snack-btn", text: t("Undo"), onclick: () => { hideSnack(); onUndo(); } }));
  el.classList.add("is-on");
  clearTimeout(timer);
  timer = setTimeout(hideSnack, 7000);
}

export function hideSnack() {
  clearTimeout(timer);
  document.getElementById("pe-snack")?.classList.remove("is-on");
}
