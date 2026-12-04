// Fictional sample family for ?mock=1 and the tests: 41 people over 5 generations.
// Every special case the tree has to handle appears at least once:
//   multiple partners and remarriage (Thomas, Sabine, Clara), half-siblings (Lea/Paul,
//   Lea/Nora, Emma/Jakob), unknown parent (Emma's father: Clara and Tim, Tim is step-parent), a child without a partner
//   (Finn and Lina, mother unknown), same-sex partners (Rita and Elise), name changes (née …), twins
//   (Mila and Theo), deceased people, adopted (Ben, Sofie by Elise), foster (Mara),
//   step (Tim for Emma), fuzzy dates (about, before, between, year only), a private person
//   (Mara), one plausibility hint (Luise would have been 11) and Walter emigrated and has no descendants in the tree.

import { SCHEMA } from "../model/model.js";

const D = (v, q = "exact", v2) => (v2 ? { q, v, v2 } : { q, v });

const P = [
  // id, given, surname, birthName, birth, birthPlace, death, deathPlace, extra
  // ── generation 0 ──
  ["wilhelm", "Wilhelm", "Mace", "", D("1899-03-02"), "Breslau", D("1967-11-20"), "Hamburg", { occupation: "Carpenter" }],
  ["grete", "Grete", "Mace", "Hahn", D("1902", "about"), "Breslau", D("1979-01"), "Hamburg", {}],
  ["ernst", "Ernst", "Vogt", "", D("1901-06-14"), "Kiel", D("1972"), "Kiel", { occupation: "Ship's engineer" }],
  ["erna", "Erna", "Vogt", "Lange", D("1905"), "Kiel", D("1988-04-03"), "Kiel", {}],
  ["friedrich", "Friedrich", "Berger", "", D("1895", "between", "1900"), "Lübeck", D("1950", "before"), "", {}],
  ["luise", "Luise", "Berger", "Krause", D("1902"), "Lübeck", D("1981"), "Lübeck", {}],
  // ── generation 1 ──
  ["heinrich", "Heinrich", "Mace", "", D("1931", "about"), "Breslau", D("1998-08-14"), "Hamburg", {
    nickname: "Heini", occupation: "Master carpenter", residence: "Hamburg-Altona", tags: ["Emigrated", "Carpenter"],
    notes: "Came to Hamburg in 1946 with his brother Walter. Ran a joinery in Altona until 1991.", immichId: "im-heinrich",
  }],
  ["marta", "Marta", "Mace", "Kühn", D("1934-05-09"), "Hamburg", D("2015-02-11"), "Hamburg", { occupation: "Seamstress" }],
  ["walter", "Walter", "Mace", "", D("1928-10-01"), "Breslau", D("2004-07"), "Toronto", { residence: "Toronto, Canada", tags: ["Emigrated"] }],
  ["karlv", "Karl", "Vogt", "", D("1930-02-17"), "Kiel", D("1990-09-30"), "Kiel", { occupation: "Teacher" }],
  ["hilde", "Hilde", "Vogt", "Brandt", D("1933-12-24"), "Flensburg", null, "", { residence: "Kiel" }],
  ["hans", "Hans", "Berger", "", D("1912"), "Lübeck", D("1994-03-05"), "Lübeck", { occupation: "Harbour pilot" }],
  ["ruth", "Ruth", "Berger", "Schulz", D("1936-07-08"), "Lübeck", D("2011"), "Lübeck", {}],
  ["karlw", "Karl", "Wendt", "", D("1935-01-12"), "Schwerin", D("2009-10-02"), "Hamburg", {}],
  ["ida", "Ida", "Wendt", "Peters", D("1938-09-19"), "Rostock", null, "", { residence: "Hamburg" }],
  // ── generation 2 ──
  ["peter", "Peter", "Mace", "", D("1958-04-22"), "Hamburg", null, "", { occupation: "Electrician", residence: "Hamburg" }],
  ["anna", "Anna", "Mace", "Vogt", D("1961-08-30"), "Kiel", null, "", { occupation: "Nurse", residence: "Hamburg" }],
  ["rita", "Rita", "Mace", "", D("1960-01-15"), "Hamburg", null, "", { occupation: "Architect", residence: "Bremen" }],
  ["elise", "Elise", "Mace", "Hartmann", D("1963-03-03"), "Bremen", null, "", { occupation: "Librarian", residence: "Bremen" }],
  ["uwe", "Uwe", "Vogt", "", D("1958-11-11"), "Kiel", null, "", { occupation: "Fisherman", residence: "Kiel" }],
  ["marie", "Marie", "Vogt", "Jensen", D("1960", "about"), "Aarhus", null, "", { residence: "Kiel" }],
  ["thomas", "Thomas", "Berger", "", D("1960-05-05"), "Lübeck", null, "", { occupation: "Bookseller", residence: "Lübeck" }],
  ["sabine", "Sabine", "Wendt", "", D("1963-02-27"), "Hamburg", null, "", { occupation: "Photographer", residence: "Hamburg" }],
  ["petra", "Petra", "Berger", "Möller", D("1965-10-10"), "Lübeck", null, "", { residence: "Lübeck" }],
  ["jens", "Jens", "Albers", "", D("1961-06-06"), "Hamburg", null, "", { residence: "Hamburg" }],
  // ── generation 3 ──
  ["clara", "Clara", "Mace", "", D("1987-07-19"), "Hamburg", null, "", { occupation: "Doctor", residence: "Berlin" }],
  ["jonas", "Jonas", "Mace", "", D("1989-03-14"), "Hamburg", null, "", {
    occupation: "Mechanical engineer", residence: "Lübeck", tags: ["Engineer"], immichId: "im-jonas",
  }],
  ["lea", "Lea", "Mace", "Berger", D("1991-09-02"), "Lübeck", null, "", { occupation: "Teacher", residence: "Lübeck", immichId: "im-lea" }],
  ["paul", "Paul", "Berger", "", D("1996-12-01"), "Lübeck", null, "", { occupation: "Student", residence: "Kiel" }],
  ["nora", "Nora", "Wendt", "", D("1999-04-18"), "Hamburg", null, "", { residence: "Hamburg" }],
  ["finn", "Finn", "Vogt", "", D("1985-08-08"), "Kiel", null, "", { occupation: "Boat builder", residence: "Kiel" }],
  ["ben", "Ben", "Vogt", "", D("1990-01-25"), "Gdańsk", null, "", { residence: "Kiel" }],
  ["sofie", "Sofie", "Mace", "", D("1994-06-30"), "Bremen", null, "", { residence: "Bremen" }],
  ["mara", "Mara", "Kowalski", "", D("2005-02-14"), "Bremen", null, "", { private: true, notes: "Foster child since 2011." }],
  ["tim", "Tim", "Schröder", "", D("1984-11-03"), "Berlin", null, "", { occupation: "Sound engineer", residence: "Berlin" }],
  // ── generation 4 ──
  ["emma", "Emma", "Mace", "", D("2014-05-21"), "Berlin", null, "", {}],
  ["jakob", "Jakob", "Schröder", "", D("2020-10-12"), "Berlin", null, "", {}],
  ["mila", "Mila", "Mace", "", D("2019-06-02"), "Lübeck", null, "", { immichId: "im-mila" }],
  ["theo", "Theo", "Mace", "", D("2019-06-02"), "Lübeck", null, "", { immichId: "im-theo" }],
  ["ida2", "Ida", "Mace", "", D("2023-01-09"), "Lübeck", null, "", {}],
  ["lina", "Lina", "Vogt", "", D("2017-03-27"), "Kiel", null, "", {}],
];

