// Measure the tempo of what is playing through the device microphone: records a few
// seconds (AudioWorklet, raw PCM, no echo cancellation), resamples to 16 kHz and runs
// the Mp3MetaMaster tempo estimator. Music Assistant plays on the speakers, so the
// microphone is the only way the browser hears the music; the audio stays on the device.

import { estimateBpm, resampleTo16k } from "../model/bpm.js";
import { micSupported } from "./visualizer.js";

const WORKLET = "class MpRec extends AudioWorkletProcessor{process(i){const c=i[0]&&i[0][0];if(c)this.port.postMessage(c.slice(0));return true}}registerProcessor('mp-rec',MpRec)";

/**
 * → { bpm, confidence } (bpm 0 when nothing rhythmic was heard).
 * Errors: "insecure" (no secure context), "quiet" (the microphone heard almost nothing),
 * AbortError (signal), or the getUserMedia error.
 */
export async function measureBpm({ seconds = 20, onProgress, signal } = {}) {
  if (!micSupported() || !window.AudioWorkletNode) throw new Error("insecure");
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  const AC = window.AudioContext || window.webkitAudioContext;
  const ac = new AC();
  try {
    await ac.resume();
    const url = URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" }));
    try { await ac.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
    const node = new AudioWorkletNode(ac, "mp-rec");
    const mute = ac.createGain();
    mute.gain.value = 0;                       // keeps the node pulled without playing anything
    node.connect(mute).connect(ac.destination);
    const chunks = [];
    let n = 0;
    const need = Math.round(seconds * ac.sampleRate);
    await new Promise((resolve, reject) => {
      if (signal?.aborted) { reject(new DOMException("Aborted", "AbortError")); return; }
      signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
      node.port.onmessage = (e) => {
        chunks.push(e.data); n += e.data.length;
        onProgress?.(Math.min(1, n / need));
        if (n >= need) resolve();
      };
      ac.createMediaStreamSource(stream).connect(node);
    });
    node.port.onmessage = null;
    const pcm = new Float32Array(n);
    let o = 0, energy = 0;
    for (const c of chunks) { pcm.set(c, o); o += c.length; }
    for (let i = 0; i < pcm.length; i += 4) energy += pcm[i] * pcm[i];
    if (Math.sqrt(energy / (pcm.length / 4)) < 0.002) throw new Error("quiet");
    return estimateBpm(await resampleTo16k(pcm, ac.sampleRate), 16000);
  } finally {
    stream.getTracks().forEach((tr) => tr.stop());
    ac.close().catch(() => {});
  }
}
