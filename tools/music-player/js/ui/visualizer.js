// Fullscreen visualizer: a canvas with a pulsing core, a ring of bars and beat rings,
// coloured from the cover (or the accent tokens).
//
// Music Assistant plays on remote speakers, so the browser never gets the audio. Two
// beat sources are therefore offered and the UI says which one is active:
//   sim – a steady tempo derived from the track (phase from the playback position).
//         Looks rhythmic but is not synced to the actual beat.
//   mic – the device microphone through Web Audio (AnalyserNode, bass-energy beat
//         detection). Needs a secure context (HTTPS or localhost) and the user's
//         permission. The audio is analysed locally and never leaves the browser.

const BARS = 72;

/** True if this page may ask for the microphone at all. */
export function micSupported() {
  return !!(window.isSecureContext && navigator.mediaDevices?.getUserMedia && (window.AudioContext || window.webkitAudioContext));
}

/** Tempo for the simulated beat: steady per track, between 92 and 128 BPM. */
export function simBpm(key) {
  let h = 0;
  for (const ch of String(key || "")) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return 92 + (h % 37);
}

function parseColor(ctx, css, fallback) {
  ctx.fillStyle = fallback;
  ctx.fillStyle = css || fallback;   // invalid values are ignored by the canvas
  const v = ctx.fillStyle;
  if (v.startsWith("#")) {
    const n = parseInt(v.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const m = v.match(/[\d.]+/g);
  return m ? m.slice(0, 3).map(Number) : [255, 140, 40];
}
function col([r, g, b], a = 1) { return `rgb(${r | 0} ${g | 0} ${b | 0} / ${a})`; }
function mix(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{ position: () => number, playing: () => boolean, trackKey: () => string|null, reduced: () => boolean, onFrame?: () => void }} src
 */
export function createVisualizer(canvas, src) {
  const ctx = canvas.getContext("2d");
  let raf = 0;
  let running = false;
  let colors = null;            // [cssA, cssB] from the cover
  let pal = null;               // parsed { a, b, bg, text }
  let source = "sim";
  let mic = null;               // { stream, ac, an, freq, avg, last }
  let dim = false;              // karaoke text on top: quieter visuals
  let env = 0;                  // beat envelope 0..1
  let lastBeat = -1;            // sim: index of the last beat
  const rings = [];             // expanding rings spawned on beats
  const bars = new Float32Array(BARS);
  let w = 0, hgt = 0, dpr = 1;
  let t0 = performance.now();

  function readPalette() {
    const cs = getComputedStyle(canvas);
    const a = parseColor(ctx, colors?.[0] || cs.getPropertyValue("--accent-from").trim(), "#ffb547"); // lint-ok fallback only
    const b = parseColor(ctx, colors?.[1] || cs.getPropertyValue("--accent-to").trim(), "#ff7a1a");    // lint-ok fallback only
    const bg = parseColor(ctx, cs.getPropertyValue("--bg").trim(), "#263035");                          // lint-ok fallback only
    const text = parseColor(ctx, cs.getPropertyValue("--text").trim(), "#f2f4f5");                      // lint-ok fallback only
    pal = { a, b, bg, text };
  }

  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    w = canvas.clientWidth; hgt = canvas.clientHeight;
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(hgt * dpr));
  }
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);

  function beat(strength = 1) {
    env = Math.max(env, strength);
    if (!src.reduced()) rings.push({ r: 0, a: 0.55 * strength });
    if (rings.length > 8) rings.shift();
  }

  // ── beat sources ──
  function stepSim(now, dt) {
    const playing = src.playing();
    const bpm = simBpm(src.trackKey());
    const pos = src.position();
    const beats = (pos * bpm) / 60;
    const idx = Math.floor(beats);
    if (playing && idx !== lastBeat) { lastBeat = idx; beat(idx % 4 === 0 ? 1 : 0.7); }
    if (!playing) lastBeat = idx;
    // bars: smooth pseudo-spectrum, bass on the left of each half, lifted by the envelope
    const tm = now / 1000;
    for (let i = 0; i < BARS; i++) {
      const k = i / BARS;
      const band = Math.abs(Math.sin(k * Math.PI));           // mirror around the ring
      const base = playing ? 0.18 + 0.32 * (1 - band) : 0.06;
      const wob = playing ? 0.22 * (0.5 + 0.5 * Math.sin(tm * (2.1 + k * 5) + i * 1.7)) * (0.5 + 0.5 * Math.sin(tm * 0.7 + i)) : 0;
      const target = base + wob + env * (0.55 - 0.3 * band);
      bars[i] += (target - bars[i]) * Math.min(1, dt * 10);
    }
  }

  function stepMic(dt) {
    const { an, freq } = mic;
    an.getByteFrequencyData(freq);
    const hz = mic.ac.sampleRate / an.fftSize;
    const bassTo = Math.max(2, Math.round(150 / hz));
    let bass = 0;
    for (let i = 1; i <= bassTo; i++) bass += freq[i];
    bass /= bassTo * 255;
    mic.avg = mic.avg * 0.94 + bass * 0.06;
    const now = performance.now();
    if (bass > 0.12 && bass > mic.avg * 1.3 && now - mic.last > 260) { mic.last = now; beat(Math.min(1, 0.6 + (bass - mic.avg) * 3)); }
    // bars: log-spaced bands up to ~10 kHz, mirrored around the ring
    const half = BARS / 2;
    const maxBin = Math.min(freq.length - 1, Math.round(10000 / hz));
    for (let i = 0; i < half; i++) {
      const lo = Math.max(1, Math.round(Math.pow(maxBin, i / half)));
      const hi = Math.max(lo + 1, Math.round(Math.pow(maxBin, (i + 1) / half)));
      let s = 0;
      for (let j = lo; j < hi; j++) s += freq[j];
      const v = Math.min(1, (s / (hi - lo)) / 255 * 1.25);
      for (const idx of [i, BARS - 1 - i]) bars[idx] += (v - bars[idx]) * Math.min(1, dt * 14);
    }
  }

  // ── drawing ──
  function frame(now) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    const reduced = src.reduced();
    const dt = Math.min(0.1, (now - t0) / 1000);
    t0 = now;
    if (!pal) readPalette();
    if (source === "mic" && mic) stepMic(dt); else stepSim(now, dt);
    env *= Math.pow(reduced ? 0.4 : 0.02, dt);  // decay

    const { a, b, bg } = pal;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = col(bg);
    ctx.fillRect(0, 0, w, hgt);
    const cx = w / 2, cy = hgt * 0.4;
    const R = Math.min(w, hgt) * 0.15;
    const e = reduced ? env * 0.35 : env;

    // soft background bloom
    const bloom = ctx.createRadialGradient(cx, cy, R * 0.2, cx, cy, Math.max(w, hgt) * 0.75);
    bloom.addColorStop(0, col(mix(a, b, 0.5), 0.28 + e * 0.22));
    bloom.addColorStop(0.45, col(b, 0.08 + e * 0.06));
    bloom.addColorStop(1, col(bg, 0));
    ctx.fillStyle = bloom;
    ctx.fillRect(0, 0, w, hgt);

    // beat rings
    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i];
      r.r += dt * R * 2.4;
      r.a *= Math.pow(0.18, dt);
      if (r.a < 0.01) { rings.splice(i, 1); continue; }
      ctx.beginPath();
      ctx.arc(cx, cy, R * 1.25 + r.r, 0, Math.PI * 2);
      ctx.strokeStyle = col(a, r.a);
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // ring of bars
    const spin = reduced ? 0 : now / 24000;
    const inner = R * (1.18 + e * 0.08);
    const len = R;
    ctx.lineCap = "round";
    ctx.lineWidth = Math.max(2, (Math.PI * 2 * inner) / BARS * 0.42);
    for (let i = 0; i < BARS; i++) {
      const ang = (i / BARS) * Math.PI * 2 + spin - Math.PI / 2;
      const v = Math.max(0.04, Math.min(1, bars[i]));
      const x0 = cx + Math.cos(ang) * inner, y0 = cy + Math.sin(ang) * inner;
      const x1 = cx + Math.cos(ang) * (inner + len * v), y1 = cy + Math.sin(ang) * (inner + len * v);
      ctx.strokeStyle = col(mix(a, b, i / BARS < 0.5 ? (i / BARS) * 2 : 2 - (i / BARS) * 2), (0.55 + v * 0.45) * (dim ? 0.5 : 1));
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    }

    // pulsing core
    const rc = R * (1 + e * 0.12);
    const core = ctx.createLinearGradient(cx - rc, cy - rc, cx + rc, cy + rc);
    core.addColorStop(0, col(a));
    core.addColorStop(1, col(b));
    ctx.shadowColor = col(b, 0.6);
    ctx.shadowBlur = R * (0.4 + e * 0.6);
    ctx.globalAlpha = dim ? 0.22 : 1;
    ctx.beginPath(); ctx.arc(cx, cy, rc, 0, Math.PI * 2);
    ctx.fillStyle = core; ctx.fill();
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
    src.onFrame?.();
  }

  return {
    start() {
      if (running) return;
      running = true; t0 = performance.now(); resize();
      raf = requestAnimationFrame(frame);
    },
    stop() { running = false; cancelAnimationFrame(raf); },
    /** Cover colours [a, b] or null for the accent tokens. */
    setColors(c) { colors = c; pal = null; },
    /** Quieter visuals while karaoke text is shown on top. */
    setDim(v) { dim = !!v; },
    /** Re-read tokens (theme switch). */
    refresh() { pal = null; },
    get source() { return source; },
    /** Switch the beat source. Resolves to the source actually in use ("mic" can fail). */
    async setSource(kind) {
      if (kind === "mic" && !mic) {
        if (!micSupported()) { source = "sim"; throw new Error("insecure"); }
        const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
        const AC = window.AudioContext || window.webkitAudioContext;
        const ac = new AC();
        const an = ac.createAnalyser();
        an.fftSize = 1024;
        an.smoothingTimeConstant = 0.6;
        ac.createMediaStreamSource(stream).connect(an);   // analyser only, nothing is played back
        mic = { stream, ac, an, freq: new Uint8Array(an.frequencyBinCount), avg: 0.1, last: 0 };
      }
      if (kind !== "mic") this.releaseMic();
      source = kind === "mic" && mic ? "mic" : "sim";
      return source;
    },
    /** Stop the microphone (leaving the visualizer or fullscreen). */
    releaseMic() {
      if (!mic) return;
      mic.stream.getTracks().forEach((tr) => tr.stop());
      mic.ac.close().catch(() => {});
      mic = null;
      if (source === "mic") source = "sim";
    },
    destroy() { this.stop(); this.releaseMic(); ro.disconnect(); },
  };
}
