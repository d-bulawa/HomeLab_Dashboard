// Fake Komga for ?mock=1 and the Pages demo: a fetch-compatible transport that answers the
// endpoints KomgaClient uses with Komga-shaped JSON (1.30.2 field names), so the real client code
// runs against it. Images are drawn on a canvas (no copyrighted content).
//
// Sample library: Starfall Patrol (pages of mixed aspect ratios), Moon Garden (manga, right to
// left), Long Road (webtoon strips), Atlas of Small Things (fixed-layout EPUB as images), Field
// Notes Magazine (PDF), Harbor Lights (reflowable text EPUB with TOC), plus ~1,200 generated
// series so the virtualized grid has thousands of covers to scroll.
// States: &state=empty | loading | offline | error.

const BASE = "http://mock.komga";
const LIBS = [{ id: "L-COMICS", name: "Comics" }, { id: "L-MANGA", name: "Manga" }, { id: "L-BOOKS", name: "Ebooks" }];

function rng(seed) {
  let s = 0;
  for (const c of String(seed)) s = (s * 31 + c.charCodeAt(0)) >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
const iso = (d) => new Date(d).toISOString();
const DAY = 86400000;
const NOW = Date.parse("2026-12-01T18:00:00Z");

const ADJ = ["Silent", "Iron", "Crimson", "Hidden", "Last", "Paper", "Glass", "Hollow", "Golden", "Wandering", "Northern", "Electric", "Quiet", "Broken", "Lunar", "Salt", "Velvet", "Burning", "Distant", "Little", "Endless", "Copper", "Frozen", "Secret", "Wild", "Midnight", "Amber", "Emerald", "Twin", "Restless", "Rusty", "Clockwork", "Painted", "Sleeping", "Rising", "Shattered", "Bright", "Lost", "Stone", "Summer"];
const NOUN = ["Harbor", "Orchard", "Engine", "Signal", "Kingdom", "Garden", "Archive", "Comet", "Lantern", "Frontier", "Tide", "Circus", "Atlas", "Forest", "Station", "Voyage", "Crown", "Cartographer", "Island", "Detective", "Pilot", "Library", "Mountain", "Machine", "Witch", "River", "Cathedral", "Express", "Desert", "Academy", "Saga", "Empire", "Diner", "Quarry", "Observatory", "Republic", "Bakery", "Lighthouse", "Robot", "Valley"];
const PUBS = ["Northwind Press", "Lantern Books", "Scroll House", "Quiet Shelf", "Red Kite Comics", "Blue Fern", "Harborline", "Ink & Oak"];
const GENRES = ["Adventure", "Science Fiction", "Fantasy", "Drama", "Mystery", "Comedy", "Horror", "Romance", "Slice of Life", "History", "Non-Fiction", "Thriller"];
const TAGS = ["space", "crew", "magic", "detective", "school", "travel", "robots", "cooking", "found family", "time travel", "sea", "city"];
const STATES = ["ONGOING", "ENDED", "ENDED", "HIATUS", "ABANDONED"];
const LANGS = ["en", "en", "en", "de", "fr", "ja"];
const AGES = [null, null, 0, 6, 12, 13, 16, 18];

// ── data ──────────────────────────────────────────────────────────────────────
function seriesDto(o) {
  return {
    id: o.id, libraryId: o.lib, name: o.title, url: `/data/${o.title}`, created: iso(o.created), lastModified: iso(o.created), fileLastModified: iso(o.created),
    booksCount: o.books.length, booksReadCount: 0, booksUnreadCount: 0, booksInProgressCount: 0, deleted: false, oneshot: false,
    metadata: { status: o.status, title: o.title, titleSort: o.title, summary: o.summary || "", readingDirection: o.dir || "", publisher: o.publisher || "",
      ageRating: o.age ?? null, language: o.lang || "", genres: (o.genres || []).map((g) => g.toLowerCase()), tags: (o.tags || []).map((g) => g.toLowerCase()),
      totalBookCount: null, sharingLabels: [], links: [], alternateTitles: [] },
    booksMetadata: { authors: [{ name: o.author || "A. Sample", role: "writer" }], tags: [], releaseDate: o.release || null, summary: "", summaryNumber: "" },
  };
}

function build() {
  const series = [], books = [];
  const add = (o, makeBooks) => {
    series.push(o);
    o.books = makeBooks(o);
    o.books.forEach((b, i) => { b.seriesId = o.id; b.seriesTitle = o.title; b.libraryId = o.lib; b.number = i + 1; b.id = b.id || `${o.id}-B${i + 1}`; books.push(b); });
  };
  const comicPages = (sizes) => sizes.map(([w, h]) => ({ w, h }));
  // Specials (the cases the reader has to handle)
  const mixed = [[800, 1200], [800, 1200], [800, 1200], [1600, 1200], [800, 1200], [1000, 1000], [800, 1200], [760, 1240], [800, 1200], [800, 1200], [1600, 1200], [800, 1200]];
  add({ id: "S-STARFALL", lib: "L-COMICS", title: "Starfall Patrol", publisher: "Northwind Press", genres: ["Science Fiction", "Adventure"], tags: ["space", "crew"], status: "ONGOING", lang: "en", age: 13, release: "2020-04-01", created: NOW - 40 * DAY, summary: "A small crew patrols the outer belt. Pages of mixed shapes show how the reader keeps black borders around a page instead of stretching it." },
    () => [1, 2, 3].map((n) => ({ title: `Signal ${n}`, profile: "DIVINA", pages: comicPages(mixed), release: `${2019 + n}-04-01` })));
  add({ id: "S-MOON", lib: "L-MANGA", title: "Moon Garden", publisher: "Lantern Books", genres: ["Fantasy", "Slice of Life"], tags: ["magic"], status: "ENDED", dir: "RIGHT_TO_LEFT", lang: "ja", age: 0, release: "2021-01-01", created: NOW - 90 * DAY, summary: "A manga read from right to left." },
    () => [1, 2].map((n) => ({ title: `Volume ${n}`, profile: "DIVINA", pages: comicPages(Array(14).fill([720, 1080])), release: `202${n}-01-01` })));
  add({ id: "S-LONGROAD", lib: "L-COMICS", title: "Long Road", publisher: "Scroll House", genres: ["Drama"], tags: ["travel"], status: "ONGOING", dir: "WEBTOON", lang: "en", release: "2023-01-01", created: NOW - 3 * DAY, summary: "A webtoon: long vertical strips read by scrolling." },
    () => [1, 2].map((n) => ({ title: `Episode ${n}`, profile: "DIVINA", pages: comicPages(Array(6).fill([800, 3200])) })));
  add({ id: "S-ATLAS", lib: "L-BOOKS", title: "Atlas of Small Things", publisher: "Quiet Shelf", genres: ["Non-Fiction"], status: "ENDED", lang: "en", release: "2019-09-01", created: NOW - 200 * DAY, summary: "A fixed-layout picture book (EPUB made of images)." },
    () => [{ title: "Atlas of Small Things", profile: "EPUB", divina: true, pages: comicPages([[900, 1200], [900, 1200], [1200, 900], [900, 1200], [900, 1200], [1200, 900], [900, 1200], [900, 1200]]) }]);
  add({ id: "S-FIELD", lib: "L-BOOKS", title: "Field Notes Magazine", publisher: "Harborline", genres: ["Non-Fiction"], tags: ["travel"], status: "ONGOING", lang: "en", release: "2025-03-01", created: NOW - 10 * DAY, summary: "A magazine in PDF; Komga renders each page to an image." },
    () => [1, 2, 3].map((n) => ({ title: `Issue ${n}`, profile: "PDF", pages: comicPages(Array(10).fill([850, 1100])), release: `2025-0${n}-01` })));
  add({ id: "S-HARBOR", lib: "L-BOOKS", title: "Harbor Lights", publisher: "Quiet Shelf", genres: ["Drama"], tags: ["sea"], status: "ENDED", lang: "en", release: "2020-05-01", created: NOW - 400 * DAY, author: "A. Sample", summary: "A plain text novel: reflowable EPUB with a table of contents." },
    () => [{ title: "Harbor Lights", profile: "EPUB", divina: false, chapters: 6, pages: Array(18).fill({ w: 0, h: 0 }) }]);

  // Generated series for scale
  const r = rng("mace-library");
  const names = [];
  for (const a of ADJ) for (const n of NOUN) names.push(`${a} ${n}`);
  for (let i = names.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [names[i], names[j]] = [names[j], names[i]]; }
  for (let i = 0; i < 1200; i++) {
    const lib = i % 9 === 0 ? "L-MANGA" : i % 4 === 0 ? "L-BOOKS" : "L-COMICS";
    const ebook = lib === "L-BOOKS";
    const g = [pick(r, GENRES)]; if (r() < 0.5) g.push(pick(r, GENRES));
    const year = 1985 + Math.floor(r() * 41);
    add({ id: `S-${String(i).padStart(4, "0")}`, lib, title: names[i], publisher: pick(r, PUBS), genres: [...new Set(g)], tags: r() < 0.6 ? [pick(r, TAGS)] : [],
      status: pick(r, STATES), dir: lib === "L-MANGA" ? "RIGHT_TO_LEFT" : "", lang: lib === "L-MANGA" ? "ja" : pick(r, LANGS), age: pick(r, AGES),
      release: r() < 0.9 ? `${year}-0${1 + Math.floor(r() * 9)}-01` : null, created: NOW - Math.floor(r() * 900) * DAY },
    () => Array.from({ length: ebook ? 1 + Math.floor(r() * 2) : 1 + Math.floor(r() * 8) }, (_, k) => ({
      title: ebook ? names[i] + (k ? ` ${k + 1}` : "") : `Volume ${k + 1}`, profile: ebook ? (r() < 0.5 ? "PDF" : "EPUB") : "DIVINA", divina: false,
      pages: ebook ? Array(12).fill({ w: 850, h: 1100 }) : Array(20).fill({ w: 800, h: 1200 }), chapters: 3 })));
  }
  // Reading progress: a few in progress, some read
  const prog = (id, page, completed, daysAgo) => { const b = books.find((x) => x.id === id); if (b) b.rp = { page, completed, readDate: iso(NOW - daysAgo * DAY) }; };
  prog("S-STARFALL-B1", 12, true, 6); prog("S-STARFALL-B2", 5, false, 1);
  prog("S-HARBOR-B1", 7, false, 2); prog("S-FIELD-B1", 10, true, 4);
  prog("S-MOON-B1", 14, true, 30);
  for (let i = 0; i < 1200; i += 7) { const b = books.find((x) => x.id === `S-${String(i).padStart(4, "0")}-B1`); if (b) b.rp = { page: b.pages.length, completed: true, readDate: iso(NOW - (i % 200) * DAY - 20 * DAY) }; }
  for (let i = 3; i < 1200; i += 53) { const b = books.find((x) => x.id === `S-${String(i).padStart(4, "0")}-B1`); if (b) b.rp = { page: 4, completed: false, readDate: iso(NOW - (i % 30) * DAY) }; }
  return { series, books };
}

function bookDto(b) {
  return {
    id: b.id, seriesId: b.seriesId, seriesTitle: b.seriesTitle, libraryId: b.libraryId, name: b.title, url: "", number: b.number,
    created: iso(NOW), lastModified: iso(NOW), fileLastModified: iso(NOW), sizeBytes: 1000000, size: "1 MiB", fileHash: "", deleted: false, oneshot: false,
    media: { status: "READY", mediaType: b.profile === "PDF" ? "application/pdf" : b.profile === "EPUB" ? "application/epub+zip" : "application/zip",
      pagesCount: b.pages.length, comment: "", mediaProfile: b.profile, epubDivinaCompatible: !!b.divina, epubIsKepub: false },
    metadata: { title: b.title, number: String(b.number), numberSort: b.number, releaseDate: b.release || null, summary: "", authors: [], tags: [], isbn: "", links: [] },
    readProgress: b.rp ? { page: b.rp.page, completed: b.rp.completed, readDate: b.rp.readDate, created: b.rp.readDate, lastModified: b.rp.readDate, deviceId: "", deviceName: "" } : null,
  };
}

// ── canvas images ─────────────────────────────────────────────────────────────
function hueOf(s) { let h = 0; for (const c of String(s)) h = (h * 33 + c.charCodeAt(0)) % 360; return h; }
function canvas(w, h) {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
  const c = document.createElement("canvas"); c.width = w; c.height = h; return c;
}
async function toBlob(c, type = "image/jpeg") {
  if (c.convertToBlob) return c.convertToBlob({ type, quality: 0.82 });
  return new Promise((res) => c.toBlob(res, type, 0.82));
}
function wrap(ctx, text, x, y, maxW, lh) {
  const words = text.split(" ");
  let line = "";
  for (const w of words) {
    const t = line ? `${line} ${w}` : w;
    if (ctx.measureText(t).width > maxW && line) { ctx.fillText(line, x, y); line = w; y += lh; } else line = t;
  }
  if (line) ctx.fillText(line, x, y);
}

async function drawCover(title, sub, profile) {
  const w = 300, h = 450, c = canvas(w, h), x = c.getContext("2d");
  const hue = hueOf(title);
  const g = x.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, `hsl(${hue} 55% 46%)`); g.addColorStop(1, `hsl(${(hue + 40) % 360} 60% 18%)`);
  x.fillStyle = g; x.fillRect(0, 0, w, h);
  const r = rng(title);
  for (let i = 0; i < 6; i++) {
    x.fillStyle = `hsla(${(hue + 180 + i * 20) % 360} 80% 70% / ${0.12 + r() * 0.2})`;
    x.beginPath(); x.arc(r() * w, 120 + r() * 260, 30 + r() * 90, 0, Math.PI * 2); x.fill();
  }
  x.fillStyle = "rgba(0,0,0,.35)"; x.fillRect(0, h - 150, w, 150);
  x.fillStyle = "#fff"; x.font = "800 30px Inter, Arial, sans-serif"; x.textBaseline = "top";
  wrap(x, title, 20, h - 135, w - 40, 34);
  x.font = "600 16px Inter, Arial, sans-serif"; x.fillStyle = "rgba(255,255,255,.8)";
  x.fillText(sub, 20, h - 40);
  x.font = "700 13px Inter, Arial, sans-serif"; x.fillStyle = "rgba(255,255,255,.9)";
  x.fillText(profile === "DIVINA" ? "COMIC" : profile, 20, 20);
  return toBlob(c);
}

