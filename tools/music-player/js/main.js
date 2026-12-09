// Entry point: picks the data client (Music Assistant, or MockClient with ?mock=1),
// wires client events into the store and mounts the components.

import { initLang, initTheme, applyTheme, t } from "./i18n.js";
import { createStore } from "./state.js";
import { LocalRatingStore, HaRatingStore, BPM_STORE } from "./data/ratings.js";
import { HomeAssistant } from "./data/ha.js";
import { MusicAssistantClient } from "./data/ma-client.js";
import { MockClient } from "./data/mock-client.js";
import { FilesApi, MockFiles } from "./data/files.js";
import { h, icon, clear, isPhone } from "./ui/dom.js";
import { toast, closePopover } from "./ui/popover.js";
import { mountHeader } from "./ui/header.js";
import { mountLibrary } from "./ui/library.js";
import { mountQueue } from "./ui/queue.js";
import { mountPlayback } from "./ui/playback.js";
import { VERSION } from "./version.js";

const params = new URLSearchParams(location.search);
const MOCK_PARAM = params.get("mock") === "1";
let MOCK = MOCK_PARAM;   // also true with config.json "demo": true (online demo without Music Assistant)
const LS_URL = "mp-ma-url", LS_TOKEN = "mp-ma-token", LS_HA_URL = "mp-ha-url", LS_HA_TOKEN = "mp-ha-token";
const ls = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* private mode */ } },
};

async function loadConfig() {
  if (MOCK_PARAM) return {};
  try {
    const res = await fetch("./config.json", { cache: "no-store" });
    return res.ok ? await res.json() : {};
  } catch { return {}; }
}

