// Ported from Mp3MetaMaster (lib/align.js); normalizeWord also folds accents and ß so
// German lyrics match.
//
// Aligns known lyric lines to a Whisper word-timestamp transcript.
//
// Whisper transcribes what it *hears*, which for sung vocals routinely
// diverges from the "official" lyric text (misheard words, different
// spelling, ad-libs, missed words). So this doesn't assume a 1:1 match -
// it runs a global (Needleman-Wunsch) alignment between the lyrics' words
// and the transcript's words, tolerant of insertions/deletions/typos, and
// takes each line's start time from the earliest of its words that landed
// a confident match.

export function normalizeWord(w) {
  return String(w || '')
    .toLowerCase()
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').replace(/[^a-z0-9']/g, '');
}

function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = new Array(n + 1);
  let curr = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[n];
}

function wordsMatch(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 4) return false; // too short to fuzzy-match safely
  return levenshtein(a, b) <= 1;
}

const MATCH_SCORE = 2;
const MISMATCH_SCORE = -1;
const GAP_SCORE = -1;

/**
 * @param {Array<{text: string}>} lines - lyric lines, in order.
 * @param {Array<{word: string, start: number, end: number}>} transcriptWords - seconds.
 * @returns {Array<{ms: number|null, status: 'matched'|'interpolated'|'unmatched'}>}
 */
export function alignLyricsToTranscript(lines, transcriptWords) {
  const expected = [];
  lines.forEach((line, lineIdx) => {
    String(line.text || '')
      .split(/\s+/)
      .filter(Boolean)
      .forEach((raw) => expected.push({ norm: normalizeWord(raw), lineIdx }));
  });

  const transcript = (transcriptWords || []).map((w) => ({
    norm: normalizeWord(w.word),
    start: w.start,
  }));

  const n = expected.length;
  const m = transcript.length;

  if (n === 0) return [];
  if (m === 0) return lines.map(() => ({ ms: null, status: 'unmatched' }));

  // Repeated words (e.g. "you" appearing in several lines) can make more than
  // one global alignment tie on raw score. Untied, backtracking tends to grab
  // the *last* eligible occurrence first (it walks from the end of both
  // sequences backward), which can steal an earlier line's word for a later
  // line. A tiny bonus for matches with a small raw index gap breaks such
  // ties toward the temporally sensible (nearest) pairing - using the raw
  // gap rather than each sequence's overall length ratio matters, because a
  // single large dropout elsewhere would otherwise skew a length-ratio-based
  // bias into preferring the wrong (farther) occurrence. It's far too small
  // (<< 1) to ever outweigh a genuine difference in match count.
  const posBias = (i, j) => 1 / (1 + Math.abs(i - j));
  const EPSILON = 0.01;

  // score[i][j] = best alignment score between expected[0..i) and transcript[0..j)
  const score = new Array(n + 1);
  for (let i = 0; i <= n; i++) score[i] = new Float64Array(m + 1);
  for (let i = 1; i <= n; i++) score[i][0] = score[i - 1][0] + GAP_SCORE;
  for (let j = 1; j <= m; j++) score[0][j] = score[0][j - 1] + GAP_SCORE;

  for (let i = 1; i <= n; i++) {
    const expWord = expected[i - 1].norm;
    for (let j = 1; j <= m; j++) {
      const isMatch = wordsMatch(expWord, transcript[j - 1].norm);
      const diag =
        score[i - 1][j - 1] + (isMatch ? MATCH_SCORE + EPSILON * posBias(i, j) : MISMATCH_SCORE);
      const up = score[i - 1][j] + GAP_SCORE; // expected word has no transcript counterpart
      const left = score[i][j - 1] + GAP_SCORE; // extra transcript word (ad-lib, filler, mishear)
      score[i][j] = Math.max(diag, up, left);
    }
  }

  // Backtrack to find which expected word (if any) each transcript word aligned to.
  const alignedTranscriptIdx = new Array(n).fill(null);
  let i = n;
  let j = m;
  while (i > 0 && j > 0) {
    const cur = score[i][j];
    const isMatch = wordsMatch(expected[i - 1].norm, transcript[j - 1].norm);
    const diag =
      score[i - 1][j - 1] + (isMatch ? MATCH_SCORE + EPSILON * posBias(i, j) : MISMATCH_SCORE);
    if (Math.abs(cur - diag) < 1e-9) {
      if (isMatch) alignedTranscriptIdx[i - 1] = j - 1;
      i -= 1;
      j -= 1;
    } else if (Math.abs(cur - (score[i - 1][j] + GAP_SCORE)) < 1e-9) {
      i -= 1;
    } else {
      j -= 1;
    }
  }

  const lineMs = new Array(lines.length).fill(null);
  for (let idx = 0; idx < expected.length; idx++) {
    const lineIdx = expected[idx].lineIdx;
    if (lineMs[lineIdx] == null && alignedTranscriptIdx[idx] != null) {
      lineMs[lineIdx] = Math.round(transcript[alignedTranscriptIdx[idx]].start * 1000);
    }
  }

  const results = lineMs.map((ms) => ({ ms, status: ms != null ? 'matched' : 'unmatched' }));

  // Fill gaps between two confidently matched lines by linear interpolation
  // over line index - a reasonable estimate, clearly flagged as such.
  let lastMatched = -1;
  for (let idx = 0; idx < results.length; idx++) {
    if (results[idx].status !== 'matched') continue;
    if (lastMatched !== -1 && idx - lastMatched > 1) {
      const startMs = results[lastMatched].ms;
      const endMs = results[idx].ms;
      const span = idx - lastMatched;
      for (let k = lastMatched + 1; k < idx; k++) {
        results[k].ms = Math.round(startMs + ((endMs - startMs) * (k - lastMatched)) / span);
        results[k].status = 'interpolated';
      }
    }
    lastMatched = idx;
  }

  return results;
}

