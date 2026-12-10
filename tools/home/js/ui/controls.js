// The controls in a device's details (stage 4): switch, sliders (brightness, colour temperature, cover
// position, volume), colour, cover buttons, thermostat stepper and mode, scene, play/pause and
// hold-to-confirm for locks, garage doors and the alarm. What an entity offers comes from controlsFor();
// every change goes to HA via serviceFor() and the control shows HA's state, never its own guess: it is
// marked pending until the new state arrives, and a rejection shows the reason inline and as a toast.

import { h, icon } from "./dom.js";
import { t, num } from "../i18n.js";
import { toast } from "./popover.js";
import { controlsFor, serviceFor, WORDS } from "../ha/entities.js";

export const HOLD_MS = 1200;

export function renderControls(app, dev, ent, { setError }) {
  const id = dev.entity;
  const specs = controlsFor(id, ent);
  if (!specs.length) return null;

  async function send(ctl, value, el) {
    const call = serviceFor(id, ctl, value);
    if (!call) return;
    el?.setAttribute("data-pending", "");
    setError("");
    try {
      await app.ha.call(call.domain, call.service, call.data, id);
      setTimeout(() => el?.removeAttribute("data-pending"), 8000);   // HA accepted; normally the redraw clears it first
    } catch (err) {
      el?.removeAttribute("data-pending");
      const msg = t("Home Assistant rejected this: {message}", { message: err.message || err.code });
      setError(msg);
      toast(msg, { error: true });
    }
  }

  const slider = (ctl, key, label, { min = 0, max = 100, step = 1, fmt }) => {
    const out = h("span", { class: "hm-cval" }, fmt(ctl.value));
    const inp = h("input", { type: "range", class: "m-slider", min, max, step, value: ctl.value, "aria-label": label, dataset: { ctl: key } });
    const paint = () => { inp.style.setProperty("--v", `${((inp.value - min) / (max - min)) * 100}%`); out.textContent = fmt(Number(inp.value)); };
    paint();
    inp.addEventListener("input", paint);
    inp.addEventListener("change", () => send(ctl, Number(inp.value), inp));
    return h("label", { class: "hm-cfield" }, h("span", { class: "hm-chead" }, h("span", { class: "m-label" }, label), out), inp);
  };

  const parts = specs.map((ctl) => {
    switch (ctl.type) {
      case "toggle": {
        const sw = h("button", { type: "button", class: "m-switch", role: "switch", "aria-checked": String(ctl.on), "aria-label": t("Power"), dataset: { ctl: "toggle" },
          onclick: () => send(ctl, !ctl.on, sw) });
        return h("div", { class: "m-row hm-crow" }, h("span", {}, t("Power")), sw);
      }
      case "brightness": return slider(ctl, "brightness", t("Brightness"), { min: 0, max: 100, fmt: (v) => `${num(v)} %` });
      case "colorTemp": return slider(ctl, "ct", t("Colour Temperature"), { min: ctl.min, max: ctl.max, step: 50, fmt: (v) => `${num(v)} K` });
      case "position": return slider(ctl, "position", t("Position"), { fmt: (v) => (v === 0 ? t("Closed") : v === 100 ? t("Open") : `${num(v)} %`) });
      case "volume": return slider(ctl, "volume", t("Volume"), { fmt: (v) => `${num(v)} %` });
      case "color": {
        const inp = h("input", { type: "color", class: "hm-ccolor", value: ctl.value, "aria-label": t("Colour"), dataset: { ctl: "color" } });
        inp.addEventListener("change", () => send(ctl, inp.value, inp));
        return h("label", { class: "m-row hm-crow" }, h("span", {}, t("Colour")), inp);
      }
      case "coverButtons":
        return h("div", { class: "hm-cbtns", role: "group", "aria-label": t("Blind") },
          ctl.open ? h("button", { type: "button", class: "m-btn", "data-variant": "ghost", dataset: { ctl: "open" }, onclick: (e) => send(ctl, "open_cover", e.currentTarget) }, t("Up")) : null,
          ctl.stop ? h("button", { type: "button", class: "m-btn", "data-variant": "ghost", dataset: { ctl: "stop" }, onclick: (e) => send(ctl, "stop_cover", e.currentTarget) }, t("Stop")) : null,
          ctl.close ? h("button", { type: "button", class: "m-btn", "data-variant": "ghost", dataset: { ctl: "close" }, onclick: (e) => send(ctl, "close_cover", e.currentTarget) }, t("Down")) : null);
      case "target": {
        const val = h("output", { class: "hm-ctarget", "aria-live": "polite" }, `${num(ctl.value, 1)} °C`);
        const step = (dir) => (e) => send(ctl, ctl.value + dir * ctl.step, e.currentTarget);
        return h("div", { class: "m-row hm-crow" }, h("span", {}, t("Target Temperature")),
          h("div", { class: "hm-stepper" },
            h("button", { type: "button", class: "m-circle", "data-size": "xs", "aria-label": t("Lower"), dataset: { ctl: "down" }, disabled: ctl.value <= ctl.min || null, onclick: step(-1) }, icon("minus", { cls: "" })),
            val,
            h("button", { type: "button", class: "m-circle", "data-size": "xs", "aria-label": t("Higher"), dataset: { ctl: "up" }, disabled: ctl.value >= ctl.max || null, onclick: step(1) }, icon("plus", { cls: "" }))));
      }
      case "hvac":
        return h("div", { class: "m-seg hm-cseg", role: "group", "aria-label": t("Mode") },
          ctl.modes.map((m) => h("button", { type: "button", "aria-pressed": String(m === ctl.value), dataset: { ctl: `hvac-${m}` }, onclick: (e) => m !== ctl.value && send(ctl, m, e.currentTarget) }, t(WORDS[m] || m))));
      case "activate":
        return h("button", { type: "button", class: "m-btn", dataset: { ctl: "activate" }, onclick: (e) => send(ctl, null, e.currentTarget) }, t("Activate"));
      case "media":
        return h("button", { type: "button", class: "m-btn", "data-variant": "ghost", dataset: { ctl: "playpause" }, onclick: (e) => send(ctl, null, e.currentTarget) }, ctl.playing ? t("Pause") : t("Play"));
      case "hold":
        return h("div", { class: "hm-cbtns" }, ctl.actions.map((a) => holdButton(t(a.label), (el) => send(ctl, a.service, el), `hold-${a.service}`)));
      case "codeNeeded":
        return h("p", { class: "m-notice", "data-level": "warn" }, t("This needs a code. Use Home Assistant for it."));
      default: return null;
    }
  });
  return h("div", { class: "hm-controls" }, parts);
}

