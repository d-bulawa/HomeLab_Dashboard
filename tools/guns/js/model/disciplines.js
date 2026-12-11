// Which BDS discipline fits which gun. The discipline list is data (disciplines/bds.json: every code of the BDS
// Kennziffernliste with programme, class rules and references to the Sporthandbuch). kinds / cal / action are the
// tool author's reading of the class names and tables, so a match is a HELP, never a ruling: the Sporthandbuch
// decides. Result "check" = nothing speaks against it, but the gun lacks a detail or the class has a rule the
// tool cannot test (service gun, historic design, barrel length, single action, muzzle loader).

// ── calibers ──
// Canonical names so "9x19", "9 mm Para" and "9 mm Luger" are the same cartridge. First match wins.
const ALIAS = [
  [/9\s*(mm)?\s*(luger|para(bellum)?)|9\s*[x×]\s*19(?!\s*r)/, "9 mm luger"],
  [/9\s*[x×]\s*19\s*r|9\s*mm\s*r\s*federal/, "9x19 r federal"],
  [/9\s*[x×]\s*21/, "9x21"], [/9\s*[x×]\s*23/, "9x23 s"],
  [/9\s*mm\s*(kurz|short|browning\s*k)|\.380/, "9 mm browning kurz"], [/9\s*(mm\s*)?makarov|9\s*[x×]\s*18(?!\s*u)/, "9 mm makarov"],
  [/\.45\s*(acp|auto)\s*rim/, ".45 auto rim"], [/\.45\s*(acp|auto)\b|\.45\s*acp/, ".45 auto"], [/\.45\s*(long\s*)?colt|\.45\s*lc\b/, ".45 colt"], [/\.45\s*gap/, ".45 gap"],
  [/\.38\s*(spl|special)\s*wc/, ".38 special wc"], [/\.38\s*(spl|special)/, ".38 special"], [/\.38\s*super/, ".38 super auto"], [/\.38\s*long\s*colt/, ".38 long colt"],
  [/\.357\s*(mag|magnum)/, ".357 mag"], [/\.357\s*sig/, ".357 sig"], [/\.357\s*max/, ".357 maximum"],
  [/\.40\s*s\s*&?\s*w/, ".40 s&w"], [/10\s*mm\s*auto/, "10 mm auto"], [/\.44\s*(rem\.?\s*)?mag/, ".44 rem mag"], [/\.44\s*(s\s*&\s*w\s*)?spec/, ".44 s&w special"],
  [/\.44-40/, ".44-40 wcf"], [/\.30\s*(m1\s*)?carbine/, ".30 carbine"], [/7[.,]62\s*(mm\s*)?(tokarev|[x×]\s*25)/, "7,62 mm tokarev"], [/7[.,]63\s*(mm\s*)?mauser/, "7,63 mm mauser"],
  [/7[.,]65\s*(mm\s*)?(browning|[x×]\s*17)|\.32\s*(acp|auto)/, "7,65 mm browning"], [/\.32\s*s\s*&?\s*w\s*l/, ".32 s&w long"], [/\.32\s*h\s*&?\s*r/, ".32 h&r mag"], [/\.32-20/, ".32-20 win"],
  [/\.22\s*(wmr|win\.?\s*mag|winmag|magnum)/, ".22 wmr"], [/\.17\s*hmr/, ".17 hmr"],
  [/\.223|5[.,]56\s*[x×]\s*45/, ".223 rem"], [/\.308\s*win|7[.,]62\s*[x×]\s*51/, ".308 win"], [/\.300\s*(aac\s*)?(blk|blackout)/, ".300 blk"],
  [/7[.,]62\s*[x×]\s*39/, "7,62x39"], [/5[.,]45\s*[x×]\s*39/, "5,45x39"], [/\.303/, ".303 british"], [/\.30-06|7[.,]62\s*[x×]\s*63/, ".30-06"],
  [/6[.,]5\s*(mm\s*)?creedmoor/, "6,5 creedmoor"], [/6[.,]5\s*[x×]\s*55/, "6,5x55"], [/8\s*[x×]\s*57/, "8x57"], [/7[.,]62\s*[x×]\s*54/, "7,62x54r"],
  [/\.243/, ".243 win"], [/\.22-250/, ".22-250"], [/\.222/, ".222 rem"], [/\.338\s*lap/, ".338 lapua"],
];
const norm = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
/** Canonical cartridge name, or the normalised text when it is not in the alias table. */
export function canon(caliber) {
  const c = norm(caliber);
  for (const [re, key] of ALIAS) if (re.test(c)) return key;
  return c;
}

// Case length in mm (C.I.P. nominal) for the 47 mm limit of the 100 m self-loader classes (L2.02, L15.02).
const CASE_LEN = { ".223 rem": 44.7, ".300 blk": 34.7, "7,62x39": 38.7, "5,45x39": 39.4, ".308 win": 51.2, ".303 british": 56.4, ".30-06": 63.3,
  "6,5 creedmoor": 48.8, "6,5x55": 55.0, "8x57": 57.0, "7,62x54r": 53.7, ".243 win": 51.9, ".22-250": 48.6, ".222 rem": 43.2, ".338 lapua": 69.2 };
export const caseLength = (caliber) => CASE_LEN[canon(caliber)] ?? null;

