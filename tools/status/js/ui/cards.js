// The banner and the four source cards. Colors: green dot = online, yellow = slow, red = offline
// (always with the word next to it); accent orange only marks what needs a look (data-hot).
import { h, icon } from "./dom.js";
import { beatStrip, sparkline } from "./charts.js";
import { t, tn, num, ago } from "../i18n.js";
import { summarize } from "../data/normalize.js";

// Brand names of the services are never translated.
const SOURCE = { kuma: "Uptime Kuma", speed: "Speedtest Tracker", wud: "What's Up Docker", dns: "AdGuard Home" };
const WORD = { up: () => t("Online"), slow: () => t("Slow"), down: () => t("Offline"), paused: () => t("Paused"), unknown: () => t("No Data") };
const LEVEL = { up: "ok", slow: "warn", down: "error", paused: "none", unknown: "none" };

const stateChip = (s) => h("span", { class: "st-state", dataset: { s } }, h("i"), WORD[s]());

// ── banner ──────────────────────────────────────────────────────────────────
export function renderBanner(results, { loading }) {
  const states = Object.values(results).map((r) => r.state);
  const sum = summarize(results);
  let level = "ok", text, sub = "";
  if (states.every((s) => s === "loading")) { level = "none"; text = t("Checking…"); }
  else if (states.every((s) => s === "unconfigured")) { level = "none"; text = t("Nothing Is Set Up Yet"); }
  else if (sum.down.length) { level = "error"; text = tn(sum.down.length, "{n} Service Offline", "{n} Services Offline"); sub = names(sum.down); }
  else if (sum.slow.length) { level = "warn"; text = tn(sum.slow.length, "{n} Service Slow", "{n} Services Slow"); sub = names(sum.slow); }
  else if (sum.missing) { level = "warn"; text = t("Some Sources Are Not Reachable"); }
  else text = t("All Systems Running");
  return h("section", { class: "st-banner", dataset: { level }, "aria-live": "polite" },
    h("span", { class: "st-bdot", "aria-hidden": "true" }),
    h("div", { class: "st-btext" }, h("b", { text }), sub ? h("span", { text: sub }) : null),
    sum.updates ? h("span", { class: "st-bchip", text: tn(sum.updates, "{n} Update Available", "{n} Updates Available") }) : null,
    loading && !states.every((s) => s === "loading") ? h("span", { class: "st-bsync", text: t("Refreshing…") }) : null);
}
const names = (list) => list.slice(0, 3).map((m) => m.name).join(", ") + (list.length > 3 ? ` +${list.length - 3}` : "");

// ── card frame and per-source states ────────────────────────────────────────
function card(id, title, r, ctx, body) {
  const openable = ctx.urls[id] && !ctx.mock;
  return h("article", { class: `m-card st-card st-card-${id}`, dataset: { source: id, state: r.state } },
    h("header", { class: "st-cardhead" },
      h("div", { class: "st-cardtitles" }, h("h2", { class: "st-cardtitle", text: title }), h("span", { class: "st-source", text: SOURCE[id] })),
      openable ? h("a", { class: "m-circle st-open", href: ctx.urls[id], target: "_blank", rel: "noreferrer", "aria-label": t("Open {name}", { name: SOURCE[id] }), title: t("Open {name}", { name: SOURCE[id] }) }, icon("external", { cls: "" })) : null),
    h("div", { class: "st-cardbody" }, r.state === "ok" ? body() : stateBody(id, r, ctx)));
}

function stateBody(id, r, ctx) {
  const name = SOURCE[id];
  if (r.state === "loading") return h("div", { class: "st-skels", "aria-busy": "true" }, [90, 70, 80].map((w) => h("span", { class: "m-skel st-skel", style: { width: `${w}%` } })));
  if (r.state === "unconfigured") return h("div", { class: "st-setup" }, h("p", { class: "m-notice", text: t("Not set up yet.") }), h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: ctx.openSetup, text: t("Set Up") }));
  const msg = {
    offline: [t("Can't reach {name}. Check the address, the network and CORS.", { name }), "error"],
    auth: [t("Sign-in to {name} failed. Check the key or password.", { name }), "warn"],
    insecure: [t("This page uses https, the address of {name} uses http. Use an https address or a reverse proxy path.", { name }), "warn"],
    error: [t("{name} answered with something unexpected.", { name }), "error"],
  }[r.state] || [t("{name} answered with something unexpected.", { name }), "error"];
  return h("div", { class: "st-setup" }, h("p", { class: "m-notice", dataset: { level: msg[1] }, text: msg[0] }), h("button", { type: "button", class: "m-btn", "data-variant": "ghost", onclick: ctx.openSetup, text: t("Check Connection") }));
}

