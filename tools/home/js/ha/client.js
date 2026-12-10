// Home Assistant over its WebSocket API, with an exchangeable transport: the real WebSocket, or the fake
// HA server of ha/mock.js (?mock=1, demo, tests). Both speak the same messages, so the mock runs this code.
//
// Messages used (from the HA developer docs and the frontend's home-assistant-js-websocket; NOT verified
// against a real HA yet, see tools/home/CLAUDE.md):
//   ← auth_required  → auth {access_token}  ← auth_ok | auth_invalid {message}
//   → subscribe_entities  ← result, then events { a: {id: {s, a, lc, lu}}, c: {id: {"+": {…}, "-": {a: [keys]}}}, r: [ids] }
//   → call_service {domain, service, service_data, target: {entity_id}}  ← result {success, error: {code, message}}
//   → auth/current_user  ← {id, name, is_admin}
//   → config/area_registry/list  ← [{area_id, name, floor_id?}]
//   → config/entity_registry/list_for_display  ← {entities: [{ei, ai?, di?, en?, ic?, ec?, hb?}]}
//   → config/device_registry/list  ← [{id, area_id, name, name_by_user}]
//
// status: unconfigured | insecure | connecting | ready | auth | offline

import { serviceBase } from "../../../shared/net.js";

export class HaError extends Error { constructor(code, message) { super(message || code); this.code = code; } }

/** The real transport: a browser WebSocket. */
export const webSocketTransport = (url) => new WebSocket(url);

/**
 * createHaClient({ url, token, transport, onStatus(status, detail), onStates(changedIds|null) })
 * url: HA's address ("https://ha.example.ts.net" or a path on this origin like "/ha").
 */
export function createHaClient({ url, token, transport = webSocketTransport, onStatus = () => {}, onStates = () => {}, retryMs = [1000, 3000, 8000, 20000, 60000] }) {
  const states = new Map();          // entity_id → { state, attributes, last_changed, last_updated }
  let ws = null, id = 0, pending = new Map(), status = "connecting", tries = 0, timer = null, closed = false;
  let user = null, version = "";

  const setStatus = (s, detail) => { status = s; onStatus(s, detail); };

  function connect() {
    clearTimeout(timer);
    const base = serviceBase(url);
    if (!base) return setStatus("unconfigured");
    if (base.blocked) return setStatus("insecure");
    if (!token) return setStatus("auth", "No token");
    setStatus("connecting");
    let sock;
    try { sock = transport(`${base.ws}/api/websocket`); } catch { return retry(); }
    ws = sock;
    let authed = false;
    sock.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(typeof ev.data === "string" ? ev.data : String(ev.data)); } catch { return; }
      if (msg.type === "auth_required") return sock.send(JSON.stringify({ type: "auth", access_token: token }));
      if (msg.type === "auth_invalid") { closed = true; sock.close(); return setStatus("auth", msg.message); }
      if (msg.type === "auth_ok") { authed = true; tries = 0; version = msg.ha_version || ""; return ready(); }
      if (msg.type === "result") {
        const p = pending.get(msg.id);
        if (!p) return;
        if (!p.keep) pending.delete(msg.id);
        if (msg.success) p.resolve(msg.result); else p.reject(new HaError(msg.error?.code || "error", msg.error?.message));
        return;
      }
      if (msg.type === "event") pending.get(msg.id)?.onEvent?.(msg.event);
    };
    sock.onclose = () => {
      if (ws !== sock) return;
      for (const p of pending.values()) p.reject(new HaError("offline", "Connection closed"));
      pending = new Map();
      ws = null;
      if (closed) return;
      if (!authed && status === "auth") return;
      setStatus("offline");
      retry();
    };
    sock.onerror = () => { /* onclose follows */ };
  }

  function retry() {
    if (closed) return;
    const ms = retryMs[Math.min(tries++, retryMs.length - 1)];
    timer = setTimeout(connect, ms);
  }

  function send(msg, { keep = false, onEvent } = {}) {
    if (!ws || ws.readyState > 1) return Promise.reject(new HaError("offline", "Not connected"));
    const mid = ++id;
    return new Promise((resolve, reject) => {
      pending.set(mid, { resolve, reject, keep, onEvent });
      ws.send(JSON.stringify({ id: mid, ...msg }));
    });
  }

  async function ready() {
    states.clear();
    try {
      await send({ type: "subscribe_entities" }, { keep: true, onEvent: applyEntities });
      user = await send({ type: "auth/current_user" }).catch(() => null);
      setStatus("ready");
    } catch (err) { setStatus("offline", err.message); }
  }

  /** The compressed state format of subscribe_entities (full a, changes c with + and -, removals r). */
  function applyEntities(ev) {
    const changed = [];
    for (const [eid, x] of Object.entries(ev.a || {})) {
      states.set(eid, { state: x.s, attributes: x.a || {}, last_changed: x.lc, last_updated: x.lu ?? x.lc });
      changed.push(eid);
    }
    for (const [eid, d] of Object.entries(ev.c || {})) {
      const cur = states.get(eid);
      if (!cur) continue;
      const next = { ...cur, attributes: { ...cur.attributes } };
      const plus = d["+"] || {};
      if ("s" in plus) next.state = plus.s;
      if (plus.a) Object.assign(next.attributes, plus.a);
      if ("lc" in plus) { next.last_changed = plus.lc; next.last_updated = plus.lc; }
      if ("lu" in plus) next.last_updated = plus.lu;
      for (const k of d["-"]?.a || []) delete next.attributes[k];
      states.set(eid, next);
      changed.push(eid);
    }
    for (const eid of ev.r || []) { states.delete(eid); changed.push(eid); }
    onStates(changed);
  }

  return {
    connect() { closed = false; connect(); },
    close() { closed = true; clearTimeout(timer); ws?.close(); ws = null; },
    get status() { return status; },
    get user() { return user; },
    get version() { return version; },
    states,
    /** call_service; resolves when HA accepted it (the new state arrives as an event, never assumed). */
    call(domain, service, data = {}, entityId = null) {
      return send({ type: "call_service", domain, service, service_data: data, ...(entityId ? { target: { entity_id: entityId } } : {}) });
    },
    /** Areas, entities and devices for the entity list (grouped by area). */
    async registry() {
      const [areas, ents, devices] = await Promise.all([
        send({ type: "config/area_registry/list" }).catch(() => []),
        send({ type: "config/entity_registry/list_for_display" }).catch(() => ({ entities: [] })),
        send({ type: "config/device_registry/list" }).catch(() => []),
      ]);
      return normalizeRegistry(areas, ents, devices);
    },
  };
}

/** Registry answers → { areas: [{id, name}], entityArea: Map entity_id → area_id, names: Map entity_id → name } */
export function normalizeRegistry(areas, ents, devices) {
  const deviceArea = new Map((Array.isArray(devices) ? devices : []).map((d) => [d.id, d.area_id || null]));
  const entityArea = new Map(), names = new Map(), hidden = new Set();
  for (const e of ents?.entities || []) {
    if (!e?.ei) continue;
    entityArea.set(e.ei, e.ai || deviceArea.get(e.di) || null);
    if (e.en) names.set(e.ei, e.en);
    if (e.hb) hidden.add(e.ei);
  }
  return { areas: (Array.isArray(areas) ? areas : []).map((a) => ({ id: a.area_id, name: a.name })), entityArea, names, hidden };
}
