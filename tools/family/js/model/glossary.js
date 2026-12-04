// Display translation of common free-text values (occupation, cause of death, well-known
// places) between English and German. Local word list only: the data never leaves the
// browser, so there is no translation service. The stored text is never changed; a value
// that is not in the list is shown as entered.
//
// Entries: [English, German masculine, German feminine (optional)]. Matching ignores case,
// surrounding spaces and a trailing period.

const OCCUPATIONS = [
  ["Accountant", "Buchhalter", "Buchhalterin"], ["Actor", "Schauspieler", "Schauspielerin"],
  ["Architect", "Architekt", "Architektin"], ["Artist", "Künstler", "Künstlerin"],
  ["Baker", "Bäcker", "Bäckerin"], ["Bank Clerk", "Bankkaufmann", "Bankkauffrau"],
  ["Barber", "Friseur", "Friseurin"], ["Hairdresser", "Friseur", "Friseurin"],
  ["Blacksmith", "Schmied", "Schmiedin"], ["Bookkeeper", "Buchhalter", "Buchhalterin"],
  ["Bricklayer", "Maurer", "Maurerin"], ["Butcher", "Metzger", "Metzgerin"],
  ["Butcher", "Fleischer", "Fleischerin"], ["Carpenter", "Zimmermann", "Zimmerin"],
  ["Joiner", "Tischler", "Tischlerin"], ["Cabinetmaker", "Schreiner", "Schreinerin"],
  ["Chemist", "Chemiker", "Chemikerin"], ["Pharmacist", "Apotheker", "Apothekerin"],
  ["Civil Servant", "Beamter", "Beamtin"], ["Clerk", "Angestellter", "Angestellte"],
  ["Office Clerk", "Bürokaufmann", "Bürokauffrau"], ["Merchant", "Kaufmann", "Kauffrau"],
  ["Shopkeeper", "Händler", "Händlerin"], ["Salesperson", "Verkäufer", "Verkäuferin"],
  ["Cook", "Koch", "Köchin"], ["Chef", "Koch", "Köchin"], ["Dentist", "Zahnarzt", "Zahnärztin"],
  ["Designer", "Designer", "Designerin"], ["Doctor", "Arzt", "Ärztin"], ["Physician", "Arzt", "Ärztin"],
  ["Driver", "Fahrer", "Fahrerin"], ["Truck Driver", "Lkw-Fahrer", "Lkw-Fahrerin"],
  ["Bus Driver", "Busfahrer", "Busfahrerin"], ["Electrician", "Elektriker", "Elektrikerin"],
  ["Engineer", "Ingenieur", "Ingenieurin"], ["Software Developer", "Softwareentwickler", "Softwareentwicklerin"],
  ["Developer", "Entwickler", "Entwicklerin"], ["Programmer", "Programmierer", "Programmiererin"],
  ["Farmer", "Bauer", "Bäuerin"], ["Farmer", "Landwirt", "Landwirtin"], ["Fisherman", "Fischer", "Fischerin"],
  ["Firefighter", "Feuerwehrmann", "Feuerwehrfrau"], ["Gardener", "Gärtner", "Gärtnerin"],
  ["Glazier", "Glaser", "Glaserin"], ["Housewife", "Hausfrau", "Hausfrau"], ["Homemaker", "Hausmann", "Hausfrau"],
  ["Innkeeper", "Gastwirt", "Gastwirtin"], ["Journalist", "Journalist", "Journalistin"],
  ["Judge", "Richter", "Richterin"], ["Lawyer", "Anwalt", "Anwältin"], ["Lawyer", "Rechtsanwalt", "Rechtsanwältin"],
  ["Laborer", "Arbeiter", "Arbeiterin"], ["Worker", "Arbeiter", "Arbeiterin"], ["Factory Worker", "Fabrikarbeiter", "Fabrikarbeiterin"],
  ["Librarian", "Bibliothekar", "Bibliothekarin"], ["Locksmith", "Schlosser", "Schlosserin"],
  ["Machinist", "Maschinist", "Maschinistin"], ["Mechanic", "Mechaniker", "Mechanikerin"],
  ["Car Mechanic", "Kfz-Mechaniker", "Kfz-Mechanikerin"], ["Manager", "Manager", "Managerin"],
  ["Managing Director", "Geschäftsführer", "Geschäftsführerin"], ["Mason", "Steinmetz", "Steinmetzin"],
  ["Midwife", "Hebamme", "Hebamme"], ["Miller", "Müller", "Müllerin"], ["Miner", "Bergmann", "Bergfrau"],
  ["Musician", "Musiker", "Musikerin"], ["Nurse", "Krankenpfleger", "Krankenschwester"],
  ["Nurse", "Pfleger", "Pflegerin"], ["Optician", "Optiker", "Optikerin"], ["Painter", "Maler", "Malerin"],
  ["Photographer", "Fotograf", "Fotografin"], ["Pilot", "Pilot", "Pilotin"], ["Plumber", "Klempner", "Klempnerin"],
  ["Plumber", "Installateur", "Installateurin"], ["Police Officer", "Polizist", "Polizistin"],
  ["Postman", "Briefträger", "Briefträgerin"], ["Mail Carrier", "Postbote", "Postbotin"],
  ["Priest", "Pfarrer", "Pfarrerin"], ["Pastor", "Pastor", "Pastorin"], ["Printer", "Drucker", "Druckerin"],
  ["Professor", "Professor", "Professorin"], ["Psychologist", "Psychologe", "Psychologin"],
  ["Railway Worker", "Eisenbahner", "Eisenbahnerin"], ["Retired", "Rentner", "Rentnerin"],
  ["Pensioner", "Pensionär", "Pensionärin"], ["Roofer", "Dachdecker", "Dachdeckerin"],
  ["Sailor", "Seemann", "Seefrau"], ["Scientist", "Wissenschaftler", "Wissenschaftlerin"],
  ["Secretary", "Sekretär", "Sekretärin"], ["Shoemaker", "Schuhmacher", "Schuhmacherin"],
  ["Cobbler", "Schuster", "Schusterin"], ["Soldier", "Soldat", "Soldatin"], ["Student", "Student", "Studentin"],
  ["Pupil", "Schüler", "Schülerin"], ["Tailor", "Schneider", "Schneiderin"], ["Teacher", "Lehrer", "Lehrerin"],
  ["Primary School Teacher", "Grundschullehrer", "Grundschullehrerin"], ["Technician", "Techniker", "Technikerin"],
  ["Trainee", "Auszubildender", "Auszubildende"], ["Apprentice", "Lehrling", "Lehrling"],
  ["Translator", "Übersetzer", "Übersetzerin"], ["Veterinarian", "Tierarzt", "Tierärztin"],
  ["Waiter", "Kellner", "Kellnerin"], ["Weaver", "Weber", "Weberin"], ["Welder", "Schweißer", "Schweißerin"],
  ["Writer", "Schriftsteller", "Schriftstellerin"], ["Author", "Autor", "Autorin"],
  ["Self-Employed", "Selbstständig", "Selbstständig"], ["Entrepreneur", "Unternehmer", "Unternehmerin"],
  ["Unemployed", "Arbeitslos", "Arbeitslos"], ["Consultant", "Berater", "Beraterin"],
  ["Social Worker", "Sozialarbeiter", "Sozialarbeiterin"], ["Educator", "Erzieher", "Erzieherin"],
  ["Nursery Teacher", "Erzieher", "Erzieherin"], ["Caregiver", "Altenpfleger", "Altenpflegerin"],
  ["Policeman", "Polizist", "Polizistin"], ["Tax Advisor", "Steuerberater", "Steuerberaterin"],
  ["Industrial Clerk", "Industriekaufmann", "Industriekauffrau"], ["Real Estate Agent", "Makler", "Maklerin"],
  ["IT Specialist", "Informatiker", "Informatikerin"], ["Computer Scientist", "Informatiker", "Informatikerin"],
  ["Physiotherapist", "Physiotherapeut", "Physiotherapeutin"], ["Pharmacy Assistant", "PTA", "PTA"],
  ["Medical Assistant", "Arzthelfer", "Arzthelferin"], ["Kindergarten Teacher", "Kindergärtner", "Kindergärtnerin"],
  ["Landlord", "Vermieter", "Vermieterin"], ["Coachman", "Kutscher", "Kutscherin"], ["Servant", "Knecht", "Magd"],
  ["Maid", "Dienstmädchen", "Dienstmädchen"], ["Day Laborer", "Tagelöhner", "Tagelöhnerin"],
  ["Cooper", "Böttcher", "Böttcherin"], ["Saddler", "Sattler", "Sattlerin"], ["Potter", "Töpfer", "Töpferin"],
  ["Seamstress", "Schneiderin", "Näherin"], ["Master Carpenter", "Zimmermeister", "Zimmermeisterin"],
  ["Ship's Engineer", "Schiffsingenieur", "Schiffsingenieurin"], ["Mechanical Engineer", "Maschinenbauingenieur", "Maschinenbauingenieurin"],
  ["Sound Engineer", "Toningenieur", "Toningenieurin"], ["Harbour Pilot", "Lotse", "Lotsin"], ["Harbor Pilot", "Hafenlotse", "Hafenlotsin"],
  ["Bookseller", "Buchhändler", "Buchhändlerin"], ["Boat Builder", "Bootsbauer", "Bootsbauerin"], ["Master Craftsman", "Meister", "Meisterin"],
  ["Brewer", "Brauer", "Brauerin"], ["Watchmaker", "Uhrmacher", "Uhrmacherin"], ["Goldsmith", "Goldschmied", "Goldschmiedin"],
];