/** Hold-to-confirm: pointer or Space/Enter held for HOLD_MS runs act(el); letting go earlier cancels. */
export function holdButton(label, act, key) {
  const el = h("button", { type: "button", class: "m-hold", dataset: { ctl: key }, "aria-label": `${label}`, title: t("Press and hold") }, h("span", {}, label));
  el.style.setProperty("--hold-ms", `${HOLD_MS}ms`);
  let timer = 0;
  const start = () => {
    if (timer) return;
    el.setAttribute("data-holding", "");
    timer = setTimeout(() => { timer = 0; el.removeAttribute("data-holding"); act(el); }, HOLD_MS);
  };
  const stop = () => { if (!timer) return; clearTimeout(timer); timer = 0; el.removeAttribute("data-holding"); };
  el.addEventListener("pointerdown", (e) => { if (e.button === 0) { el.setPointerCapture?.(e.pointerId); start(); } });
  el.addEventListener("pointerup", stop);
  el.addEventListener("pointercancel", stop);
  el.addEventListener("lostpointercapture", stop);
  el.addEventListener("keydown", (e) => { if ((e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); start(); } else if (e.key === " " || e.key === "Enter") e.preventDefault(); });
  el.addEventListener("keyup", (e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); stop(); } });
  el.addEventListener("blur", stop);
  el.addEventListener("contextmenu", (e) => e.preventDefault());
  return el;
}
