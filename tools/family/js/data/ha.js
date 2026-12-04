// Minimal Home Assistant WebSocket client (/api/websocket): who is signed in (name and
// person picture for the avatar). The token is the user's own long-lived token, entered
// in the tool and kept in this browser only. The family backend checks the same token
// against Home Assistant, so every change is logged under this Home Assistant user.

import { serviceBase } from "./net.js";

export class HomeAssistant {
  constructor({ url, token }) {
    this.base = serviceBase(url);
    this.token = token || "";
    this.user = null;
  }

  get configured() { return !!(this.base && this.token); }

  /** Connect, authenticate, read the current user { id, name, picture }, then close. */
  currentUser({ timeout = 8000 } = {}) {
    return new Promise((resolve, reject) => {
      if (!this.configured) return reject(new Error("Home Assistant is not set up"));
      if (this.base.blocked) return reject(new Error("HTTPS page cannot use an http Home Assistant URL"));
      let ws;
      try { ws = new WebSocket(`${this.base.ws}/api/websocket`); } catch (err) { return reject(err); }
      let id = 1, me = null, done = false;
      const finish = (err, val) => { if (done) return; done = true; clearTimeout(timer); try { ws.close(); } catch { /* closed */ } err ? reject(err) : resolve(val); };
      const timer = setTimeout(() => finish(new Error("Home Assistant did not answer")), timeout);
      ws.onerror = () => finish(new Error("Home Assistant Unreachable"));
      ws.onclose = () => finish(new Error("Home Assistant Unreachable"));
      ws.onmessage = (ev) => {
        let msg; try { msg = JSON.parse(ev.data); } catch { return; }
        if (msg.type === "auth_required") ws.send(JSON.stringify({ type: "auth", access_token: this.token }));
        else if (msg.type === "auth_invalid") finish(new Error("Token rejected"));
        else if (msg.type === "auth_ok") ws.send(JSON.stringify({ id: id++, type: "auth/current_user" }));
        else if (msg.type === "result" && msg.id === 1) {
          if (!msg.success) return finish(new Error(msg.error?.message || "Home Assistant error"));
          me = msg.result;
          ws.send(JSON.stringify({ id: id++, type: "get_states" }));
        } else if (msg.type === "result" && msg.id === 2) {
          let picture = null;
          const person = (msg.result || []).find((s) => s.entity_id.startsWith("person.") && s.attributes?.user_id === me.id);
          const pic = person?.attributes?.entity_picture;
          if (pic) picture = /^https?:/.test(pic) ? pic : `${this.base.http}${pic}`;
          this.user = { id: me.id, name: me.name, picture };
          finish(null, this.user);
        }
      };
    });
  }
}
