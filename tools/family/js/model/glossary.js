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
  ["Sound Engineer", "Toningenieur", "Toningenieurin"], ["Harbor Pilot", "Hafenlotse", "Hafenlotsin"], ["Pilot (Ship)", "Lotse", "Lotsin"],
  ["Bookseller", "Buchhändler", "Buchhändlerin"], ["Boat Builder", "Bootsbauer", "Bootsbauerin"], ["Master Craftsman", "Meister", "Meisterin"],
  ["Brewer", "Brauer", "Brauerin"], ["Watchmaker", "Uhrmacher", "Uhrmacherin"], ["Goldsmith", "Goldschmied", "Goldschmiedin"],
  // trades and crafts
  ["Master Baker", "Bäckermeister", "Bäckermeisterin"], ["Confectioner", "Konditor", "Konditorin"],
  ["Pastry Chef", "Konditor", "Konditorin"], ["Plasterer", "Stuckateur", "Stuckateurin"], ["Tiler", "Fliesenleger", "Fliesenlegerin"],
  ["Upholsterer", "Polsterer", "Polsterin"], ["Wheelwright", "Stellmacher", "Stellmacherin"], ["Wagon Maker", "Wagner", "Wagnerin"],
  ["Turner", "Dreher", "Dreherin"], ["Toolmaker", "Werkzeugmacher", "Werkzeugmacherin"], ["Metalworker", "Metallarbeiter", "Metallarbeiterin"],
  ["Fitter", "Monteur", "Monteurin"], ["Machine Fitter", "Maschinenschlosser", "Maschinenschlosserin"],
  ["Industrial Mechanic", "Industriemechaniker", "Industriemechanikerin"], ["Electronics Technician", "Elektroniker", "Elektronikerin"],
  ["Electrical Fitter", "Elektroinstallateur", "Elektroinstallateurin"], ["Heating Engineer", "Heizungsbauer", "Heizungsbauerin"],
  ["Sheet Metal Worker", "Klempner", "Klempnerin"], ["Tinsmith", "Spengler", "Spenglerin"], ["Stonemason", "Steinmetz", "Steinmetzin"],
  ["Painter and Decorator", "Maler und Lackierer", "Malerin und Lackiererin"], ["Varnisher", "Lackierer", "Lackiererin"],
  ["Construction Worker", "Bauarbeiter", "Bauarbeiterin"], ["Builder", "Bauunternehmer", "Bauunternehmerin"],
  ["Foreman", "Vorarbeiter", "Vorarbeiterin"], ["Site Manager", "Bauleiter", "Bauleiterin"], ["Surveyor", "Vermesser", "Vermesserin"],
  ["Bookbinder", "Buchbinder", "Buchbinderin"], ["Typesetter", "Schriftsetzer", "Schriftsetzerin"], ["Jeweler", "Juwelier", "Juwelierin"],
  ["Furrier", "Kürschner", "Kürschnerin"], ["Tanner", "Gerber", "Gerberin"], ["Rope Maker", "Seiler", "Seilerin"],
  ["Basket Maker", "Korbmacher", "Korbmacherin"], ["Glassblower", "Glasbläser", "Glasbläserin"], ["Chimney Sweep", "Schornsteinfeger", "Schornsteinfegerin"],
  ["Hatter", "Hutmacher", "Hutmacherin"], ["Milliner", "Modistin", "Modistin"], ["Dressmaker", "Damenschneider", "Damenschneiderin"],
  ["Spinner", "Spinner", "Spinnerin"], ["Dyer", "Färber", "Färberin"], ["Weaver", "Weber", "Weberin"], ["Textile Worker", "Textilarbeiter", "Textilarbeiterin"],
  ["Shipbuilder", "Schiffbauer", "Schiffbauerin"], ["Shipwright", "Schiffszimmermann", "Schiffszimmerin"], ["Dock Worker", "Hafenarbeiter", "Hafenarbeiterin"],
  ["Longshoreman", "Hafenarbeiter", "Hafenarbeiterin"], ["Steelworker", "Stahlarbeiter", "Stahlarbeiterin"], ["Smelter", "Hüttenarbeiter", "Hüttenarbeiterin"],
  ["Coal Miner", "Bergmann", "Bergfrau"], ["Forester", "Förster", "Försterin"], ["Forest Worker", "Waldarbeiter", "Waldarbeiterin"],
  ["Hunter", "Jäger", "Jägerin"], ["Gamekeeper", "Wildhüter", "Wildhüterin"], ["Shepherd", "Schäfer", "Schäferin"], ["Herdsman", "Hirte", "Hirtin"],
  ["Farmhand", "Knecht", "Magd"], ["Farm Worker", "Landarbeiter", "Landarbeiterin"], ["Winegrower", "Winzer", "Winzerin"],
  ["Beekeeper", "Imker", "Imkerin"], ["Florist", "Florist", "Floristin"], ["Landscape Gardener", "Landschaftsgärtner", "Landschaftsgärtnerin"],
  // transport and sea
  ["Seaman", "Seemann", "Seefrau"], ["Captain", "Kapitän", "Kapitänin"], ["Ship's Captain", "Kapitän", "Kapitänin"],
  ["Helmsman", "Steuermann", "Steuerfrau"], ["Ship's Cook", "Schiffskoch", "Schiffsköchin"], ["Boatman", "Schiffer", "Schifferin"],
  ["Ferryman", "Fährmann", "Fährfrau"], ["Train Driver", "Lokführer", "Lokführerin"], ["Locomotive Driver", "Lokomotivführer", "Lokomotivführerin"],
  ["Conductor", "Schaffner", "Schaffnerin"], ["Station Master", "Bahnhofsvorsteher", "Bahnhofsvorsteherin"], ["Tram Driver", "Straßenbahnfahrer", "Straßenbahnfahrerin"],
  ["Taxi Driver", "Taxifahrer", "Taxifahrerin"], ["Delivery Driver", "Auslieferungsfahrer", "Auslieferungsfahrerin"], ["Professional Driver", "Berufskraftfahrer", "Berufskraftfahrerin"],
  ["Flight Attendant", "Flugbegleiter", "Flugbegleiterin"], ["Air Traffic Controller", "Fluglotse", "Fluglotsin"], ["Freight Forwarder", "Spediteur", "Spediteurin"],
  ["Logistics Clerk", "Speditionskaufmann", "Speditionskauffrau"], ["Warehouse Worker", "Lagerarbeiter", "Lagerarbeiterin"], ["Warehouse Clerk", "Lagerist", "Lageristin"],
  ["Postal Worker", "Postbeamter", "Postbeamtin"], ["Courier", "Kurier", "Kurierin"],
  // office, trade and business
  ["Clerk", "Kaufmännischer Angestellter", "Kaufmännische Angestellte"], ["Employee", "Angestellter", "Angestellte"],
  ["Retail Clerk", "Einzelhandelskaufmann", "Einzelhandelskauffrau"], ["Wholesale Merchant", "Großhandelskaufmann", "Großhandelskauffrau"],
  ["Insurance Agent", "Versicherungskaufmann", "Versicherungskauffrau"], ["Insurance Broker", "Versicherungsmakler", "Versicherungsmaklerin"],
  ["Banker", "Bankier", "Bankierin"], ["Bank Employee", "Bankangestellter", "Bankangestellte"], ["Cashier", "Kassierer", "Kassiererin"],
  ["Auditor", "Wirtschaftsprüfer", "Wirtschaftsprüferin"], ["Economist", "Volkswirt", "Volkswirtin"], ["Business Economist", "Betriebswirt", "Betriebswirtin"],
  ["Controller", "Controller", "Controllerin"], ["Head of Department", "Abteilungsleiter", "Abteilungsleiterin"], ["Team Leader", "Teamleiter", "Teamleiterin"],
  ["Project Manager", "Projektleiter", "Projektleiterin"], ["Product Manager", "Produktmanager", "Produktmanagerin"], ["Sales Representative", "Vertreter", "Vertreterin"],
  ["Sales Manager", "Vertriebsleiter", "Vertriebsleiterin"], ["Marketing Manager", "Marketingleiter", "Marketingleiterin"], ["Buyer", "Einkäufer", "Einkäuferin"],
  ["Administrative Officer", "Verwaltungsangestellter", "Verwaltungsangestellte"], ["Administrator", "Verwaltungsfachangestellter", "Verwaltungsfachangestellte"],
  ["Office Manager", "Büroleiter", "Büroleiterin"], ["Receptionist", "Empfangsmitarbeiter", "Empfangsmitarbeiterin"], ["Typist", "Stenotypist", "Stenotypistin"],
  ["Telephone Operator", "Telefonist", "Telefonistin"], ["Clerk of Court", "Justizangestellter", "Justizangestellte"], ["Notary", "Notar", "Notarin"],
  ["Lawyer", "Jurist", "Juristin"], ["Prosecutor", "Staatsanwalt", "Staatsanwältin"], ["Mayor", "Bürgermeister", "Bürgermeisterin"],
  ["Politician", "Politiker", "Politikerin"], ["Diplomat", "Diplomat", "Diplomatin"], ["Customs Officer", "Zollbeamter", "Zollbeamtin"],
  ["Tax Officer", "Finanzbeamter", "Finanzbeamtin"], ["Hotelier", "Hotelier", "Hotelière"], ["Hotel Manager", "Hoteldirektor", "Hoteldirektorin"],
  ["Restaurateur", "Gastronom", "Gastronomin"], ["Bartender", "Barkeeper", "Barkeeperin"], ["Housekeeper", "Haushälter", "Haushälterin"],
  ["Cleaner", "Reinigungskraft", "Reinigungskraft"], ["Janitor", "Hausmeister", "Hausmeisterin"], ["Caretaker", "Hausmeister", "Hausmeisterin"],
  ["Security Guard", "Wachmann", "Wachfrau"], ["Night Watchman", "Nachtwächter", "Nachtwächterin"], ["Kitchen Help", "Küchenhilfe", "Küchenhilfe"],
  ["Assistant", "Assistent", "Assistentin"], ["Secretary", "Bürokraft", "Bürokraft"], ["Owner", "Inhaber", "Inhaberin"],
  ["Factory Owner", "Fabrikant", "Fabrikantin"], ["Industrialist", "Industrieller", "Industrielle"], ["Craftsman", "Handwerker", "Handwerkerin"],
  // health and care
  ["Surgeon", "Chirurg", "Chirurgin"], ["General Practitioner", "Hausarzt", "Hausärztin"], ["Pediatrician", "Kinderarzt", "Kinderärztin"],
  ["Psychiatrist", "Psychiater", "Psychiaterin"], ["Psychotherapist", "Psychotherapeut", "Psychotherapeutin"], ["Therapist", "Therapeut", "Therapeutin"],
  ["Occupational Therapist", "Ergotherapeut", "Ergotherapeutin"], ["Speech Therapist", "Logopäde", "Logopädin"], ["Paramedic", "Rettungssanitäter", "Rettungssanitäterin"],
  ["Emergency Paramedic", "Notfallsanitäter", "Notfallsanitäterin"], ["Dental Assistant", "Zahnarzthelfer", "Zahnarzthelferin"], ["Dental Technician", "Zahntechniker", "Zahntechnikerin"],
  ["Geriatric Nurse", "Altenpfleger", "Altenpflegerin"], ["Nursing Assistant", "Pflegehelfer", "Pflegehelferin"], ["Healthcare Worker", "Gesundheitspfleger", "Gesundheitspflegerin"],
  ["Masseur", "Masseur", "Masseurin"], ["Optometrist", "Augenoptiker", "Augenoptikerin"], ["Hearing Aid Technician", "Hörakustiker", "Hörakustikerin"],
  ["Laboratory Assistant", "Laborant", "Laborantin"], ["Medical Technician", "Medizinisch-technischer Assistent", "Medizinisch-technische Assistentin"],
  ["Deaconess", "Diakonisse", "Diakonisse"], ["Nun", "Nonne", "Nonne"], ["Monk", "Mönch", "Mönch"], ["Deacon", "Diakon", "Diakonin"], ["Vicar", "Vikar", "Vikarin"],
  ["Minister", "Pfarrer", "Pfarrerin"], ["Rabbi", "Rabbiner", "Rabbinerin"], ["Sexton", "Küster", "Küsterin"], ["Organist", "Organist", "Organistin"],
  ["Beautician", "Kosmetiker", "Kosmetikerin"], ["Cosmetician", "Kosmetiker", "Kosmetikerin"], ["Pharmaceutical Technician", "Pharmazeutisch-technischer Assistent", "Pharmazeutisch-technische Assistentin"],
  // education, science and culture
  ["Teacher", "Studienrat", "Studienrätin"], ["Secondary School Teacher", "Gymnasiallehrer", "Gymnasiallehrerin"], ["Head Teacher", "Schulleiter", "Schulleiterin"],
  ["Principal", "Rektor", "Rektorin"], ["Headmaster", "Schulleiter", "Schulleiterin"], ["Headmistress", "Schulleiterin", "Schulleiterin"], ["Lecturer", "Dozent", "Dozentin"], ["Research Assistant", "Wissenschaftlicher Mitarbeiter", "Wissenschaftliche Mitarbeiterin"],
  ["Researcher", "Forscher", "Forscherin"], ["Physicist", "Physiker", "Physikerin"], ["Biologist", "Biologe", "Biologin"], ["Mathematician", "Mathematiker", "Mathematikerin"],
  ["Geologist", "Geologe", "Geologin"], ["Historian", "Historiker", "Historikerin"], ["Archivist", "Archivar", "Archivarin"], ["Sociologist", "Soziologe", "Soziologin"],
  ["Pedagogue", "Pädagoge", "Pädagogin"], ["Social Pedagogue", "Sozialpädagoge", "Sozialpädagogin"], ["Childminder", "Tagesmutter", "Tagesmutter"],
  ["Nanny", "Kindermädchen", "Kindermädchen"], ["Governess", "Gouvernante", "Gouvernante"], ["Tutor", "Nachhilfelehrer", "Nachhilfelehrerin"],
  ["Singer", "Sänger", "Sängerin"], ["Composer", "Komponist", "Komponistin"], ["Dancer", "Tänzer", "Tänzerin"], ["Director", "Regisseur", "Regisseurin"],
  ["Editor", "Redakteur", "Redakteurin"], ["Publisher", "Verleger", "Verlegerin"], ["Graphic Designer", "Grafiker", "Grafikerin"], ["Illustrator", "Illustrator", "Illustratorin"],
  ["Sculptor", "Bildhauer", "Bildhauerin"], ["Interior Designer", "Innenarchitekt", "Innenarchitektin"], ["Media Designer", "Mediengestalter", "Mediengestalterin"],
  ["Sound Technician", "Tontechniker", "Tontechnikerin"], ["Camera Operator", "Kameramann", "Kamerafrau"], ["Presenter", "Moderator", "Moderatorin"],
  ["Athlete", "Sportler", "Sportlerin"], ["Coach", "Trainer", "Trainerin"], ["Footballer", "Fußballspieler", "Fußballspielerin"],
  // technology and engineering
  ["Civil Engineer", "Bauingenieur", "Bauingenieurin"], ["Electrical Engineer", "Elektroingenieur", "Elektroingenieurin"], ["Chemical Engineer", "Verfahrenstechniker", "Verfahrenstechnikerin"],
  ["Graduate Engineer", "Diplom-Ingenieur", "Diplom-Ingenieurin"], ["Engineer", "Dipl.-Ing", "Dipl.-Ing"], ["Draftsman", "Technischer Zeichner", "Technische Zeichnerin"],
  ["Technical Draftsman", "Technischer Zeichner", "Technische Zeichnerin"], ["Systems Administrator", "Systemadministrator", "Systemadministratorin"],
  ["Data Scientist", "Datenwissenschaftler", "Datenwissenschaftlerin"], ["Web Developer", "Webentwickler", "Webentwicklerin"], ["IT Consultant", "IT-Berater", "IT-Beraterin"],
  ["Lab Technician", "Laborant", "Laborantin"], ["Chemical Technician", "Chemielaborant", "Chemielaborantin"], ["Precision Mechanic", "Feinmechaniker", "Feinmechanikerin"],
  ["Car Mechanic", "Kfz-Mechatroniker", "Kfz-Mechatronikerin"], ["Mechatronics Technician", "Mechatroniker", "Mechatronikerin"], ["Machine Operator", "Maschinenführer", "Maschinenführerin"],
  // service, state and other
  ["Soldier", "Berufssoldat", "Berufssoldatin"], ["Officer", "Offizier", "Offizierin"], ["Sergeant", "Feldwebel", "Feldwebelin"], ["Sailor (Navy)", "Matrose", "Matrosin"],
  ["Gendarme", "Gendarm", "Gendarmin"], ["Prison Officer", "Justizvollzugsbeamter", "Justizvollzugsbeamtin"], ["Detective", "Kriminalbeamter", "Kriminalbeamtin"],
  ["Teacher Trainee", "Referendar", "Referendarin"], ["Intern", "Praktikant", "Praktikantin"], ["Volunteer", "Freiwilliger", "Freiwillige"],
  ["Housewife", "Hausfrau und Mutter", "Hausfrau und Mutter"], ["Househusband", "Hausmann", "Hausmann"], ["Pensioner", "Pensionist", "Pensionistin"],
  ["Retired", "Im Ruhestand", "Im Ruhestand"], ["Schoolchild", "Schulkind", "Schulkind"], ["Child", "Kind", "Kind"], ["Baby", "Baby", "Baby"],
  ["Jobseeker", "Arbeitssuchend", "Arbeitssuchend"], ["Disabled", "Erwerbsunfähig", "Erwerbsunfähig"], ["Private Individual", "Privatier", "Privatière"],
  ["Hairdresser", "Frisör", "Frisörin"], ["Barber", "Barbier", "Barbierin"], ["Undertaker", "Bestatter", "Bestatterin"], ["Gravedigger", "Totengräber", "Totengräberin"],
  ["Butcher", "Schlachter", "Schlachterin"], ["Fishmonger", "Fischhändler", "Fischhändlerin"],
  ["Greengrocer", "Gemüsehändler", "Gemüsehändlerin"], ["Grocer", "Lebensmittelhändler", "Lebensmittelhändlerin"], ["Car Dealer", "Autohändler", "Autohändlerin"],
  ["Antique Dealer", "Antiquitätenhändler", "Antiquitätenhändlerin"], ["Peddler", "Hausierer", "Hausiererin"], ["Market Trader", "Markthändler", "Markthändlerin"],
  ["Laundress", "Wäscherin", "Wäscherin"], ["Ironer", "Büglerin", "Büglerin"], ["Domestic Servant", "Hausangestellter", "Hausangestellte"],
  ["Cook", "Köchin", "Köchin"], ["Waitress", "Kellnerin", "Kellnerin"], ["Postwoman", "Briefträgerin", "Briefträgerin"],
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
// British and American spelling match the same entry ("Harbour" = "Harbor", "Labourer" = "Laborer")
const enKey = (s) => norm(s).replace(/([a-z]{3})our/g, "$1or");
const deUmlaut = (s) => s.replace(/ä/g, "a").replace(/ö/g, "o").replace(/ü/g, "u");

