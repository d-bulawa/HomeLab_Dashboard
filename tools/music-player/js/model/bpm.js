// Tempo (BPM) estimation from mono PCM, ported from Mp3MetaMaster (lib/bpm.js) as a
// browser ES module. Classic DSP, no model:
//   1. onset strength: log-magnitude spectral flux (reacts to every kind of attack),
//   2. autocorrelation in overlapping 16 s windows, averaged (an intro or a break
//      cannot hijack the estimate),
//   3. tempo candidates scored on a 0.25 BPM grid at the beat period and its
//      multiples, weighted by a broad prior around 100 BPM (settles half/double tempo),
//   4. confidence = sharpness of the winner x agreement of the windows.
// Input must be 16 kHz mono; resampleTo16k() converts a recorded buffer first.

export const MIN_BPM = 60;
export const MAX_BPM = 200;

const FRAME_SIZE = 512; // 32ms at 16kHz
const HOP_SIZE = 160; // 10ms -> 100 onset frames per second
const FRAME_RATE = 16000 / HOP_SIZE;
export const ANALYSIS_RATE = 16000;

const WINDOW_SECONDS = 16;
const WINDOW_HOP_SECONDS = 8;
// Weights for the autocorrelation at the beat period and its 2x, 3x, 4x
// multiples. Decaying quickly matters: a slow candidate's multiples land on
// a faster pulse's peaks too, so equal weights would bias toward slow tempi
// (e.g. calling a 150 BPM track 100).
const HARMONIC_WEIGHTS = [1, 0.5, 0.25, 0.125];
const HARMONICS = HARMONIC_WEIGHTS.length;
const PRIOR_CENTER_BPM = 100;
const PRIOR_SIGMA_OCTAVES = 1.0;

// ---------- FFT ----------

// In-place iterative radix-2 FFT on separate real/imag arrays.
function makeFft(n) {
  const levels = Math.log2(n);
  const cos = new Float64Array(n / 2);
  const sin = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) {
    cos[i] = Math.cos((2 * Math.PI * i) / n);
    sin[i] = Math.sin((2 * Math.PI * i) / n);
  }
  const rev = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    let r = 0;
    for (let b = 0; b < levels; b++) r |= ((i >> b) & 1) << (levels - 1 - b);
    rev[i] = r;
  }
  return function fft(re, im) {
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (j > i) {
        let t = re[i];
        re[i] = re[j];
        re[j] = t;
        t = im[i];
        im[i] = im[j];
        im[j] = t;
      }
    }
    for (let size = 2; size <= n; size *= 2) {
      const half = size / 2;
      const step = n / size;
      for (let i = 0; i < n; i += size) {
        for (let j = i, k = 0; j < i + half; j++, k += step) {
          const l = j + half;
          const tre = re[l] * cos[k] + im[l] * sin[k];
          const tim = -re[l] * sin[k] + im[l] * cos[k];
          re[l] = re[j] - tre;
          im[l] = im[j] - tim;
          re[j] += tre;
          im[j] += tim;
        }
      }
    }
  };
}

// ---------- onset strength ----------

