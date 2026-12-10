// Snackbar with an action (m-snack), used for "Deleted · Undo". One at a time; 7 seconds.
import { h } from "./dom.js";

let el = null, timer = null;
export function snack(text, { action, onAction, ms = 7000 } = {}) {
  if (!el) { el = h("div", { class: "m-snack", role: "status", "aria-live": "polite" }); document.body.append(el); }
  clearTimeout(timer);
  el.replaceChildren(h("span", {}, text), action ? h("button", { type: "button", class: "m-snack-btn", onclick: () => { hide(); onAction?.(); } }, action) : null);
  requestAnimationFrame(() => el.classList.add("is-on"));
  timer = setTimeout(hide, ms);
}
export function hide() { clearTimeout(timer); el?.classList.remove("is-on"); }