/** Caliber class from the free-text caliber of a gun: bore in mm (or null), rimfire, pistol cartridge. */
export function caliberInfo(caliber = "") {
  const c = norm(caliber).replace(",", ".");
  const rimfire = /\.22\s*(l\.?r|lfb|long|wmr|win|short|mag|kurz)|\.17\s*(hmr|hm2|mach)|\blfb\b|kleinkaliber/.test(c) || /^\.22$/.test(c.trim());
  const pistol = /9\s*(mm)?\s*(luger|para|parabellum)|9\s*[x×]\s*(19|21)|\.45\s*(acp|auto|colt)|\.40\s*s\s*&?\s*w|10\s*mm\s*auto|\.38\s*(spec|spl|super)|\.357\s*(mag|sig)|\.44\s*(mag|spec|rem)|\.380|9\s*mm\s*(kurz|short|browning)/.test(c);
  let bore = null;
  const mm = c.match(/(\d{1,2}(?:\.\d{1,2})?)\s*(?:mm|[x×]\s*\d)/);
  const inch = c.match(/(?:^|[^\d])\.(\d{2,3})(?!\d)/);
  if (mm) bore = parseFloat(mm[1]);
  else if (inch) bore = Math.round(parseFloat("0." + inch[1]) * 25.4 * 100) / 100;
  if (bore != null && (bore < 2 || bore > 25)) bore = null;
  return { bore, rimfire, pistol };
}

/** Is the caliber one of the cartridges of a list (K8, L17, …)? */
export function inList(caliber, list = []) {
  const k = canon(caliber);
  return !!k && list.some((x) => canon(x) === k);
}

// Rules the tool cannot test from the gun record: they turn a fit into "check".
export const CHECK_FLAGS = ["service", "historic", "barrel", "single-action", "muzzleloader"];

/**
 * Does a gun fit a discipline? → { fit: "yes" | "check" | "no", why: [reason keys] }
 * carts = data.cartridges (lists by id).
 */
export function fitOf(disc, gun, carts = {}) {
  const why = [];
  const kinds = disc.kinds || [];
  if (kinds.length && !kinds.includes(gun.kind)) return { fit: "no", why: ["kind"] };
  let unsure = false;
  const flag = (k) => { unsure = true; if (!why.includes(k)) why.push(k); };
  const cal = disc.cal || {};
  const ci = caliberInfo(gun.caliber);
  const has = !!norm(gun.caliber);
  const lists = [cal.list, ...(cal.lists || [])].filter(Boolean);
  if (lists.length) {
    if (!has) flag("caliber");
    else if (!lists.some((id) => inList(gun.caliber, carts[id]?.list))) return { fit: "no", why: ["caliber"] };
  }
  if (cal.notList && has && inList(gun.caliber, carts[cal.notList]?.list)) return { fit: "no", why: ["caliber"] };
  if (cal.rimfire) { if (!has) flag("caliber"); else if (!ci.rimfire) return { fit: "no", why: ["caliber"] }; }
  if (cal.centrefire && has && ci.rimfire) return { fit: "no", why: ["caliber"] };
  if (cal.pistol) {
    if (!has) flag("caliber");
    else if (!ci.pistol && !inList(gun.caliber, carts.L17?.list)) return { fit: "no", why: ["caliber"] };
  }
  if (cal.bore) {
    const b = cal.bore;
    if (ci.bore == null) flag("bore");
    else if ((b.max != null && ci.bore > b.max + 1e-9) || (b.over != null && ci.bore <= b.over + 1e-9) || (b.min != null && ci.bore < b.min - 0.05)) return { fit: "no", why: ["bore"] };
  }
  if (cal.caseLen) {
    const len = caseLength(gun.caliber);
    if (len == null) flag("case");
    else if ((cal.caseLen.under != null && len >= cal.caseLen.under) || (cal.caseLen.min != null && len < cal.caseLen.min)) return { fit: "no", why: ["case"] };
  }
  if (cal.centrefire && has && !ci.rimfire && ci.bore == null && !ci.pistol && !lists.length && !cal.bore && !cal.caseLen) flag("caliber");
  if (disc.action?.length) {
    if (!gun.action) flag("action");
    else if (!disc.action.includes(gun.action)) return { fit: "no", why: ["action"] };
  }
  for (const f of disc.flags || []) if (CHECK_FLAGS.includes(f)) flag(f);
  return { fit: unsure ? "check" : "yes", why };
}

/** Active guns that fit (yes or check), best first. */
export function gunsFor(disc, guns, carts = {}) {
  return guns.filter((g) => !g.archived).map((gun) => ({ gun, ...fitOf(disc, gun, carts) })).filter((x) => x.fit !== "no")
    .sort((a, b) => (a.fit === "yes" ? 0 : 1) - (b.fit === "yes" ? 0 : 1));
}

// ── grouping ──
/** Gun group of a discipline: short, long, shotgun, air, other. */
export function gunGroup(disc) {
  const k = disc.kinds || [];
  if (k.includes("pistol") || k.includes("revolver")) return "short";
  if (k.includes("rifle")) return "long";
  if (k.includes("shotgun")) return "shotgun";
  if (k.includes("air")) return "air";
  return "other";
}
/** First distance in metres from the programme distance text ("25 m", "50 m / 100 m", "5–20 m"), else null. */
export function distanceOf(disc) {
  const m = String(disc.distance || "").match(/(\d+)\s*(?:m\b|–|\/)/);
  return m ? Number(m[1]) : null;
}
/** Key to group a discipline by: "part" | "programme" | "distance" | "gun" | "wbk". */
export function groupKey(disc, by) {
  if (by === "part") return disc.part;
  if (by === "programme") return disc.programme;
  if (by === "gun") return gunGroup(disc);
  if (by === "wbk") return disc.wbk;
  const d = distanceOf(disc);
  return /parcours|stages|flugziele|mehrere|–|\//i.test(disc.distance || "") || d == null ? "several" : String(d);
}

/** Text a search looks in: code, pair code, names, targets. */
export const searchText = (d) => `${d.code} ${d.pair || ""} ${d.discipline} ${d.cls} ${(d.targets || []).map((z) => z.z + " " + z.name).join(" ")}`.toLowerCase();
