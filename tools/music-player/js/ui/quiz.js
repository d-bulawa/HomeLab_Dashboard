// Quiz "Tip of the Tongue" (tab Quiz): short clips from the library play on the selected
// speaker through Music Assistant; the player answers by multiple choice or by saying
// artist and title (browser speech recognition). While a clip is unanswered the
// now-playing card, the mini player and the playlist hide the track (store.quizHide,
// body.mp-quizzing). Clips are inserted into the queue with option "play" and removed
// again when the quiz ends.

import { h, icon, clear } from "./dom.js";
import { t, tn, getLang } from "../i18n.js";
import { shuffled } from "../data/client.js";
import { emptyFilters } from "../state.js";
import { saidIt } from "../model/match.js";
import { speechSupported, speechLang, listenOnce } from "./speech.js";
import { leaderboardCard, leaderboardList, saveScoreForm } from "./leaderboard.js";

const PREF = "mp-quiz";
const KINDS = [["all", "Whole Library"], ["genre", "Genre"], ["decade", "Decade"], ["playlist", "Playlist"], ["rated", "My 4 and 5 Stars"]];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function loadPrefs() {
  try { return { kind: "all", rounds: 10, clip: 8, mode: "choice", ...JSON.parse(localStorage.getItem(PREF) || "{}") }; }
  catch { return { kind: "all", rounds: 10, clip: 8, mode: "choice" }; }
}