async function drawPage(book, n, scale = 0.6) {
  const p = book.pages[n - 1] || { w: 800, h: 1200 };
  const W = Math.round(p.w * scale), H = Math.round(p.h * scale);
  const c = canvas(W, H), x = c.getContext("2d");
  const hue = hueOf(book.seriesTitle);
  const r = rng(`${book.id}:${n}`);
  const paper = book.profile === "DIVINA" ? "#f5f0e6" : "#fbfaf7";
  x.fillStyle = paper; x.fillRect(0, 0, W, H);
  const m = Math.max(8, Math.round(W / 36));
  if (book.profile === "PDF" || (book.profile === "EPUB" && book.divina)) {
    // magazine / picture book: a big picture, a headline and text lines
    x.fillStyle = `hsl(${(hue + n * 23) % 360} 45% 55%)`; x.fillRect(m, m, W - 2 * m, H * 0.5);
    for (let i = 0; i < 5; i++) { x.fillStyle = `hsla(${(hue + 150 + i * 30) % 360} 70% 75% / .5)`; x.beginPath(); x.arc(m + r() * (W - 2 * m), m + r() * H * 0.5, 20 + r() * W / 6, 0, Math.PI * 2); x.fill(); }
    x.fillStyle = "#222"; x.font = `800 ${Math.round(W / 14)}px Inter, Arial, sans-serif`; x.textBaseline = "top";
    x.fillText(`${book.seriesTitle}`, m, H * 0.5 + m * 2);
    x.fillStyle = "#999";
    for (let y = H * 0.5 + m * 2 + W / 10; y < H - m * 3; y += Math.max(10, W / 40)) x.fillRect(m, y, (W - 2 * m) * (0.6 + r() * 0.4), Math.max(3, W / 160));
  } else {
    const rows = p.h > p.w * 2 ? 4 : p.w > p.h ? 1 : r() < 0.5 ? 2 : 3;
    const cols = p.w > p.h ? 3 : p.h > p.w * 2 ? 1 : r() < 0.5 ? 1 : 2;
    const ph = (H - m * (rows + 1)) / rows, pw = (W - m * (cols + 1)) / cols;
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
      const x0 = m + j * (pw + m), y0 = m + i * (ph + m);
      x.fillStyle = `hsl(${(hue + r() * 60) % 360} 40% ${45 + r() * 25}%)`; x.fillRect(x0, y0, pw, ph);
      for (let k = 0; k < 3; k++) { x.fillStyle = `hsla(${(hue + 180 + r() * 90) % 360} 70% 75% / .7)`; x.beginPath(); x.arc(x0 + r() * pw, y0 + r() * ph, 8 + r() * pw / 4, 0, Math.PI * 2); x.fill(); }
      x.strokeStyle = "#141414"; x.lineWidth = Math.max(2, W / 220); x.strokeRect(x0, y0, pw, ph);
    }
  }
  x.font = `800 ${Math.max(14, Math.round(Math.min(W, H) / 16))}px Inter, Arial, sans-serif`;
  x.textAlign = "center"; x.textBaseline = "alphabetic"; x.lineWidth = 4; x.strokeStyle = "#fff"; x.fillStyle = "#141414";
  const label = `${book.title} · ${n}/${book.pages.length}`;
  x.strokeText(label, W / 2, H - m * 1.5); x.fillText(label, W / 2, H - m * 1.5);
  return toBlob(c);
}

