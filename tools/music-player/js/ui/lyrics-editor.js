// Lyrics editor (pencil in the lyrics panel and on the karaoke view), ported from
// Mp3MetaMaster's "Get Lyrics" and "Sync & Edit" sections:
//   Import – lrclib search by title/artist (fallback without "(Live)"/"feat."), results
//            grouped by duration with the group nearest the track's length opened;
//            or paste plain/LRC text, or load an .lrc file.
//   Sync   – per line: play from here (seeks the Music Assistant queue), time, nudge
//            ±0.1 s, text, add/delete; tap sync (Space or the Tap button stamps the
//            current playback position on the selected line and moves on); a timeline
//            with draggable markers; shift all; two-point rescale; undo (Ctrl+Z).
//   AI Sync – with the file backend (music-api) and an MP3 behind the track: Whisper hears the
//            file on the server, the lines are aligned to the words (MMM align.js) and get
//            their times; rows show matched / estimated / not found.
// Saving writes plain and synced lyrics to the library item (client.saveEdit) and, with the
// file backend, into the MP3 (USLT + SYLT, a sidecar .lrc is kept in step) via app.saveTrack.

import { h, icon, iconButton, clear, isPhone } from "./dom.js";
import { toast as baseToast } from "./popover.js";
import { t } from "../i18n.js";
import { fmtTime } from "../data/client.js";
import { toEditLines, toLrc, toPlain, fmtStamp, parseStamp, shiftLines, rescaleLines, durationGroups } from "../model/lrc.js";

const UNDO_MAX = 30;
const AI_LABEL = { matched: "AI Sync: heard", interpolated: "AI Sync: estimated between heard lines", unmatched: "AI Sync: not found" };

// The modal dialog sits in the top layer, so the toast moves into it while it is open.
function toast(text, opts) {
  baseToast(text, opts);
  const el = document.getElementById("mp-toast");
  if (openDialog && el && el.parentElement !== openDialog) openDialog.append(el);
}
let openDialog = null;

/**
 * @param app       app object (client, store, queueId, reloadDetail)
 * @param track     the track whose lyrics are edited (Track/Detail)
 * @param position  () => current playback position in seconds
 */
