// Right card: header icon buttons (playlist menu, rate, lyrics, info, fullscreen),
// the cover with a glow from its colours, lyrics/info overlays, title, progress,
// transport controls, volume, and the Output and Source pickers.

import { h, icon, iconButton, clear, isPhone, prefersReducedMotion } from "./dom.js";
import { openPopover, closePopover, isOpen, menuKeys } from "./popover.js";
import { openTrackMenu } from "./menus.js";
import { slider } from "./slider.js";
import { t, tn } from "../i18n.js";
import { fmtTime } from "../data/client.js";

/** Parse LRC text into [{ time, text }] sorted by time (empty lines kept as breaks). */
export function parseLrc(lrc) {
  const out = [];
  for (const line of String(lrc || "").split(/\r?\n/)) {
    const stamps = [...line.matchAll(/\[(\d+):(\d+(?:[.:]\d+)?)\]/g)];
    if (!stamps.length) continue;
    const text = line.replace(/\[[^\]]*\]/g, "").trim();
    for (const m of stamps) out.push({ time: Number(m[1]) * 60 + Number(m[2].replace(":", ".")), text });
  }
  return out.sort((a, b) => a.time - b.time);
}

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

  // ── header ──
  const btnPl = iconButton("listAdd", t("Playlist actions"), (e) => openTrackMenu(app, e.currentTarget), { cls: "mp-sm", expanded: false });
  const btnRate = iconButton("star", t("Rate"), (e) => openRate(e.currentTarget), { cls: "mp-sm", expanded: false });
  const btnLyr = iconButton("mic", t("Lyrics"), () => toggleOverlay("lyrics", btnLyr), { cls: "mp-sm", expanded: false });
  const btnInfo = iconButton("info", t("Track info"), () => toggleOverlay("info", btnInfo), { cls: "mp-sm", expanded: false });
  const btnFs = iconButton("expand", t("Fullscreen"), () => setFullscreen(!store.get().fullscreen), { cls: "mp-sm mp-fsbtn" });
  const headBtns = [btnPl, btnRate, btnLyr, btnInfo];

  // ── cover ──
  const glow = h("div", { class: "mp-glow", "aria-hidden": "true" });
  const art = h("div", { class: "mp-art" });
  const overlay = h("div", { class: "mp-overlayhost" });
  const coverBox = h("div", { class: "mp-coverbox" }, glow, art, overlay);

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
      h("span", { class: "mp-flex" }), ...headBtns, btnFs),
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
    headBtns.forEach((b) => { b.disabled = !tr; });
    [btnPrev, btnNext, btnPlay].forEach((b) => { b.disabled = off; });
    seek.disable(off);
    if (loading) {
      clear(titleEl, h("span", { class: "mp-skel mp-skeltext", style: { width: "60%" } }));
      clear(subEl, h("span", { class: "mp-skel mp-skeltext", style: { width: "40%" } }));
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
    const key = tr ? `${tr.key}|${tr.image || ""}|${tr.artistImage || ""}` : loading ? "loading" : "none";
    if (art.dataset.key === key) return;
    art.dataset.key = key;
    if (loading) { clear(art, h("div", { class: "mp-skel mp-coverskel", "aria-label": t("Loading…"), role: "img" })); setGlow(null); return; }
    const src = tr?.image || tr?.artistImage || null;
    if (src) {
      const img = h("img", { class: `mp-cover${tr.image ? "" : " is-artist"}`, src, alt: tr.image ? t("Cover: {name}", { name: tr.album || tr.title }) : `${tr.artist}`, crossorigin: "anonymous", decoding: "async" });
      img.addEventListener("error", () => { clear(art, placeholder()); setGlow(null); });
      clear(art, img);
      colorsFor = src;
      coverColors(src).then((c) => { if (colorsFor === src) setGlow(c); });
    } else {
      clear(art, placeholder());
      setGlow(null);
    }
  }
  function placeholder() {
    return h("div", { class: "mp-cover mp-noart", role: "img", "aria-label": t("No cover art") },
      h("div", {}, icon("note", { size: 72, cls: "mp-ico mp-noart-ico" }), h("span", { text: t("No cover art") })));
  }
  function setGlow(colors) {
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
    if (isPhone()) {
      if (isOpen(kind)) { closePopover(); return; }
      openPopover({
        id: kind, anchor: btn, label: kind === "lyrics" ? t("Lyrics") : t("Track info"), sheet: true,
        content: (close) => kind === "lyrics" ? lyricsPanel(close, true) : infoPanel(close, true),
        onClose: () => { if (kind === "lyrics") lyricsHost = null; },
      });
      return;
    }
    store.set({ overlay: s.overlay === kind ? null : kind });
  }
  function renderOverlay() {
    const kind = store.get().overlay;
    btnLyr.setAttribute("aria-expanded", String(kind === "lyrics"));
    btnInfo.setAttribute("aria-expanded", String(kind === "info"));
    btnLyr.setAttribute("aria-pressed", String(kind === "lyrics"));
    btnInfo.setAttribute("aria-pressed", String(kind === "info"));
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
    const tr = track();
    const d = store.get().detail;
    const det = d && d.key === tr?.key ? d : null;
    const fmt = det ? [det.format, det.bitDepth && det.sampleRate ? `${det.bitDepth} bit / ${det.sampleRate / 1000} kHz` : det.sampleRate ? `${det.sampleRate / 1000} kHz` : null].filter(Boolean).join(" · ") : null;
    const rows = [
      ["Title", tr?.title], ["Artist", tr?.artists?.map((a) => a.name).join(", ") || tr?.artist], ["Album", tr?.album], ["Year", tr?.year],
      ["Genre", tr?.genres?.join(", ") || tr?.genre], ["Length", tr ? fmtTime(tr.duration) : null],
      ["Format", fmt], ["Bitrate", det?.bitRate ? `${det.bitRate} kbps` : null], ["Source", det?.sourceName || tr?.provider],
    ];
    return h("div", { class: sheet ? "mp-sheetpanel" : "mp-scrim", role: sheet ? null : "dialog", "aria-label": t("Track info") },
      h("div", { class: "mp-ovhead" }, h("b", { text: t("Track info") }), h("span", { class: "mp-flex" }),
        h("button", { type: "button", class: "m-circle mp-xs mp-ovclose", "aria-label": t("Close"), onclick: close }, icon("x", { size: 18, cls: "" }))),
      h("dl", { class: "mp-info" }, rows.flatMap(([k, v]) => [h("dt", { text: t(k) }), h("dd", { text: v != null && v !== "" ? String(v) : "–" })])));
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

  // ── fullscreen ──
  function setFullscreen(on) {
    store.set({ fullscreen: on });
    if (on && document.documentElement.requestFullscreen && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
    if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }
  const onFsChange = () => { if (!document.fullscreenElement && store.get().fullscreen) store.set({ fullscreen: false }); };
  document.addEventListener("fullscreenchange", onFsChange);
  const onKey = (e) => { if (e.key === "Escape" && store.get().fullscreen && !document.querySelector(".mp-pop, .mp-sheet") && !store.get().overlay) store.set({ fullscreen: false }); };
  document.addEventListener("keydown", onKey);
  function renderFs() {
    const on = store.get().fullscreen;
    document.body.classList.toggle("mp-fs", on);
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
    if (changed.has("time")) renderTime();
    if (changed.has("players") || changed.has("playerId") || changed.has("sources") || changed.has("source") || changed.has("conn")) renderFooter();
    if (changed.has("overlay")) renderOverlay();
    if (changed.has("fullscreen")) renderFs();
  });
  const onRate = () => renderTrack();
  ratings.addEventListener("change", onRate);
  const ticker = setInterval(() => { if (store.get().queue?.state === "playing") renderTime(); }, 500);

  lastTrackKey = current()?.track.key || null;
  renderTrack(); renderFooter(); renderOverlay(); renderFs();

  return {
    destroy() {
      unsub(); clearInterval(ticker);
      ratings.removeEventListener("change", onRate);
      document.removeEventListener("fullscreenchange", onFsChange);
      document.removeEventListener("keydown", onKey);
    },
  };
}