function build(list) {
  const fromEn = new Map(), fromDe = new Map();
  for (const [en, m, f] of list) {
    if (!fromEn.has(enKey(en))) fromEn.set(enKey(en), { m, f: f || m });
    for (const de of [m, f].filter(Boolean)) if (!fromDe.has(norm(de))) fromDe.set(norm(de), en);
  }
  return { fromEn, fromDe };
}
const TABLES = { occupation: build(OCCUPATIONS), cause: build(CAUSES), place: build(PLACES) };

// One term, without list splitting. Occupations also try the rules below when the list has
// no entry: German feminine "-in" to the masculine entry ("Hafenlotsin" → "Hafenlotse" is not
// derivable, but "Lehrerin" → "Lehrer", "Köchin" → "Koch"), master craftsmen
// ("Bäckermeister" ↔ "Master Baker") and a trailing remark in brackets ("Lehrer (Grundschule)").
function one(value, lang, kind, gender) {
  const tab = TABLES[kind];
  const k = norm(value);
  if (!k) return null;
  if (lang === "de") {
    const de = tab.fromEn.get(enKey(value));
    if (de) return gender === "female" ? de.f : de.m;
  } else {
    const en = tab.fromDe.get(k);
    if (en) return en;
  }
  if (kind !== "occupation") return null;
  const br = /^(.*?)\s*(\([^()]*\))$/.exec(value.trim());
  if (br && br[1]) { const base = one(br[1], lang, kind, gender); return base ? `${base} ${br[2]}` : null; }
  if (lang === "de") {
    const m = /^master\s+(.+)$/i.exec(value.trim());
    if (m) {
      const de = tab.fromEn.get(enKey(m[1]));
      if (de && !/\s/.test(de.m)) return de.m + (gender === "female" ? "meisterin" : "meister");
    }
    return null;
  }
  if (k.length > 4 && k.endsWith("in")) {
    const stem = k.slice(0, -2);
    const en = tab.fromDe.get(stem) || tab.fromDe.get(deUmlaut(stem)) || tab.fromDe.get(stem + "e");
    if (en) return en;
  }
  const mm = /^(.+?)meister(?:in)?$/.exec(k);
  if (mm) {
    const en = tab.fromDe.get(mm[1]) || tab.fromDe.get(mm[1].replace(/(en|n|s)$/, ""));
    if (en) return `Master ${en}`;
  }
  return null;
}

