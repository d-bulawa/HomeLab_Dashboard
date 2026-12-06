// Leaderboard list and the "save my score" form (quiz and karaoke).

import { h, icon } from "./dom.js";
import { t, getLang } from "../i18n.js";
import { board, addEntry, suggestedName } from "../data/leaderboard.js";

const dateFmt = (iso) => new Date(iso).toLocaleDateString(getLang() === "de" ? "de-DE" : "en-US", { day: "numeric", month: "short" });

/** Top entries of a board; `highlight` is a rank to mark (just saved). */
export function leaderboardList(kind, { limit = 10, highlight = null } = {}) {
  const list = board(kind).slice(0, limit);
  if (!list.length) return h("p", { class: "mp-lbempty", text: t("No scores yet. Play a round and save yours.") });
  return h("ol", { class: "mp-lb", "aria-label": kind === "quiz" ? t("Quiz Leaderboard") : t("Karaoke Leaderboard") },
    list.map((e, i) => h("li", { class: "mp-lbrow", "data-me": highlight === i + 1 ? "true" : null },
      h("span", { class: "mp-lbrank", text: String(i + 1) }),
      h("span", { class: "mp-lbname" }, h("b", { text: e.name }), e.label ? h("small", { text: e.label }) : null),
      h("span", { class: "mp-lbscore", text: `${e.score} / ${e.max}` }),
      h("span", { class: "mp-lbdate", text: dateFmt(e.date) }))));
}

/** Leaderboard card with a Quiz | Karaoke switch. */
export function leaderboardCard(initial = "quiz") {
  let kind = initial;
  const body = h("div", {});
  const seg = h("div", { class: "m-seg", role: "group", "aria-label": t("Leaderboard") });
  const draw = () => {
    seg.replaceChildren(...[["quiz", "Quiz"], ["karaoke", "Karaoke"]].map(([k, label]) => h("button", {
      type: "button", "aria-pressed": String(k === kind), text: t(label), onclick: () => { kind = k; draw(); },
    })));
    body.replaceChildren(leaderboardList(kind));
  };
  draw();
  return h("section", { class: "mp-lbcard", "aria-label": t("Leaderboard") },
    h("div", { class: "mp-lbhead" }, icon("star", { size: 16 }), h("b", { text: t("Leaderboard") }), h("span", { class: "mp-flex" }), seg),
    body,
    h("p", { class: "mp-note", text: t("Scores are kept in this browser.") }));
}

/** Name field + Save; calls onSaved(rank) after saving. */
export function saveScoreForm({ kind, score, max, label, user, onSaved }) {
  const input = h("input", { class: "m-input", type: "text", maxlength: "24", value: suggestedName(user), "aria-label": t("Your Name"), placeholder: t("Your Name"), autocomplete: "given-name" });
  const form = h("form", { class: "mp-saveform" },
    input,
    h("button", { type: "submit", class: "m-btn", text: t("Save Score") }));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!input.value.trim()) { input.focus(); return; }
    const rank = addEntry(kind, { name: input.value, score, max, label });
    onSaved?.(rank);
  });
  return form;
}
