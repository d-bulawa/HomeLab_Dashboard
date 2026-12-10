// Target types are data: targets/index.json lists the ids, each targets/<id>.json holds rings, black, gauges and
// the source. Static rule data (no personal data), so it is fine that tools/ serves it without login.
let cache = null;
export function loadTypes() {
  if (!cache) {
    cache = (async () => {
      const idx = await (await fetch("./targets/index.json", { cache: "no-cache" })).json();
      const list = await Promise.all(idx.types.map(async (id) => {
        try { const r = await fetch(`./targets/${id}.json`, { cache: "no-cache" }); return r.ok ? await r.json() : null; } catch { return null; }
      }));
      return new Map(list.filter(Boolean).map((t) => [t.id, t]));
    })().catch((err) => { cache = null; throw err; });
  }
  return cache;
}