const empty = (text) => h("p", { class: "st-empty", text });
const kpi = (value, label, hot) => h("div", { class: "m-kpi", "data-hot": hot ? "" : null }, h("b", { text: value }), h("span", { text: label }));

// ── Services (Uptime Kuma) ─────────────────────────────────────────────────
export function servicesCard(r, ctx) {
  return card("kuma", t("Services"), r, ctx, () => {
    const list = r.data.monitors;
    if (!list.length) return empty(t("No monitors on this status page yet."));
    const online = list.filter((m) => m.status === "up").length;
    return h("div", {},
      h("p", { class: "st-count", text: t("{up} of {all} Online", { up: num(online), all: num(list.length) }) }),
      h("ul", { class: "st-monitors" }, list.map((m) => h("li", { class: "st-monitor", dataset: { s: m.status, level: LEVEL[m.status] } },
        h("div", { class: "st-mname" }, h("b", { text: m.name }), m.group ? h("span", { text: m.group }) : null),
        stateChip(m.status),
        h("span", { class: "st-mstat", text: [m.uptime != null ? `${num(m.uptime * 100, 1)} %` : "", m.ping != null ? `${num(m.ping)} ms` : ""].filter(Boolean).join(" · ") }),
        beatStrip(m.beats)))));
  });
}

// ── Internet speed (Speedtest Tracker) ─────────────────────────────────────
export function speedCard(r, ctx) {
  return card("speed", t("Internet Speed"), r, ctx, () => {
    const { latest, history } = r.data;
    if (!latest) return empty(t("No speed test results yet."));
    const dl = history.map((x) => x.down);
    return h("div", { class: "st-speed" },
      h("div", { class: "m-kpis" }, kpi(num(latest.down, 0), t("Download Mbit/s")), kpi(num(latest.up, 0), t("Upload Mbit/s")), kpi(latest.ping != null ? num(latest.ping, 0) : "–", t("Ping ms"))),
      dl.length > 1 ? h("figure", { class: "st-fig" }, sparkline(dl, t("Download, last {n} tests", { n: num(dl.length) })), h("figcaption", { text: t("Download, last {n} tests", { n: num(dl.length) }) })) : null,
      h("p", { class: "st-note", text: t("Last test {when}", { when: ago(latest.at) }) }));
  });
}

// ── Updates (What's Up Docker) ─────────────────────────────────────────────
const MAX_UPDATES = 6;
export function updatesCard(r, ctx) {
  return card("wud", t("Updates"), r, ctx, () => {
    const { containers, outdated } = r.data;
    if (!containers.length) return empty(t("No containers found."));
    const old = containers.filter((c) => c.outdated);
    return h("div", {},
      h("div", { class: "m-kpis" }, kpi(num(outdated), t("Updates"), outdated > 0), kpi(num(containers.length - outdated), t("Up to Date"))),
      old.length ? h("ul", { class: "st-updates" }, old.slice(0, MAX_UPDATES).map((c) => h("li", {}, h("b", { text: c.name }), h("span", { text: `${c.current} → ${c.latest || "?"}` }))))
        : h("p", { class: "st-note", text: t("Everything is up to date.") }),
      old.length > MAX_UPDATES ? h("p", { class: "st-note", text: t("and {n} more", { n: num(old.length - MAX_UPDATES) }) }) : null);
  });
}

// ── DNS (AdGuard Home) ─────────────────────────────────────────────────────
export function dnsCard(r, ctx) {
  return card("dns", t("DNS"), r, ctx, () => {
    const d = r.data;
    if (!d.queries) return empty(t("No DNS queries yet."));
    const pct = Math.round(d.blockedShare * 1000) / 10;
    return h("div", {},
      h("div", { class: "m-kpis" }, kpi(num(d.queries), t("Queries")), kpi(num(d.blocked), t("Blocked")), kpi(`${num(d.avgMs)} ms`, t("Avg Time"))),
      share(pct),
      h("p", { class: "st-note", text: t("{pct} % blocked", { pct: num(pct, 1) }) }));
  });
}

/** Thin bar showing the blocked share; the width comes from the custom property --p (set via setProperty). */
function share(pct) {
  const bar = h("div", { class: "st-share", role: "img", "aria-label": t("{pct} % blocked", { pct: num(pct, 1) }) }, h("i"));
  bar.style.setProperty("--p", `${Math.min(100, Math.max(0, pct))}%`);
  return bar;
}
