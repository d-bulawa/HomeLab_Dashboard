// Entry point: picks the transport (the health backend, or the fake one with ?mock=1 / config "demo"),
// loads the data, draws the current tab (#overview, #coach, #achievements) and refreshes every 15 minutes.

import { initLang, initTheme, applyTheme } from "./i18n.js";
import * as S from "./settings.js";
import { createStore } from "./store.js";
import { VERSION } from "./version.js";
import { createClient, loadAll } from "./data/api.js";
import { createMockTransport, MOCK_CONFIG } from "./data/mock.js";
import { h, clear } from "./ui/dom.js";
import { closePopover } from "./ui/popover.js";
import { mountHeader, TABS } from "./ui/header.js";
import { openProfile } from "./ui/profile.js";
import { overviewTab } from "./ui/overview.js";
import { coachTab } from "./ui/coach.js";
import { achievementsTab } from "./ui/achievements.js";

const params = new URLSearchParams(location.search);
const MOCK_PARAM = params.get("mock") === "1";
const REFRESH_MS = 15 * 60_000;
const tabFromHash = () => { const id = location.hash.slice(1); return TABS.some(([t]) => t === id) ? id : "overview"; };

async function loadConfig() {
  if (MOCK_PARAM) return {};
  try {
    const res = await fetch("./config.json", { cache: "no-store" });
    return res.ok ? await res.json() : {};
  } catch { return {}; }
}

async function start() {
  initLang();
  initTheme();
  document.body.append(h("div", { class: "hl-verbadge", "aria-hidden": "true", title: `Mace Health ${VERSION}` }, `v${VERSION}`));
  const config = await loadConfig();
  const mock = MOCK_PARAM || config.demo === true;
  const fake = mock ? createMockTransport({ state: params.get("state") || "" }) : null;
  const store = createStore({ result: { state: "loading" }, loading: true, updatedAt: null, tab: tabFromHash() });
  const root = document.getElementById("app");
  let headerRef = null, unsubRender = null;

  const client = () => (mock ? createClient(MOCK_CONFIG, { transport: fake.transport, timeoutMs: Infinity }) : createClient(S.apiConfig(config)));
  let run = 0;
  const app = {
    store, config, mock,
    remount: () => mount(),
    async refresh() {
      const mine = ++run;
      store.set({ loading: true });
      const result = await loadAll(client());
      if (mine !== run) return;
      store.set({ result, loading: false, updatedAt: new Date() });
    },
  };

  const ctx = {
    now: () => Date.now(),
    client,
    llm: () => store.get().result.state === "ok" && store.get().result.data.llm,
    togglePin: (a) => S.togglePin(a),
    openSetup: () => openProfile(app, document.querySelector(".m-avatar")),
  };

  function mount() {
    closePopover({ restoreFocus: false });
    headerRef?.destroy();
    unsubRender?.();
    document.title = "Mace Health";
    const header = h("header", { class: "m-header hl-header" });
    const main = h("main", { class: "hl-main", tabindex: "-1" });
    clear(root, header, main);
    headerRef = mountHeader(app, header);

    function render() {
      const { result, tab } = store.get();
      const view = tab === "coach" ? coachTab(result, ctx) : tab === "achievements" ? achievementsTab(result, ctx) : overviewTab(result, ctx);
      main.dataset.tab = tab;
      clear(main, view);
    }
    unsubRender = store.subscribe((changed) => {
      if (changed.has("tab")) { render(); window.scrollTo({ top: 0 }); return; }
      // The coach form keeps its input: only redraw it when the data really changed.
      if (changed.has("result")) render();
    });
    render();
  }

  window.addEventListener("hashchange", () => store.set({ tab: tabFromHash() }));
  window.addEventListener("storage", (e) => {
    if (e.key === "theme-mode") applyTheme(e.newValue === "dark" ? "dark" : "light");
    if (e.key === "np-lang") { initLang(); mount(); }
  });
  setInterval(() => { if (!document.hidden) app.refresh(); }, REFRESH_MS);
  document.addEventListener("visibilitychange", () => {
    const at = store.get().updatedAt;
    if (!document.hidden && (!at || Date.now() - at.getTime() > REFRESH_MS)) app.refresh();
  });

  mount();
  app.refresh();
}

start();
