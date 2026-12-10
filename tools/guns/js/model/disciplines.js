// Which BDS discipline fits which gun. The discipline list is data (disciplines/bds.json, from Sporthandbuch
// Teil Z Anhang 1). Gun type, caliber class, bore limit, action and sight of a discipline are read from its
// name (see the $comment in the file), so a match is a HELP, never a ruling: the Sporthandbuch decides.

/** Caliber class from the free-text caliber of a gun: bore in mm (or null), rimfire, pistol cartridge. */
export function caliberInfo(caliber = "") {
  const c = String(caliber).toLowerCase().replace(",", ".");
  const rimfire = /\.22\s*(l\.?r|lfb|long|wmr|win|short|mag)|\.17\s*(hmr|hm2|mach)|\blfb\b|kleinkaliber/.test(c) || /^\.22$/.test(c.trim());
  const pistol = /9\s*(mm)?\s*(luger|para|parabellum)|9\s*[x×]\s*(19|21)|\.45\s*(acp|auto|colt)|\.40\s*s\s*&?\s*w|10\s*mm\s*auto|\.38\s*(spec|super)|\.357\s*(mag|sig)|\.44\s*(mag|spec)|\.380|9\s*mm\s*(kurz|short|browning)/.test(c);
  let bore = null;
  const mm = c.match(/(\d{1,2}(?:\.\d{1,2})?)\s*(?:mm|[x×]\s*\d)/);
  const inch = c.match(/(?:^|[^\d])\.(\d{2,3})(?!\d)/);
  if (mm) bore = parseFloat(mm[1]);
  else if (inch) bore = Math.round(parseFloat("0." + inch[1]) * 25.4 * 100) / 100;
  if (bore != null && (bore < 2 || bore > 25)) bore = null;
  return { bore, rimfire, pistol };
}

const KIND_OF = { short: ["pistol", "revolver"], long: ["rifle"], shotgun: ["shotgun"], air: ["air"] };

/**
 * Does a gun fit a discipline? → { fit: "yes" | "check" | "no", why: [reason keys] }
 * "check" = nothing speaks against it, but the gun lacks a field the discipline needs (action, caliber).
 */
export function fitOf(disc, gun) {
  const why = [];
  if (disc.gun !== "any" && !(KIND_OF[disc.gun] || []).includes(gun.kind)) return { fit: "no", why: ["kind"] };
  let unsure = false;
  if (disc.caliber !== "any" || disc.bore) {
    const ci = caliberInfo(gun.caliber);
    if (disc.caliber === "rimfire" && !ci.rimfire) return { fit: "no", why: ["caliber"] };
    if (disc.caliber === "pistol" && !ci.pistol) return { fit: "no", why: ["caliber"] };
    if (disc.caliber === "centrefire" && ci.rimfire) return { fit: "no", why: ["caliber"] };
    if (disc.bore) {
      if (ci.bore == null) { unsure = true; why.push("bore"); }
      else if (disc.bore.max != null && ci.bore > disc.bore.max + 1e-9) return { fit: "no", why: ["bore"] };
      else if (disc.bore.over != null && ci.bore <= disc.bore.over + 1e-9) return { fit: "no", why: ["bore"] };
    }
    if (disc.caliber === "centrefire" && !ci.rimfire && ci.bore == null && !ci.pistol && !why.includes("bore")) { unsure = true; why.push("caliber"); }
  }
  if (disc.action) {
    if (!gun.action) { unsure = true; why.push("action"); }
    else if (gun.action !== disc.action) return { fit: "no", why: ["action"] };
  }
  return { fit: unsure ? "check" : "yes", why };
}

/** Active guns that fit (yes or check), best first. */
export function gunsFor(disc, guns) {
  return guns.filter((g) => !g.archived).map((gun) => ({ gun, ...fitOf(disc, gun) })).filter((x) => x.fit !== "no")
    .sort((a, b) => (a.fit === "yes" ? 0 : 1) - (b.fit === "yes" ? 0 : 1));
}

/** Section key of a discipline for grouping in the list: distance or "other". */
export const sectionOf = (disc) => (disc.distance ? `${disc.distance} m` : "other");