/**
 * `value` shown in `lang` ("en" | "de"). kind: occupation | cause | place. gender picks
 * the German form. Places are translated per comma-separated part ("Köln, Deutschland");
 * occupations and causes per part of a list ("Bäcker und Konditor", "Lehrer/Organist").
 */
export function translateText(value, lang, kind = "occupation", gender = "") {
  if (!value || typeof value !== "string") return value || "";
  if (!TABLES[kind]) return value;
  if (kind === "place" && value.includes(",")) return value.split(",").map((x) => translateText(x, lang, kind, gender)).join(",");
  const lead = value.match(/^\s*/)[0];
  const whole = one(value, lang, kind, gender);
  if (whole) return lead + whole;
  if (kind === "place") return value;
  const parts = value.split(/(\s*(?:,|;|\/|&|\s(?:und|and|sowie|später|later)\s)\s*)/i);
  if (parts.length < 3) return value;
  let hit = false;
  const out = parts.map((x, i) => {
    if (i % 2) {
      const sep = x.trim().toLowerCase();
      const swap = lang === "de" ? { and: "und", later: "später" } : { und: "and", sowie: "and", später: "later" };
      return swap[sep] ? x.replace(/\S+/, swap[sep]) : x;
    }
    // "later …", "formerly …" in front of a part
    const pre = /^(later|formerly|später|früher|ehemals)\s+(.+)$/i.exec(x);
    const r = one(pre ? pre[2] : x, lang, kind, gender);
    if (!r) return x;
    hit = true;
    if (!pre) return r;
    const w = pre[1].toLowerCase();
    const word = lang === "de" ? ({ later: "später", formerly: "früher" }[w] || pre[1]) : ({ später: "later", früher: "formerly", ehemals: "formerly" }[w] || pre[1]);
    return `${word} ${r}`;
  });
  return hit ? out.join("") : value;
}