const CAUSES = [
  ["Cancer", "Krebs"], ["Lung Cancer", "Lungenkrebs"], ["Breast Cancer", "Brustkrebs"], ["Heart Attack", "Herzinfarkt"],
  ["Heart Failure", "Herzversagen"], ["Heart Disease", "Herzkrankheit"], ["Cardiac Arrest", "Herzstillstand"],
  ["Stroke", "Schlaganfall"], ["Pneumonia", "Lungenentzündung"], ["Tuberculosis", "Tuberkulose"],
  ["Influenza", "Grippe"], ["Flu", "Grippe"], ["Old Age", "Altersschwäche"], ["Natural Causes", "Natürliche Ursachen"],
  ["Accident", "Unfall"], ["Car Accident", "Autounfall"], ["Traffic Accident", "Verkehrsunfall"],
  ["Work Accident", "Arbeitsunfall"], ["Drowning", "Ertrinken"], ["Drowned", "Ertrunken"],
  ["Killed in Action", "Gefallen"], ["Fallen in War", "Im Krieg gefallen"], ["Missing in Action", "Vermisst"],
  ["Dementia", "Demenz"], ["Alzheimer's Disease", "Alzheimer"], ["Diabetes", "Diabetes"],
  ["Kidney Failure", "Nierenversagen"], ["Liver Failure", "Leberversagen"], ["Sepsis", "Blutvergiftung"],
  ["Childbirth", "Geburt"], ["Complications in Childbirth", "Komplikationen bei der Geburt"],
  ["Stillborn", "Totgeburt"], ["Infection", "Infektion"], ["Covid-19", "Covid-19"], ["Typhus", "Typhus"],
  ["Diphtheria", "Diphtherie"], ["Measles", "Masern"], ["Cholera", "Cholera"], ["Unknown", "Unbekannt"],
  ["Suicide", "Suizid"], ["Illness", "Krankheit"], ["Long Illness", "Lange Krankheit"], ["Fever", "Fieber"],
  ["Pulmonary Embolism", "Lungenembolie"], ["Leukemia", "Leukämie"], ["Brain Tumor", "Hirntumor"],
];