// [id, partnerA, partnerB, kind, start, end, children: [id | [id, {parent: rel}]]]
const U = [
  ["u_wg", "wilhelm", "grete", "married", D("1926"), null, ["walter", "heinrich"]],
  ["u_ee", "ernst", "erna", "married", D("1928-05"), null, ["karlv"]],
  ["u_fl", "friedrich", "luise", "married", D("1912", "about"), null, ["hans"]],
  ["u_hm", "heinrich", "marta", "married", D("1956-06-16"), D("1998-08-14"), ["peter", "rita"]],
  ["u_kh", "karlv", "hilde", "married", D("1955"), null, ["uwe", "anna"]],
  ["u_hr", "hans", "ruth", "married", D("1958-09"), null, ["thomas"]],
  ["u_ki", "karlw", "ida", "married", D("1960-04-02"), null, ["sabine"]],
  ["u_pa", "peter", "anna", "married", D("1985-05-24"), null, ["clara", "jonas"]],
  ["u_re", "rita", "elise", "married", D("2017-10-01"), null, [["sofie", { elise: "adopted" }], ["mara", { rita: "foster", elise: "foster" }]]],
  ["u_um", "uwe", "marie", "married", D("1984"), null, ["finn", ["ben", { uwe: "adopted", marie: "adopted" }]]],
  ["u_ts", "thomas", "sabine", "divorced", D("1990-06-01"), D("1995-03"), ["lea"]],
  ["u_tp", "thomas", "petra", "married", D("1996-04-20"), null, ["paul"]],
  ["u_sj", "sabine", "jens", "partner", D("1997"), null, ["nora"]],
  ["u_jl", "jonas", "lea", "married", D("2016-08-13"), null, ["mila", "theo", "ida2"]],
  ["u_ct", "clara", "tim", "partner", D("2018"), null, ["jakob", ["emma", { tim: "step" }]]],
  ["u_f", "finn", null, "unknown", null, null, ["lina"]],
];

