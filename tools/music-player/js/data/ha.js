// Minimal Home Assistant WebSocket client (/api/websocket) for two things the
// Music Assistant API cannot do: the user's avatar (person entity picture) and
// per-user data that follows the user across devices (frontend user data,
// stored by Home Assistant per user). The token decides which HA user this is.

import { serviceBase } from "./net.js";

export class HomeAssistant extends EventTarget {
  constructor({ url, token }) {
    super();
    this.base = serviceBase(url);
    this.token = token || "";
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.subs = new Map();
    this.ready = null;
    this.user = null;
  }

  get configured() { return !!(this.base && this.token); }

  /** Connect and authenticate once; resolves the current user { id, name, picture }. */
  connect() {
    if (this.ready) return this.ready;
    this.ready = new Promise((resolve, reject) => {
      if (!this.configured) return reject(new Error("Home Assistant is not set up"));
      if (this.base.blocked) return reject(new Error("HTTPS page cannot use an http Home Assistant URL"));
      const ws = new WebSocket(`${this.base.ws}/api/websocket`);
      this.ws = ws;
      ws.onmessage = async (ev) => {
        let msg; try { msg = JSON.parse(ev.data); } catch { return; }
        if (msg.type === "auth_required") ws.send(JSON.stringify({ type: "auth", access_token: this.token }));
        else if (msg.type === "auth_invalid") { reject(new Error(msg.message || "Token rejected")); ws.close(); }
        else if (msg.type === "auth_ok") {
          try { resolve(await this._loadUser()); } catch (err) { reject(err); }
        } else if (msg.type === "result") {
          const p = this.pending.get(msg.id);
          if (!p) return;
          this.pending.delete(msg.id);
          if (msg.success) p.resolve(msg.result); else p.reject(new Error(msg.error?.message || "Home Assistant error"));
        } else if (msg.type === "event") this.subs.get(msg.id)?.(msg.event);
      };
      ws.onclose = () => {
        for (const p of this.pending.values()) p.reject(new Error("Connection lost"));
        this.pending.clear();
        this.subs.clear();
        reject(new Error("Home Assistant unreachable"));
        // reconnect lazily on the next call
        this.ready = null;
        this.dispatchEvent(new CustomEvent("closed"));
      };
    });
    this.ready.catch(() => { this.ready = null; });
    return this.ready;
  }

  call(type, args = {}) {
    return new Promise((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== 1) return reject(new Error("Not connected"));
      const id = this.nextId++;
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, type, ...args }));
    });
  }

  /** Subscribe to a message type; fn receives each event. Resolves when active. */
  async subscribe(type, args, fn) {
    const id = this.nextId;
    this.subs.set(id, fn);
    try { await this.call(type, args); } catch (err) { this.subs.delete(id); throw err; }
  }

  async _loadUser() {
    const me = await this.call("auth/current_user");
    let picture = null;
    try {
      const states = await this.call("get_states");
      const person = states.find((s) => s.entity_id.startsWith("person.") && s.attributes?.user_id === me.id);
      const pic = person?.attributes?.entity_picture;
      if (pic) picture = /^https?:/.test(pic) ? pic : `${this.base.http}${pic}`;
    } catch { /* no picture */ }
    this.user = { id: me.id, name: me.name, picture };
    return this.user;
  }

  // Per-user storage: frontend/get_user_data and set_user_data (one JSON value per key).
  async getUserData(key) { await this.connect(); return (await this.call("frontend/get_user_data", { key }))?.value ?? null; }
  async setUserData(key, value) { await this.connect(); await this.call("frontend/set_user_data", { key, value }); }
  /** Live updates of a key from other devices (newer Home Assistant versions). */
  async watchUserData(key, fn) { await this.connect(); await this.subscribe("frontend/subscribe_user_data", { key }, (ev) => fn(ev?.value ?? null)); }
}