const PLACES = [
  ["Munich", "München"], ["Cologne", "Köln"], ["Nuremberg", "Nürnberg"], ["Hanover", "Hannover"],
  ["Brunswick", "Braunschweig"], ["Vienna", "Wien"], ["Zurich", "Zürich"], ["Geneva", "Genf"],
  ["Prague", "Prag"], ["Warsaw", "Warschau"], ["Breslau", "Breslau"], ["Wroclaw", "Breslau"],
  ["Gdansk", "Danzig"], ["Rome", "Rom"], ["Milan", "Mailand"], ["Venice", "Venedig"], ["Naples", "Neapel"],
  ["Florence", "Florenz"], ["Lisbon", "Lissabon"], ["Moscow", "Moskau"], ["Brussels", "Brüssel"],
  ["Copenhagen", "Kopenhagen"], ["Athens", "Athen"], ["The Hague", "Den Haag"], ["Strasbourg", "Straßburg"],
  ["Germany", "Deutschland"], ["Austria", "Österreich"], ["Switzerland", "Schweiz"], ["Poland", "Polen"],
  ["Netherlands", "Niederlande"], ["Belgium", "Belgien"], ["France", "Frankreich"], ["Italy", "Italien"],
  ["Spain", "Spanien"], ["Russia", "Russland"], ["Turkey", "Türkei"], ["Czech Republic", "Tschechien"],
  ["Hungary", "Ungarn"], ["Romania", "Rumänien"], ["Croatia", "Kroatien"], ["Greece", "Griechenland"],
  ["Denmark", "Dänemark"], ["Sweden", "Schweden"], ["Norway", "Norwegen"], ["Finland", "Finnland"],
  ["United States", "USA"], ["USA", "USA"], ["United Kingdom", "Großbritannien"], ["England", "England"],
  ["Ireland", "Irland"], ["Canada", "Kanada"], ["Australia", "Australien"], ["Silesia", "Schlesien"],
  ["East Prussia", "Ostpreußen"], ["Pomerania", "Pommern"], ["Bavaria", "Bayern"], ["Saxony", "Sachsen"],
  ["Lower Saxony", "Niedersachsen"], ["Hesse", "Hessen"], ["Thuringia", "Thüringen"], ["Westphalia", "Westfalen"],
];

