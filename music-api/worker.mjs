// Worker thread for the long, CPU-heavy jobs, so the server keeps answering while a file
// is analysed (pattern from Mp3MetaMaster lib/worker.js + lib/jobs.js). One worker per
// job kind; the Whisper model stays loaded between runs.
//   bpm        ffmpeg → 16 kHz mono → estimateBpm (tools/music-player/js/model/bpm.js, the
//              same estimator the browser uses for the microphone)
//   transcribe ffmpeg → 16 kHz mono → Whisper (transformers.js, optional dependency) →
//              word timestamps; progress messages { stage, pct } while the model downloads

import { parentPort } from "node:worker_threads";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { estimateBpm } from "../tools/music-player/js/model/bpm.js";

const MODELS = { tiny: "Xenova/whisper-tiny", base: "Xenova/whisper-base", small: "Xenova/whisper-small" };
const here = path.dirname(fileURLToPath(import.meta.url));

/** Decode any audio file to mono 16 kHz float PCM with ffmpeg. */
export function decode16k(file, signal) {
  return new Promise((resolve, reject) => {
    const ff = spawn(process.env.MUSIC_FFMPEG || "ffmpeg", ["-v", "error", "-nostdin", "-i", file, "-map", "0:a:0", "-ac", "1", "-ar", "16000", "-f", "f32le", "pipe:1"], { stdio: ["ignore", "pipe", "pipe"] });
    const chunks = []; let err = "";
    ff.stdout.on("data", (c) => chunks.push(c));
    ff.stderr.on("data", (c) => { err += c; if (err.length > 2000) err = err.slice(-2000); });
    ff.on("error", (e) => reject(new Error(e.code === "ENOENT" ? "ffmpeg is not installed" : e.message)));
    signal?.addEventListener("abort", () => ff.kill("SIGKILL"), { once: true });
    ff.on("close", (code) => {
      if (signal?.aborted) return reject(new Error("cancelled"));
      if (code !== 0) return reject(new Error(`Could not decode the file (${err.trim().split("\n").pop() || code})`));
      const buf = Buffer.concat(chunks);
      resolve(new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.length / 4)).slice());
    });
  });
}

const pipelines = new Map();
async function transcriber(size, progress) {
  const id = MODELS[size] || MODELS.base;
  if (!pipelines.has(id)) {
    const p = (async () => {
      let tf;
      try { tf = await import("@huggingface/transformers"); }
      catch { throw Object.assign(new Error("AI Sync is not installed in this container"), { code: "no-whisper" }); }
      tf.env.cacheDir = process.env.MUSIC_MODEL_DIR || path.join(here, "..", "music-data", "models");
      tf.env.allowLocalModels = false;
      const pct = new Map();
      const pipe = await tf.pipeline("automatic-speech-recognition", id, {
        device: "cpu",
        progress_callback: (ev) => {
          if (ev.status !== "progress") return;
          pct.set(ev.file, ev.progress || 0);
          const all = [...pct.values()];
          progress({ stage: "model", pct: Math.round(all.reduce((a, b) => a + b, 0) / all.length) });
        },
      }).catch((err) => {
        throw Object.assign(new Error(`The speech model could not be loaded (${err.message})`), { code: "model-download" });
      });
      // transformers.js throws "token_ids must be a non-empty array" when a chunk starts with
      // a timestamp token (routine in music); an empty piece should decode to "" (MMM fix).
      const base = Object.getPrototypeOf(Object.getPrototypeOf(pipe.tokenizer));
      if (base && !base.__mpEmpty && typeof base.decode === "function") {
        const orig = base.decode;
        base.decode = function decode(ids, ...rest) { return Array.isArray(ids) && !ids.length ? "" : orig.call(this, ids, ...rest); };
        base.__mpEmpty = true;
      }
      return pipe;
    })();
    p.catch(() => pipelines.delete(id));
    pipelines.set(id, p);
  }
  return pipelines.get(id);
}

const handlers = {
  async bpm({ file }, signal) {
    const pcm = await decode16k(file, signal);
    return estimateBpm(pcm, 16000);
  },
  async transcribe({ file, model, language }, signal, progress) {
    progress({ stage: "decode" });
    const pcm = await decode16k(file, signal);
    progress({ stage: "model" });
    const pipe = await transcriber(model, progress);
    if (signal.aborted) throw new Error("cancelled");
    progress({ stage: "transcribe", duration: pcm.length / 16000 });
    const out = await pipe(pcm, {
      streamer: { put: () => { if (signal.aborted) throw new Error("cancelled"); }, end: () => {} },
      return_timestamps: "word", chunk_length_s: 30, stride_length_s: 5, batch_size: 1, task: "transcribe",
      ...(language ? { language } : {}),
    });
    return (out.chunks || []).filter((c) => c.text?.trim()).map((c) => ({ word: c.text.trim(), start: c.timestamp[0], end: c.timestamp[1] ?? c.timestamp[0] }));
  },
};

const running = new Map();
parentPort?.on("message", async ({ id, type, args, cancel }) => {
  if (cancel != null) { running.get(cancel)?.abort(); return; }
  const ac = new AbortController();
  running.set(id, ac);
  try {
    const result = await handlers[type](args, ac.signal, (p) => parentPort.postMessage({ id, progress: p }));
    parentPort.postMessage({ id, result });
  } catch (err) {
    parentPort.postMessage({ id, error: ac.signal.aborted ? "cancelled" : err.message || String(err), code: err.code });
  } finally { running.delete(id); }
});