async function start() {
  document.body.append(h("div", { class: "mp-verbadge", "aria-hidden": "true", title: `Mace Music ${VERSION}` }, `v${VERSION}`));
  initLang();
  initTheme();
  const config = await loadConfig();
  if (config.demo === true) MOCK = true;
  const conn = {
    url: ls.get(LS_URL) || config.musicAssistantUrl || "", token: ls.get(LS_TOKEN) || config.token || "",
    haUrl: ls.get(LS_HA_URL) || config.homeAssistantUrl || "", haToken: ls.get(LS_HA_TOKEN) || "",
  };
  const store = createStore();
  let ratings = new LocalRatingStore();
  let bpms = new LocalRatingStore(BPM_STORE.key, BPM_STORE);   // tempo per track (user-set or measured)
  let ha = null;
  let client = null;
  // File backend (music-api): writes edits into the MP3 files; probed once, optional.
  const files = MOCK ? new MockFiles() : new FilesApi({ url: ls.get("mp-files-url") || config.musicApiUrl || "/music-api", tokens: () => ({ ma: conn.token, ha: conn.haToken }) });
  const filesReady = files.probe();
  let views = [];

  const app = {
    store, config, conn, mock: MOCK,
    get ratings() { return ratings; },
    get bpms() { return bpms; },
    /** Tempo of a track: set here (measured/typed) first, else Music Assistant's analysis, else 0. */
    bpmOf(tr) { return (tr && bpms.get(tr.uri)) || (tr && store.get().detail?.key === tr.key ? store.get().detail.bpm : 0) || 0; },
    /** Reload the details of the playing track (after an edit). */
    async reloadDetail() {
      const c = store.get().queue?.current;
      if (!c) return;
      const d = await client.trackDetail(c.track).catch(() => null);
      if (d && store.get().queue?.current?.track.key === c.track.key) store.set({ detail: d });
    },
    get client() { return client; },
    /** The file backend when it answers, else null. */
    async files() { return (await filesReady) ? files : null; },
    /**
     * Save an edit: into the MP3 file (when the backend answers and the track has one), and into
     * the Music Assistant library as before; then let Music Assistant re-read the file.
     * → { file: true|false, dbError: Error|null }
     */
    async saveTrack(track, info, edit, fileEdit) {
      const f = info.file && fileEdit && Object.keys(fileEdit).length ? await app.files() : null;
      if (f) await f.save(info.file, fileEdit);
      let dbError = null;
      if (Object.keys(edit).length) {
        try { await client.saveEdit(track, edit); } catch (err) { if (!f) throw err; dbError = err; }
      }
      if (f) await client.refreshItem(track).catch(() => {});
      return { file: !!f, dbError };
    },
    queueId: () => store.get().queue?.id || store.get().playerId,
    queueName: () => store.get().queueTitle || t("Playlist"),
    /** Run a client call; on failure show a toast and resolve undefined. */
    async act(fn) {
      try { return await fn(); } catch (err) { toast(t("Something went wrong: {msg}", { msg: err?.message || String(err) }), { error: true }); return undefined; }
    },
    patchFavorite(uri, favorite) {
      const s = store.get();
      const patch = {};
      if (s.detail?.uri === uri) patch.detail = { ...s.detail, favorite };
      if (s.queue?.current?.track.uri === uri) patch.queue = { ...s.queue, current: { ...s.queue.current, track: { ...s.queue.current.track, favorite } } };
      store.set(patch);
    },
    remount() { mount(); },
    saveConnection({ url, token, haUrl, haToken }) {
      ls.set(LS_URL, url); ls.set(LS_TOKEN, token); ls.set(LS_HA_URL, haUrl); ls.set(LS_HA_TOKEN, haToken);
      Object.assign(conn, { url, token, haUrl, haToken });
      setupHa();
      connect();
    },
  };

  // ── layout ──
  const headerEl = h("header", { class: "m-header mp-header" });
  const bannerEl = h("div", { class: "mp-bannerhost" });
  const viewSeg = h("div", { class: "m-seg mp-viewseg", role: "group" });
  const libEl = h("div", { class: "mp-lib" });
  const queueEl = h("div", { class: "mp-queuewrap" });
  const leftCard = h("section", { class: "m-card mp-card mp-left", "aria-labelledby": "mp-left-h" }, h("h2", { id: "mp-left-h", class: "mp-sr" }), libEl, queueEl);
  const rightCard = h("section", { class: "m-card mp-card mp-right", "aria-label": "" });
  const mini = h("div", { class: "mp-mini" });
  const mainEl = h("main", { class: "mp-main" }, leftCard, rightCard);
  clear(document.getElementById("app"), headerEl, bannerEl, viewSeg, mainEl, mini);

  function mount() {
    views.forEach((v) => v.destroy?.());
    closePopover({ restoreFocus: false });
    document.title = "Mace Music";   // tool titles are never translated
    leftCard.querySelector("#mp-left-h").textContent = t("Song lists");
    rightCard.setAttribute("aria-label", t("Playback"));
    const header = mountHeader(app, headerEl);
    app.openProfile = header.openProfile;
    views = [header, mountLibrary(app, libEl), mountQueue(app, queueEl), mountPlayback(app, rightCard)];
    renderBanner(); renderView(); renderMini();
  }

  // ── offline / setup banner ──
  let countdown = null;
  function renderBanner() {
    clearInterval(countdown);
    const c = store.get().conn;
    if (c.status === "offline") {
      let left = Math.max(0, Math.round(c.retryIn || 0));
      const text = h("span", { class: "mp-bannertext" });
      const draw = () => { text.textContent = left > 0 ? t("Showing the last known library. Reconnecting in {n} s (attempt {a}).", { n: left, a: c.attempt || 1 }) : t("Reconnecting…"); };
      draw();
      countdown = setInterval(() => { left = Math.max(0, left - 1); draw(); if (!left) clearInterval(countdown); }, 1000);
      clear(bannerEl, h("div", { class: "mp-banner", role: "alert" },
        h("span", { class: "mp-alertdot", "aria-hidden": "true" }),
        h("b", { text: t("Music Assistant unreachable") }), text, h("span", { class: "mp-flex" }),
        h("button", { type: "button", class: "m-pill", text: t("Retry now"), onclick: () => client.retryNow() })));
    } else if (c.status === "insecure") {
      clear(bannerEl, h("div", { class: "mp-banner", role: "alert" },
        h("span", { class: "mp-alertdot", "aria-hidden": "true" }),
        h("b", { text: t("Connection blocked") }),
        h("span", { class: "mp-bannertext", text: t("This page uses HTTPS, so the browser blocks an http address. Use an https address for Music Assistant.") }),
        h("span", { class: "mp-flex" }),
        h("button", { type: "button", class: "m-pill", "data-active": true, text: t("Set up connection"), onclick: () => app.openProfile?.() })));
    } else if (c.status === "unconfigured" || c.status === "auth") {
      const auth = c.status === "auth";
      clear(bannerEl, h("div", { class: "mp-banner", role: auth ? "alert" : "status" },
        h("span", { class: auth ? "mp-alertdot" : "mp-warndot", "aria-hidden": "true" }),
        h("b", { text: auth ? t("The access token was rejected") : t("Music Assistant is not set up") }),
        h("span", { class: "mp-bannertext", text: auth ? t("Create a new long-lived token in Music Assistant and enter it under Profile › Connection.") : t("Enter the server URL and an access token under Profile › Connection.") }),
        h("span", { class: "mp-flex" }),
        h("button", { type: "button", class: "m-pill", "data-active": true, text: t("Set up connection"), onclick: () => app.openProfile?.() })));
    } else clear(bannerEl);
  }

  // ── phone: List / Playback toggle and mini playbar ──
  function renderView() {
    const v = store.get().view;
    document.body.dataset.view = v;
    viewSeg.setAttribute("aria-label", t("View"));
    clear(viewSeg, [["list", "List"], ["playback", "Playback"]].map(([id, label]) => h("button", {
      type: "button", "aria-pressed": String(v === id), text: t(label), onclick: () => store.set({ view: id }),
    })));
  }
  function renderMini() {
    const s = store.get();
    const cur = s.queue?.current;
    const show = !!cur && s.view === "list";
    mini.hidden = !show;
    document.body.classList.toggle("mp-hasmini", show);
    if (!show) { clear(mini); return; }
    const tr = s.quizHide ? { title: t("Quiz Running"), artist: t("Which song is it?") } : cur.track;
    const playing = s.queue.state === "playing";
    const thumb = s.quizHide ? null : tr.image || (s.detail?.key === tr.key ? s.detail.artistImage : null);
    clear(mini,
      h("button", { type: "button", class: "mp-miniopen", "aria-label": `${t("Now playing")}: ${tr.title} – ${tr.artist || ""}`, onclick: () => store.set({ view: "playback" }) },
        thumb ? h("img", { src: thumb, alt: "" }) : h("span", { class: "mp-minithumb", "aria-hidden": "true" }, icon("note", { size: 18 })),
        h("span", { class: "mp-minitext" }, h("b", { text: tr.title }), h("small", { text: tr.artist || "" }))),
      h("button", { type: "button", class: "mp-play mp-miniplay", "aria-label": playing ? t("Pause") : t("Play"), onclick: () => app.act(() => client.playPause(app.queueId())) },
        icon(playing ? "pause" : "play", { size: 20, cls: "" })));
  }

  // ── data loading ──
  let queueReq = 0;
  async function loadQueue() {
    const pid = store.get().playerId;
    if (!pid || store.get().conn.status !== "online") return;
    const my = ++queueReq;
    try {
      const q = await client.getQueue(pid);
      if (my !== queueReq) return;
      setQueue(q);
      await loadQueueItems();
    } catch (err) { toast(t("Something went wrong: {msg}", { msg: err.message }), { error: true }); }
  }
  let itemsTimer = null, itemsReq = 0;
  async function loadQueueItems() {
    const q = store.get().queue;
    if (!q) { store.set({ queueItems: [] }); return; }
    const my = ++itemsReq;
    const items = [];
    let offset = 0;
    // The panel shows the whole queue; queues are paged in 200s and capped at 1000 rows.
    while (offset < 1000) {
      const page = await client.queueItems(q.id, offset, 200);
      if (my !== itemsReq) return;
      items.push(...page.items);
      offset += page.items.length;
      if (page.done || !page.items.length) break;
    }
    store.set({ queueItems: items });
  }
  let detailReq = 0;
  function setQueue(q) {
    const prevKey = store.get().queue?.current?.track.key;
    store.set({ queue: q, time: q ? { elapsed: q.elapsed || 0, at: q.elapsedAt || Date.now() } : null });
    const key = q?.current?.track.key;
    if (key && key !== prevKey) {
      const my = ++detailReq;
      client.trackDetail(q.current.track).then((d) => { if (my === detailReq) store.set({ detail: d }); }).catch(() => {});
    }
    if (!key) store.set({ detail: null });
  }
  function pickPlayer(players) {
    const s = store.get();
    const visible = players.filter((p) => !p.hidden);
    if (visible.some((p) => p.id === s.playerId)) return s.playerId;
    return (visible.find((p) => p.available && p.state === "playing") || visible.find((p) => p.available) || visible[0])?.id || null;
  }

  async function onOnline() {
    store.set({ lastOnline: Date.now() });
    try {
      const [players, sources, count] = await Promise.all([client.listPlayers(), client.listSources().catch(() => []), client.countTracks().catch(() => null)]);
      store.set({ players, sources, trackCount: count });
      const pid = pickPlayer(players);
      if (pid !== store.get().playerId) store.set({ playerId: pid }); else loadQueue();
    } catch (err) { toast(t("Something went wrong: {msg}", { msg: err.message }), { error: true }); }
  }

  const handlers = {
    status: (d) => { store.set({ conn: { ...d } }); if (d.status === "online") onOnline(); },
    players: (list) => {
      store.set({ players: list });
      const pid = pickPlayer(list);
      if (pid !== store.get().playerId) store.set({ playerId: pid });
    },
    queue: (q) => { if (q && q.id === app.queueId()) setQueue(q); },
    "queue-time": ({ queueId, elapsed }) => { if (queueId === app.queueId()) store.set({ time: { elapsed, at: Date.now() } }); },
    "queue-items": ({ queueId }) => {
      if (queueId !== app.queueId()) return;
      clearTimeout(itemsTimer);
      itemsTimer = setTimeout(() => loadQueueItems().catch(() => {}), 150);
    },
    favorite: ({ uri, data }) => {
      const fav = data && typeof data === "object" && "favorite" in data ? !!data.favorite : null;
      if (fav != null) app.patchFavorite(uri, fav);
      else if (store.get().detail?.uri === uri) client.trackDetail(store.get().detail).then((d) => store.set({ detail: d })).catch(() => {});
    },
    library: () => client.countTracks().then((n) => store.set({ trackCount: n })).catch(() => {}),
  };

  function connect() {
    if (client) {
      client.disconnect();
      for (const [ev, fn] of Object.entries(handlers)) client.removeEventListener(ev, fn.wrapped);
    }
    client = MOCK ? new MockClient({ state: params.get("state") || "", latency: Number(params.get("latency")) || undefined }) : new MusicAssistantClient({ url: conn.url, token: conn.token });
    for (const [ev, fn] of Object.entries(handlers)) { fn.wrapped = (e) => fn(e.detail); client.addEventListener(ev, fn.wrapped); }
    store.set({ queue: null, queueItems: [], detail: null, players: [], conn: { status: "connecting", attempt: 0 } });
    mount();
    client.connect();
  }

  store.subscribe((changed) => {
    if (changed.has("conn")) renderBanner();
    if (changed.has("playerId")) { store.set({ queue: null, queueItems: [], detail: null }); loadQueue(); }
    if (changed.has("view")) { renderView(); if (store.get().view === "playback") rightCard.focus?.(); }
    if (changed.has("view") || changed.has("queue") || changed.has("detail") || changed.has("quizHide")) renderMini();
  });

  // Theme and language changed in the dashboard (another tab): follow it.
  window.addEventListener("storage", (e) => {
    if (e.key === "theme-mode") applyTheme(e.newValue === "dark" ? "dark" : "light");
    if (e.key === "np-lang") { initLang(); mount(); }
  });
  // Library rows have a different height on phones: re-render when crossing the breakpoint.
  let wasPhone = isPhone();
  window.addEventListener("resize", () => { if (isPhone() !== wasPhone) { wasPhone = isPhone(); closePopover({ restoreFocus: false }); mount(); } });

  // Home Assistant (optional): avatar and ratings per HA user on all devices.
  function setupHa() {
    ha?.ws?.close();
    ha = null;
    if (MOCK && !(conn.haUrl && conn.haToken)) { store.set({ user: { name: "Alex Sample", picture: null }, haStatus: "mock" }); return; }
    if (!conn.haUrl || !conn.haToken) { ratings = new LocalRatingStore(); bpms = new LocalRatingStore(BPM_STORE.key, BPM_STORE); store.set({ user: config.userName ? { name: config.userName } : null, haStatus: "off" }); return; }
    ha = new HomeAssistant({ url: conn.haUrl, token: conn.haToken });
    ratings = new HaRatingStore(ha);
    bpms = new HaRatingStore(ha, BPM_STORE);
    store.set({ haStatus: "connecting" });
    ha.connect()
      .then((user) => store.set({ user, haStatus: "online" }))
      .catch((err) => store.set({ haStatus: "error", haError: err.message, user: config.userName ? { name: config.userName } : null }));
  }

  setupHa();
  connect();
}

start();
