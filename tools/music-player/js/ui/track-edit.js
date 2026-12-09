// Track info in edit mode (pencil in the Track info panel): title, version, track and
// disc number, genres, tempo (BPM) and covers. Ported from Mp3MetaMaster's Details,
// BPM and Cover sections and adapted to Music Assistant: text fields and covers go to
// the library item (client.saveEdit), the tempo to the per-user BPM store (Music
// Assistant has no API to write it). Artist, album and year belong to other library
// items and stay read-only here.
// With the file backend (music-api, js/data/files.js) and an MP3 behind the track, the
// edit is also written into the file itself (ID3, the covers of "This track" are then the
// pictures in the file), and "Analyze" measures the tempo over the whole file on the server.

import { h, icon, iconButton, clear } from "./dom.js";
import { toast } from "./popover.js";
import { measureBpm } from "./bpm-measure.js";
import { micSupported } from "./visualizer.js";
import { tapBpm } from "../model/bpm.js";
import { imageFileToDataUrl } from "../data/lookup.js";
import { fileCovers, toFileImages } from "../data/files.js";
import { t } from "../i18n.js";
import { fmtTime } from "../data/client.js";

const SEARCH_PAGE = 5;

/**
 * @param app       the app object (client, bpms, store, reloadDetail)
 * @param track     the track (normalized Track/Detail)
 * @param onClose   back to the read-only info
 */
