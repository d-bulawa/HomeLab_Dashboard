// Speech recognition through the browser's Web Speech API (quiz answers, karaoke words).
// Where the browser offers it at all, it usually sends the audio to its maker's service
// (Chrome: Google, Safari: Apple); the user approved this. Firefox has none.

const SR = typeof window !== "undefined" ? window.SpeechRecognition || window.webkitSpeechRecognition : null;

export function speechSupported() { return !!SR; }

/** Recognition language from the UI language. */
export function speechLang(uiLang) { return uiLang === "de" ? "de-DE" : "en-US"; }

/**
 * Listen once for up to `seconds`. Resolves to all transcripts (every alternative),
 * rejects with an Error whose message is the recognition error code ("not-allowed", …).
 * `onText(latest)` gets interim text while speaking.
 */
export function listenOnce({ lang, seconds = 7, onText } = {}) {
  let rec = null, timer = 0;
  const promise = new Promise((resolve, reject) => {
    if (!SR) { reject(new Error("unsupported")); return; }
    rec = new SR();
    rec.lang = lang;
    rec.interimResults = true;
    rec.maxAlternatives = 5;
    rec.continuous = false;
    const texts = new Set();
    let failed = null;
    rec.onresult = (e) => {
      for (const res of e.results) for (const alt of res) if (alt.transcript) { if (res.isFinal) texts.add(alt.transcript); }
      const last = e.results[e.results.length - 1];
      if (last?.[0]) { onText?.(last[0].transcript); if (!last.isFinal) texts.add(last[0].transcript); }
    };
    rec.onerror = (e) => { if (e.error !== "no-speech" && e.error !== "aborted") failed = e.error; };
    rec.onend = () => { clearTimeout(timer); if (failed && !texts.size) reject(new Error(failed)); else resolve([...texts]); };
    try { rec.start(); } catch (err) { reject(err); return; }
    timer = setTimeout(() => rec.stop(), seconds * 1000);
  });
  return { promise, stop: () => { try { rec?.stop(); } catch { /* ended */ } } };
}

/**
 * Keep listening until stop(); `onText(text, final)` gets every recognised phrase with
 * the time it arrived. Restarts after the browser ends a session on its own.
 * `onError(code)` reports a lasting error (e.g. "not-allowed") and stops.
 */
export function listenContinuous({ lang, onText, onError } = {}) {
  if (!SR) { onError?.("unsupported"); return { stop() {} }; }
  let active = true, rec = null;
  const start = () => {
    rec = new SR();
    rec.lang = lang;
    rec.interimResults = true;
    rec.continuous = true;
    rec.maxAlternatives = 1;
    rec.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) onText?.(e.results[i][0].transcript, e.results[i].isFinal);
    };
    rec.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed" || e.error === "language-not-supported") { active = false; onError?.(e.error); }
    };
    rec.onend = () => { if (active) setTimeout(() => { if (active) { try { start(); } catch { /* retry next end */ } } }, 250); };
    try { rec.start(); } catch { /* already running */ }
  };
  start();
  return { stop() { active = false; try { rec?.stop(); } catch { /* ended */ } } };
}