function computeOnsetStrength(samples) {
  const frameCount = Math.floor((samples.length - FRAME_SIZE) / HOP_SIZE) + 1;
  if (frameCount < 2) return new Float64Array(0);

  const fft = makeFft(FRAME_SIZE);
  const window = new Float64Array(FRAME_SIZE);
  for (let i = 0; i < FRAME_SIZE; i++) window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FRAME_SIZE);

  // ~40 Hz .. 8 kHz; below that is rumble, above it is mostly noise/hiss.
  const binHz = ANALYSIS_RATE / FRAME_SIZE;
  const loBin = Math.max(1, Math.floor(40 / binHz));
  const hiBin = Math.min(FRAME_SIZE / 2 - 1, Math.floor(8000 / binHz));
  const bins = hiBin - loBin + 1;

  const re = new Float64Array(FRAME_SIZE);
  const im = new Float64Array(FRAME_SIZE);
  let prev = new Float64Array(bins);
  let cur = new Float64Array(bins);
  const flux = new Float64Array(frameCount);

  for (let f = 0; f < frameCount; f++) {
    const start = f * HOP_SIZE;
    for (let i = 0; i < FRAME_SIZE; i++) {
      re[i] = samples[start + i] * window[i];
      im[i] = 0;
    }
    fft(re, im);
    let sum = 0;
    for (let b = 0; b < bins; b++) {
      const k = loBin + b;
      // Log compression so quiet-but-rhythmic bands count as much as loud ones.
      cur[b] = Math.log1p(100 * Math.sqrt(re[k] * re[k] + im[k] * im[k]));
      if (f > 0) {
        const d = cur[b] - prev[b];
        if (d > 0) sum += d;
      }
    }
    flux[f] = sum / bins;
    const t = prev;
    prev = cur;
    cur = t;
  }

  // Subtract a ~0.5s moving average so slow loudness changes don't register
  // as onsets, then half-wave rectify.
  const radius = Math.round(0.25 * FRAME_RATE);
  const prefix = new Float64Array(frameCount + 1);
  for (let i = 0; i < frameCount; i++) prefix[i + 1] = prefix[i] + flux[i];
  const novelty = new Float64Array(frameCount);
  for (let i = 0; i < frameCount; i++) {
    const a = Math.max(0, i - radius);
    const b = Math.min(frameCount, i + radius + 1);
    const mean = (prefix[b] - prefix[a]) / (b - a);
    novelty[i] = Math.max(0, flux[i] - mean);
  }
  return novelty;
}

// ---------- tempo scoring ----------

// Normalized autocorrelation (lag 0 == 1) of one window, for lags 0..maxLag.
function windowAcf(novelty, start, end, maxLag) {
  const n = end - start;
  const acf = new Float64Array(maxLag + 1);
  let mean = 0;
  for (let i = start; i < end; i++) mean += novelty[i];
  mean /= n;
  let energy = 0;
  for (let i = start; i < end; i++) {
    const v = novelty[i] - mean;
    energy += v * v;
  }
  if (energy <= 1e-12) return null; // silent / featureless window
  for (let lag = 0; lag <= maxLag && lag < n; lag++) {
    let sum = 0;
    for (let i = start; i + lag < end; i++) sum += (novelty[i] - mean) * (novelty[i + lag] - mean);
    // Unbiased: each lag only has n - lag terms to sum, so scale up to compare fairly.
    acf[lag] = (sum / (n - lag)) / (energy / n);
  }
  return acf;
}

function acfAt(acf, lag) {
  if (lag < 0 || lag >= acf.length - 1) return 0;
  const i = Math.floor(lag);
  const frac = lag - i;
  return acf[i] * (1 - frac) + acf[i + 1] * frac;
}

function tempoPrior(bpm) {
  const octaves = Math.log2(bpm / PRIOR_CENTER_BPM);
  return Math.exp(-0.5 * (octaves / PRIOR_SIGMA_OCTAVES) ** 2);
}

function bpmGrid() {
  const grid = [];
  for (let bpm = MIN_BPM; bpm <= MAX_BPM + 1e-9; bpm += 0.25) grid.push(bpm);
  return grid;
}

// Scores every tempo on the grid against one autocorrelation curve.
function scoreTempi(acf, grid) {
  const scores = new Float64Array(grid.length);
  for (let g = 0; g < grid.length; g++) {
    const lag = (60 / grid[g]) * FRAME_RATE;
    let s = 0;
    for (let h = 1; h <= HARMONICS; h++) s += HARMONIC_WEIGHTS[h - 1] * acfAt(acf, lag * h);
    scores[g] = Math.max(0, s);
  }
  return scores;
}

function argmax(arr) {
  let best = 0;
  for (let i = 1; i < arr.length; i++) if (arr[i] > arr[best]) best = i;
  return best;
}