// ── EPUB text ────────────────────────────────────────────────────────────────
const LINES = [
  "The ferry left at six, as it always did, and the harbor lights went out one by one behind it.",
  "Mira counted the buoys. Seven red, six green, and one that had never had a color at all.",
  "On the far shore the town was still asleep, its windows dark and its gulls already loud.",
  "Her grandfather had kept the lighthouse for forty years and never once climbed it at night without a song.",
  "The wind turned, the bell on the pier rang twice, and somewhere a radio played a tune nobody remembered.",
];
function chapterXhtml(book, c) {
  const paras = Array.from({ length: 28 }, (_, i) => `<p>${LINES[(c + i) % LINES.length]} ${LINES[(c * 3 + i) % LINES.length]}</p>`).join("\n");
  const img = c === 2 ? `<p class="figure"><img src="images/harbor.jpg" alt="The harbor at dawn"/></p>` : "";
  return `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>Chapter ${c}</title><link rel="stylesheet" href="style.css"/><script>window.bad = 1</script></head>
<body><h1>Chapter ${c}</h1><h2 id="part-${c}">${["Departure", "The Buoys", "Far Shore", "The Lamp", "Night Bell", "Home"][c - 1] || "More"}</h2>
<p onclick="window.bad = 2"><em>${book.seriesTitle}</em> — chapter ${c}.</p>${img}
${paras}<p><a href="ch${Math.min(c + 1, 6)}.xhtml">Next chapter</a> · <a href="https://example.org/">example.org</a></p></body></html>`;
}