export function trackEditForm(app, { track, onClose }) {
  const { client } = app;
  const root = h("div", { class: "mp-edit" }, h("p", { class: "mp-lyrnone", text: t("Loading…") }));
  let info = null;
  let measuring = null;       // AbortController while the microphone measures
  const taps = [];
  let tapTimer = 0;
  let scope = "track";        // which cover list is shown: track | album
  let covers = null;          // { track: Cover[], album: Cover[] } being edited
  const changedCovers = new Set();
  let results = null, shown = 0, searching = false;
  let files = null, fileInfo = null;   // file mode: backend + the tag as it is in the file
  let analyzing = null;                // AbortController while the server analyses the tempo
  const blobs = [];

  client.editInfo(track).then(async (res) => {
    info = res;
    if (!res.ok) { clear(root, h("p", { class: "mp-lyrnone", text: t(res.reason || "Editing is not available.") })); return; }
    covers = { track: [...res.covers.track], album: [...res.covers.album] };
    files = res.file ? await app.files() : null;
    if (files) {
      fileInfo = await files.info(res.file).catch(() => null);
      if (fileInfo?.writable) { covers.track = await fileCovers(files, res.file, fileInfo); blobs.push(...covers.track.map((c) => c.url)); }
      else { files = null; fileInfo = null; }
    }
    scope = covers.track.length || !res.hasAlbum ? "track" : "album";
    render();
  }).catch((err) => clear(root, h("p", { class: "mp-lyrnone", text: t("Something went wrong: {msg}", { msg: err?.message || String(err) }) })));

  const field = (label, input, cls = "") => h("label", { class: `m-field ${cls}`.trim() }, h("span", { class: "m-label", text: label }), input);
  const det = () => { const d = app.store.get().detail; return d && d.key === track.key ? d : track; };

  let els = {};
  function render() {
    const d = det();
    els = {
      title: h("input", { class: "m-input", value: info.title, autocomplete: "off" }),
      version: h("input", { class: "m-input", value: info.version, autocomplete: "off", placeholder: t("e.g. Live, Remastered") }),
      trackNo: h("input", { class: "m-input", type: "number", min: "0", inputmode: "numeric", value: info.trackNumber ? String(info.trackNumber) : "" }),
      discNo: h("input", { class: "m-input", type: "number", min: "0", inputmode: "numeric", value: info.discNumber ? String(info.discNumber) : "" }),
      genres: h("input", { class: "m-input", value: info.genres.join(", "), autocomplete: "off", placeholder: t("Comma separated") }),
      bpm: h("input", { class: "m-input mp-bpmin", type: "number", min: "20", max: "300", inputmode: "numeric", value: app.bpms.get(track.uri) || fileInfo?.bpm || d.bpm || "", placeholder: t("unset") }),
      bpmNote: h("p", { class: "m-hint mp-bpmnote", "aria-live": "polite" }),
      gallery: h("div", { class: "mp-covergrid" }),
      search: h("div", { class: "mp-coversearch" }),
    };
    bpmNote();
    const fmt = [d.format, d.bitDepth && d.sampleRate ? `${d.bitDepth} bit / ${d.sampleRate / 1000} kHz` : null].filter(Boolean).join(" · ");
    const ro = [["Artist", d.artists?.map((a) => a.name).join(", ") || d.artist], ["Album", d.album], ["Year", d.year], ["Length", fmtTime(d.duration)], ["Format", fmt], ["Source", d.sourceName || d.provider]];
    const file = h("input", { type: "file", accept: "image/*", class: "mp-sr", onchange: (e) => { addFile(e.target.files?.[0]); e.target.value = ""; } });
    const scopeSeg = info.hasAlbum ? h("div", { class: "m-seg mp-coverscope", role: "group", "aria-label": t("Covers of") },
      [["track", t("This track")], ["album", t("Album")]].map(([id, label]) => h("button", {
        type: "button", "aria-pressed": String(scope === id), text: label, onclick: (e) => { scope = id; e.currentTarget.parentElement.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b === e.currentTarget))); renderGallery(); },
      }))) : null;
    clear(root,
      h("div", { class: "mp-editgrid" },
        field(t("Title"), els.title, "mp-span2"),
        field(t("Version"), els.version, "mp-span2"),
        field(t("Track No."), els.trackNo),
        field(t("Disc No."), els.discNo),
        field(t("Genres"), els.genres, "mp-span2"),
        h("div", { class: "m-field mp-span2" },
          h("span", { class: "m-label", text: t("Tempo (BPM)") }),
          h("div", { class: "mp-bpmrow" }, els.bpm,
            els.measure = h("button", { type: "button", class: "m-pill mp-bpmmeasure", disabled: !micSupported() || null, onclick: measure }, icon("mic", { size: 16 }), h("span", { text: t("Measure") })),
            files ? els.analyze = h("button", { type: "button", class: "m-pill mp-bpmanalyze", onclick: analyze, title: t("Analyze the whole file on the server") }, icon("eq", { size: 16 }), h("span", { text: t("Analyze") })) : null,
            h("button", { type: "button", class: "m-pill mp-bpmtap", onclick: tap, title: t("Tap along to the beat") }, icon("note", { size: 16 }), h("span", { text: t("Tap") }))),
          els.bpmNote)),
      h("div", { class: "mp-editsec" },
        h("div", { class: "mp-editsechead" }, h("b", { text: t("Cover") }), h("span", { class: "mp-flex" }), scopeSeg),
        els.gallery,
        h("div", { class: "mp-coveradd" },
          h("label", { class: "m-pill mp-filepill" }, file, icon("plus", { size: 16 }), h("span", { text: t("Photo or File") })),
          h("button", { type: "button", class: "m-pill", onclick: () => runSearch() }, icon("search", { size: 16 }), h("span", { text: t("Search Covers") }))),
        els.search),
      h("dl", { class: "mp-info mp-editro" }, ro.flatMap(([k, v]) => [h("dt", { text: t(k) }), h("dd", { text: v != null && v !== "" ? String(v) : "–" })])),
      h("p", { class: "mp-note", "data-file": files ? "true" : null, text: files
        ? t("Saved into the MP3 file and the Music Assistant library. The covers of this track are the pictures in the file. The server keeps a copy of the original.")
        : t("Saved in the Music Assistant library, not in the music files. A rescan of a changed file can overwrite it. The tempo is kept with your profile.") }),
      h("div", { class: "mp-editfoot" },
        h("button", { type: "button", class: "m-btn", "data-variant": "ghost", text: t("Cancel"), onclick: cancel }),
        h("button", { type: "button", class: "m-btn mp-editsave", onclick: save }, icon("save", { size: 16 }), h("span", { text: t("Save") }))));
    renderGallery();
    renderSearch();
  }

  // ── tempo ──
  function bpmNote(extra) {
    const d = det();
    const parts = [];
    if (extra) parts.push(extra);
    else if (measuring) parts.push(h("span", { class: "mp-bpmprog", text: t("Listening…") }));
    else if (analyzing) parts.push(h("span", { class: "mp-bpmprog", text: t("Analyzing the file…") }));
    else if (fileInfo?.bpm) parts.push(h("span", { text: t("In the file: {n} BPM", { n: fileInfo.bpm }) + (d.bpm ? ` · ${t("Music Assistant analysis: {n} BPM", { n: d.bpm })}` : "") }));
    else if (d.bpm) parts.push(h("span", { text: t("Music Assistant analysis: {n} BPM", { n: d.bpm }) }));
    else parts.push(h("span", { text: micSupported() ? t("Measure listens to the speakers for 20 seconds. Or tap along.") : t("Measuring needs the microphone, so HTTPS or localhost. Tap along instead.") }));
    clear(els.bpmNote, ...parts);
  }
  function setMeasuring() {
    els.measure.querySelector("span").textContent = measuring ? t("Stop") : t("Measure");
    els.measure.setAttribute("aria-pressed", String(!!measuring));
    bpmNote();
  }
  async function measure() {
    if (measuring) { measuring.abort(); return; }
    measuring = new AbortController();
    setMeasuring();
    try {
      const res = await measureBpm({ signal: measuring.signal, onProgress: (p) => { const el = root.querySelector(".mp-bpmprog"); if (el) el.textContent = t("Listening… {p} %", { p: Math.round(p * 100) }); } });
      measuring = null; setMeasuring();
      if (!res.bpm) { bpmNote(h("span", { text: t("No clear beat heard. Try a louder passage or tap along.") })); return; }
      const sure = Math.round(res.confidence * 100);
      const use = () => { els.bpm.value = String(res.bpm); bpmNote(h("span", { text: t("{n} BPM taken over.", { n: res.bpm }) })); };
      if (res.confidence >= 0.9) use();
      else bpmNote(h("span", {}, t("Measured {n} BPM ({p} % sure). ", { n: res.bpm, p: sure }), h("button", { type: "button", class: "mp-linkbtn", text: t("Use"), onclick: use })));
    } catch (err) {
      measuring = null; setMeasuring();
      if (err?.name === "AbortError") return;
      bpmNote(h("span", { text: err?.message === "quiet" ? t("The microphone heard almost nothing. Turn the music up and try again.")
        : err?.message === "insecure" ? t("Measuring needs the microphone, so HTTPS or localhost. Tap along instead.") : t("No microphone access.") }));
    }
  }
  async function analyze() {
    if (analyzing) { analyzing.abort(); return; }
    analyzing = new AbortController();
    const set = () => { els.analyze.querySelector("span").textContent = analyzing ? t("Stop") : t("Analyze"); els.analyze.setAttribute("aria-pressed", String(!!analyzing)); };
    set(); bpmNote();
    try {
      const res = await files.bpm(info.file, { signal: analyzing.signal });
      analyzing = null; set();
      if (!res?.bpm) { bpmNote(h("span", { text: t("No clear beat found in the file.") })); return; }
      els.bpm.value = String(res.bpm);
      bpmNote(h("span", { text: t("Analyzed: {n} BPM ({p} % sure).", { n: res.bpm, p: Math.round(res.confidence * 100) }) }));
    } catch (err) {
      analyzing = null; set();
      if (err?.name === "AbortError") { bpmNote(); return; }
      bpmNote(h("span", { text: t("The analysis failed: {msg}", { msg: err?.message || String(err) }) }));
    }
  }
  function tap() {
    const now = performance.now();
    if (taps.length && now - taps[taps.length - 1] > 2500) taps.length = 0;
    taps.push(now);
    clearTimeout(tapTimer);
    tapTimer = setTimeout(() => { taps.length = 0; }, 2500);
    const b = tapBpm(taps);
    if (b) { els.bpm.value = String(b); bpmNote(h("span", { text: t("Tapped {n} BPM. Keep tapping to refine.", { n: b }) })); }
    else bpmNote(h("span", { text: t("Keep tapping… ({n})", { n: taps.length }) }));
  }

  // ── covers ──
  function renderGallery() {
    const list = covers[scope];
    const tiles = list.map((c, i) => h("figure", { class: "mp-covertile", "data-main": i === 0 ? "true" : null },
      h("img", { src: c.url || c.add, alt: i === 0 ? t("Main cover") : t("Cover {i}", { i: i + 1 }), loading: "lazy", decoding: "async" }),
      i === 0 ? h("span", { class: "mp-covermain", text: t("Main") }) : null,
      h("div", { class: "mp-coverbtns" },
        i > 0 ? iconButton("star", t("Make main cover"), () => { list.unshift(...list.splice(i, 1)); changedCovers.add(scope); renderGallery(); }, { cls: "mp-xs" }) : null,
        iconButton("trash", t("Delete cover"), () => { list.splice(i, 1); changedCovers.add(scope); renderGallery(); }, { cls: "mp-xs" }))));
    clear(els.gallery, ...(tiles.length ? tiles : [h("p", { class: "m-hint mp-nocover", text: scope === "album" ? t("The album has no cover.") : t("No cover of its own. The album cover is shown.") })]));
  }
  function addCover(add, url) {
    covers[scope].unshift({ id: `new:${Date.now()}`, add, url: url || add, raw: null });
    changedCovers.add(scope);
    renderGallery();
  }
  async function addFile(f) {
    if (!f) return;
    try { addCover(await imageFileToDataUrl(f)); }
    catch { toast(t("This image could not be read."), { error: true }); }
  }
  async function runSearch() {
    searching = true; results = null; shown = 0; renderSearch();
    try {
      const d = det();
      results = await client.searchCovers(info.title || d.title, d.artist);
      shown = SEARCH_PAGE;
    } catch (err) { results = { error: err?.message || String(err) }; }
    searching = false; renderSearch();
  }
  function renderSearch() {
    if (!els.search) return;
    if (searching) { clear(els.search, h("p", { class: "m-hint", text: t("Searching…") })); return; }
    if (!results) { clear(els.search); return; }
    if (results.error) { clear(els.search, h("p", { class: "m-hint", text: t("The cover search is unreachable: {msg}", { msg: results.error }) })); return; }
    if (!results.length) { clear(els.search, h("p", { class: "m-hint", text: t("No covers found.") })); return; }
    clear(els.search,
      h("p", { class: "m-hint", text: t("Covers from the iTunes catalog. Pick one to add it as the main cover.") }),
      h("div", { class: "mp-covergrid mp-coverres" }, results.slice(0, shown).map((r) => h("button", {
        type: "button", class: "mp-covertile mp-coverpick", title: [r.label, r.album].filter(Boolean).join(" · "),
        onclick: () => addCover(r.url, r.thumb),
      }, h("img", { src: r.thumb, alt: [r.label, r.album].filter(Boolean).join(" · "), loading: "lazy", decoding: "async" }),
        h("span", { class: "mp-covercap", text: r.album || r.label })))),
      shown < results.length ? h("button", { type: "button", class: "m-pill mp-coveremore", text: t("Show More"), onclick: () => { shown += SEARCH_PAGE; renderSearch(); } }) : null);
  }

  // ── save ──
  function done() { measuring?.abort(); analyzing?.abort(); blobs.forEach((u) => URL.revokeObjectURL(u)); }
  function cancel() { done(); onClose(); }
  async function save() {
    const edit = {};
    const title = els.title.value.trim();
    if (title && title !== info.title) edit.title = title;
    if (els.version.value.trim() !== info.version) edit.version = els.version.value.trim();
    const tn = Number(els.trackNo.value) || 0, dn = Number(els.discNo.value) || 0;
    if (tn !== (info.trackNumber || 0)) edit.trackNumber = tn;
    if (dn !== (info.discNumber || 0)) edit.discNumber = dn;
    const genres = els.genres.value.split(",").map((s) => s.trim()).filter(Boolean);
    if (genres.join("|") !== info.genres.join("|")) edit.genres = genres;
    const bpm = Math.round(Number(els.bpm.value) || 0);
    // the file gets the same changes (version is part of the title there, as Music Assistant reads it)
    const fileEdit = {};
    if (files) {
      if ("title" in edit || "version" in edit) { const v = els.version.value.trim(); fileEdit.title = (title || info.title) + (v ? ` (${v})` : ""); }
      for (const k of ["trackNumber", "discNumber", "genres"]) if (k in edit) fileEdit[k] = edit[k];
      if (bpm !== (fileInfo.bpm || 0)) fileEdit.bpm = bpm >= 20 ? bpm : 0;
      if (changedCovers.has("track")) { fileEdit.images = toFileImages(covers.track); changedCovers.delete("track"); }
    }
    if (changedCovers.size) edit.covers = Object.fromEntries([...changedCovers].map((k) => [k, covers[k]]));
    const btn = root.querySelector(".mp-editsave");
    btn.disabled = true;
    try {
      if (bpm !== (app.bpms.get(track.uri) || 0) && bpm !== (det().bpm || 0)) app.bpms.set(track.uri, bpm >= 20 ? bpm : 0);
      else if (!els.bpm.value) app.bpms.set(track.uri, 0);
      const res = await app.saveTrack(track, info, edit, fileEdit);
      done();
      toast(res.dbError ? t("Saved in the file. Music Assistant shows it after the next scan.") : res.file ? t("Saved in the file") : t("Saved"));
      onClose();
      await app.reloadDetail();
    } catch (err) {
      btn.disabled = false;
      toast(t("Could not save: {msg}", { msg: err?.message || String(err) }), { error: true });
    }
  }

  return root;
}