export async function openLyricsEditor(app, { track, position }) {
  if (openDialog) return;
  const { client, store } = app;
  let info;
  try { info = await client.editInfo(track); }
  catch (err) { toast(t("Something went wrong: {msg}", { msg: err?.message || String(err) }), { error: true }); return; }
  if (!info.ok) { toast(t(info.reason || "Editing is not available."), { error: true }); return; }
  const files = info.file ? await app.files() : null;

  const duration = track.duration || 0;
  let lines = toEditLines(info.lrc || info.lyrics || "");
  const saved = JSON.stringify(lines);
  let tab = lines.length ? "sync" : "import";
  let sel = 0;
  let tapping = false;
  const undo = [];
  let search = null, searching = false;
  let confirmClose = false;
  let raf = 0;
  let aiOpen = false, aiModel = "base", aiLang = "", aiRun = null;

  const dirty = () => JSON.stringify(lines) !== saved;
  const pushUndo = () => { undo.push(JSON.stringify(lines)); if (undo.length > UNDO_MAX) undo.shift(); };
  const doUndo = () => { if (!undo.length) return; lines = JSON.parse(undo.pop()); renderBody(); };
    const live = () => store.get().queue?.current?.track.key === track.key;

  // ── shell ──
  const tabs = h("div", { class: "m-tabs mp-ledtabs", role: "tablist" });
  const body = h("div", { class: "mp-ledbody" });
  const foot = h("div", { class: "mp-ledfoot" });
  const dlg = h("dialog", { class: "m-dialog mp-led", "aria-label": t("Edit Lyrics") },
    h("div", { class: "mp-ledhead" },
      h("div", { class: "mp-ledtitle" }, h("h2", { class: "m-dialog-title", text: t("Edit Lyrics") }),
        h("span", { class: "m-hint", text: [track.title, track.artist].filter(Boolean).join(" · ") })),
      h("span", { class: "mp-flex" }),
      iconButton("x", t("Close"), () => tryClose(), { cls: "mp-sm" })),
    tabs, body, foot);
  dlg.addEventListener("cancel", (e) => { e.preventDefault(); tryClose(); });
  document.addEventListener("keydown", onKey, true);   // also when focus fell back to <body> after a re-render
  dlg.addEventListener("close", () => {
    cancelAnimationFrame(raf);
    document.removeEventListener("keydown", onKey, true);
    const el = document.getElementById("mp-toast");
    if (el && el.parentElement === dlg) document.body.append(el);
    dlg.remove(); openDialog = null;
  });
  document.body.append(dlg);
  openDialog = dlg;
  dlg.showModal();

  function tryClose() {
    if (aiRun) { aiRun.abort(); aiRun = null; }
    if (dirty() && !confirmClose) { confirmClose = true; renderFoot(); foot.querySelector(".mp-leddiscard")?.focus(); return; }
    tapping = false;
    dlg.close();
  }

  function renderTabs() {
    clear(tabs, [["import", t("Import")], ["sync", t("Sync & Edit")]].map(([id, label]) => h("button", {
      type: "button", class: "m-tab", role: "tab", "aria-selected": String(tab === id), "aria-current": String(tab === id), text: label,
      onclick: () => { tab = id; tapping = false; renderAll(); },
    })));
  }
  function renderAll() { renderTabs(); renderBody(); renderFoot(); }

  function renderFoot() {
    if (confirmClose) {
      clear(foot, h("span", { class: "mp-ledwarn", text: t("Discard the changes?") }), h("span", { class: "mp-flex" }),
        h("button", { type: "button", class: "m-btn", "data-variant": "ghost", text: t("Keep Editing"), onclick: () => { confirmClose = false; renderFoot(); } }),
        h("button", { type: "button", class: "m-btn mp-leddiscard", "data-variant": "ink", text: t("Discard"), onclick: () => { confirmClose = false; lines = JSON.parse(saved); tryClose(); } }));
      return;
    }
    const timed = lines.filter((l) => l.time != null).length;
    clear(foot,
      h("span", { class: "m-hint mp-ledstat", text: lines.length ? t("{n} lines, {s} synced", { n: lines.length, s: timed }) : t("No lyrics yet") }),
      h("span", { class: "mp-flex" }),
      timed ? h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: download }, icon("save", { size: 16 }), h("span", { text: isPhone() ? "LRC" : t("Download LRC") })) : null,
      h("button", { type: "button", class: "m-btn mp-ledsave", onclick: save }, icon("check", { size: 16 }), h("span", { text: t("Save") })));
  }

  function renderBody() {
    cancelAnimationFrame(raf);
    if (tab === "import") renderImport(); else renderSync();
    renderFoot();
  }

  // ── import ──
  function renderImport() {
    const ti = h("input", { class: "m-input", value: info.title || track.title || "", "aria-label": t("Title"), placeholder: t("Title") });
    const ar = h("input", { class: "m-input", value: track.artist || "", "aria-label": t("Artist"), placeholder: t("Artist") });
    const paste = h("textarea", { class: "m-textarea mp-ledpaste", rows: "6", placeholder: t("Paste plain lyrics or LRC text ([mm:ss.xx] per line)"), "aria-label": t("Paste lyrics") });
    const file = h("input", { type: "file", accept: ".lrc,.txt,text/plain", class: "mp-sr", onchange: async (e) => {
      const f = e.target.files?.[0]; e.target.value = "";
      if (f) useText(await f.text());
    } });
    const results = h("div", { class: "mp-ledresults" });
    const go = async () => {
      searching = true; renderResults(results);
      try { search = await client.searchLyrics(ti.value, ar.value); }
      catch (err) { search = { error: err?.message || String(err) }; }
      searching = false; renderResults(results);
    };
    clear(body,
      h("form", { class: "mp-ledsearch", onsubmit: (e) => { e.preventDefault(); go(); } },
        ti, ar, h("button", { type: "submit", class: "m-btn" }, icon("search", { size: 16 }), h("span", { text: t("Search Online") }))),
      results,
      h("div", { class: "m-sep" }),
      h("b", { class: "mp-ledsub", text: t("Your own text") }),
      paste,
      h("div", { class: "mp-ledrow" },
        h("button", { type: "button", class: "m-btn", "data-variant": "ghost", text: t("Use Text"), onclick: () => paste.value.trim() && useText(paste.value) }),
        h("label", { class: "m-btn mp-filepill", "data-variant": "ghost" }, file, h("span", { text: t("Load .lrc File") }))));
    renderResults(results);
  }
  function renderResults(host) {
    if (searching) { clear(host, h("p", { class: "m-hint", text: t("Searching…") })); return; }
    if (!search) { clear(host, h("p", { class: "m-hint", text: t("Searches lrclib.net by title and artist. Only those two leave the browser.") })); return; }
    if (search.error) { clear(host, h("p", { class: "m-hint", text: t("The lyrics search is unreachable: {msg}", { msg: search.error }) })); return; }
    if (!search.results.length) { clear(host, h("p", { class: "m-hint", text: t("Nothing found.") })); return; }
    const { groups, near } = durationGroups(search.results, duration);
    const label = { shorter: t("Shorter"), common: t("Most common length"), longer: t("Longer") };
    clear(host,
      search.usedFallback ? h("p", { class: "m-hint", text: t("Nothing for the exact title, so these are for the title without additions.") }) : null,
      ...["shorter", "common", "longer"].filter((k) => groups[k].length).map((k) => h("details", { class: "mp-ledgroup", open: k === near || null, "data-near": k === near ? "true" : null },
        h("summary", {}, h("span", { text: `${label[k]} (${groups[k].length})` }), k === near && duration ? h("span", { class: "m-tag", text: t("Closest to this track") }) : null),
        groups[k].map((r) => h("div", { class: "mp-ledres" },
          h("div", { class: "mp-ledrestext" },
            h("b", { text: `${r.title} · ${r.artist}` }),
            h("span", { class: "m-hint", text: [r.album, r.duration ? fmtTime(r.duration) : null, r.instrumental ? t("Instrumental") : r.synced ? t("Synced") : t("Plain")].filter(Boolean).join(" · ") })),
          h("button", { type: "button", class: "m-pill", text: t("Use"), disabled: r.instrumental && !r.plain || null, onclick: () => useText(r.synced || r.plain) }))))));
  }
  function useText(text) {
    const next = toEditLines(text);
    if (!next.length) { toast(t("No lines found in this text.")); return; }
    pushUndo();
    lines = next; sel = 0; tab = "sync";
    renderAll();
  }

  // ── sync & edit ──
  let listEl = null, tlEl = null, headEl = null;
  function renderSync() {
    const shiftIn = h("input", { class: "m-input mp-ledsmall", type: "number", step: "0.1", value: "0.5", "aria-label": t("Seconds") });
    const ra = h("input", { class: "m-input mp-ledsmall", type: "number", min: "1", value: "1", "aria-label": t("Line A") });
    const rb = h("input", { class: "m-input mp-ledsmall", type: "number", min: "1", value: String(Math.max(1, lines.length)), "aria-label": t("Line B") });
    const ta = h("input", { class: "m-input mp-ledtime", placeholder: "00:00.00", "aria-label": t("Real time of line A") });
    const tb = h("input", { class: "m-input mp-ledtime", placeholder: "00:00.00", "aria-label": t("Real time of line B") });
    const nowBtn = (input) => h("button", { type: "button", class: "m-pill", text: t("Now"), title: t("Current playback position"), onclick: () => { input.value = fmtStamp(position()); } });
    headEl = h("div", { class: "mp-ledtools" },
      h("button", { type: "button", class: "m-pill mp-ledtap", "aria-pressed": String(tapping), onclick: () => { tapping = !tapping; renderSync(); renderFoot(); body.querySelector(tapping ? ".mp-ledtapbig" : ".mp-ledtap")?.focus(); } },
        icon("note", { size: 16 }), h("span", { text: tapping ? t("Stop Tap Sync") : t("Tap Sync") })),
      tapping ? h("button", { type: "button", class: "m-btn mp-ledtapbig", onclick: doTap }, h("span", { text: t("Tap") }), h("kbd", { text: t("Space") })) : null,
      h("button", { type: "button", class: "m-pill", disabled: !undo.length || null, onclick: doUndo, title: "Ctrl+Z" }, icon("undo", { size: 16 }), h("span", { text: t("Undo") })),
      h("button", { type: "button", class: "m-pill", onclick: () => { pushUndo(); lines.push({ time: null, text: "" }); sel = lines.length - 1; renderSync(); listEl.querySelector(`[data-i="${sel}"] .mp-ltext`)?.focus(); } }, icon("plus", { size: 16 }), h("span", { text: t("Line") })),
      files?.whisper ? h("button", { type: "button", class: "m-pill mp-ledai", "aria-pressed": String(aiOpen), "aria-expanded": String(aiOpen), onclick: () => { aiOpen = !aiOpen; renderSync(); } }, icon("spark", { size: 16 }), h("span", { text: t("AI Sync") })) : null);
    if (aiOpen && files?.whisper) headEl.append(aiPanel());
    if (tapping) headEl.append(h("p", { class: "m-hint mp-ledtaphint", text: live() ? t("Play the track and tap when the selected line starts. Click a line to start there.") : t("This track is not playing, so taps have no position. Play it first.") }));
    tlEl = h("div", { class: "mp-ledtl", role: "group", "aria-label": t("Timeline") });
    listEl = h("ol", { class: "mp-ledlines" });
    clear(body,
      headEl,
      tlEl,
      h("details", { class: "mp-ledmore" }, h("summary", { text: t("Shift and rescale") }),
        h("div", { class: "mp-ledrow" }, h("span", { class: "m-label", text: t("Shift all lines by") }), shiftIn, h("span", { class: "m-hint", text: t("s") }),
          h("button", { type: "button", class: "m-pill", text: t("Apply"), onclick: () => { const v = Number(shiftIn.value); if (!v) return; pushUndo(); lines = shiftLines(lines, v); renderSync(); } })),
        h("p", { class: "m-hint", text: t("Two-point rescale: give the real start of two lines; every time in between and beyond is stretched to match (for a different tempo or recording).") }),
        h("div", { class: "mp-ledrow" }, h("span", { class: "m-label", text: t("Line") }), ra, ta, nowBtn(ta)),
        h("div", { class: "mp-ledrow" }, h("span", { class: "m-label", text: t("Line") }), rb, tb, nowBtn(tb),
          h("button", { type: "button", class: "m-pill", text: t("Apply"), onclick: () => {
            const next = rescaleLines(lines, Number(ra.value) - 1, parseStamp(ta.value), Number(rb.value) - 1, parseStamp(tb.value));
            if (!next) { toast(t("Both lines need a time, and the two points must differ.")); return; }
            pushUndo(); lines = next; renderSync();
          } }))),
      listEl);
    if (!lines.length) listEl.append(h("li", { class: "m-hint mp-ledempty", text: t("No lines yet. Import lyrics or add a line.") }));
    lines.forEach((l, i) => listEl.append(lineRow(l, i)));
    renderTimeline();
    tick();
  }

  function lineRow(l, i) {
    const time = h("input", { class: "m-input mp-ledtime", value: l.time != null ? fmtStamp(l.time) : "", placeholder: "--:--.--", "aria-label": t("Time of line {n}", { n: i + 1 }),
      onchange: (e) => { const v = parseStamp(e.target.value); pushUndo(); lines[i].time = v; delete lines[i].ai; e.target.value = v != null ? fmtStamp(v) : ""; renderTimeline(); renderFoot(); } });
    const text = h("input", { class: "m-input mp-ltext", value: l.text, "aria-label": t("Text of line {n}", { n: i + 1 }),
      onfocus: () => { if (!text.dataset.u) { pushUndo(); text.dataset.u = "1"; } },
      oninput: (e) => { lines[i].text = e.target.value; },
      onblur: () => { delete text.dataset.u; } });
    const nudge = (d) => { if (lines[i].time == null) return; pushUndo(); lines[i].time = Math.max(0, Math.round((lines[i].time + d) * 100) / 100); delete lines[i].ai; time.value = fmtStamp(lines[i].time); renderTimeline(); };
    return h("li", { class: "mp-lrow", "data-i": String(i), "data-sel": i === sel ? "true" : null, "data-ai": l.ai || null, title: l.ai ? t(AI_LABEL[l.ai]) : null, onclick: (e) => { if (e.target === e.currentTarget || e.target.classList.contains("mp-lno")) select(i); } },
      h("span", { class: "mp-lno", text: String(i + 1) }),
      iconButton("play", t("Play from line {n}", { n: i + 1 }), () => { select(i); playFrom(lines[i].time); }, { cls: "mp-xs mp-lplay" }),
      time,
      h("div", { class: "mp-lnudge" },
        h("button", { type: "button", class: "m-circle mp-xs", "aria-label": t("Earlier"), title: "−0.1 s", text: "−", onclick: () => nudge(-0.1) }),
        h("button", { type: "button", class: "m-circle mp-xs", "aria-label": t("Later"), title: "+0.1 s", text: "+", onclick: () => nudge(0.1) })),
      text,
      iconButton("plus", t("Add line below"), () => { pushUndo(); lines.splice(i + 1, 0, { time: null, text: "" }); sel = i + 1; renderSync(); listEl.querySelector(`[data-i="${i + 1}"] .mp-ltext`)?.focus(); }, { cls: "mp-xs" }),
      iconButton("trash", t("Delete line {n}", { n: i + 1 }), () => { pushUndo(); lines.splice(i, 1); sel = Math.min(sel, lines.length - 1); renderSync(); }, { cls: "mp-xs" }));
  }
  // ── AI Sync (server: Whisper + alignment) ──
  function aiPanel() {
    const seg = (items, value, set) => h("div", { class: "m-seg", role: "group" }, items.map(([id, label]) => h("button", {
      type: "button", "aria-pressed": String(value === id), text: label, disabled: aiRun ? true : null,
      onclick: (e) => { set(id); e.currentTarget.parentElement.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b === e.currentTarget))); },
    })));
    const lang = h("select", { class: "m-input mp-ledailang", "aria-label": t("Language"), disabled: aiRun ? true : null, onchange: (e) => { aiLang = e.target.value; } },
      [["", t("Detect")], ["de", "Deutsch"], ["en", "English"], ["es", "Español"], ["fr", "Français"], ["it", "Italiano"]].map(([v, label]) => h("option", { value: v, selected: v === aiLang || null, text: label })));
    return h("div", { class: "mp-ledaipanel" },
      h("p", { class: "m-hint", text: t("The server listens to the file and places each line where it hears it. Fast is quick but misses more; Accurate takes several minutes on the NAS. Check the result: estimated lines are tinted.") }),
      h("div", { class: "mp-ledrow" },
        h("span", { class: "m-label", text: t("Model") }), seg([["tiny", t("Fast")], ["base", t("Balanced")], ["small", t("Accurate")]], aiModel, (v) => { aiModel = v; }),
        lang,
        h("span", { class: "mp-flex" }),
        aiRun ? h("button", { type: "button", class: "m-btn", "data-variant": "ghost", text: t("Cancel"), onclick: () => { aiRun?.abort(); } })
          : h("button", { type: "button", class: "m-btn mp-ledaigo", disabled: !lines.some((l) => l.text.trim()) || null, onclick: runAi }, icon("spark", { size: 16 }), h("span", { text: t("Start") }))),
      h("p", { class: "m-hint mp-ledaiprog", "aria-live": "polite", text: aiRun ? t("Starting…") : "" }));
  }
  function aiProgress(job) {
    const el = body.querySelector(".mp-ledaiprog");
    if (!el) return;
    const secs = Math.round(job.elapsed || 0);
    el.textContent = job.state === "queued" ? t("Waiting for the server…")
      : job.stage === "decode" ? t("Reading the file…")
      : job.stage === "model" ? (job.pct != null ? t("Loading the speech model… {p} %", { p: job.pct }) : t("Loading the speech model…"))
      : job.stage === "transcribe" ? t("Listening… {s} s", { s: secs }) : t("Working… {s} s", { s: secs });
  }
  async function runAi() {
    aiRun = new AbortController();
    const run = aiRun;
    renderSync();
    try {
      const res = await files.aiSync(info.file, lines.map((l) => l.text), { model: aiModel, language: aiLang, signal: run.signal, onProgress: aiProgress });
      if (run !== aiRun) return;
      aiRun = null;
      pushUndo();
      let n = 0;
      res.lines.forEach((r, i) => {
        if (!lines[i]) return;
        if (r.ms != null) { lines[i].time = Math.round(r.ms / 10) / 100; n += 1; }
        lines[i].ai = r.status;
      });
      renderSync(); renderFoot();
      toast(n ? t("AI Sync placed {n} of {m} lines. Check the tinted ones.", { n, m: lines.length }) : t("AI Sync found no matching words. Try another model or the language."));
    } catch (err) {
      if (run === aiRun) aiRun = null;
      if (!dlg.open) return;
      renderSync();
      if (err?.name !== "AbortError") toast(err?.code === "model-download" ? t("The server could not download the speech model.") : t("AI Sync failed: {msg}", { msg: err?.message || String(err) }), { error: true });
    }
  }

  function select(i) {
    sel = i;
    listEl.querySelectorAll(".mp-lrow").forEach((r) => r.toggleAttribute("data-sel", Number(r.dataset.i) === i));
  }
  async function playFrom(sec) {
    if (sec == null || !live()) { if (!live()) toast(t("This track is not playing, so the editor cannot seek.")); return; }
    store.set({ time: { elapsed: sec, at: Date.now() } });
    await app.act(() => client.seek(app.queueId(), Math.max(0, Math.round(sec))));
  }

  function doTap() {
    if (!lines.length) return;
    if (!live()) { toast(t("This track is not playing, so taps have no position. Play it first.")); return; }
    pushUndo();
    lines[sel].time = Math.round(position() * 100) / 100;
    delete lines[sel].ai;
    const row = listEl.querySelector(`[data-i="${sel}"]`);
    if (row) row.querySelector(".mp-ledtime").value = fmtStamp(lines[sel].time);
    select(Math.min(lines.length - 1, sel + 1));
    listEl.querySelector(`[data-i="${sel}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
    renderTimeline(); renderFoot();
    if (sel === lines.length - 1 && lines[sel].time != null) { tapping = false; renderSync(); }
  }

  // Timeline: one marker per timed line, draggable to retime; click the bar to seek.
  function renderTimeline() {
    if (!tlEl) return;
    const total = Math.max(duration, ...lines.map((l) => (l.time || 0) + 4), 1);
    const markers = lines.map((l, i) => l.time == null ? null : h("button", {
      type: "button", class: "mp-ledmark", style: { left: `${(l.time / total) * 100}%` }, "data-i": String(i),
      "aria-label": t("Line {n} at {time}", { n: i + 1, time: fmtStamp(l.time) }), title: `${i + 1} · ${l.text}`,
      onpointerdown: (e) => dragMarker(e, i, total),
    })).filter(Boolean);
    clear(tlEl, h("div", { class: "mp-ledtrack", onclick: (e) => { if (e.target !== e.currentTarget) return; const r = e.currentTarget.getBoundingClientRect(); playFrom(((e.clientX - r.left) / r.width) * total); } }),
      ...markers, h("span", { class: "mp-ledplay", "aria-hidden": "true" }));
    tlEl.dataset.total = String(total);
  }
  function dragMarker(e, i, total) {
    e.preventDefault();
    const m = e.currentTarget;
    m.setPointerCapture(e.pointerId);
    pushUndo();
    select(i);
    const r = tlEl.getBoundingClientRect();
    let moved = false;
    const move = (ev) => {
      moved = true;
      const v = Math.max(0, Math.min(total, ((ev.clientX - r.left) / r.width) * total));
      lines[i].time = Math.round(v * 100) / 100;
      delete lines[i].ai;
      m.style.left = `${(v / total) * 100}%`;
      const row = listEl.querySelector(`[data-i="${i}"] .mp-ledtime`);
      if (row) row.value = fmtStamp(lines[i].time);
    };
    const up = () => {
      m.removeEventListener("pointermove", move); m.removeEventListener("pointerup", up); m.removeEventListener("pointercancel", up);
      if (!moved) { undo.pop(); playFrom(lines[i].time); }
      renderFoot();
    };
    m.addEventListener("pointermove", move); m.addEventListener("pointerup", up); m.addEventListener("pointercancel", up);
  }

  // Playhead on the timeline and the line playing now, while this track plays.
  let lastNow = -2;
  function tick() {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(tick);
    if (!tlEl || tab !== "sync") return;
    const head = tlEl.querySelector(".mp-ledplay");
    const on = live();
    if (head) { head.hidden = !on; if (on) head.style.left = `${(position() / Number(tlEl.dataset.total || 1)) * 100}%`; }
    let now = -1;
    if (on) { const p = position(); lines.forEach((l, k) => { if (l.time != null && l.time <= p + 0.05) now = k; }); }
    if (now !== lastNow) {
      lastNow = now;
      listEl.querySelectorAll(".mp-lrow[data-now]").forEach((r) => r.removeAttribute("data-now"));
      if (now >= 0) listEl.querySelector(`[data-i="${now}"]`)?.setAttribute("data-now", "");
    }
  }

  function onKey(e) {
    if (!dlg.open || e.defaultPrevented) return;
    const typing = e.target.matches?.("input, textarea") && e.target.type !== "file";
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !typing) { e.preventDefault(); doUndo(); return; }
    if (tapping && e.key === " " && !typing) { e.preventDefault(); e.stopPropagation(); doTap(); }
  }

  // ── export and save ──
  function download() {
    const blob = new Blob([toLrc(lines) + "\n"], { type: "text/plain" });
    const a = h("a", { href: URL.createObjectURL(blob), download: `${[track.artist, track.title].filter(Boolean).join(" - ").replace(/[\\/:*?"<>|]+/g, "_") || "lyrics"}.lrc` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  async function save() {
    const kept = lines.filter((l) => l.text.trim() || l.time != null);
    const lrc = kept.some((l) => l.time != null) ? toLrc(kept) : "";
    const plain = toPlain(kept).trim();
    const btn = foot.querySelector(".mp-ledsave");
    if (btn) btn.disabled = true;
    try {
      const res = await app.saveTrack(track, info, { lyrics: plain, lrc }, files ? { lyrics: plain, lrc } : null);
      toast(res.dbError ? t("Saved in the file. Music Assistant shows it after the next scan.") : res.file ? t("Lyrics saved in the file") : t("Lyrics saved"));
      lines = JSON.parse(saved);   // nothing left to discard
      tapping = false;
      dlg.close();
      app.reloadDetail();
    } catch (err) {
      if (btn) btn.disabled = false;
      toast(t("Could not save: {msg}", { msg: err?.message || String(err) }), { error: true });
    }
  }

  renderAll();
}
