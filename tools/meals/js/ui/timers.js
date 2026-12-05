// Kitchen timers: started from the cooking mode (step time or a time found in the step text),
// they keep running on every page of the tool and are shown as chips at the bottom (m-timer).
// When one ends: a short tone (Web Audio, no file), vibration where the device has it, a
// screen-reader announcement and a toast. Accent colour only: red is for real errors.
// Timers live in this page; a reload ends them.

import { h, icon, clear, announce } from "./dom.js";
import { toast } from "./popover.js";
import { t } from "../i18n.js";

const fmt = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
  const p = (n) => String(n).padStart(2, "0");
  return hh ? `${hh}:${p(mm)}:${p(ss)}` : `${mm}:${p(ss)}`;
};

let audio = null;
function beep() {
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === "suspended") audio.resume();
    const now = audio.currentTime;
    for (let i = 0; i < 3; i++) {
      const o = audio.createOscillator(), g = audio.createGain();
      o.type = "sine"; o.frequency.value = 880;
      g.gain.setValueAtTime(0.0001, now + i * 0.45);
      g.gain.exponentialRampToValueAtTime(0.25, now + i * 0.45 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.45 + 0.3);
      o.connect(g).connect(audio.destination);
      o.start(now + i * 0.45); o.stop(now + i * 0.45 + 0.32);
    }
  } catch { /* no audio */ }
}

export function createTimers(root) {
  const list = [];
  let tick = null, n = 0;
  const listeners = new Set();
  root.classList.add("ml-timers");
  root.setAttribute("aria-label", t("Timers"));
  root.setAttribute("role", "region");

  const left = (x) => (x.paused ? x.left : x.end - Date.now());

  function start(label, minutes) {
    // the same timer twice (step button pressed again) restarts nothing: it is already running
    const same = list.find((x) => x.label === label && x.total === minutes * 60000 && !x.done);
    if (same) { flash(same); return same; }
    audio ||= (() => { try { return new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; } })(); // unlock on the click
    const x = { id: ++n, label, total: minutes * 60000, end: Date.now() + minutes * 60000, paused: false, left: 0, done: false };
    list.push(x);
    announce(t("Timer started: {label}, {time}", { label, time: fmt(x.total) }));
    run(); render();
    return x;
  }
  function flash(x) { const el = root.querySelector(`[data-id="${x.id}"]`); el?.animate?.([{ transform: "scale(1.06)" }, { transform: "none" }], { duration: 250 }); }
  function toggle(x) {
    if (x.done) return;
    if (x.paused) { x.end = Date.now() + x.left; x.paused = false; } else { x.left = x.end - Date.now(); x.paused = true; }
    run(); render();
  }
  function addMinute(x) {
    if (x.done) { x.done = false; x.end = Date.now() + 60000; x.paused = false; }
    else if (x.paused) x.left += 60000; else x.end += 60000;
    run(); render();
  }
  function remove(x) { list.splice(list.indexOf(x), 1); render(); }
  function finish(x) {
    x.done = true;
    beep();
    navigator.vibrate?.([300, 150, 300, 150, 300]);
    announce(t("Timer done: {label}", { label: x.label }));
    toast(t("Timer done: {label}", { label: x.label }));
  }
  function run() {
    if (tick || !list.some((x) => !x.done && !x.paused)) return;
    tick = setInterval(() => {
      for (const x of list) if (!x.done && !x.paused && x.end <= Date.now()) finish(x);
      update();
      if (!list.some((x) => !x.done && !x.paused)) { clearInterval(tick); tick = null; }
    }, 250);
  }
  function update() {
    for (const x of list) {
      const el = root.querySelector(`[data-id="${x.id}"] .m-timer-time`);
      if (el) el.textContent = x.done ? t("Done") : fmt(left(x));
      const chip = root.querySelector(`[data-id="${x.id}"]`);
      if (chip && x.done && !chip.hasAttribute("data-done")) render();
    }
  }
  function render() {
    root.hidden = !list.length;
    clear(root, list.map((x) => h("div", { class: "m-timer", "data-id": x.id, "data-done": x.done ? "" : null, "data-paused": x.paused ? "" : null },
      icon("timer", { cls: "" }),
      h("span", { class: "m-timer-label" }, x.label),
      h("b", { class: "m-timer-time", "aria-live": x.done ? "assertive" : "off" }, x.done ? t("Done") : fmt(left(x))),
      x.done ? null : h("button", { type: "button", "aria-label": x.paused ? t("Continue {label}", { label: x.label }) : t("Pause {label}", { label: x.label }), title: x.paused ? t("Continue") : t("Pause"), onclick: () => toggle(x) }, icon(x.paused ? "play" : "pause", { cls: "" })),
      h("button", { type: "button", "aria-label": t("One More Minute for {label}", { label: x.label }), title: t("One More Minute"), onclick: () => addMinute(x) }, h("span", { class: "m-timer-plus" }, "+1")),
      h("button", { type: "button", "aria-label": t("Remove Timer {label}", { label: x.label }), title: t("Remove Timer"), onclick: () => remove(x) }, icon("x", { cls: "" })))));
    for (const fn of listeners) fn(list);
  }
  render();
  return {
    start, get list() { return list; },
    running: () => list.filter((x) => !x.done).length,
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    relabel() { root.setAttribute("aria-label", t("Timers")); render(); },
  };
}