function median(arr) {
  const sorted = Array.from(arr).sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/**
 * Estimates the tempo of a mono PCM signal. Returns { bpm, confidence }:
 * `bpm` is an integer, `confidence` is 0..1 - how sharply the winning tempo
 * stands out from every other candidate AND how consistently separate
 * stretches of the track agree on it (a heuristic, not a probability).
 */
export function estimateBpm(samples, sampleRate = ANALYSIS_RATE) {
  if (sampleRate !== ANALYSIS_RATE) throw new Error(`estimateBpm expects ${ANALYSIS_RATE} Hz audio`);

  const novelty = computeOnsetStrength(samples);
  const maxLag = Math.ceil((60 / MIN_BPM) * FRAME_RATE * HARMONICS) + 2;
  if (novelty.length < maxLag * 2) return { bpm: 0, confidence: 0 };

  const grid = bpmGrid();
  const winLen = Math.round(WINDOW_SECONDS * FRAME_RATE);
  const winHop = Math.round(WINDOW_HOP_SECONDS * FRAME_RATE);

  const windows = [];
  if (novelty.length <= winLen) {
    windows.push([0, novelty.length]);
  } else {
    for (let start = 0; start + winLen <= novelty.length; start += winHop) windows.push([start, start + winLen]);
    const lastStart = novelty.length - winLen;
    if (windows[windows.length - 1][0] !== lastStart) windows.push([lastStart, novelty.length]);
  }

  const total = new Float64Array(grid.length);
  const windowWinners = [];
  for (const [start, end] of windows) {
    const acf = windowAcf(novelty, start, end, Math.min(maxLag, end - start - 1));
    if (!acf) continue;
    const scores = scoreTempi(acf, grid);
    for (let g = 0; g < grid.length; g++) total[g] += scores[g];
    windowWinners.push(grid[argmax(scores.map((s, g) => s * tempoPrior(grid[g])))]);
  }
  if (windowWinners.length === 0) return { bpm: 0, confidence: 0 };

  const weighted = total.map((s, g) => s * tempoPrior(grid[g]));
  const best = argmax(weighted);
  const bpm = grid[best];

  // Sharpness: winner vs. the typical candidate. Flat/noisy score curves
  // (no real pulse) leave the winner barely above the median.
  const med = median(weighted);
  const sharpness = weighted[best] > 0 ? Math.min(1, (1 - med / weighted[best]) / 0.9) : 0;

  // Agreement: share of windows whose own winner is within 3% of the final
  // answer (or at an exact 2:1 relation, which is the same pulse felt at a
  // different level and shouldn't be held against the result).
  const agreeing = windowWinners.filter((w) => {
    const r = w / bpm;
    return Math.abs(r - 1) < 0.03 || Math.abs(r - 2) < 0.06 || Math.abs(r - 0.5) < 0.015;
  }).length;
  const agreement = agreeing / windowWinners.length;

  // Multiplied, not averaged: a result needs BOTH a clear peak and
  // consistent support across the track to be trusted - noise can fake one
  // of the two but not both.
  const confidence = Math.max(0, Math.min(1, sharpness * agreement));
  return { bpm: Math.round(bpm), confidence };
}

/** Resample mono PCM to 16 kHz with the browser's resampler (OfflineAudioContext). */
export async function resampleTo16k(samples, rate) {
  if (rate === ANALYSIS_RATE) return samples;
  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const len = Math.max(1, Math.ceil((samples.length * ANALYSIS_RATE) / rate));
  const oac = new OAC(1, len, ANALYSIS_RATE);
  const buf = oac.createBuffer(1, samples.length, rate);
  buf.copyToChannel(samples, 0);
  const node = oac.createBufferSource();
  node.buffer = buf;
  node.connect(oac.destination);
  node.start();
  return (await oac.startRendering()).getChannelData(0);
}

/** Tempo from tap times (ms): median interval of the last taps, or 0 with fewer than 4. */
export function tapBpm(times) {
  const recent = times.slice(-12);
  if (recent.length < 4) return 0;
  const gaps = [];
  for (let i = 1; i < recent.length; i++) gaps.push(recent[i] - recent[i - 1]);
  const g = median(gaps);
  return g > 0 ? Math.round(60000 / g) : 0;
}