export function mountQuiz(app, root) {
  const { store, client, ratings } = app;
  const prefs = loadPrefs();
  const savePrefs = () => { try { localStorage.setItem(PREF, JSON.stringify({ ...prefs, value: undefined })); } catch { /* private mode */ } };
  let value = null;            // chosen genre/decade/playlist
  let values = [];             // options for the value select
  let game = null;             // running quiz
  let clipTimer = 0, tick = 0;
  let listening = null;
  let busy = false;
  let error = null;
  let destroyed = false;

  const rated45 = () => [...ratings.all()].filter(([, v]) => v >= 4).map(([uri]) => uri);
  const queueId = () => app.queueId();
  const player = () => store.get().players.find((p) => p.id === store.get().playerId) || null;

  // ── setup ──
  async function loadValues() {
    values = []; value = null;
    try {
      if (prefs.kind === "genre") values = (await client.filterValues("genre", { limit: 200 })).items;
      if (prefs.kind === "decade") {
        const years = (await client.filterValues("year", { limit: 200 })).items.map((y) => Number(y.id)).filter(Boolean);
        values = [...new Set(years.map((y) => Math.floor(y / 10) * 10))].sort((a, b) => b - a).map((d) => ({ id: d, label: `${d}s` }));
      }
      if (prefs.kind === "playlist") values = (await client.listGroups({ tab: "playlists", search: "", filters: emptyFilters(), source: null, offset: 0, limit: 200 })).items.map((g) => ({ id: g.id, label: g.label, ref: g.ref }));
    } catch (err) { error = t("Something went wrong: {msg}", { msg: err.message }); }
    value = values[0] || null;
    if (!game) draw();
  }

  function seg(label, options, cur, onPick, disabled = () => false) {
    return h("div", { class: "mp-qzopt" }, h("span", { class: "mp-qzlabel", text: label }),
      h("div", { class: "m-seg", role: "group", "aria-label": label }, options.map(([v, l]) => h("button", {
        type: "button", "aria-pressed": String(v === cur), text: l, disabled: disabled(v),
        onclick: () => { onPick(v); savePrefs(); draw(); root.querySelector(`[aria-label="${label}"] [aria-pressed="true"]`)?.focus(); },
      }))));
  }

  function setupView() {
    const speech = speechSupported();
    if (!speech && prefs.mode === "say") prefs.mode = "choice";
    const kindSel = h("select", { class: "m-select", "aria-label": t("Pick From") },
      KINDS.map(([k, l]) => h("option", { value: k, text: t(l), selected: k === prefs.kind, disabled: k === "rated" && rated45().length < 4 })));
    kindSel.addEventListener("change", () => { prefs.kind = kindSel.value; savePrefs(); error = null; draw(); loadValues(); });
    const needValue = prefs.kind === "genre" || prefs.kind === "decade" || prefs.kind === "playlist";
    const valSel = needValue ? h("select", { class: "m-select", "aria-label": t(KINDS.find(([k]) => k === prefs.kind)[1]), disabled: !values.length },
      values.length ? values.map((v, i) => h("option", { value: String(i), text: v.label, selected: v === value })) : [h("option", { text: t("Loading…") })]) : null;
    valSel?.addEventListener("change", () => { value = values[Number(valSel.value)]; });
    const p = player();
    return h("div", { class: "mp-quiz" },
      h("div", { class: "mp-qzintro" },
        h("span", { class: "mp-qzbadge m-grad", "aria-hidden": "true" }, icon("note", { size: 26 })),
        h("div", {}, h("h3", { class: "mp-qztitle", text: "Tip of the Tongue" }),
          h("p", { class: "mp-note", text: t("Hear a short clip, then name the song.") }))),
      h("div", { class: "mp-qzopt" }, h("span", { class: "mp-qzlabel", text: t("Pick From") }), h("div", { class: "mp-qzsel" }, kindSel, valSel)),
      seg(t("Rounds"), [[5, "5"], [10, "10"], [15, "15"]], prefs.rounds, (v) => { prefs.rounds = v; }),
      seg(t("Clip Length"), [[5, "5 s"], [8, "8 s"], [12, "12 s"]], prefs.clip, (v) => { prefs.clip = v; }),
      seg(t("Answer"), [["choice", t("Multiple Choice")], ["say", t("Say It")]], prefs.mode, (v) => { prefs.mode = v; }, (v) => v === "say" && !speech),
      h("p", { class: "mp-note mp-qzhint", text: prefs.mode === "say"
        ? t("Say artist and title: one point each. Your browser's speech recognition hears you (Chrome sends the audio to Google).")
        : speech ? t("Pick the right song of four: two points.") : t("Pick the right song of four: two points. Say It needs a browser with speech recognition.") }),
      h("p", { class: "mp-note mp-qzhint", text: p ? t("Clips play on {name} and interrupt what is playing.", { name: p.name }) : t("Choose an output first.") }),
      error ? h("p", { class: "mp-qzerror", role: "alert", text: error }) : null,
      h("div", { class: "mp-qzactions" },
        h("button", { type: "button", class: "m-btn", disabled: busy || !p || (needValue && !value), onclick: start },
          icon("play", { size: 16, cls: "" }), h("span", { text: busy ? t("Loading…") : t("Start Quiz") }))),
      leaderboardCard("quiz"));
  }

  // ── game ──
  async function start() {
    error = null; busy = true; draw();
    try {
      const n = prefs.rounds;
      const pool = await client.quizPool({ kind: prefs.kind, value: prefs.kind === "decade" ? value?.id : value, rated: rated45(), size: n * 4 + 24 });
      const byTitle = new Map();
      for (const tr of pool) if (!byTitle.has(tr.title.toLowerCase())) byTitle.set(tr.title.toLowerCase(), tr);
      const uniq = [...byTitle.values()];
      if (uniq.length < 4) throw new Error(t("Not enough tracks for a quiz here. Pick something bigger."));
      const label = [t(KINDS.find(([k]) => k === prefs.kind)[1]), value?.label].filter(Boolean).join(": ");
      game = {
        order: uniq.slice(0, Math.min(n, uniq.length)), pool: uniq, i: 0, score: 0, results: [], label,
        mode: prefs.mode, clip: prefs.clip, inserted: new Set(), saved: null,
      };
      document.body.classList.add("mp-quizzing");
      busy = false;
      await round();
    } catch (err) { busy = false; error = err.message; game = null; draw(); }
  }

  async function round() {
    const g = game;
    const tr = g.order[g.i];
    const decoys = shuffled(g.pool.filter((x) => x !== tr && x.title.toLowerCase() !== tr.title.toLowerCase())).slice(0, 3);
    g.cur = { track: tr, options: shuffled([tr, ...decoys]), phase: "listen", start: Math.round(tr.duration * (0.25 + Math.random() * 0.35)), heard: null, points: 0, picked: null, progress: 0 };
    store.set({ quizHide: true });
    draw();
    await playClip();
  }

  // Insert the track, wait until it is current, jump to the clip start, pause after the clip.
  async function playClip(replay = false) {
    const g = game, c = g?.cur;
    if (!c) return;
    const qid = queueId();
    try {
      if (!replay) {
        const before = new Set((await client.queueItems(qid, 0, 500)).items.map((i) => i.id));
        await client.playTracks(qid, [c.track], "play");
        for (let k = 0; k < 40 && store.get().queue?.current?.track?.key !== c.track.key; k++) await wait(100);
        const after = (await client.queueItems(qid, 0, 500)).items;
        for (const i of after) if (!before.has(i.id)) g.inserted.add(i.id);
      }
      if (game !== g || g.cur !== c) return;
      await client.seek(qid, c.start);
      if (store.get().queue?.state !== "playing") await client.playPause(qid);
    } catch (err) { error = t("Something went wrong: {msg}", { msg: err.message }); draw(); return; }
    const t0 = Date.now(), len = g.clip * 1000;
    clearTimeout(clipTimer); clearInterval(tick);
    tick = setInterval(() => {
      c.progress = Math.min(1, (Date.now() - t0) / len);
      root.querySelector(".mp-qzclip")?.style.setProperty("--p", c.progress.toFixed(3));
      if (c.progress >= 1) clearInterval(tick);
    }, 100);
    clipTimer = setTimeout(() => { if (game?.cur === c && c.phase !== "reveal") client.pause(qid).catch(() => {}); c.played = true; draw(); }, len);
  }

  function pick(opt) {
    const c = game.cur;
    if (c.phase === "reveal") return;
    c.picked = opt;
    c.points = opt.key === c.track.key ? 2 : 0;
    reveal();
  }

  async function sayIt() {
    const c = game.cur;
    if (listening || c.phase === "reveal") return;
    c.heard = "";
    listening = listenOnce({ lang: speechLang(getLang()), seconds: 7, onText: (txt) => { c.heard = txt; const el = root.querySelector(".mp-qzheard"); if (el) el.textContent = `“${txt}”`; } });
    draw();
    try {
      const texts = await listening.promise;
      listening = null;
      if (game?.cur !== c) return;
      const artistOk = c.track.artists?.some((a) => saidIt(texts, a.name)) || saidIt(texts, c.track.artist);
      const titleOk = saidIt(texts, c.track.title);
      c.saidArtist = artistOk; c.saidTitle = titleOk;
      c.heard = texts[0] || c.heard || "";
      c.points = (artistOk ? 1 : 0) + (titleOk ? 1 : 0);
      reveal();
    } catch (err) {
      listening = null;
      error = err.message === "not-allowed" || err.message === "service-not-allowed" ? t("The microphone or speech recognition is blocked in this browser.")
        : err.message === "network" ? t("Speech recognition is not reachable right now.") : t("Something went wrong: {msg}", { msg: err.message });
      draw();
    }
  }

  function reveal() {
    const g = game, c = g.cur;
    c.phase = "reveal";
    clearInterval(tick);
    g.score += c.points;
    g.results.push({ track: c.track, points: c.points });
    store.set({ quizHide: false });
    error = null;
    draw();
    root.querySelector(".mp-qznext")?.focus();
  }

  function next() {
    const g = game;
    if (g.i + 1 < g.order.length) { g.i++; error = null; round(); }
    else finish();
  }

  async function finish() {
    const g = game;
    g.done = true; g.cur = null;
    clearTimeout(clipTimer); clearInterval(tick);
    store.set({ quizHide: false });
    document.body.classList.remove("mp-quizzing");
    draw();
    await cleanup(g);
  }

  // Remove the clips the quiz put into the queue (best effort).
  async function cleanup(g) {
    const qid = queueId();
    if (!qid || !g?.inserted.size) return;
    try { await client.pause(qid); } catch { /* not playing */ }
    for (const id of g.inserted) { try { await client.removeQueueItem(qid, id); } catch { /* already gone */ } }
    g.inserted.clear();
  }

  function quit() {
    listening?.stop();
    const g = game;
    game = null;
    clearTimeout(clipTimer); clearInterval(tick);
    store.set({ quizHide: false });
    document.body.classList.remove("mp-quizzing");
    draw();
    cleanup(g);
  }

  // ── views ──
  function roundView() {
    const g = game, c = g.cur;
    const tr = c.track;
    const head = h("div", { class: "mp-qzhead" },
      h("b", { text: t("Round {i} of {n}", { i: g.i + 1, n: g.order.length }) }),
      h("span", { class: "mp-qzscore", text: t("{n} points", { n: g.score }) }),
      h("span", { class: "mp-flex" }),
      h("button", { type: "button", class: "mp-link", text: t("End Quiz"), onclick: quit }));
    const clip = h("div", { class: "mp-qzclip", "aria-hidden": "true" }, icon("note", { size: 30 }));
    clip.style.setProperty("--p", String(c.progress || 0));
    const replay = h("button", { type: "button", class: "m-chip", disabled: c.phase === "reveal" || !c.played, onclick: () => { c.played = false; draw(); playClip(true); } },
      icon("refresh", { size: 14 }), t("Replay Clip"));
    let body;
    if (c.phase !== "reveal") {
      body = g.mode === "say"
        ? h("div", { class: "mp-qzsay" },
          h("button", { type: "button", class: "mp-qzmic m-grad", "aria-label": t("Say Artist and Title"), "data-on": listening ? "true" : null, onclick: sayIt }, icon("mic", { size: 30, cls: "" })),
          h("p", { class: "mp-qzheard", "aria-live": "polite", text: listening ? (c.heard ? `“${c.heard}”` : t("Listening…")) : t("Say Artist and Title") }),
          h("button", { type: "button", class: "mp-link", text: t("Skip"), onclick: () => { c.points = 0; reveal(); } }))
        : h("div", { class: "mp-qzchoices", role: "group", "aria-label": t("Which song is it?") }, c.options.map((o) => h("button", {
          type: "button", class: "mp-qzchoice", onclick: () => pick(o),
        }, h("b", { text: o.title }), h("small", { text: o.artist || "–" }))));
    } else {
      const ok = c.points > 0;
      const chips = g.mode === "say"
        ? [h("span", { class: "mp-qzchip", "data-ok": c.saidArtist ? "true" : "false" }, icon(c.saidArtist ? "check" : "x", { size: 14 }), t("Artist")),
          h("span", { class: "mp-qzchip", "data-ok": c.saidTitle ? "true" : "false" }, icon(c.saidTitle ? "check" : "x", { size: 14 }), t("Title"))]
        : [h("span", { class: "mp-qzchip", "data-ok": ok ? "true" : "false" }, icon(ok ? "check" : "x", { size: 14 }), ok ? t("Right") : t("Not this time"))];
      body = h("div", { class: "mp-qzreveal" },
        tr.image ? h("img", { class: "mp-qzcover", src: tr.image, alt: "" }) : h("span", { class: "mp-qzcover mp-qzcover-empty", "aria-hidden": "true" }, icon("note", { size: 28 })),
        h("div", { class: "mp-qzinfo" },
          h("b", { text: tr.title }), h("span", { text: [tr.artist, tr.year].filter(Boolean).join(" · ") }),
          h("div", { class: "mp-qzchips" }, chips, h("span", { class: "mp-qzpts", text: `+${c.points}` })),
          g.mode === "say" && c.heard ? h("small", { class: "mp-qzyousaid", text: t("You said: {text}", { text: c.heard }) }) : null),
        h("button", { type: "button", class: "m-btn mp-qznext", onclick: next, text: g.i + 1 < g.order.length ? t("Next Round") : t("Show Result") }));
    }
    return h("div", { class: "mp-quiz" }, head,
      h("div", { class: "mp-qzstage" }, clip, h("div", { class: "mp-qzclipinfo" },
        h("span", { text: c.phase === "reveal" ? t("Solved") : c.played ? t("Clip over") : t("Listen…") }), replay)),
      error ? h("p", { class: "mp-qzerror", role: "alert", text: error }) : null,
      body);
  }

  function resultView() {
    const g = game, max = g.order.length * 2;
    const saved = g.saved;
    return h("div", { class: "mp-quiz" },
      h("div", { class: "mp-qzresult" },
        h("span", { class: "mp-qzbig", text: `${g.score} / ${max}` }),
        h("p", { class: "mp-note", text: g.label })),
      saved == null
        ? saveScoreForm({ kind: "quiz", score: g.score, max, label: `${g.label} · ${g.mode === "say" ? t("Say It") : t("Multiple Choice")}`, user: store.get().user, onSaved: (rank) => { g.saved = rank || 0; draw(); } })
        : h("p", { class: "mp-note", text: saved ? t("Saved: place {n}.", { n: saved }) : t("Saved.") }),
      h("ol", { class: "mp-qzlist", "aria-label": t("Rounds") }, g.results.map((r) => h("li", { "data-ok": r.points > 0 ? "true" : "false" },
        icon(r.points > 0 ? "check" : "x", { size: 14 }), h("span", { text: `${r.track.title} – ${r.track.artist}` }), h("b", { text: `+${r.points}` })))),
      h("div", { class: "mp-qzactions" },
        h("button", { type: "button", class: "m-btn", onclick: () => { game = null; start(); }, text: t("Play Again") }),
        h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: () => { game = null; draw(); }, text: t("Change Settings") })),
      h("div", { class: "mp-lbcard" }, h("div", { class: "mp-lbhead" }, icon("star", { size: 16 }), h("b", { text: t("Leaderboard") })),
        leaderboardList("quiz", { highlight: saved || null })));
  }

  function draw() {
    if (destroyed) return;
    const focusKey = document.activeElement && root.contains(document.activeElement) ? document.activeElement.className : null;
    clear(root, game ? (game.done ? resultView() : roundView()) : setupView());
    if (focusKey && !root.contains(document.activeElement)) root.querySelector(".mp-qznext, .mp-qzchoice, .mp-qzmic, .m-btn")?.focus({ preventScroll: true });
  }

  const unsub = store.subscribe((changed) => { if (!game && (changed.has("players") || changed.has("playerId"))) draw(); });
  draw();
  loadValues();

  return {
    destroy() {
      destroyed = true;
      unsub();
      if (game && !game.done) quit();
    },
  };
}
