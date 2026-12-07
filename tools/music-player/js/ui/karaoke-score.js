// Karaoke score: rates singing along with the synced lyrics from what this device's
// microphone hears. Two parts, both honest approximations:
//  - Voice: share of each lyric line during which a pitched voice-range sound (80–1000 Hz,
//    autocorrelation) is loud enough. It cannot tell the singer from the speakers.
//  - Words: speech recognition (browser service) of what was sung, matched per line with
//    wordHit(). Optional; without it the score is the voice part alone.
// Score = 40 % voice + 60 % words (or 100 % voice), averaged over the lines sung through.

import { micSupported } from "./visualizer.js";
import { listenContinuous, speechSupported } from "./speech.js";
import { wordHit } from "../model/match.js";

export const scoreSupported = micSupported;

const STEP_MS = 100;      // pitch sample interval
const GRACE = 2.5;        // seconds after a line in which its words may still be recognised

/** Autocorrelation pitch (Hz) of a time-domain frame, or 0 if unvoiced. */
export function detectPitch(buf, rate) {
  let rms = 0;
  for (let i = 0; i < buf.length; i++) rms += buf[i] * buf[i];
  rms = Math.sqrt(rms / buf.length);
  if (rms < 0.012) return { hz: 0, rms };
  const minLag = Math.floor(rate / 1000), maxLag = Math.min(Math.floor(rate / 80), buf.length >> 1);
  let best = 0, bestLag = 0, e0 = 0;
  for (let i = 0; i < buf.length - maxLag; i++) e0 += buf[i] * buf[i];
  for (let lag = minLag; lag <= maxLag; lag++) {
    let c = 0, e1 = 0;
    for (let i = 0; i < buf.length - maxLag; i++) { c += buf[i] * buf[i + lag]; e1 += buf[i + lag] * buf[i + lag]; }
    const r = c / Math.sqrt(e0 * e1 || 1);
    if (r > best) { best = r; bestLag = lag; }
  }
  return { hz: best > 0.6 && bestLag ? rate / bestLag : 0, rms };
}

/** Score lines from samples [{sec, voiced}] and phrases [{sec, text}]; pure, for tests. */
export function scoreLines(lines, samples, phrases, { withWords = true, upTo = Infinity } = {}) {
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (!ln.text?.trim()) continue;
    const end = Math.min(lines[i + 1]?.time ?? ln.time + 5, ln.time + 10);
    if (end + (withWords ? GRACE : 0) > upTo) break;
    const inLine = samples.filter((s) => s.sec >= ln.time && s.sec < end);
    if (inLine.length < ((end - ln.time) * 1000 / STEP_MS) * 0.5) continue;   // skipped or seeked past
    // Singing rarely fills a whole line: 60 % voiced time counts as full marks.
    const voice = Math.min(1, inLine.filter((s) => s.voiced).length / inLine.length / 0.6);
    const heard = phrases.filter((p) => p.sec >= ln.time && p.sec < end + GRACE).map((p) => p.text).join(" ");
    const words = withWords ? wordHit(heard, ln.text) : null;
    out.push({ i, voice, words, score: withWords ? 0.4 * voice + 0.6 * words : voice });
  }
  const avg = (k) => (out.length ? out.reduce((a, l) => a + l[k], 0) / out.length : 0);
  return { lines: out, count: out.length, score: Math.round(100 * avg("score")), voice: Math.round(100 * avg("voice")), words: withWords ? Math.round(100 * avg("words")) : null };
}

/**
 * Start scoring one track. `position()` is the track time in seconds, `playing()` whether
 * it runs. Resolves once the microphone is open; rejects with "insecure" or the
 * getUserMedia error. `onLevel(voiced)` fires per sample (for a live indicator).
 */
export async function startScorer({ lines, position, playing, lang, useSpeech = true, onLevel, onSpeechError }) {
  if (!micSupported()) throw new Error("insecure");
  // Echo cancellation only removes sound this browser plays, not the speakers; noise
  // suppression helps against steady room noise.
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  const AC = window.AudioContext || window.webkitAudioContext;
  const ac = new AC();
  const an = ac.createAnalyser();
  an.fftSize = 2048;
  ac.createMediaStreamSource(stream).connect(an);   // analyser only, nothing is played back
  const buf = new Float32Array(an.fftSize);
  const samples = [], phrases = [];
  let withWords = useSpeech && speechSupported();
  const timer = setInterval(() => {
    if (!playing()) return;
    an.getFloatTimeDomainData(buf);
    const { hz } = detectPitch(buf, ac.sampleRate);
    const voiced = hz > 0;
    samples.push({ sec: position(), voiced });
    onLevel?.(voiced);
  }, STEP_MS);
  const speech = withWords ? listenContinuous({
    lang,
    onText: (text, final) => { if (final) phrases.push({ sec: position(), text }); },
    onError: (code) => { withWords = false; onSpeechError?.(code); },
  }) : null;
  return {
    get withWords() { return withWords; },
    /** Score of the lines finished so far. */
    live() { return scoreLines(lines, samples, phrases, { withWords, upTo: position() }); },
    /** Stop listening and return the final result. */
    stop() {
      clearInterval(timer);
      speech?.stop();
      stream.getTracks().forEach((tr) => tr.stop());
      ac.close().catch(() => {});
      return scoreLines(lines, samples, phrases, { withWords });
    },
  };
}
