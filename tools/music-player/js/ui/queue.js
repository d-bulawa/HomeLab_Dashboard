// Playlist (the player's queue) under the list: an empty hint strip, or the orange
// panel with inline rename, shuffle, repeat, save, clear (inline confirmation),
// drag-and-drop reorder (pointer; Alt+arrows on the keyboard) and remove.

import { h, icon, clear } from "./dom.js";
import { toast } from "./popover.js";
import { t, tn } from "../i18n.js";
import { fmtTime } from "../data/client.js";

const REPEAT_NEXT = { off: "all", all: "one", one: "off" };
const REPEAT_LABEL = { off: "Repeat: off", all: "Repeat: all", one: "Repeat: one track" };

export function mountQueue(app, root) {
  const { store, client } = app;
  let renaming = false;
  let confirming = false;
  let drag = null;
  let focusAfter = null; // queue item id to focus after re-render

  function qbtn(name, label, onClick, { pressed } = {}) {
    const b = h("button", { type: "button", class: "mp-qbtn", "aria-label": label, title: label, onclick: onClick }, icon(name, { size: 18, cls: "mp-ico" }));
    if (pressed != null) b.setAttribute("aria-pressed", String(pressed));
    return b;
  }

  function render() {
    const s = store.get();
    const q = s.queue;
    const items = s.queueItems;
    const name = app.queueName();
    root.className = "mp-queuewrap";
    const expanded = !!s.queueExpanded && !!q && items.length > 0;
    root.closest(".mp-left")?.classList.toggle("mp-qx", expanded);
    if (!q || !items.length) {
      confirming = false;
      clear(root, h("section", { class: "mp-qempty", "aria-label": name },
        icon("list", { size: 18 }),
        h("b", { text: name }),
        h("span", { text: `${t("Playlist is empty.")} ${t("Double-click a track or use Add to playlist.")}` })));
      return;
    }
    const total = items.reduce((n, qi) => n + (qi.track.duration || 0), 0);
    const title = renaming
      ? renameField(name)
      : h("button", { type: "button", class: "mp-qtitle", "aria-label": `${t("Rename playlist")}: ${name}`, onclick: () => { renaming = true; render(); } },
          h("span", { text: name }), icon("pencil", { size: 15 }));
    const expandBtn = qbtn(expanded ? "chevronDown" : "chevronUp", expanded ? t("Collapse playlist") : t("Expand playlist"),
      () => { store.set({ queueExpanded: !expanded }); root.querySelector(".mp-qexpand")?.focus(); });
    expandBtn.classList.add("mp-qexpand");
    expandBtn.setAttribute("aria-expanded", String(expanded));
    const tools = confirming
      ? h("div", { class: "mp-qconfirm", role: "group", "aria-label": t("Clear this playlist?") },
          h("span", { text: t("Clear this playlist?") }),
          h("button", { type: "button", class: "mp-qpill", text: t("Cancel"), onclick: () => { confirming = false; render(); root.querySelector("[aria-label='" + t("Clear playlist") + "']")?.focus(); } }),
          h("button", { type: "button", class: "mp-qpill is-strong", text: t("Clear"), "data-autofocus": true, onclick: async () => {
            confirming = false; await app.act(() => client.clearQueue(app.queueId()));
          } }))
      : h("div", { class: "mp-qtools" },
          qbtn("shuffle", t("Shuffle"), () => app.act(() => client.setShuffle(app.queueId(), !q.shuffle)), { pressed: q.shuffle }),
          qbtn(q.repeat === "one" ? "repeatOne" : "repeat", t(REPEAT_LABEL[q.repeat] || REPEAT_LABEL.off), () => app.act(() => client.setRepeat(app.queueId(), REPEAT_NEXT[q.repeat] || "all")), { pressed: q.repeat !== "off" }),
          qbtn("save", t("Save playlist"), async () => {
            const ok = await app.act(() => client.saveQueueAsPlaylist(app.queueId(), name).then(() => true));
            if (ok) { toast(t("Saved as {name}.", { name })); store.set({ playlists: [] }); }
          }),
          qbtn("trash", t("Clear playlist"), () => { confirming = true; render(); root.querySelector(".mp-qconfirm [data-autofocus]")?.focus(); }),
          expandBtn);

    const list = h("ol", { class: "mp-qlist", "aria-label": name, "aria-describedby": "mp-q-help" },
      items.map((qi, i) => row(qi, i, q)));
    clear(root, h("section", { class: "mp-queue", "aria-label": name },
      h("div", { class: "mp-qhead" },
        h("div", { class: "mp-qtitlebox" }, title,
          h("small", { text: `${tn(q.total ?? items.length, "{n} track", "{n} tracks")} · ${t("{n} min", { n: Math.round(total / 60) })}` })),
        h("span", { class: "mp-flex" }), tools),
      list,
      h("p", { id: "mp-q-help", class: "mp-sr", text: t("Drag to reorder, Alt+arrow keys to move") })));
    if (focusAfter) {
      root.querySelector(`[data-qid="${CSS.escape(focusAfter)}"] .mp-qplay`)?.focus();
      focusAfter = null;
    }
    const cur = list.querySelector("[data-now]");
    if (cur && !drag) {
      const lt = list.getBoundingClientRect(), ct = cur.getBoundingClientRect();
      if (ct.top < lt.top || ct.bottom > lt.bottom) list.scrollTop += ct.top - lt.top - 36;
    }
  }

  function renameField(name) {
    const input = h("input", { type: "text", value: name, "aria-label": t("Rename playlist"), maxlength: "80" });
    const done = (save) => {
      if (!renaming) return;
      renaming = false;
      if (save) {
        const v = input.value.trim();
        store.set({ queueTitle: v && v !== t("Playlist") ? v : null });
      }
      render();
      root.querySelector(".mp-qtitle")?.focus();
    };
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); done(true); }
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done(false); }
    });
    input.addEventListener("blur", () => done(true));
    requestAnimationFrame(() => { input.focus(); input.select(); });
    return h("label", { class: "mp-qrename" }, input);
  }

  function row(qi, i, q) {
    const isNow = q.current?.id === qi.id || q.currentIndex === i;
    const tr = qi.track;
    const li = h("li", { class: "mp-qrow", "data-qid": qi.id, "data-now": isNow ? "" : null, "aria-current": isNow ? "true" : null },
      h("span", { class: "mp-grip", "aria-hidden": "true", title: t("Drag to reorder, Alt+arrow keys to move") }, icon("grip", { size: 16 })),
      h("span", { class: "mp-qidx", "aria-hidden": "true" }, isNow ? icon("eq", { size: 16 }) : String(i + 1)),
      h("button", {
        type: "button", class: "mp-qplay", "aria-label": `${isNow ? t("Now playing") + ": " : ""}${tr.title} – ${tr.artist || ""}`,
        ondblclick: () => app.act(() => client.playIndex(app.queueId(), i)),
        onkeydown: (e) => onRowKey(e, qi, i),
      }, h("span", { class: "mp-qname", text: tr.title }), h("span", { class: "mp-qartist", text: tr.artist || "–" })),
      h("span", { class: "mp-qtime", text: fmtTime(tr.duration) }),
      h("button", {
        type: "button", class: "mp-qrm", "aria-label": t("Remove {title} from playlist", { title: tr.title }), title: t("Remove {title} from playlist", { title: tr.title }),
        onclick: () => remove(qi, i),
      }, icon("x", { size: 15 })));
    li.querySelector(".mp-grip").addEventListener("pointerdown", (e) => startDrag(e, li, qi, i));
    return li;
  }

  async function remove(qi, i) {
    const items = store.get().queueItems;
    const next = items[i + 1] || items[i - 1];
    focusAfter = next?.id || null;
    await app.act(() => client.removeQueueItem(app.queueId(), qi.id));
  }

  async function move(qi, i, shift) {
    const items = store.get().queueItems;
    const to = Math.max(0, Math.min(items.length - 1, i + shift));
    if (to === i) return;
    // optimistic reorder so the list does not jump while the server answers
    const copy = items.slice();
    copy.splice(to, 0, copy.splice(i, 1)[0]);
    focusAfter = qi.id;
    store.set({ queueItems: copy });
    await app.act(() => client.moveQueueItem(app.queueId(), qi.id, to - i));
  }

  function onRowKey(e, qi, i) {
    if (e.key === "Enter") { e.preventDefault(); app.act(() => client.playIndex(app.queueId(), i)); }
    else if (e.altKey && e.key === "ArrowUp") { e.preventDefault(); move(qi, i, -1); }
    else if (e.altKey && e.key === "ArrowDown") { e.preventDefault(); move(qi, i, 1); }
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const btns = [...root.querySelectorAll(".mp-qplay")];
      btns[btns.indexOf(e.currentTarget) + (e.key === "ArrowDown" ? 1 : -1)]?.focus();
    } else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); remove(qi, i); }
  }

  // Pointer drag on the grip: the row follows the pointer, a gap marks the target.
  function startDrag(e, li, qi, i) {
    if (e.button !== 0) return;
    e.preventDefault();
    const list = li.parentElement;
    const rowsEls = [...list.children];
    const rects = rowsEls.map((el) => el.getBoundingClientRect());
    const h0 = rects[i].height;
    drag = { from: i, to: i, startY: e.clientY };
    li.classList.add("is-drag");
    li.setPointerCapture(e.pointerId);
    const onMove = (ev) => {
      const dy = ev.clientY - drag.startY;
      li.style.transform = `translateY(${dy}px)`;
      const y = rects[i].top + h0 / 2 + dy;
      let to = rowsEls.length - 1;
      for (let k = 0; k < rects.length; k++) { if (y < rects[k].top + rects[k].height / 2) { to = k; break; } }
      if (to > i && y < rects[rects.length - 1].top + rects[rects.length - 1].height / 2) to -= 1; // moving down: land before the next row
      drag.to = to;
      rowsEls.forEach((el, k) => {
        if (k === i) return;
        const shift = i < to && k > i && k <= to ? -h0 : i > to && k >= to && k < i ? h0 : 0;
        el.style.transform = shift ? `translateY(${shift}px)` : "";
      });
    };
    const onUp = () => {
      li.removeEventListener("pointermove", onMove);
      li.removeEventListener("pointerup", onUp);
      li.removeEventListener("pointercancel", onUp);
      const { from, to } = drag;
      drag = null;
      rowsEls.forEach((el) => { el.style.transform = ""; el.classList.remove("is-drag"); });
      if (to !== from) move(qi, from, to - from); else render();
    };
    li.addEventListener("pointermove", onMove);
    li.addEventListener("pointerup", onUp);
    li.addEventListener("pointercancel", onUp);
  }

  const unsub = store.subscribe((changed) => {
    if (drag) return;
    if (changed.has("queue") || changed.has("queueItems") || changed.has("queueTitle") || changed.has("queueExpanded")) {
      // keep focus inside the panel across re-renders
      const fid = document.activeElement?.closest?.(".mp-qrow")?.dataset.qid;
      if (fid && !focusAfter) focusAfter = fid;
      if (!renaming) render();
    }
  });
  render();
  return { destroy: unsub };
}
