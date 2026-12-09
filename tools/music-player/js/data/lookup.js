// Online lookups for the editors, straight from the browser (both services are free
// and need no key): lyrics from lrclib.net, cover art from Apple's iTunes Search API.
// Mp3MetaMaster ran these through its own server; here they go direct. lrclib sends
// CORS headers; iTunes may not, so it falls back to JSONP (its documented callback=).
// Only title and artist leave the browser.

import { stripBracketed, stripFeaturing } from "../model/lrc.js";

const TIMEOUT = 12000;

async function getJson(url) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT);
  try {
    const res = await fetch(url, { signal: ctl.signal, referrerPolicy: "no-referrer" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally { clearTimeout(timer); }
}

let jsonpSeq = 0;
function jsonp(url) {
  return new Promise((resolve, reject) => {
    const name = `__mpJsonp${Date.now()}${jsonpSeq++}`;
    const s = document.createElement("script");
    const done = (fn, v) => { clearTimeout(timer); delete window[name]; s.remove(); fn(v); };
    const timer = setTimeout(() => done(reject, new Error("Timeout")), TIMEOUT);
    window[name] = (data) => done(resolve, data);
    s.onerror = () => done(reject, new Error("Network error"));
    s.src = `${url}&callback=${name}`;
    s.referrerPolicy = "no-referrer";
    document.head.append(s);
  });
}

async function lrclib(title, artist) {
  const p = new URLSearchParams({ track_name: title });
  if (artist) p.set("artist_name", artist);
  return getJson(`https://lrclib.net/api/search?${p}`);
}

/**
 * Search lrclib by title/artist (never by album: a cover's album rarely matches). If the
 * literal search finds nothing, retry with "(Live)"-style additions and "feat." removed.
 * → { results:[{ id, title, artist, album, duration, plain, synced, instrumental }], usedFallback }
 */
export async function searchLyrics(title, artist) {
  title = String(title || "").trim(); artist = String(artist || "").trim();
  if (!title) return { results: [], usedFallback: false };
  let list = await lrclib(title, artist);
  let usedFallback = false;
  if (!list?.length) {
    const t2 = stripBracketed(title), a2 = stripFeaturing(artist);
    if (t2 !== title || a2 !== artist) { list = await lrclib(t2 || title, a2); usedFallback = true; }
  }
  return {
    usedFallback,
    results: (list || []).slice(0, 25).map((r) => ({
      id: r.id, title: r.trackName || "", artist: r.artistName || "", album: r.albumName || "",
      duration: Number(r.duration) || 0, plain: r.plainLyrics || "", synced: r.syncedLyrics || "", instrumental: !!r.instrumental,
    })),
  };
}

/**
 * Official artwork candidates from the iTunes catalog: up to 20 distinct images,
 * 600 px (and 1200 px for saving). → [{ url, thumb, label }]
 */
export async function searchCovers(title, artist) {
  const term = [title, artist].map((s) => String(s || "").trim()).filter(Boolean).join(" ");
  if (!term) return [];
  const q = `https://itunes.apple.com/search?${new URLSearchParams({ term, media: "music", entity: "song", limit: "25" })}`;
  let data;
  try { data = await getJson(q); } catch { data = await jsonp(q); }
  const seen = new Set();
  const out = [];
  for (const r of data?.results || []) {
    if (!r.artworkUrl100) continue;
    const url = r.artworkUrl100.replace(/\/\d+x\d+bb\./, "/1200x1200bb.");
    if (seen.has(url)) continue;
    seen.add(url);
    out.push({ url, thumb: r.artworkUrl100.replace(/\/\d+x\d+bb\./, "/300x300bb."), label: [r.trackName, r.artistName].filter(Boolean).join(" · "), album: r.collectionName || "" });
    if (out.length >= 20) break;
  }
  return out;
}

/** An image file (photo library or disk) as a JPEG data URL, at most `max` px on its long side. */
export async function imageFileToDataUrl(file, max = 800) {
  const bmp = await createImageBitmap(file).catch(() => null);
  const img = bmp || await new Promise((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => reject(new Error("unsupported"));
    i.src = URL.createObjectURL(file);
  });
  const w0 = img.width, h0 = img.height;
  const k = Math.min(1, max / Math.max(w0, h0));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w0 * k)); c.height = Math.max(1, Math.round(h0 * k));
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  bmp?.close?.();
  return c.toDataURL("image/jpeg", 0.86);
}