export function mockFamily() {
  const now = "2026-12-02T20:14:00.000Z";
  const tree = { schema: SCHEMA, meta: { homeId: "p_jonas", title: "Mace Family" }, people: {}, unions: {}, files: {} };
  for (const [id, given, surname, birthName, bd, bp, dd, dp, extra] of P) {
    const pid = `p_${id}`;
    tree.people[pid] = {
      id: pid, given, surname, birthName, nickname: "", gender: "",
      birth: { date: bd, place: bp }, death: dd || dp ? { date: dd, place: dp } : null, deceased: !!dd,
      occupation: "", residence: "", notes: "",
      photo: null, photos: [], attachments: [], tags: [], immichId: null, private: false,
      createdAt: "2026-11-20T18:00:00.000Z", updatedAt: now, updatedBy: "Jonas",
      ...extra,
    };
  }
  const pid = (x) => (x ? `p_${x}` : null);
  for (const [id, a, b, kind, start, end, children] of U) {
    tree.unions[id] = {
      id, partners: [pid(a), pid(b)], kind, start, end,
      children: children.map((c) => {
        const [cid, rel] = Array.isArray(c) ? c : [c, null];
        const out = { id: pid(cid) };
        if (rel && Object.keys(rel).length) out.rel = Object.fromEntries(Object.entries(rel).map(([k, v]) => [pid(k), v]));
        return out;
      }),
    };
  }
  // Files (content is generated by the MockStore).
  const F = (id, name, type, size, title, date, tag) => (tree.files[id] = { id, name, type, size, title, date, tag, uploadedAt: now });
  F("f_heinrich_photo", "heinrich.jpg", "image/jpeg", 48211, "Portrait", D("1975", "about"), "Photo");
  F("f_heinrich_death", "sterbeurkunde-1998.pdf", "application/pdf", 389120, "Death certificate", D("1998"), "Certificate");
  F("f_heinrich_wedding", "hochzeit-1956.jpg", "image/jpeg", 2202010, "Wedding with Marta", D("1956-06"), "Photo");
  F("f_heinrich_letter", "brief-an-walter.txt", "text/plain", 6144, "Letter to Walter", D("1950", "before"), "Letter");
  F("f_jonas_photo", "jonas.jpg", "image/jpeg", 51200, "Portrait", D("2024"), "Photo");
  F("f_jonas_birth", "geburtsurkunde-1989.pdf", "application/pdf", 421888, "Birth certificate", D("1989"), "Certificate");
  F("f_lea_photo", "lea.jpg", "image/jpeg", 50112, "Portrait", D("2024"), "Photo");
  F("f_marta_photo", "marta.jpg", "image/jpeg", 47001, "Portrait", D("1990", "about"), "Photo");
  F("f_mila_photo", "mila.jpg", "image/jpeg", 40210, "Portrait", D("2025"), "Photo");
  F("f_theo_photo", "theo.jpg", "image/jpeg", 40990, "Portrait", D("2025"), "Photo");
  F("f_peter_photo", "peter.jpg", "image/jpeg", 46100, "Portrait", D("2020"), "Photo");
  F("f_anna_photo", "anna.jpg", "image/jpeg", 45800, "Portrait", D("2020"), "Photo");
  const p = tree.people;
  // genders (most people; a few stay open, as in real data)
  const FEMALE = ["grete", "erna", "luise", "marta", "hilde", "ruth", "ida", "anna", "rita", "elise", "marie", "sabine", "petra", "clara", "lea", "nora", "sofie", "mara", "emma", "mila", "ida2", "lina"];
  const MALE = ["wilhelm", "ernst", "friedrich", "heinrich", "walter", "karlv", "hans", "karlw", "peter", "uwe", "thomas", "jens", "jonas", "paul", "finn", "ben", "tim", "jakob", "theo"];
  for (const x of FEMALE) p[`p_${x}`].gender = "female";
  for (const x of MALE) p[`p_${x}`].gender = "male";
  p.p_jonas.middle = "Peter";
  p.p_heinrich.photo = "f_heinrich_photo";
  p.p_heinrich.attachments = ["f_heinrich_death", "f_heinrich_wedding", "f_heinrich_letter"];
  p.p_heinrich.photos = ["f_heinrich_wedding"];
  p.p_jonas.photo = "f_jonas_photo";
  p.p_jonas.attachments = ["f_jonas_birth"];
  p.p_lea.photo = "f_lea_photo";
  p.p_marta.photo = "f_marta_photo";
  p.p_mila.photo = "f_mila_photo";
  p.p_theo.photo = "f_theo_photo";
  p.p_peter.photo = "f_peter_photo";
  p.p_anna.photo = "f_anna_photo";
  return tree;
}

/** Sample change log entries for the history panel. */
export function mockChanges() {
  return [
    { at: "2026-12-02T20:14:00.000Z", user: "Jonas", summary: "Edited Heinrich Mace" },
    { at: "2026-12-01T19:02:00.000Z", user: "Lea", summary: "Added Ida Mace" },
    { at: "2026-11-28T08:40:00.000Z", user: "Jonas", summary: "Added attachment to Heinrich Mace" },
    { at: "2026-11-20T18:00:00.000Z", user: "Jonas", summary: "Imported archive" },
  ];
}
