// Right card: header icon buttons (playlist menu, rate, lyrics, info, visualizer,
// fullscreen), the cover (crossfading through all covers of the track) with a glow
// from its colours, lyrics/info overlays, the fullscreen visualizer with a karaoke
// line, title, progress, transport controls, volume, and the Output and Source pickers.

import { h, icon, iconButton, clear, isPhone, prefersReducedMotion } from "./dom.js";
import { openPopover, closePopover, isOpen, menuKeys, toast } from "./popover.js";
import { createVisualizer, micSupported, estimatedWave } from "./visualizer.js";
import { trackEditForm } from "./track-edit.js";
import { openLyricsEditor } from "./lyrics-editor.js";
import { parseLrc } from "../model/lrc.js";
import { startScorer, scoreSupported } from "./karaoke-score.js";
import { speechLang } from "./speech.js";
import { saveScoreForm, leaderboardList } from "./leaderboard.js";
import { openTrackMenu } from "./menus.js";
import { slider } from "./slider.js";
import { t, tn, getLang } from "../i18n.js";
import { fmtTime } from "../data/client.js";

export { parseLrc };

/** Two dominant, reasonably saturated colours of an image, or null (e.g. CORS). */
function coverColors(url) {
  return new Promise((resolve) => {
    if (!url) return resolve(null);
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => {
      try {
        const c = document.createElement("canvas");
        c.width = c.height = 24;
        const g = c.getContext("2d", { willReadFrequently: true });
        g.drawImage(img, 0, 0, 24, 24);
        const d = g.getImageData(0, 0, 24, 24).data;
        const buckets = new Map();
        for (let i = 0; i < d.length; i += 4) {
          const r = d[i], gg = d[i + 1], b = d[i + 2];
          const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
          if (mx < 40 || mx - mn < 28) continue; // skip dark and grey pixels
          const key = `${r >> 5},${gg >> 5},${b >> 5}`;
          const e = buckets.get(key) || { n: 0, r: 0, g: 0, b: 0 };
          e.n++; e.r += r; e.g += gg; e.b += b;
          buckets.set(key, e);
        }
        const top = [...buckets.values()].sort((a, b) => b.n - a.n).slice(0, 2).map((e) => `rgb(${Math.round(e.r / e.n)} ${Math.round(e.g / e.n)} ${Math.round(e.b / e.n)})`);
        resolve(top.length ? [top[0], top[1] || top[0]] : null);
      } catch { resolve(null); } // tainted canvas: no CORS header
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

const STATE_LABEL = { playing: "Playing", paused: "Paused", idle: "Idle" };

export function mountPlayback(app, root) {
  const { store, client, ratings } = app;
  let colorsFor = null;
  let lyricLines = null;     // parsed LRC of the current detail
  let lyricIdx = -1;
  let lyricsHost = null;     // the element that shows the lyrics (overlay or sheet)
  let lastTrackKey = null;
  let seeking = false;
  let covers = [];           // <img> layers of the current track, crossfaded
  let coverIdx = 0;
  let cycleTimer = 0;
  let glowColors = null;     // colours of the cover on screen (also used by the visualizer)
  let viz = null;            // visualizer, created on first use
  let karaKey = null, karaLines = null, karaIdx = -2, karaWords = [];
  let scorer = null, scorerKey = null, scorerTrack = null, scorerBusy = false;   // karaoke score
  let kresult = null;        // result card of the last scored track
  let editForm = null;       // open track editor in the info panel (kept across re-renders)
  let waveKey = null, waveBins = null, waveReal = false;   // waveform of the visualizer's "wave" style

  // ── header ──
  const btnPl = iconButton("listAdd", t("Playlist actions"), (e) => openTrackMenu(app, e.currentTarget), { cls: "mp-sm", expanded: false });
  const btnRate = iconButton("star", t("Rate"), (e) => openRate(e.currentTarget), { cls: "mp-sm", expanded: false });
  const btnLyr = iconButton("mic", t("Lyrics"), () => toggleOverlay("lyrics", btnLyr), { cls: "mp-sm", expanded: false });
  const btnInfo = iconButton("info", t("Track info"), () => toggleOverlay("info", btnInfo), { cls: "mp-sm", expanded: false });
  const btnQ = iconButton("list", t("Show Playlist"), () => store.set({ fsQueue: !store.get().fsQueue }), { cls: "mp-sm mp-fsonly mp-fsqbtn" });
  const btnViz = iconButton("eq", t("Visualizer"), (e) => openViz(e.currentTarget), { cls: "mp-sm mp-fsonly mp-vizbtn", expanded: false });
  const btnFs = iconButton("expand", t("Fullscreen"), () => setFullscreen(!store.get().fullscreen), { cls: "mp-sm mp-fsbtn" });
  const headBtns = [btnPl, btnRate, btnLyr, btnInfo];

  // ── cover ──
  const glow = h("div", { class: "mp-glow", "aria-hidden": "true" });
  const art = h("div", { class: "mp-art" });
  const overlay = h("div", { class: "mp-overlayhost" });
  const vizCanvas = h("canvas", { class: "mp-vizcanvas", "aria-hidden": "true" });
  const karaoke = h("div", { class: "mp-karaoke", hidden: true });
  const vizBadge = h("span", { class: "mp-vizbadge" });
  const kchip = h("span", { class: "mp-kscore", hidden: true, role: "status" });
  const kedit = iconButton("pencil", t("Edit Lyrics"), () => editLyrics(), { cls: "mp-sm mp-kedit" });
  kedit.hidden = true;
  const vizLayer = h("div", { class: "mp-vizlayer" }, vizCanvas, karaoke, vizBadge, kchip, kedit);
  const coverBox = h("div", { class: "mp-coverbox" }, glow, art, vizLayer, overlay);

  // ── text, progress, controls ──
  const titleEl = h("div", { class: "mp-ttitle" });
  const subEl = h("div", { class: "mp-tsub" });
  const posEl = h("span", { class: "mp-time" });
  const durEl = h("span", { class: "mp-time" });
  const seek = slider({
    label: t("Seek"), step: 5, bigStep: 30, cls: "mp-seek",
    valueText: (v, m) => `${fmtTime(v)} / ${fmtTime(m)}`,
    onInput: (v) => { seeking = true; posEl.textContent = fmtTime(v); },
    onCommit: async (v) => { seeking = false; store.set({ time: { elapsed: v, at: Date.now() } }); await app.act(() => client.seek(app.queueId(), Math.round(v))); },
  });
  const btnPrev = iconButton("prev", t("Previous track"), () => app.act(() => client.previous(app.queueId())), { cls: "mp-ctl" });
  const btnNext = iconButton("next", t("Next track"), () => app.act(() => client.next(app.queueId())), { cls: "mp-ctl" });
  const btnPlay = h("button", { type: "button", class: "mp-play", onclick: () => app.act(() => client.playPause(app.queueId())) });

  const outPill = h("button", { type: "button", class: "m-pill mp-picker", "aria-haspopup": "dialog", "aria-expanded": "false", onclick: (e) => openOutput(e.currentTarget) });
  const srcPill = h("button", { type: "button", class: "m-pill mp-picker", "aria-haspopup": "menu", "aria-expanded": "false", onclick: (e) => openSource(e.currentTarget) });
  const vol = slider({
    label: t("Volume"), step: 2, bigStep: 10, cls: "mp-vol", valueText: (v) => `${Math.round(v)} %`,
    onCommit: (v) => { const p = player(); if (p) app.act(() => client.setVolume(p.id, Math.round(v))); },
  });

  clear(root,
    h("div", { class: "mp-phead" },
      h("h2", { class: "m-heading", text: t("Now playing") }),
      h("span", { class: "mp-flex" }), ...headBtns, btnQ, btnViz, btnFs),
    h("div", { class: "mp-stage" }, coverBox),
    h("div", { class: "mp-tinfo", "aria-live": "polite" }, titleEl, subEl),
    h("div", { class: "mp-progress" }, posEl, seek.el, durEl),
    h("div", { class: "mp-controls" }, btnPrev, btnPlay, btnNext),
    h("div", { class: "mp-pfoot" }, outPill, srcPill, h("span", { class: "mp-flex" }),
      h("span", { class: "mp-volico", "aria-hidden": "true" }, icon("volume", { size: 19 })), vol.el),
    h("p", { class: "mp-fshint", text: t("Press Esc to exit") }));

  const player = () => store.get().players.find((p) => p.id === store.get().playerId) || null;
  const current = () => store.get().queue?.current || null;
  const track = () => { const s = store.get(); const c = current(); return c ? (s.detail && s.detail.key === c.track.key ? s.detail : c.track) : null; };
  const hidden = () => store.get().quizHide;   // quiz clip running: do not give the answer away

  function elapsedNow() {
    const s = store.get();
    const tm = s.time || { elapsed: 0, at: Date.now() };
    const dur = current()?.track.duration || 0;
    const running = s.queue?.state === "playing";
    const v = tm.elapsed + (running ? (Date.now() - tm.at) / 1000 : 0);
    return Math.max(0, dur ? Math.min(dur, v) : v);
  }

  // ── renderers ──
  function renderTrack() {
    const s = store.get();
    const tr = track();
    const loading = s.conn.status === "connecting" && !s.queue;
    const off = !tr || s.conn.status !== "online";
    headBtns.forEach((b) => { b.disabled = !tr || hidden(); });
    [btnPrev, btnNext, btnPlay].forEach((b) => { b.disabled = off; });
    seek.disable(off);
    if (loading) {
      clear(titleEl, h("span", { class: "mp-skel mp-skeltext", style: { width: "60%" } }));
      clear(subEl, h("span", { class: "mp-skel mp-skeltext", style: { width: "40%" } }));
    } else if (tr && hidden()) {
      titleEl.textContent = t("Quiz Running");
      subEl.textContent = t("Which song is it?");
    } else if (!tr) {
      titleEl.textContent = t("Nothing playing");
      subEl.textContent = t("Pick a track to start");
    } else {
      titleEl.textContent = tr.title;
      subEl.textContent = [tr.artist, tr.album].filter(Boolean).join(" · ");
    }
    renderArt(loading);
    const playing = s.queue?.state === "playing";
    clear(btnPlay, icon(playing ? "pause" : "play", { size: 28, cls: "" }));
    btnPlay.setAttribute("aria-label", playing ? t("Pause") : t("Play"));
    const fav = tr?.favorite;
    btnRate.dataset.on = fav || (tr && ratings.get(tr.uri)) ? "true" : "";
    renderTime();
  }

  function renderArt(loading) {
    const tr = track();
    const imgs = tr ? (tr.images?.length ? tr.images : tr.image ? [tr.image] : []) : [];
    const key = tr && hidden() ? "quiz" : tr ? `${tr.key}|${imgs.join(" ")}|${tr.artistImage || ""}` : loading ? "loading" : "none";
    if (art.dataset.key === key) return;
    art.dataset.key = key;
    covers = []; coverIdx = 0; scheduleCycle();
    if (loading) { clear(art, h("div", { class: "mp-skel mp-coverskel", "aria-label": t("Loading…"), role: "img" })); setGlow(null); return; }
    if (key === "quiz") { clear(art, h("div", { class: "mp-cover mp-noart", role: "img", "aria-label": t("Quiz Running") }, h("div", {}, icon("note", { size: 72, cls: "mp-ico mp-noart-ico" }), h("span", { text: "?" })))); setGlow(null); return; }
    const isArtist = !imgs.length;
    const list = imgs.length ? imgs : tr?.artistImage ? [tr.artistImage] : [];
    if (!list.length) { clear(art, placeholder()); setGlow(null); return; }
    const name = tr.album || tr.title;
    covers = list.map((src, i) => {
      const img = h("img", {
        class: `mp-cover${isArtist ? " is-artist" : ""}`, src, crossorigin: "anonymous", decoding: "async",
        alt: isArtist ? `${tr.artist}` : list.length > 1 ? t("Cover {i} of {n}: {name}", { i: i + 1, n: list.length, name }) : t("Cover: {name}", { name }),
      });
      img.addEventListener("error", () => dropCover(img));
      return img;
    });
    const dots = list.length > 1 ? h("div", { class: "mp-coverdots" }, list.map((_, i) => h("button", {
      type: "button", class: "mp-coverdot", "aria-label": t("Show cover {i} of {n}", { i: i + 1, n: list.length }),
      onclick: () => { showCover(i); scheduleCycle(); },
    }))) : null;
    clear(art, ...covers, dots);
    showCover(0, true);
    scheduleCycle();
  }
  // A cover that fails to load leaves the cycle; with none left the placeholder shows.
  function dropCover(img) {
    const i = covers.indexOf(img);
    if (i < 0) return;
    covers.splice(i, 1);
    img.remove();
    art.querySelector(".mp-coverdots")?.children[i]?.remove();
    if (!covers.length) { clear(art, placeholder()); setGlow(null); scheduleCycle(); return; }
    if (covers.length < 2) art.querySelector(".mp-coverdots")?.remove();
    showCover(Math.min(coverIdx, covers.length - 1), true);
    scheduleCycle();
  }
  function showCover(i, force = false) {
    if (!covers.length) return;
    const n = (i + covers.length) % covers.length;
    if (n === coverIdx && !force) return;
    coverIdx = n;
    covers.forEach((c, k) => { c.classList.toggle("is-on", k === n); c.setAttribute("aria-hidden", k === n ? "false" : "true"); });
    art.querySelectorAll(".mp-coverdot").forEach((d, k) => d.setAttribute("aria-current", k === n ? "true" : "false"));
    const src = covers[n].src;
    colorsFor = src;
    coverColors(src).then((c) => { if (colorsFor === src) setGlow(c); });
  }
  // Crossfade to the next cover every few seconds (slower, without fade, for reduced
  // motion); paused while the tab is hidden or the visualizer covers the art.
  function scheduleCycle() {
    clearInterval(cycleTimer);
    cycleTimer = 0;
    if (covers.length < 2) return;
    cycleTimer = setInterval(() => {
      if (document.hidden || vizActive() || art.matches(":hover")) return;
      showCover(coverIdx + 1);
    }, prefersReducedMotion() ? 16000 : 8000);
  }
  function placeholder() {
    return h("div", { class: "mp-cover mp-noart", role: "img", "aria-label": t("No cover art") },
      h("div", {}, icon("note", { size: 72, cls: "mp-ico mp-noart-ico" }), h("span", { text: t("No cover art") })));
  }
  function setGlow(colors) {
    glowColors = colors;
    viz?.setColors(colors);
    if (colors) { glow.style.setProperty("--mp-glow-a", colors[0]); glow.style.setProperty("--mp-glow-b", colors[1]); glow.classList.remove("is-accent"); }
    else { glow.style.removeProperty("--mp-glow-a"); glow.style.removeProperty("--mp-glow-b"); glow.classList.add("is-accent"); }
  }

  function renderTime() {
    const c = current();
    const dur = c?.track.duration || 0;
    const v = elapsedNow();
    if (!seeking) posEl.textContent = c ? fmtTime(v) : "0:00";
    durEl.textContent = c ? fmtTime(dur) : "0:00";
    seek.set(c ? v : 0, dur || 1);
    syncLyrics(v);
  }

  function renderFooter() {
    const s = store.get();
    const p = player();
    clear(outPill, icon("speaker", { size: 17 }), h("span", { class: "mp-pickname", text: p ? p.name : t("Output") }),
      p ? h("span", { class: "mp-pickstate", text: `· ${t(p.available ? STATE_LABEL[p.state] || "Idle" : "Unavailable")}` }) : null);
    outPill.setAttribute("aria-label", `${t("Output")}: ${p ? p.name : "–"}`);
    const src = s.sources.find((x) => x.id === s.source);
    const srcName = src ? src.name : t("All providers");
    clear(srcPill, icon("layers", { size: 17 }), h("span", { class: "mp-pickname", text: t("Source: {name}", { name: srcName }) }));
    vol.set(p?.volume ?? 0, 100);
    vol.disable(!p || p.volume == null || !p.available || s.conn.status !== "online");
    vol.el.setAttribute("aria-label", p ? t("{name} volume", { name: p.name }) : t("Volume"));
  }

  // ── overlays (lyrics, info): over the cover on desktop, bottom sheets on phones ──
  function toggleOverlay(kind, btn) {
    const s = store.get();
    if (kind === "lyrics" && vizActive()) { store.set({ karaoke: !s.karaoke }); return; }
    if (isPhone()) {
      if (isOpen(kind)) { closePopover(); return; }
      openPopover({
        id: kind, anchor: btn, label: kind === "lyrics" ? t("Lyrics") : t("Track info"), sheet: true,
        content: (close) => kind === "lyrics" ? lyricsPanel(close, true) : infoPanel(close, true),
        onClose: () => { if (kind === "lyrics") lyricsHost = null; else editForm = null; },
      });
      return;
    }
    store.set({ overlay: s.overlay === kind ? null : kind });
  }
  function renderOverlay() {
    const kind = store.get().overlay;
    const kara = vizActive() && store.get().karaoke;
    btnLyr.setAttribute("aria-expanded", String(kind === "lyrics"));
    btnInfo.setAttribute("aria-expanded", String(kind === "info"));
    btnLyr.setAttribute("aria-pressed", String(kind === "lyrics" || kara));
    btnLyr.setAttribute("aria-label", vizActive() ? t("Karaoke Lyrics") : t("Lyrics"));
    btnLyr.title = btnLyr.getAttribute("aria-label");
    btnInfo.setAttribute("aria-pressed", String(kind === "info"));
    if (kind !== "info") editForm = null;
    if (kind !== "lyrics" && kind !== "info") { if (overlay.firstChild) { clear(overlay); lyricsHost = null; } return; }
    const close = () => { const b = kind === "lyrics" ? btnLyr : btnInfo; store.set({ overlay: null }); b.focus(); };
    clear(overlay, kind === "lyrics" ? lyricsPanel(close, false) : infoPanel(close, false));
    overlay.querySelector(".mp-ovclose")?.focus({ preventScroll: true });
  }
  overlay.addEventListener("keydown", (e) => { if (e.key === "Escape" && store.get().overlay) { e.stopPropagation(); const b = store.get().overlay === "lyrics" ? btnLyr : btnInfo; store.set({ overlay: null }); b.focus(); } });

  function lyricsPanel(close, sheet) {
    const d = store.get().detail;
    const tr = track();
    const lrc = d && d.key === tr?.key ? d.lrc : null;
    const plain = d && d.key === tr?.key ? d.lyrics : null;
    const loading = !d || d.key !== tr?.key;
    lyricLines = lrc ? parseLrc(lrc) : null;
    lyricIdx = -1;
    const body = h("div", { class: "mp-lyrics", tabindex: "0", "aria-label": t("Lyrics") });
    if (loading) body.append(h("p", { class: "mp-lyrnone", text: t("Loading…") }));
    else if (lyricLines?.length) lyricLines.forEach((l, i) => body.append(h("p", { "data-i": String(i), text: l.text || "♪" })));
    else if (plain) body.append(h("p", { class: "mp-lyrplain", text: plain }));
    else body.append(h("p", { class: "mp-lyrnone", text: t("No lyrics available") }));
    lyricsHost = body;
    const tag = lyricLines?.length ? t("Synced lyrics") : plain ? t("Lyrics") : t("Lyrics");
    const panel = h("div", { class: sheet ? "mp-sheetpanel" : "mp-scrim", role: sheet ? null : "dialog", "aria-label": t("Lyrics") },
      h("div", { class: "mp-ovhead" },
        h("span", { class: "mp-ovtag", text: tag }), h("span", { class: "mp-flex" }),
        loading ? null : iconButton("pencil", t("Edit Lyrics"), () => editLyrics(), { cls: "mp-xs mp-ovedit" }),
        h("button", { type: "button", class: "m-circle mp-xs mp-ovclose", "aria-label": t("Close"), onclick: close }, icon("x", { size: 18, cls: "" }))),
      body);
    requestAnimationFrame(() => syncLyrics(elapsedNow(), true));
    return panel;
  }

  function syncLyrics(sec, force = false) {
    if (!lyricsHost || !lyricLines?.length) return;
    let i = -1;
    for (let k = 0; k < lyricLines.length; k++) { if (lyricLines[k].time <= sec + 0.2) i = k; else break; }
    if (i === lyricIdx && !force) return;
    lyricIdx = i;
    lyricsHost.querySelectorAll("p[data-now]").forEach((p) => p.removeAttribute("data-now"));
    const p = i >= 0 ? lyricsHost.querySelector(`p[data-i="${i}"]`) : null;
    if (!p) return;
    p.setAttribute("data-now", "");
    const target = p.offsetTop - lyricsHost.clientHeight / 2 + p.offsetHeight / 2;
    lyricsHost.scrollTo({ top: target, behavior: prefersReducedMotion() || force ? "auto" : "smooth" });
  }

  function infoPanel(close, sheet) {
    const wrap = h("div", { class: sheet ? "mp-sheetpanel" : "mp-scrim", role: sheet ? null : "dialog", "aria-label": t("Track info") });
    const closeBtn = (fn, label = t("Close")) => h("button", { type: "button", class: "m-circle mp-xs mp-ovclose", "aria-label": label, onclick: fn }, icon("x", { size: 18, cls: "" }));
    const show = () => {
      if (editForm) {
        wrap.classList.add("is-edit");
        wrap.replaceChildren(h("div", { class: "mp-ovhead" }, h("b", { text: t("Edit Track") }), h("span", { class: "mp-flex" }),
          closeBtn(() => { editForm = null; show(); wrap.querySelector(".mp-ovedit")?.focus(); }, t("Cancel"))), editForm);
        return;
      }
      wrap.classList.remove("is-edit");
      const tr = track();
      const d = store.get().detail;
      const det = d && d.key === tr?.key ? d : null;
      const fmt = det ? [det.format, det.bitDepth && det.sampleRate ? `${det.bitDepth} bit / ${det.sampleRate / 1000} kHz` : det.sampleRate ? `${det.sampleRate / 1000} kHz` : null].filter(Boolean).join(" · ") : null;
      const bpm = tr ? app.bpmOf(tr) : 0;
      const rows = [
        ["Title", tr?.title], ["Artist", tr?.artists?.map((a) => a.name).join(", ") || tr?.artist], ["Album", tr?.album], ["Year", tr?.year],
        ["Genre", tr?.genres?.join(", ") || tr?.genre], ["Tempo", bpm ? `${bpm} BPM` : null], ["Length", tr ? fmtTime(tr.duration) : null],
        ["Format", fmt], ["Bitrate", det?.bitRate ? `${det.bitRate} kbps` : null], ["Source", det?.sourceName || tr?.provider],
      ];
      wrap.replaceChildren(
        h("div", { class: "mp-ovhead" }, h("b", { text: t("Track info") }), h("span", { class: "mp-flex" }),
          tr ? iconButton("pencil", t("Edit Track"), () => {
            editForm = trackEditForm(app, { track: track(), onClose: () => {
              editForm = null;
              if (wrap.isConnected) { show(); wrap.querySelector(".mp-ovedit")?.focus(); }
              else if (store.get().overlay === "info") renderOverlay();
            } });
            show();
            wrap.querySelector(".mp-ovclose")?.focus();
          }, { cls: "mp-xs mp-ovedit" }) : null,
          closeBtn(close)),
        h("dl", { class: "mp-info" }, rows.flatMap(([k, v]) => [h("dt", { text: t(k) }), h("dd", { text: v != null && v !== "" ? String(v) : "–" })])));
    };
    show();
    return wrap;
  }

  function editLyrics() {
    const tr = track();
    if (!tr || hidden()) return;
    if (isPhone() && isOpen("lyrics")) closePopover({ restoreFocus: false });
    openLyricsEditor(app, { track: tr, position: elapsedNow });
  }

  // ── rate ──
  function openRate(anchor) {
    const tr = track();
    if (!tr) return;
    openPopover({
      id: "rate", anchor, label: t("Rate this track"), width: 290,
      content: () => {
        const box = h("div", { class: "mp-rate" });
        const draw = () => {
          const cur = ratings.get(tr.uri);
          const fav = !!(track()?.favorite);
          const stars = h("div", { class: "mp-stars-big", role: "radiogroup", "aria-label": t("Rating") },
            [1, 2, 3, 4, 5].map((n) => h("button", {
              type: "button", role: "radio", class: "mp-starbtn", "aria-checked": String(n === cur), tabindex: (cur ? n === cur : n === 1) ? "0" : "-1",
              "aria-label": tn(n, "{n} star", "{n} stars"),
              onclick: () => { ratings.set(tr.uri, n === cur ? 0 : n); draw(); box.querySelector(`[aria-label="${tn(n, "{n} star", "{n} stars")}"]`)?.focus(); },
              onkeydown: (e) => {
                const d = e.key === "ArrowRight" || e.key === "ArrowUp" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -1 : 0;
                if (!d) return;
                e.preventDefault();
                const v = Math.max(1, Math.min(5, (cur || 0) + d));
                ratings.set(tr.uri, v); draw(); box.querySelector('[aria-checked="true"]')?.focus();
              },
            }, icon("star", { cls: `mp-star${n <= cur ? " is-on" : ""}` }))));
          const sw = h("button", { type: "button", class: "m-switch", role: "switch", "aria-checked": String(fav), "aria-label": t("Favorite in Music Assistant"),
            onclick: async () => { await app.act(() => client.setFavorite(track(), !fav)); app.patchFavorite(tr.uri, !fav); draw(); box.querySelector(".m-switch")?.focus(); } });
          box.replaceChildren(
            h("div", { class: "m-pop-title", text: t("Rate this track") }),
            stars,
            h("div", { class: "m-sep" }),
            h("div", { class: "m-row mp-favrow" }, icon("heart", { size: 18 }), h("span", { class: "m-item-name", text: t("Favorite") }), h("span", { class: "mp-flex" }), sw),
            h("p", { class: "mp-note", text: ratings.synced
              ? t("Favorite syncs with Music Assistant. Stars are saved to your Home Assistant user and appear on all your devices.")
              : t("Favorite syncs with Music Assistant. Stars are kept in this browser.") }));
        };
        draw();
        return box;
      },
    });
  }

  // ── output (players) ──
  function openOutput(anchor) {
    openPopover({
      id: "output", anchor, label: t("Output"), width: 320,
      content: () => {
        const box = h("div", { class: "mp-outputs" });
        const draw = () => {
          const s = store.get();
          const players = s.players.filter((p) => !p.hidden);
          box.replaceChildren(h("div", { class: "m-pop-title", text: t("Output") }),
            ...(players.length ? players.map((p) => {
              const sel = p.id === s.playerId;
              const dotState = !p.available ? "off" : p.state === "playing" ? "on" : "idle";
              const item = h("button", {
                type: "button", class: "m-item mp-outitem", role: "radio", "aria-checked": String(sel), "data-active": sel ? "true" : null, disabled: !p.available,
                onclick: () => { store.set({ playerId: p.id }); draw(); },
              },
                h("span", { class: "m-item-dot", "data-state": dotState, "aria-hidden": "true" }),
                h("span", { class: "m-item-text" }, h("span", { text: p.name }), h("span", { text: [p.kind, t(p.available ? STATE_LABEL[p.state] || "Idle" : "Unavailable")].filter(Boolean).join(" · ") })),
                sel ? h("span", { class: "m-item-state", text: t("Selected") }) : null);
              const pv = slider({ label: t("{name} volume", { name: p.name }), value: p.volume ?? 0, cls: "mp-vol mp-outvol", valueText: (v) => `${Math.round(v)} %`, disabled: !p.available || p.volume == null,
                onCommit: (v) => app.act(() => client.setVolume(p.id, Math.round(v))) });
              return h("div", { class: "mp-outrow" }, item, h("div", { class: "mp-outvolrow" }, icon("volume", { size: 16 }), pv.el));
            }) : [h("div", { class: "m-pop-empty", text: t("No players found") })]));
        };
        draw();
        box.setAttribute("role", "radiogroup");
        box.setAttribute("aria-label", t("Output"));
        return box;
      },
    });
  }

  // ── source (provider filter for the library) ──
  function openSource(anchor) {
    openPopover({
      id: "source", anchor, role: "menu", label: t("Source"), width: 280,
      content: (close) => {
        const s = store.get();
        const all = [{ id: null, name: t("All providers") }, ...s.sources];
        const menu = h("div", { class: "mp-menu" }, h("div", { class: "m-pop-title", text: t("Source") }),
          all.map((src) => h("button", {
            type: "button", role: "menuitemradio", class: "m-item mp-menuitem", "aria-checked": String(src.id === s.source), "data-active": src.id === s.source ? "true" : null,
            onclick: () => { store.set({ source: src.id }); close(); },
          }, h("span", { class: "m-item-name", text: src.name }), src.id === s.source ? icon("check", { size: 16 }) : null)));
        menu.addEventListener("keydown", (e) => {
          const items = [...menu.querySelectorAll("[role=menuitemradio]")];
          const i = items.indexOf(document.activeElement);
          if (e.key === "ArrowDown") { e.preventDefault(); items[(i + 1) % items.length].focus(); }
          if (e.key === "ArrowUp") { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
        });
        return menu;
      },
      focus: true,
    });
  }

  // ── visualizer (fullscreen only) ──
  function vizActive() { const s = store.get(); return s.fullscreen && s.viz; }
  function renderViz() {
    const on = vizActive();
    coverBox.classList.toggle("is-viz", on);
    btnViz.dataset.on = on ? "true" : "";
    if (on) {
      if (store.get().overlay === "lyrics") store.set({ overlay: null });
      if (!viz) {
        viz = createVisualizer(vizCanvas, {
          position: elapsedNow,
          playing: () => store.get().queue?.state === "playing",
          trackKey: () => current()?.track.key || null,
          reduced: prefersReducedMotion,
          onFrame: () => renderKaraoke(),
          bpm: () => app.bpmOf(current()?.track),
          duration: () => current()?.track.duration || 0,
          wave: () => waveBins,
        });
      }
      viz.setStyle(store.get().vizStyle);
      ensureWave();
      viz.setColors(glowColors);
      viz.start();
      applySource();
    } else if (viz) { viz.stop(); viz.releaseMic(); }
    renderBadge();
    renderKaraoke(true);
    renderOverlay();
  }
  async function applySource() {
    if (!viz) return;
    const want = store.get().vizSource === "mic" ? "mic" : "sim";
    if (want === viz.source) return renderBadge();
    try { await viz.setSource(want); }
    catch (err) {
      store.set({ vizSource: "sim" });
      toast(err?.message === "insecure"
        ? t("The microphone needs HTTPS. Using the simulated beat.")
        : t("No microphone access. Using the simulated beat."), { error: true });
    }
    if (!vizActive()) viz.releaseMic();
    renderBadge();
  }
  function renderBadge() {
    const mic = viz?.source === "mic" && vizActive();
    const wave = store.get().vizStyle === "wave";
    clear(vizBadge, icon(mic ? "mic" : "eq", { size: 15 }), h("span", { text: mic ? t("Microphone") : t("Simulated Beat") }),
      wave && !waveReal ? h("span", { class: "mp-vizbadge2", text: `· ${t("Estimated Waveform")}` }) : null);
    vizBadge.title = [mic ? t("Follows the sound the microphone picks up.") : t("Steady tempo, not synced to the music."),
      wave ? (waveReal ? t("Waveform from Music Assistant's audio analysis.") : t("Music Assistant has no waveform for this track yet, so it is estimated.")) : null].filter(Boolean).join(" ");
  }
  // Waveform for the "wave" style: an estimate at once, replaced by Music Assistant's
  // analysis when it has one.
  function ensureWave() {
    const tr = current()?.track;
    const key = tr?.key || null;
    if (!vizActive() || store.get().vizStyle !== "wave" || key === waveKey) return;
    waveKey = key; waveBins = null; waveReal = false;
    if (!tr) return renderBadge();
    waveBins = estimatedWave(key, tr.duration, app.bpmOf(tr));
    renderBadge();
    client.waveform(tr).then((w) => { if (waveKey === key && w) { waveBins = w; waveReal = true; renderBadge(); } }).catch(() => {});
  }

  // Karaoke: the current synced line large, filling left to right until the next line.
  function renderKaraoke(force = false) {
    const s = store.get();
    const on = vizActive() && s.karaoke && !s.quizHide;
    karaoke.hidden = !on;
    kedit.hidden = !on;
    viz?.setDim(on && !!karaLines?.length);
    if (!on) { if (force) karaKey = null; syncScore(); return; }
    const tr = track();
    const d = s.detail;
    const ready = !!(tr && d && d.key === tr.key);
    const k = ready ? tr.key : null;
    if (k !== karaKey || force) {
      karaKey = k; karaIdx = -2;
      karaLines = ready && d.lrc ? parseLrc(d.lrc) : null;
      if (!ready) clear(karaoke);
      else if (!karaLines?.length) clear(karaoke, h("p", { class: "mp-knote", text: d.lyrics ? t("These lyrics have no timing, so there is no karaoke line.") : t("No lyrics available") }));
    }
    viz?.setDim(!!karaLines?.length);
    syncScore();
    if (!karaLines?.length) return;
    const sec = elapsedNow();
    let i = -1;
    for (let j = 0; j < karaLines.length; j++) { if (karaLines[j].time <= sec + 0.15) i = j; else break; }
    if (i !== karaIdx) {
      karaIdx = i;
      const cur = i >= 0 ? karaLines[i] : null;
      const next = karaLines[i + 1];
      // One span per word, filled in reading order, so a line that wraps fills line by line.
      const ws = (cur?.text || "♪").split(/\s+/).filter(Boolean);
      const total = ws.reduce((a, w) => a + w.length, 0) || 1;
      let acc = 0;
      karaWords = ws.map((w) => { const el = h("span", { class: "mp-kw", text: w }); const from = acc / total; acc += w.length; return { el, from, to: acc / total, v: -1 }; });
      clear(karaoke,
        h("p", { class: "mp-kline", "data-k": String(i) }, ...karaWords.flatMap((w, j) => (j ? [" ", w.el] : [w.el]))),
        h("p", { class: "mp-knext", text: next ? next.text || "♪" : "" }));
      karaoke.setAttribute("aria-label", cur?.text || "");
      renderChip();
    }
    const cur = karaLines[i];
    const nextT = karaLines[i + 1]?.time ?? (cur ? cur.time + 4 : 0);
    const p = cur ? Math.max(0, Math.min(1, (sec - cur.time) / Math.max(0.5, Math.min(nextT - cur.time, 8) * 0.9))) : 0;
    for (const w of karaWords) {
      const v = Math.round(Math.max(0, Math.min(1, (p - w.from) / (w.to - w.from))) * 100) / 100;
      if (v !== w.v) { w.v = v; w.el.style.setProperty("--p", String(v)); }
    }
  }

  // Karaoke score: runs while karaoke shows synced lines and the switch is on; the
  // result card appears when the track changes or scoring ends (after enough lines).
  function syncScore() {
    const s = store.get();
    const want = vizActive() && s.karaoke && s.kscore && !s.quizHide && karaLines?.length ? karaKey : null;
    if (scorer && scorerKey !== want) finishScore();
    if (!want || scorer || scorerBusy) return renderChip();
    scorerBusy = true;
    const tr = track();
    const lines = karaLines;
    startScorer({
      lines, position: elapsedNow, playing: () => store.get().queue?.state === "playing", lang: speechLang(getLang()),
      onLevel: (v) => { kchip.dataset.voiced = v ? "true" : ""; },
      onSpeechError: () => toast(t("Speech recognition is unavailable, scoring the voice only.")),
    }).then((sc) => {
      scorerBusy = false;
      const now = vizActive() && store.get().karaoke && store.get().kscore && !store.get().quizHide ? karaKey : null;
      if (now !== want) { sc.stop(); return syncScore(); }
      scorer = sc; scorerKey = want; scorerTrack = tr;
      renderChip();
    }).catch((err) => {
      scorerBusy = false;
      store.set({ kscore: false });
      toast(err?.message === "insecure" ? t("The microphone needs HTTPS. Karaoke Score is off.") : t("No microphone access. Karaoke Score is off."), { error: true });
    });
    renderChip();
  }
  function finishScore() {
    const sc = scorer, tr = scorerTrack;
    scorer = null; scorerKey = null; scorerTrack = null;
    const res = sc.stop();
    renderChip();
    if (res.count >= 3) showResult(res, tr, sc.withWords);
  }
  function renderChip() {
    const on = !!scorer || scorerBusy;
    kchip.hidden = !on;
    if (!on) return;
    const live = scorer?.live();
    clear(kchip, icon("mic", { size: 15 }),
      h("span", { text: live?.count ? `${t("Score")} ${live.score}` : t("Listening") }));
    kchip.title = t("Karaoke Score");
  }
  function showResult(res, tr, withWords) {
    kresult?.remove();
    const label = tr ? [tr.title, tr.artist].filter(Boolean).join(" · ") : "";
    const close = () => { kresult?.remove(); kresult = null; };
    const body = h("div", { class: "mp-kresbody" });
    const draw = (rank) => {
      body.replaceChildren(
        h("p", { class: "mp-qzbig", text: `${res.score} / 100` }),
        h("p", { class: "mp-kresparts", text: withWords
          ? `${t("Voice")} ${res.voice} % · ${t("Words")} ${res.words} %`
          : `${t("Voice")} ${res.voice} % · ${t("Words not scored")}` }),
        rank === undefined
          ? saveScoreForm({ kind: "karaoke", score: res.score, max: 100, label, user: store.get().user, onSaved: (r) => draw(r || 0) })
          : leaderboardList("karaoke", { limit: 5, highlight: rank }));
    };
    draw();
    kresult = h("div", { class: "mp-kresult m-card", role: "dialog", "aria-modal": "false", "aria-label": t("Karaoke Score"),
      onkeydown: (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } } },
      h("div", { class: "mp-lbhead" }, icon("mic", { size: 16 }), h("b", { text: t("Karaoke Score") }), h("span", { class: "mp-flex" }),
        iconButton("x", t("Close"), close, { cls: "mp-sm" })),
      h("p", { class: "mp-kresname", text: label }),
      body,
      h("p", { class: "mp-note", text: t("The microphone also hears the speakers, so take the score as a fun estimate.") }));
    document.body.append(kresult);
    kresult.querySelector("input, button")?.focus();
  }

  function openViz(anchor) {
    openPopover({
      id: "viz", anchor, label: t("Visualizer"), width: 310,
      content: () => {
        const box = h("div", { class: "mp-vizpop" });
        const draw = (focusKey) => {
          const s = store.get();
          const sw = (k, label, on, fn, disabled = false) => h("div", { class: "m-row mp-favrow" },
            h("span", { class: "m-item-name", text: label }), h("span", { class: "mp-flex" }),
            h("button", { type: "button", class: "m-switch", role: "switch", "data-k": k, "aria-checked": String(on), "aria-label": label, disabled: disabled || null, onclick: () => { fn(); draw(k); } }));
          const okMic = micSupported();
          const styleItem = (id, label, hint) => h("button", {
            type: "button", role: "radio", class: "m-item mp-menuitem", "data-k": `style-${id}`, "aria-checked": String(s.vizStyle === id), "data-active": s.vizStyle === id ? "true" : null,
            onclick: () => { store.set({ vizStyle: id }); draw(`style-${id}`); },
          }, h("span", { class: "m-item-text" }, h("span", { text: label }), h("span", { text: hint })), s.vizStyle === id ? icon("check", { size: 16 }) : null);
          const item = (id, label, hint, disabled) => h("button", {
            type: "button", role: "radio", class: "m-item mp-menuitem", "data-k": id, "aria-checked": String(s.vizSource === id), "data-active": s.vizSource === id ? "true" : null, disabled,
            onclick: () => { store.set({ vizSource: id }); draw(id); },
          }, h("span", { class: "m-item-text" }, h("span", { text: label }), h("span", { text: hint })), s.vizSource === id ? icon("check", { size: 16 }) : null);
          box.replaceChildren(
            h("div", { class: "m-pop-title", text: t("Visualizer") }),
            sw("viz", t("Show Visualizer"), s.viz, () => store.set({ viz: !store.get().viz })),
            sw("karaoke", t("Karaoke Lyrics"), s.karaoke, () => store.set({ karaoke: !store.get().karaoke })),
            sw("kscore", t("Karaoke Score"), s.kscore && scoreSupported(), () => store.set({ kscore: !store.get().kscore }), !scoreSupported()),
            h("p", { class: "mp-note", text: scoreSupported()
              ? t("Sing along: the microphone rates your voice and, where the browser offers speech recognition, the words.")
              : t("Karaoke Score needs the microphone, so HTTPS or localhost.") }),
            h("div", { class: "m-sep" }),
            h("div", { class: "m-pop-title", text: t("Style") }),
            h("div", { role: "radiogroup", "aria-label": t("Style") },
              styleItem("rings", t("Rings"), t("Pulsing core and a ring of bars.")),
              styleItem("wave", t("Waveform"), t("The track scrolls past the playhead."))),
            h("div", { class: "m-sep" }),
            h("div", { class: "m-pop-title", text: t("Beat Source") }),
            h("div", { role: "radiogroup", "aria-label": t("Beat Source") },
              item("sim", t("Simulated Beat"), t("Steady tempo, not synced to the music."), false),
              item("mic", t("Microphone"), okMic ? t("Listens to the room. The sound stays on this device.") : t("Needs HTTPS or localhost."), !okMic)),
            h("p", { class: "mp-note", text: t("Music Assistant plays on your speakers, so the browser cannot hear the music itself.") }));
          if (focusKey) box.querySelector(`[data-k="${focusKey}"]`)?.focus();
        };
        draw();
        return box;
      },
    });
  }
  new MutationObserver(() => viz?.refresh()).observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme"] });

  // ── fullscreen ──
  function setFullscreen(on) {
    store.set({ fullscreen: on });
    if (on && document.documentElement.requestFullscreen && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
    if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }
  const onFsChange = () => { if (!document.fullscreenElement && store.get().fullscreen) store.set({ fullscreen: false }); };
  document.addEventListener("fullscreenchange", onFsChange);
  const onKey = (e) => { if (e.key === "Escape" && store.get().fullscreen && !document.querySelector(".mp-pop, .mp-sheet, .mp-kresult") && !store.get().overlay) store.set({ fullscreen: false }); };
  document.addEventListener("keydown", onKey);
  function renderFs() {
    const on = store.get().fullscreen;
    document.body.classList.toggle("mp-fs", on);
    const q = on && store.get().fsQueue;
    document.body.classList.toggle("mp-fsq", q);
    btnQ.setAttribute("aria-pressed", String(q));
    btnQ.dataset.on = q ? "true" : "";
    btnQ.setAttribute("aria-label", q ? t("Hide Playlist") : t("Show Playlist"));
    btnQ.title = btnQ.getAttribute("aria-label");
    clear(btnFs, icon(on ? "shrink" : "expand", { cls: "" }));
    btnFs.setAttribute("aria-label", on ? t("Exit fullscreen") : t("Fullscreen"));
    btnFs.title = btnFs.getAttribute("aria-label");
  }

  // ── wiring ──
  const unsub = store.subscribe((changed) => {
    if (changed.has("queue") || changed.has("detail") || changed.has("conn")) {
      const key = current()?.track.key || null;
      if (key !== lastTrackKey) {
        lastTrackKey = key;
        if (store.get().overlay) renderOverlay();
        else if (lyricsHost && isOpen("lyrics")) closePopover();
      } else if (changed.has("detail") && store.get().overlay) renderOverlay();
      renderTrack();
    }
    if (changed.has("quizHide")) { if (store.get().quizHide && store.get().overlay) store.set({ overlay: null }); renderTrack(); renderKaraoke(true); }
    if (changed.has("time")) renderTime();
    if (changed.has("players") || changed.has("playerId") || changed.has("sources") || changed.has("source") || changed.has("conn")) renderFooter();
    if (changed.has("overlay")) renderOverlay();
    if (changed.has("fullscreen") || changed.has("fsQueue")) renderFs();
    if (changed.has("fullscreen") || changed.has("viz")) renderViz();
    else if (changed.has("vizSource")) applySource();
    if (changed.has("karaoke")) { renderKaraoke(true); renderOverlay(); }
    else if (changed.has("kscore")) renderKaraoke(true);
    if ((changed.has("detail") || changed.has("queue")) && vizActive()) { renderKaraoke(); ensureWave(); }
    if (changed.has("vizStyle")) { viz?.setStyle(store.get().vizStyle); waveKey = null; ensureWave(); renderBadge(); }
  });
  const onRate = () => renderTrack();
  ratings.addEventListener("change", onRate);
  const ticker = setInterval(() => { if (store.get().queue?.state === "playing") renderTime(); }, 500);

  lastTrackKey = current()?.track.key || null;
  renderTrack(); renderFooter(); renderOverlay(); renderFs(); renderViz();

  return {
    destroy() {
      unsub(); clearInterval(ticker); clearInterval(cycleTimer);
      viz?.destroy();
      if (scorer) { scorer.stop(); scorer = null; }
      kresult?.remove();
      ratings.removeEventListener("change", onRate);
      document.removeEventListener("fullscreenchange", onFsChange);
      document.removeEventListener("keydown", onKey);
    },
  };
}