const norm = (s) => s.normalize("NFC").trim().replace(/\.$/, "").toLowerCase();

function build(list) {
  const fromEn = new Map(), fromDe = new Map();
  for (const [en, m, f] of list) {
    if (!fromEn.has(norm(en))) fromEn.set(norm(en), { m, f: f || m });
    for (const de of [m, f].filter(Boolean)) if (!fromDe.has(norm(de))) fromDe.set(norm(de), en);
  }
  return { fromEn, fromDe };
}
const TABLES = { occupation: build(OCCUPATIONS), cause: build(CAUSES), place: build(PLACES) };

/**
 * `value` shown in `lang` ("en" | "de"). kind: occupation | cause | place. gender picks
 * the German form. Places are translated per comma-separated part ("Köln, Deutschland").
 */
export function translateText(value, lang, kind = "occupation", gender = "") {
  if (!value || typeof value !== "string") return value || "";
  const tab = TABLES[kind];
  if (!tab) return value;
  if (kind === "place" && value.includes(",")) return value.split(",").map((x) => translateText(x, lang, kind, gender)).join(",");
  const lead = value.match(/^\s*/)[0];
  const k = norm(value);
  if (!k) return value;
  if (lang === "de") {
    const de = tab.fromEn.get(k);
    if (de) return lead + (gender === "female" ? de.f : de.m);
    return value;
  }
  const en = tab.fromDe.get(k);
  return en ? lead + en : value;
}
