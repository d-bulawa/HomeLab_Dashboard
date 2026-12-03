// Sample library for the MockClient (?mock=1). All names and lyrics are invented.
// Deterministic: the same library is generated on every load.

const ARTISTS = [
  "Aurora Fields", "The Quiet Cartographers", "Mira Solenne", "Paper Satellites", "Halden & Rook",
  "Northwind Choir", "Velvet Arcade", "Lumen Drift", "Static Orchard", "Copper Lanterns",
  "Elena Varga", "Kite District", "Marlow & The Tides", "Blue Hour Society", "Ostrava Nights",
  "Juniper Coast", "The Glass Meridian", "Ada Moreno", "Low Sun Ensemble", "Pale Harbour",
  "Ivo Brandt Trio", "Seven Lakes", "Neon Tamarind", "Solace Unit", "Wren & Willow",
  "Ötzi Brothers", "#Hashtag Hearts", "Clouds of Ember",
];
const GENRES = ["Ambient", "Indie Folk", "Dream Pop", "Electronic", "Jazz", "Rock", "Classical", "Hip-Hop", "Soul", "Post-Rock"];
const WORDS_A = ["Lanterns", "Late", "Leaves", "Little", "Long", "Marigold", "Midnight", "Mosaic", "Northern", "Silver", "Quiet", "Golden",
  "Paper", "Hollow", "Velvet", "Electric", "Distant", "Summer", "Winter", "Glass", "Copper", "Amber", "Blue", "Falling", "Open",
  "Echoes", "Harbour", "River", "Ember", "Kites", "Atlas", "Bright", "Cinder", "Dawn", "Every", "Fable", "Ghost", "Ivory", "Jade",
  "Kindred", "Under", "Vesper", "Wild", "Young", "Zephyr", "Tidal", "Restless", "Orbit", "Night", "Neon", "Ünder", "1999"];
const WORDS_B = ["Over Water", "Train to Bergen", "in Copper", "Engines", "Way Home", "Lights", "Ferry", "Hours", "Static", "Lines",
  "of the Sea", "Signals", "Rooms", "Gardens", "Machines", "Parade", "Weather", "Letters", "Avenue", "Satellites", "Bloom",
  "and Smoke", "at Dusk", "Season", "Fires", "Motion", "Heart", "Coast", "Choir", "Tide"];
const ALBUM_WORDS = ["Low Tide Hymns", "Northbound", "Autumn Static", "Small Hours", "Field Recordings", "Glass Weather", "Kite Season",
  "Blue Hour", "Orchard Light", "Copper Sky", "Meridian", "Paper Moons", "Harbour Songs", "Night Bus", "Seven Rooms", "Ember & Ash",
  "Open Water", "Long Exposure", "Satellite Hearts", "Quiet Machines"];

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

const LRC_LINES = [
  "The harbour hums a lower key", "Lanterns drift where the tide runs free", "I count the lights, I lose the count",
  "Of every year the water found", "Hold the shore, hold the shore", "Until the morning pulls us in",
  "Paper boats and borrowed time", "We wrote our names in salt and line", "The radio forgets the song",
  "But we remember all along",
];

export function buildLibrary({ empty = false } = {}) {
  const r = rng(42);
  const pick = (arr) => arr[Math.floor(r() * arr.length)];
  if (empty) return { artists: [], albums: [], tracks: [], genres: [], playlists: [] };

  const artists = ARTISTS.map((name, i) => ({ id: `a${i}`, uri: `library://artist/${i}`, name, hasImage: i % 3 !== 2 }));
  const albums = [];
  artists.forEach((a, ai) => {
    const n = 2 + Math.floor(r() * 3);
    for (let k = 0; k < n; k++) {
      const id = albums.length;
      albums.push({
        id: `al${id}`, uri: `library://album/${id}`, name: k === 0 && ai < ALBUM_WORDS.length ? ALBUM_WORDS[ai] : `${pick(ALBUM_WORDS)} ${["I", "II", "Live", "Reprise", "Sessions"][k % 5]}`,
        artist: a, year: 1996 + Math.floor(r() * 29), genre: GENRES[(ai + k) % GENRES.length],
        hasCover: !(ai % 7 === 3 || id % 11 === 5),
        provider: id % 4 === 0 ? "spotify" : "filesystem",
      });
    }
  });
  const tracks = [];
  const seen = new Set();
  albums.forEach((al, idx) => {
    const n = 8 + Math.floor(r() * 7);
    for (let k = 0; k < n; k++) {
      let title = `${pick(WORDS_A)} ${pick(WORDS_B)}`;
      if (seen.has(title)) title += ` (${["Demo", "Live", "Edit", "Reprise"][k % 4]})`;
      seen.add(title);
      const id = tracks.length;
      const lyr = id % 5;
      tracks.push({
        id: `t${id}`, uri: `library://track/${id}`, title, album: al, artist: al.artist,
        duration: 140 + Math.floor(r() * 260), trackNo: k + 1,
        lyrics: lyr === 0 || lyr === 1 ? "lrc" : lyr === 2 ? "plain" : null,
        favorite: r() < 0.12,
        format: al.provider === "spotify" ? ["OGG", 0, 44100, 320] : r() < 0.6 ? ["FLAC", 24, 48000, 2304] : ["FLAC", 16, 44100, 1411],
      });
    }
  });
  // The track the design shows as "now playing".
  const lanterns = tracks.find((t) => t.title.startsWith("Lanterns")) || tracks[0];
  Object.assign(lanterns, { title: "Lanterns Over Water", duration: 263, lyrics: "lrc", artist: artists[0], album: albums[0] });
  albums[0].hasCover = true;

  const playlists = [
    { id: "p0", uri: "library://playlist/0", name: "Road trip", tracks: tracks.filter((_, i) => i % 23 === 0).slice(0, 34) },
    { id: "p1", uri: "library://playlist/1", name: "Focus", tracks: tracks.filter((t) => t.album.genre === "Ambient" || t.album.genre === "Classical").slice(0, 58) },
    { id: "p2", uri: "library://playlist/2", name: "Sunday morning", tracks: tracks.filter((t) => t.album.genre === "Jazz" || t.album.genre === "Soul").slice(0, 27) },
  ];
  return { artists, albums, tracks, genres: GENRES, playlists, nowPlaying: lanterns };
}

export function lrcFor(title) {
  let t = 0;
  return LRC_LINES.map((line, i) => {
    t += i === 0 ? 8 : 11 + (i % 3) * 4;
    const m = Math.floor(t / 60), s = t % 60;
    return `[${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.00]${i === 2 && title ? line : line}`;
  }).join("\n");
}

export const PLAIN_LYRICS = "Streetlights hum a borrowed tune\nThe city sleeps beneath the moon\n\nWe walk until the stories end\nAnd start them over, start again\n\nKeep the window open wide\nLet the weather come inside";