// ── transport ─────────────────────────────────────────────────────────────────
export function createMockKomga({ state = "", latency = 120 } = {}) {
  let db = null;
  const data = () => (db ||= state === "empty" ? { series: [], books: [] } : build());
  const progression = new Map();
  const wait = (ms = latency) => new Promise((r) => setTimeout(r, ms));
  const json = (obj, status = 200) => new Response(obj == null ? null : JSON.stringify(obj), { status, headers: { "Content-Type": "application/json" } });
  const empty = (status = 204) => new Response(null, { status });
  const page = (list, q) => {
    const size = Number(q.get("size")) || 20, n = Number(q.get("page")) || 0;
    if (q.get("unpaged") === "true") return { content: list, totalElements: list.length, totalPages: 1, last: true, number: 0, size: list.length };
    const content = list.slice(n * size, n * size + size);
    return { content, totalElements: list.length, totalPages: Math.ceil(list.length / size), last: (n + 1) * size >= list.length, number: n, size };
  };
  const seriesOut = (s) => {
    const d = seriesDto(s);
    for (const b of s.books) { if (b.rp?.completed) d.booksReadCount++; else if (b.rp) d.booksInProgressCount++; else d.booksUnreadCount++; }
    return d;
  };
  const book = (id) => data().books.find((b) => b.id === id);
  const conds = (c, out = []) => { if (!c) return out; if (c.allOf) c.allOf.forEach((x) => conds(x, out)); else if (c.anyOf) out.push({ anyOf: c.anyOf }); else out.push(c); return out; };
  const matchBook = (b, c) => {
    if (c.anyOf) return c.anyOf.some((x) => matchBook(b, x));
    if (c.mediaProfile) return b.profile === c.mediaProfile.value;
    if (c.libraryId) return b.libraryId === c.libraryId.value;
    if (c.readStatus) { const st = b.rp?.completed ? "READ" : b.rp ? "IN_PROGRESS" : "UNREAD"; return st === c.readStatus.value; }
    return true;
  };

  async function route(method, path, q, body, headers) {
    const D = data();
    let m;
    if (path === "/api/v2/users/me") return json({ id: "U1", email: "reader@example.org", roles: ["USER", "PAGE_STREAMING", "FILE_DOWNLOAD"] });
    if (path === "/api/v1/libraries") return json(state === "empty" ? [] : LIBS.map((l) => ({ ...l, root: `/data/${l.name.toLowerCase()}`, unavailable: false })));
    if (path === "/api/v1/series/list") {
      if (state === "loading") return new Promise(() => {});
      if (state === "error") return json({ message: "Internal error" }, 500);
      const list = D.series.slice().sort((a, b) => a.title.localeCompare(b.title)).map(seriesOut);
      return json(page(list, q));
    }
    if (path === "/api/v1/books/list") {
      const cs = conds(body?.condition);
      let list = D.books.filter((b) => cs.every((c) => matchBook(b, c)));
      if ((q.get("sort") || "").startsWith("readProgress.readDate")) list = list.slice().sort((a, b) => (b.rp?.readDate || "").localeCompare(a.rp?.readDate || ""));
      return json(page(list.map(bookDto), q));
    }
    if (path === "/api/v1/books/ondeck") {
      const deck = [];
      for (const s of D.series) {
        if (s.books.some((b) => b.rp && !b.rp.completed)) continue;
        const i = s.books.findIndex((b) => !b.rp?.completed);
        if (i > 0 && s.books.slice(0, i).every((b) => b.rp?.completed)) deck.push(s.books[i]);
      }
      return json(page(deck.slice(0, 20).map(bookDto), q));
    }
    if ((m = path.match(/^\/api\/v1\/series\/([^/]+)$/))) { const s = D.series.find((x) => x.id === m[1]); return s ? json(seriesOut(s)) : empty(404); }
    if ((m = path.match(/^\/api\/v1\/series\/([^/]+)\/books$/))) { const s = D.series.find((x) => x.id === m[1]); return s ? json(page(s.books.map(bookDto), q)) : empty(404); }
    if ((m = path.match(/^\/api\/v1\/series\/([^/]+)\/thumbnail$/))) {
      const s = D.series.find((x) => x.id === m[1]); if (!s) return empty(404);
      return new Response(await drawCover(s.title, s.publisher || "", s.books[0]?.profile), { headers: { "Content-Type": "image/jpeg" } });
    }
    if ((m = path.match(/^\/api\/v1\/series\/([^/]+)\/read-progress$/))) {
      const s = D.series.find((x) => x.id === m[1]); if (!s) return empty(404);
      for (const b of s.books) b.rp = method === "POST" ? { page: b.pages.length, completed: true, readDate: iso(Date.now()) } : null;
      return empty();
    }
    if (!(m = path.match(/^\/api\/v1\/books\/([^/]+)(\/.*)?$/))) return empty(404);
    const b = book(m[1]);
    if (!b) return empty(404);
    const rest = m[2] || "";
    if (!rest) return json(bookDto(b));
    if (rest === "/next") { const s = D.series.find((x) => x.id === b.seriesId); const nb = s.books[s.books.indexOf(b) + 1]; return nb ? json(bookDto(nb)) : empty(404); }
    if (rest === "/pages") {
      if (b.profile === "EPUB" && !b.divina) return json([]);
      return json(b.pages.map((p, i) => ({ number: i + 1, fileName: `${i + 1}.jpg`, mediaType: "image/jpeg", width: p.w, height: p.h, size: "" })));
    }
    if ((m = rest.match(/^\/pages\/(\d+)$/))) {
      if (b.profile === "EPUB" && !b.divina) return json({ message: "not divina" }, 500);
      if (b.profile === "PDF" && !/image\//.test(headers.Accept || "")) return new Response("%PDF", { headers: { "Content-Type": "application/pdf" } });
      await wait(latency);
      return new Response(await drawPage(b, Number(m[1])), { headers: { "Content-Type": "image/jpeg" } });
    }
    if (rest === "/thumbnail") return new Response(await drawCover(`${b.seriesTitle}`, b.title, b.profile), { headers: { "Content-Type": "image/jpeg" } });
    if (rest === "/read-progress") {
      if (method === "DELETE") { b.rp = null; return empty(); }
      const page = body.completed && body.page == null ? b.pages.length : body.page;
      b.rp = { page, completed: !!body.completed, readDate: iso(Date.now()) };
      return empty();
    }
    if (rest === "/manifest/epub") {
      const n = b.chapters || 3;
      const res = (p) => `${BASE}/api/v1/books/${b.id}/resource/${p}`;
      return json({ metadata: { title: b.title, rendition: { layout: b.divina ? "fixed" : "reflowable" } },
        readingOrder: b.divina ? b.pages.map((_, i) => ({ href: res(`OEBPS/p${i + 1}.xhtml`), type: "application/xhtml+xml" }))
          : Array.from({ length: n }, (_, i) => ({ href: res(`OEBPS/ch${i + 1}.xhtml`), type: "application/xhtml+xml" })),
        toc: b.divina ? [{ title: "Plates", href: res("OEBPS/p1.xhtml") }]
          : Array.from({ length: n }, (_, i) => ({ title: `Chapter ${i + 1}`, href: res(`OEBPS/ch${i + 1}.xhtml`), children: i === 1 ? [{ title: "The Buoys", href: res("OEBPS/ch2.xhtml#part-2") }] : [] })),
        links: [], images: [], resources: [], landmarks: [], pageList: [] });
    }
    if ((m = rest.match(/^\/resource\/(.+)$/))) {
      const p = decodeURIComponent(m[1]);
      let mm;
      if ((mm = p.match(/ch(\d+)\.xhtml$/))) return new Response(chapterXhtml(b, Number(mm[1])), { headers: { "Content-Type": "application/xhtml+xml" } });
      if ((mm = p.match(/p(\d+)\.xhtml$/))) { const i = Number(mm[1]); const pg = b.pages[i - 1] || { w: 900, h: 1200 }; return new Response(`<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>Plate ${i}</title></head><body><img src="img/p${i}.jpg" width="${pg.w}" height="${pg.h}" alt="Plate ${i}"/></body></html>`, { headers: { "Content-Type": "application/xhtml+xml" } }); }
      if ((mm = p.match(/img\/p(\d+)\.jpg$/))) return new Response(await drawPage(b, Number(mm[1]), 0.5), { headers: { "Content-Type": "image/jpeg" } });
      if (/harbor\.jpg$/.test(p)) return new Response(await drawPage({ ...b, profile: "PDF", divina: true, pages: [{ w: 1200, h: 700 }] }, 1, 0.5), { headers: { "Content-Type": "image/jpeg" } });
      if (/\.css$/.test(p)) return new Response("body{color:red}", { headers: { "Content-Type": "text/css" } });
      return empty(404);
    }
    if (rest === "/positions" && b.chapters) {
      // Like Komga: a few positions per chapter, the last one below 1 in its chapter.
      const positions = [];
      for (let c = 0; c < b.chapters; c++) for (let k = 0; k < 5; k++) positions.push({ href: `OEBPS/ch${c + 1}.xhtml`, type: "application/xhtml+xml", locations: { progression: k / 5, position: positions.length + 1 } });
      positions.forEach((p, i) => { p.locations.totalProgression = (i + 1) / positions.length; });
      return json({ total: positions.length, positions });
    }
    if (rest === "/progression") {
      if (method === "PUT") {
        const loc = body.locator?.locations || {};
        if (b.chapters && (loc.progression > 0.8 + 1e-6 || loc.totalProgression > 1)) return json({ message: "Invalid progression" }, 400);
        progression.set(b.id, body);
        const total = body.locator?.locations?.totalProgression || 0;
        b.rp = { page: Math.max(1, Math.round(total * b.pages.length)), completed: total >= 0.995, readDate: iso(Date.now()) };
        return empty();
      }
      const saved = progression.get(b.id);
      if (saved) return json(saved);
      if (b.rp && b.chapters) {
        const total = b.rp.page / b.pages.length, idx = Math.min(b.chapters - 1, Math.floor(total * b.chapters));
        return json({ modified: b.rp.readDate, device: { id: "", name: "" }, locator: { href: `OEBPS/ch${idx + 1}.xhtml`, type: "application/xhtml+xml", locations: { progression: total * b.chapters - idx, totalProgression: total } } });
      }
      return empty();
    }
    return empty(404);
  }

  const transport = async (url, opts = {}) => {
    if (state === "offline") { await wait(300); throw new TypeError("Failed to fetch"); }
    const u = new URL(url);
    await wait(/\/(pages|thumbnail|resource)\b/.test(u.pathname) ? 20 : latency);
    const body = opts.body ? JSON.parse(opts.body) : undefined;
    return route(opts.method || "GET", u.pathname, u.searchParams, body, opts.headers || {});
  };
  return { base: BASE, transport };
}
