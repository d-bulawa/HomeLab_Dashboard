/* ─────────────────────────────────────────────────────────────────────────────
   NAS-Portal · custom.js
   Erweitert Homepage um:
     1. Header (fixed): Marke + Begrüßung · Sektions-Tabs · Wetter-Pille, Suche, Hinweise, Profil
        (Profil-Menü: Dark Mode + Sprache EN/DE)
     2. Sektion "Favoriten" – quadratische Verlaufs-Kacheln (Tool-Farbe, Icon, Titel unten mittig),
        frei wählbar und im Bearbeiten-Modus per Drag & Drop sortierbar
   Prinzip: Homepage-React-DOM wird nur GELESEN (Services/Bookmarks scrapen) und
   per data-Attribut markiert – nie umgebaut. Eigene UI liegt in #np-* Knoten.
   Favoriten werden pro Browser in localStorage gespeichert.
   ───────────────────────────────────────────────────────────────────────────── */

(() => {
  // ═══ CONFIG ════════════════════════════════════════════════════════════════
  // Version der Toolbox-Seite (unten rechts klein eingeblendet). Pre-Launch 0.MINOR.PATCH:
  // MINOR für eine Runde neuer Funktionen, PATCH für Korrekturen und Kleinigkeiten; bei jeder
  // Änderung am Dashboard (custom.js/css, Karten, Layout) hochzählen und unten eine Zeile ergänzen.
  //
  // 0.18.0 Karte Smart Home öffnet Mace Home (3D-Grundriss mit Home Assistant) und wandert nach Lifestyle; Mace Home in der Demo
  // 0.17.1 Neues Kartenbild für Guns
  // 0.17.0 New tool Mace Guns (stage 1: inventory, ammunition bookings; card hidden by default, not in the demo)
  // 0.16.2 Links zu Tools und Diensten öffnen im selben Fenster
  // 0.16.1 Dashboard veröffentlicht die Tool-Liste (np-apps) für die Logo-Übersicht in allen Tools
  // 0.16.0 Tool-Übersicht: Klick aufs Logo öffnet alle Tools als Kachel-Raster (Favoriten oben)
  // 0.15.2 Remote Access: neues Bild mit eingebautem Titel; Karte Music Assistant entfernt (Startfavorit jetzt Music Player)
  // 0.15.1 Internet und Smart Home Code: neue Bilder mit eingebautem Titel; Favoriten-Ausschnitt etwas größer, damit zweizeilige Titel passen
  // 0.15.0 Umbau: Gruppen Lifestyle/Media/Network & Security (Monitoring und Smart Home aufgelöst), Karten Internet, Remote Access, Smart Home Code; Repeater nur noch überwacht; KPIs für Family Tree, Meals, Money (/api/summary), Music Player, Remote Access; Status-Bild; Favoriten zeigen einen Ausschnitt des Kartenbilds statt eigener Icons
  // 0.14.6 Library und PDF Editor: neue Bilder mit eingebautem Titel, Titel-Overlay ausgeblendet
  // 0.14.5 Smart Home (vorher Home Assistant), Games, Music Player: neue Bilder mit eingebautem Titel, Titel-Overlay ausgeblendet
  // 0.14.4 Family-Tree-Card: neues Bild mit eingebautem Titel (family-tree.webp), Titel-Overlay ausgeblendet
  // 0.14.3 Meals- und Money-Card: neue Bilder mit eingebautem Titel (meals.webp, money.webp), Titel-Overlay und Verlauf ausgeblendet
  // 0.14.2 Health-Card: neues Bild mit eingebautem Titel (health.webp), Titel-Overlay und Verlauf dafür ausgeblendet (CONFIG.titledImages)
  // 0.14.1 Anpassungen (automatisch): services.yaml
  // 0.14.0 New tool Mace Money (stage 1: statement import)
  // 0.13.0 New tool Mace PDF Editor: combine, pages, forms, images/text/signature, optional Stirling-PDF backend
  // 0.12.0 New tool Mace Health (workouts, muscle heatmap, training coach, badges)
  // 0.11.0 New tool Mace Status (services, speed, updates and DNS in one view)
  // 0.10.0 Geplante NAS-Dienste als Platzhalter (Gruppen Network & Security, Monitoring, Automation & Dev), Karten ausblenden
  // 0.9.1  Favicon der Toolbox-Seite (Logo)
  // 0.9.0  Library (Comic-/Ebook-Reader für Komga) statt Reader-Platzhalter, deviceLinks für iOS-Apps
  // 0.8.0  Karten verlinkt (HA, FRITZ!Box, Tailscale), Admin-Sektion entfernt, Platzhalter-Marker, Reader-Karte
  // 0.7.0  Marke "Mace Toolbox", öffentliche Demo (GitHub Pages)
  // 0.6.0  Wort des Tages (Englisch lernen)
  // 0.5.0  Logo, Gruppe Media, KPI-Hervorhebung (Games)
  // 0.4.0  Favoriten per Drag & Drop, Sprache EN/DE, Dunkelmodus im Profil-Menü
  // 0.3.0  Header mit Tabs, Wetter-Pille, Suche und Hinweisen
  // 0.2.0  Neues Design (graue Fläche, weiße Karten, Orange, Hell/Dunkel)
  // 0.1.0  Erste Version: Homepage mit HA-, FRITZ!Box- und Tool-Karten
  const VERSION = "0.18.0";

  const CONFIG = {
    brandBold: "Mace",               // Titel im Header: fett + normal ("Mace Toolbox")
    brandLight: "Toolbox",
    greetingName: "Dennis",          // Begrüßung unter dem Titel + Initiale im Profil-Button ("" = ohne Namen)
    defaultLang: "en",               // Standardsprache: "en" | "de" (Umschalter im Profil-Menü, pro Browser gespeichert)
    langKey: "np-lang",
    searchUrl: "https://duckduckgo.com/?q=",   // Web-Suche (letzte Zeile der Suchergebnisse)
    vocabUrl: window.NP_VOCAB || "/images/vocab/words.json",   // Wort des Tages: [[Wort, Wortart, englische Erklärung, deutsche Übersetzung(en)], …]
    vocabStart: "2026-01-01",        // Tag, an dem der erste Eintrag der Liste dran war; danach täglich der nächste (Liste wiederholt sich)
    logo: window.NP_LOGO || "/images/logo.png",   // Header-Logo (quadratisch, Kreis zentriert, siehe README); fehlt die Datei, erscheint die Orange-Kachel
    minTabs: 3,                      // weniger als so viele Tabs passen nicht → ganze Leiste wird zum Hamburger-Button
    // KPI-Boxen, die sich bei Bedarf orange färben: { "Karte": { "Box": "Flag-Box" } }.
    // Die Box "Free now" der Karte "Games" wird orange gefüllt, sobald die (versteckte) Box "New" > 0 zeigt.
    // Labels = englische Originaltexte aus services.yaml.
    kpiFlags: { "Games": { "Free now": "New" } },
    // Startauswahl, solange im Browser noch nichts gespeichert ist.
    // Exakte Namen aus services.yaml / bookmarks.yaml.
    defaultFavorites: ["Smart Home", "Internet", "Music Player", "Games"],
    storageKey: "np-favorites",
    // Ausgeblendete Karten (pro Browser, exakte Namen wie bei den Favoriten) und Schalter "Platzhalter anzeigen".
    // defaultHidden = Startauswahl, solange im Browser noch nichts gespeichert ist. Ein Name, der neu in
    // defaultHidden kommt, wird in jedem Browser einmal nachträglich ausgeblendet (gemerkt in hiddenSeenKey);
    // blendet der Nutzer die Karte danach wieder ein, bleibt sie sichtbar.
    hiddenKey: "np-hidden",
    hiddenSeenKey: "np-hidden-seen",
    placeholdersKey: "np-hide-placeholders",
    defaultHidden: ["Guns"],
    // Karten nur zur Überwachung: nie sichtbar (nicht in Gruppen, Tabs, Favoriten, Suche), ihr Status-Punkt
    // meldet sie aber weiter einzeln in der Glocke. Name exakt wie in services.yaml.
    monitorOnly: ["FRITZ!Repeater 3000 AX"],
    // Alte Kartennamen → neue; gespeicherte Favoriten werden beim Laden übernommen.
    renamedServices: { "Mace Family": "Family Tree", "Home Assistant": "Smart Home", "FRITZ!Box 7690": "Internet",
      "Tailscale": "Remote Access", "Studio Code Server": "Smart Home Code", "Reader": "Library", "Komga": "Library" },
    // Auf iPhone/iPad öffnen diese Karten eine App statt der Web-Seite: { "Karte": { ios: "<URL-Schema>" } }.
    // Nur das Schema (z. B. "meineapp" → meineapp://), keine Serveradresse. Leer = Web-Seite.
    // Schemata nicht raten: nur eintragen, was die App dokumentiert (siehe README „Mace Library“).
    deviceLinks: { "Library": { ios: "" } },
    defaultTheme: "light",       // erster Besuch → hell
    // Versionsnummer erhöhen = Standard-Theme wird einmalig neu angewendet
    // (auch in Browsern, die vorher schon auf "dark" gestellt waren).
    themeInitKey: "np-theme-init-v2",

    // Verlaufsfarben je Tool (Favoriten-Karten + Hintergrund der Service-Bilder):
    // [Start, Ende] – Name exakt wie in services.yaml / bookmarks.yaml.
    // Nicht aufgeführte Tools bekommen automatisch einen Orange-/Bernstein-Verlauf.
    toolColors: {
      "Smart Home":            ["#1AA7E0", "#0B5C94"],
      "Internet":              ["#2FB8C9", "#0B6475"],
      "Family Tree":           ["#D9A05B", "#7A4B1E"],
      "Meals":                 ["#F4A259", "#7C3A12"],
      "Music Player":          ["#FF9F1C", "#6B2A5C"],
      "Plex":                  ["#F0B21A", "#9A5B00"],
      "Immich":                ["#5B6BE0", "#262F8A"],
      "Library":               ["#8CC63F", "#3F6B12"],
      "PDF Editor":            ["#B56BE0", "#5A2A85"],
      "Smart Home Code":       ["#2F8FF2", "#0F4C99"],
      "Remote Access":         ["#46557A", "#1A2238"],
      "Games":                 ["#FFA21F", "#D9480F"],
      "Synology DS225+":       ["#3B82F6", "#1E3A8A"],
      "Paperless-ngx":         ["#3FA34D", "#1B5E2B"],
      "Status":                ["#2FB8A8", "#0B5C54"],
      "Health":                ["#FF8A3D", "#9C3B12"],
      "Guns":                  ["#7C8A6A", "#2F3A2A"],
      "Money":                 ["#4FB58B", "#175B43"],
    },

    // Bilder der Service-Cards. Datei-Konvention (Ordner ./images/tiles):
    //   <slug>.png | .jpg | .webp | .svg   → slug = Name in Kleinbuchstaben, Sonderzeichen → "-"
    //   z. B. "Smart Home Code" → smart-home-code.png
    // Die ausgelieferten .svg sind Platzhalter; ein Screenshot als .png/.jpg/.webp hat Vorrang.
    imageBase: "/images/tiles/",
    imageExts: ["png", "jpg", "webp", "svg"],
    fallbackImage: "_placeholder.svg",
    // Favoriten-Kacheln zeigen einen Ausschnitt des Kartenbilds (linker Teil mit Symbol und Titel, siehe
    // custom.css .np-fav-card.np-has-hero). Kein eigenes Icon nötig; fehlt das Bild, bleibt der Verlauf.

    // Optional: abweichender Dateiname (ohne Endung) je Service
    tileImages: {
      // "Smart Home Code": "vscode",
    },
    // Cards, deren Bild den Namen schon enthält: Hero ohne Titel-Overlay und ohne dunklen Verlauf
    titledImages: ["Family Tree", "Games", "Guns", "Health", "Internet", "Library", "Meals", "Money", "Music Player", "PDF Editor", "Remote Access", "Smart Home", "Smart Home Code", "Status"],
  };
  // ═══ SPRACHE ═══════════════════════════════════════════════════════════════
  // Quelle der Wahrheit ist Englisch: services.yaml / bookmarks.yaml / settings.yaml sind englisch.
  // I18N.de übersetzt exakt passende Texte aus Homepage (Gruppen, Beschreibungen, KPI-Labels,
  // Bookmark-Namen). Neuer Text in den YAML-Dateien? Hier den deutschen Eintrag ergänzen;
  // fehlt er, bleibt der englische Text stehen.
  const I18N = {
    de: {
      "Media": "Medien", "Network & Security": "Netzwerk & Sicherheit", "Automation & Dev": "Automation & Entwicklung",
      "Listen to audiobooks and podcasts with synced progress.": "Hörbücher und Podcasts mit synchronisiertem Fortschritt hören.",
      "Open-source media server for movies, shows and music.": "Open-Source-Medienserver für Filme, Serien und Musik.",
      "Services, internet speed, updates and DNS at a glance.": "Dienste, Internetgeschwindigkeit, Updates und DNS auf einen Blick.",
      "Block ads and trackers for the whole network.": "Werbung und Tracker im ganzen Netzwerk blockieren.",
      "Reverse proxy with HTTPS certificates for your services.": "Reverse Proxy mit HTTPS-Zertifikaten für deine Dienste.",
      "Situational awareness server for ATAK clients and the mesh network.": "Lagebild-Server für ATAK-Clients und das Mesh-Netz.",
      "Self-hosted password manager for the family.": "Selbst gehosteter Passwortmanager für die Familie.",
      "Watch live logs of all containers.": "Live-Logs aller Container ansehen.",
      "Long-term charts for energy, climate and fitness data.": "Langzeit-Diagramme für Energie-, Klima- und Fitnessdaten.",
      "Track your internet speed over time.": "Internetgeschwindigkeit im Verlauf messen.",
      "Check that every service is reachable and get alerts.": "Erreichbarkeit aller Dienste prüfen und Alarme erhalten.",
      "See which container images have updates.": "Sehen, für welche Container-Images Updates bereitstehen.",
      "Own Git server for configs and dashboard code.": "Eigener Git-Server für Konfigurationen und Dashboard-Code.",
      "Workflows that connect APIs, webhooks and AI.": "Workflows, die APIs, Webhooks und KI verbinden.",
      "Flow-based automation close to Home Assistant.": "Flow-basierte Automation nah an Home Assistant.",
      "Manage containers, stacks and logs in the browser.": "Container, Stacks und Logs im Browser verwalten.",
      "Sync folders between your PC and the NAS.": "Ordner zwischen PC und NAS synchronisieren.",
      "Your home as a 3D floor plan, with every device where it is.": "Dein Zuhause als 3D-Grundriss, jedes Gerät dort, wo es steht.",
      "Your home as a 3D floor plan, with every device where it is": "Dein Zuhause als 3D-Grundriss, jedes Gerät dort, wo es steht.",
            "Browse the library, build playlists and control playback.": "Bibliothek durchsuchen, Playlists bauen und Wiedergabe steuern.",
      "Family tree with photos, documents and dates.": "Stammbaum mit Fotos, Dokumenten und Daten.",
      "Family Tree": "Stammbaum", "Meals": "Rezepte", "Health": "Gesundheit", "Money": "Finanzen", "Guns": "Waffen",
      "Workouts, trained muscle zones and a training coach.": "Trainings, trainierte Muskelzonen und ein Trainingscoach.",
      "Sport shooting: inventory, ammunition, sessions and targets.": "Sportschießen: Bestand, Munition, Termine und Scheiben.",
      "Family recipes with scaling, search and photos.": "Familienrezepte mit Umrechnen, Suche und Fotos.",
      "Statements, spending and recurring costs at a glance.": "Kontoauszüge, Ausgaben und laufende Kosten im Blick.",
      "Edit your HA configuration and dashboards right in the browser.": "HA-Konfiguration und Dashboards direkt im Browser bearbeiten.",
      "Stream movies, shows and videos on any device.": "Filme, Serien und Videos auf jedem Gerät streamen.",
      "Back up, sort and share photos and videos.": "Fotos und Videos sichern, sortieren und teilen.",
      "Read your comics and ebooks from Komga.": "Comics und Ebooks aus Komga lesen.",
      "Combine, edit, fill in and sign PDFs.": "PDFs zusammenführen, bearbeiten, ausfüllen und signieren.",
      "Router, Wi-Fi and internet connection at a glance.": "Router, WLAN und Internetanschluss im Blick.",
      "Remote Access": "Fernzugriff",
      "Secure remote access to your home network.": "Sicherer Fernzugriff auf das Heimnetz.",
      "Game library with playtime, genres and free games.": "Spielebibliothek mit Playtime, Genres und Gratis-Spielen.",
      "Storage, backups and Docker containers on your home network.": "Speicher, Backups und Docker-Container im Heimnetz.",
      "Scan, tag and archive documents.": "Dokumente scannen, verschlagworten und archivieren.",
      "Home": "Zuhause", "Lights on": "Lichter an", "Playing": "Spielt", "Players": "Player",
      "Titles": "Spiele", "Hours": "Stunden", "Free now": "Gratis jetzt",
      "Paused": "Pausiert", "People": "Personen", "Families": "Familien", "Files": "Dateien",
      "Recipes": "Rezepte", "Planned": "Geplant", "To buy": "Einkaufen", "Accounts": "Konten", "Bookings": "Buchungen",
      "Latest": "Zuletzt", "Version": "Version", "Update": "Update",
      "Yes": "Ja", "No": "Nein",
      // Wetterlagen des Wetter-Widgets (Open-Meteo, Texte aus Homepages englischer Übersetzung)
      "Clear": "Klar", "Mainly Clear": "Überwiegend klar", "Sunny": "Sonnig", "Mainly Sunny": "Überwiegend sonnig",
      "Partly Cloudy": "Teils bewölkt", "Cloudy": "Bewölkt", "Foggy": "Neblig",
      "Drizzle": "Nieselregen", "Light Drizzle": "Leichter Nieselregen", "Heavy Drizzle": "Starker Nieselregen",
      "Freezing Drizzle": "Gefrierender Nieselregen", "Light Freezing Drizzle": "Leichter gefrierender Nieselregen",
      "Rain": "Regen", "Light Rain": "Leichter Regen", "Heavy Rain": "Starker Regen", "Freezing Rain": "Gefrierender Regen",
      "Showers": "Schauer", "Light Showers": "Leichte Schauer", "Heavy Showers": "Starke Schauer",
      "Snow": "Schnee", "Light Snow": "Leichter Schneefall", "Heavy Snow": "Starker Schneefall",
      "Snow Grains": "Schneegriesel", "Snow Showers": "Schneeschauer",
      "Thunderstorm": "Gewitter", "Thunderstorm With Hail": "Gewitter mit Hagel",
    },
  };
  // Texte der eigenen Oberfläche (Header, Menü, Favoriten)
  const STR = {
    en: {
      favorites: "Favorites", edit: "Edit", done: "Done",
      vocabLabel: "Word of the day", vocabShow: "Show German", vocabHide: "Hide",
      placeholder: "Placeholder",
      hint: "Drag the tiles to reorder them (keyboard: Alt + arrow keys). Tap a card to add or remove it as a favorite; tap the eye to hide or show it.",
      hideCard: (n) => `Hide ${n}`, showCard: (n) => `Show ${n}`,
      showPlaceholders: "Show Placeholders", hiddenCards: (n) => `Hidden Cards: ${n}`, restoreAll: "Show All",
      empty: "No favorites yet. Use “Edit” to pick some.", emptyEditing: "Tap the stars below to add favorites.",
      sections: "Sections", searchLabel: "Search", alerts: "Alerts", profile: "Profile",
      noAlerts: "All systems running.", offline: "Offline", slow: "Slow",
      moreSections: "More sections", webSearch: (q) => `Search the web for “${q}”`,
      darkMode: "Dark mode", language: "Language", allTools: "All Tools", openTools: "All tools",
      removeFav: (n) => `Remove ${n} from favorites`, search: "Search...",
    },
    de: {
      favorites: "Favoriten", edit: "Bearbeiten", done: "Fertig",
      vocabLabel: "Wort des Tages", vocabShow: "Deutsch anzeigen", vocabHide: "Ausblenden",
      placeholder: "Platzhalter",
      hint: "Kacheln ziehen, um sie zu sortieren (Tastatur: Alt + Pfeiltasten). Karte antippen, um sie als Favorit zu setzen oder zu entfernen; das Auge blendet sie aus oder ein.",
      hideCard: (n) => `${n} ausblenden`, showCard: (n) => `${n} einblenden`,
      showPlaceholders: "Platzhalter anzeigen", hiddenCards: (n) => `Ausgeblendete Karten: ${n}`, restoreAll: "Alle zeigen",
      empty: "Noch keine Favoriten – über „Bearbeiten“ auswählen.", emptyEditing: "Tippe unten auf die Sterne, um Favoriten hinzuzufügen.",
      sections: "Sektionen", searchLabel: "Suche", alerts: "Hinweise", profile: "Profil",
      noAlerts: "Alles läuft.", offline: "Offline", slow: "Langsam",
      moreSections: "Weitere Sektionen", webSearch: (q) => `Im Web suchen: „${q}“`,
      darkMode: "Dark Mode", language: "Sprache", allTools: "Alle Tools", openTools: "Alle Tools",
      removeFav: (n) => `${n} aus Favoriten entfernen`, search: "Suchen...",
    },
  };
  // ═══════════════════════════════════════════════════════════════════════════

  if (window.__npLoaded) return;
  window.__npLoaded = true;

  // ── State ──────────────────────────────────────────────────────────────────
  let editing = false;
  let lastSignature = "";
  let drag = null;           // laufender Drag (siehe "Favoriten sortieren")

  // ── Helpers ────────────────────────────────────────────────────────────────
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const el = (tag, attrs = {}, children = []) => {
    const n = document.createElement(tag);
    Object.entries(attrs).forEach(([k, v]) => {
      if (k === "text") n.textContent = v;
      else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v);
    });
    children.forEach((c) => c && n.appendChild(c));
    return n;
  };
  const ICON = {
    menu: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
    close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    sun: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
    moon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/></svg>',
    search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
    bell: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>',
    star: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/></svg>',
  };

  // ── Sprache ────────────────────────────────────────────────────────────────
  const loadLang = () => {
    try {
      const v = localStorage.getItem(CONFIG.langKey);
      return v === "de" || v === "en" ? v : CONFIG.defaultLang;
    } catch { return CONFIG.defaultLang; }
  };
  let lang = loadLang();
  document.documentElement.lang = lang;
  const S = (key, ...args) => {
    const v = (STR[lang] && STR[lang][key]) ?? STR.en[key];
    return typeof v === "function" ? v(...args) : v;
  };
  const dict = () => (lang === "en" ? null : I18N[lang] || null);
  const tr = (text) => { const d = dict(); return d && d[text] ? d[text] : text; };
  const setText = (n, t) => { if (n && n.textContent !== t) n.textContent = t; };

  // Texte aus Homepages React-DOM übersetzen: nur den Text-Knoten selbst (nodeValue) ändern,
  // nie Elemente umbauen. Merkt sich den Originaltext; ändert React den Wert, gilt der neue als Original.
  const TRANSLATE_SEL = ".service-group-name, .bookmark-group-name, .service-description, .service-block-label, .service-block-value, .bookmark-name, .bookmark-description, .information-widget-openmeteo";
  const textRecords = new WeakMap();
  function translateNode(node) {
    const rec = textRecords.get(node);
    const orig = rec && node.data === rec.shown ? rec.orig : node.data;
    const trimmed = orig.trim();
    const d = dict();
    const shown = d && trimmed && d[trimmed] ? orig.replace(trimmed, () => d[trimmed]) : orig;
    if (node.data !== shown) node.data = shown;
    textRecords.set(node, { orig, shown });
  }
  function translateDom() {
    $$(TRANSLATE_SEL).forEach((root) => {
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = w.nextNode())) translateNode(n);
    });
  }

  // Eigene Uhr (Homepages Datetime-Widget ist fest auf eine Sprache gestellt)
  function updateClock() {
    const c = $("#np-clock");
    if (!c) return;
    const loc = lang === "de" ? "de-DE" : "en-GB";
    const short = window.matchMedia && window.matchMedia("(max-width: 480px)").matches;   // Handy: "Wed · 2 Dec · 15:23"
    const now = new Date();
    const weekday = new Intl.DateTimeFormat(loc, { weekday: short ? "short" : "long" }).format(now);
    const date = new Intl.DateTimeFormat(loc, { day: "numeric", month: short ? "short" : "long" }).format(now);
    const time = new Intl.DateTimeFormat(loc, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);
    setText(c, `${weekday.replace(/\.$/, "")} · ${date} · ${time}`);
  }
  setInterval(updateClock, 20000);
  window.addEventListener("resize", () => updateClock());

  // Homepages Infozeile (Datum, Wetter, Suche) ist komplett durch den Header ersetzt: ohne sichtbare
  // Widgets verschwindet sie samt Abstand (andere Info-Widgets, z. B. Ressourcen, halten sie sichtbar).
  function collapseInfoRow() {
    const iw = $("#information-widgets");
    if (!iw) return;
    const visible = $$('[class*="information-widget"]', iw).some((e) => e.getClientRects().length > 0);
    iw.classList.toggle("np-info-empty", !visible);
  }

  function setLang(next) {
    if (next === lang) return;
    lang = next;
    try { localStorage.setItem(CONFIG.langKey, lang); } catch { /* privater Modus */ }
    document.documentElement.lang = lang;
    refresh(true);
  }

  // ── Verlaufsfarben je Tool ─────────────────────────────────────────────────
  // Bekannte Tools: CONFIG.toolColors. Alle anderen: stabiler Orange-/Bernstein-Verlauf
  // (Farbton aus dem Namen abgeleitet → gleicher Name = immer gleiche Farbe).
  function gradientFor(name) {
    const known = CONFIG.toolColors[name];
    if (known) return known;
    let h = 0;
    for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    const hue = 12 + (h % 30);                       // 12°–41° = Rot-Orange … Bernstein
    return [`hsl(${hue} 92% 52%)`, `hsl(${hue - 8} 88% 36%)`];
  }
  const applyGradient = (node, name) => {
    const [g1, g2] = gradientFor(name);
    node.style.setProperty("--np-g1", g1);
    node.style.setProperty("--np-g2", g2);
  };

  const loadFavs = () => {
    try {
      const raw = localStorage.getItem(CONFIG.storageKey);
      const parsed = raw ? JSON.parse(raw) : null;
      // umbenannte Karten (Favoriten hängen am exakten Namen)
      if (Array.isArray(parsed)) return parsed.map((n) => CONFIG.renamedServices[n] || n);
      return [...CONFIG.defaultFavorites];
    } catch {
      return [...CONFIG.defaultFavorites];
    }
  };
  const saveFavs = (list) => {
    try { localStorage.setItem(CONFIG.storageKey, JSON.stringify(list)); } catch { /* privater Modus */ }
  };
  let favorites = loadFavs();

  // ── Karten ausblenden ──────────────────────────────────────────────────────
  // Pro Browser (localStorage, exakte Kartennamen). Ausgeblendete Karten verschwinden aus Gruppen, Tabs,
  // Favoriten, Suche und Hinweisen; im Bearbeiten-Modus bleiben sie abgeblendet sichtbar (Auge = wieder einblenden).
  // Der Schalter "Platzhalter anzeigen" im Profil-Menü blendet alle Platzhalter-Karten auf einmal aus.
  const loadHidden = () => {
    let list = null;
    try {
      const parsed = JSON.parse(localStorage.getItem(CONFIG.hiddenKey) || "null");
      if (Array.isArray(parsed)) list = parsed.map((n) => CONFIG.renamedServices[n] || n);
    } catch { /* leer */ }
    if (!list) list = [...CONFIG.defaultHidden];
    // neu hinzugekommene Standard-Ausblendungen einmal nachholen (z. B. "Guns"), danach entscheidet der Nutzer
    try {
      const seen = JSON.parse(localStorage.getItem(CONFIG.hiddenSeenKey) || "[]");
      const fresh = CONFIG.defaultHidden.filter((n) => !seen.includes(n));
      if (fresh.length) {
        list = [...new Set([...list, ...fresh])];
        localStorage.setItem(CONFIG.hiddenKey, JSON.stringify(list));
        localStorage.setItem(CONFIG.hiddenSeenKey, JSON.stringify([...seen, ...fresh]));
      }
    } catch { /* privater Modus */ }
    return list;
  };
  let hidden = loadHidden();
  let hidePlaceholders = false;
  try { hidePlaceholders = localStorage.getItem(CONFIG.placeholdersKey) === "1"; } catch { /* privater Modus */ }
  const isPlaceholder = (li) => li.hasAttribute("data-np-placeholder");
  // Karte gerade nicht sichtbar? (ausgeblendet, außer im Bearbeiten-Modus; oder Platzhalter bei ausgeschaltetem Schalter)
  const isGone = (li) => (li.hasAttribute("data-np-hidden") && !editing) || (hidePlaceholders && isPlaceholder(li));
  function toggleHidden(name) {
    hidden = hidden.includes(name) ? hidden.filter((n) => n !== name) : [...hidden, name];
    try { localStorage.setItem(CONFIG.hiddenKey, JSON.stringify(hidden)); } catch { /* privater Modus */ }
    refresh(true);
  }
  function restoreHidden() {
    hidden = [];
    try { localStorage.setItem(CONFIG.hiddenKey, "[]"); } catch { /* privater Modus */ }
    refresh(true);
  }
  function setHidePlaceholders(on) {
    hidePlaceholders = on;
    try { localStorage.setItem(CONFIG.placeholdersKey, on ? "1" : "0"); } catch { /* privater Modus */ }
    refresh(true);
  }
  function applyHidden(items) {
    items.forEach((it) => {
      it.li.toggleAttribute("data-np-hidden", hidden.includes(it.name));
      it.li.toggleAttribute("data-np-ph-hidden", hidePlaceholders && isPlaceholder(it.li));
      // Auge-Knopf (nur im Bearbeiten-Modus sichtbar, CSS); die Klick-Behandlung sitzt im document-Listener unten
      let btn = it.li.querySelector(":scope > .np-hide-btn");
      if (!btn) { btn = el("button", { type: "button", class: "np-hide-btn" }); it.li.appendChild(btn); }
      const label = hidden.includes(it.name) ? S("showCard", tr(it.name)) : S("hideCard", tr(it.name));
      if (btn.getAttribute("aria-label") !== label) { btn.setAttribute("aria-label", label); btn.title = label; }
    });
    // Gruppen ohne sichtbare Karte ganz ausblenden (auch ihr Tab)
    $$(".services-group:not(.subgroup), .bookmark-group").forEach((g) => {
      const lis = $$("li.service[data-name], li.bookmark[data-name]", g);
      g.toggleAttribute("data-np-empty", lis.length > 0 && lis.every(isGone));
    });
  }

  // ── Homepage-DOM lesen ─────────────────────────────────────────────────────
  // Liefert alle Services + Bookmarks: { name, href, target, iconNode, li }
  // iPhone und iPad (iPadOS meldet sich als "Macintosh" mit Touch).
  const isAppleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  function deviceHref(name) {
    const scheme = isAppleMobile && CONFIG.deviceLinks[name] && CONFIG.deviceLinks[name].ios;
    return scheme ? `${String(scheme).replace(/:\/*$/, "")}://` : null;
  }

  function collectItems() {
    const items = [];
    $$("li.service[data-name], li.bookmark[data-name]").forEach((li) => {
      if (li.closest("#np-favorites")) return;
      const name = li.dataset.name;
      if (!name || items.some((i) => i.name === name)) return;
      if (CONFIG.monitorOnly.includes(name)) { li.setAttribute("data-np-monitor", ""); return; }
      const link = li.querySelector("a[href]");
      const iconWrap = li.querySelector(".service-icon, .bookmark-icon");
      const appHref = deviceHref(name);
      if (appHref && link && link.getAttribute("href") !== appHref) link.setAttribute("href", appHref);
      if (link && link.getAttribute("target") !== "_self") link.setAttribute("target", "_self");   // Tools immer im selben Fenster
      items.push({
        name,
        href: appHref || (link ? link.getAttribute("href") : null),
        target: "_self",
        iconNode: iconWrap && iconWrap.firstElementChild ? iconWrap.firstElementChild : null,
        li,
      });
    });
    return items;
  }

  // Sektionen für das Menü: Favoriten + alle Service-/Bookmark-Gruppen
  function collectSections() {
    const sections = [{ label: S("favorites"), target: $("#np-favorites") }];
    $$(".services-group:not(.subgroup), .bookmark-group").forEach((g) => {
      const h = g.querySelector(".service-group-name, .bookmark-group-name");
      if (h && h.textContent.trim() && !g.hasAttribute("data-np-empty")) sections.push({ label: h.textContent.trim(), target: g });
    });
    return sections.filter((s) => s.target);
  }

  // ── Service-Cards: Hero (Bild + Titel-Overlay) ─────────────────────────────
  // Wird als erstes Kind in .service-card eingefügt; die Original-Titelzeile
  // bleibt bestehen (CSS zeigt dort nur noch den One-Liner).
  const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const imageBase = () => window.NP_IMAGE_BASE || CONFIG.imageBase;

  function imageCandidates(name) {
    const base = CONFIG.tileImages[name] || slug(name);
    return [...CONFIG.imageExts.map((e) => `${imageBase()}${base}.${e}`), `${imageBase()}${CONFIG.fallbackImage}`];
  }

  // Erstes vorhandenes Bild je Karte (Promise, einmal je Name): Favoriten-Kacheln nutzen es als Ausschnitt.
  // Eigenes Image-Objekt, weil das Hero-Bild "lazy" lädt und oben in den Favoriten sofort gebraucht wird.
  const heroUrls = new Map();
  function heroUrl(name) {
    if (!heroUrls.has(name)) {
      heroUrls.set(name, new Promise((resolve) => {
        const list = imageCandidates(name).slice(0, -1);       // ohne neutralen Platzhalter
        const probe = new Image();
        let i = 0;
        probe.onload = () => resolve(list[i]);
        probe.onerror = () => { i += 1; if (i < list.length) probe.src = list[i]; else resolve(null); };
        probe.src = list[0];
      }));
    }
    return heroUrls.get(name);
  }

  function loadHeroImage(img, name) {
    const list = imageCandidates(name);
    let i = 0;
    img.addEventListener("error", () => {
      i += 1;
      if (i < list.length) img.src = list[i];
    });
    img.src = list[0];
  }

  function ensureHeroes(items) {
    items.forEach((it) => {
      if (!it.li.classList.contains("service")) return;
      const card = it.li.querySelector(":scope > .service-card");
      if (!card) return;

      let hero = card.querySelector(":scope > .np-hero");
      if (!hero) {
        const img = el("img", { class: "np-hero-img", alt: "", loading: "lazy", decoding: "async", draggable: "false" });
        loadHeroImage(img, it.name);

        hero = el(it.href && it.href !== "#" ? "a" : "div", { class: "np-hero", "aria-hidden": "true", tabindex: "-1" }, [
          img,
          el("span", { class: "np-hero-title" }, [el("span", { class: "np-hero-name", text: it.name })]),
        ]);
        applyGradient(hero, it.name);          // Hintergrund, solange/falls kein Bild lädt
        card.insertBefore(hero, card.firstChild);
      }
      hero.classList.toggle("np-hero-titled", CONFIG.titledImages.includes(it.name));
      // Platzhalter: Karte ganz ohne Link (kein href in services.yaml) bekommt einen Marker.
      // "#" zählt nicht (so markiert die Demo Karten, die nur dort kein Ziel haben).
      const ph = !it.href;
      it.li.toggleAttribute("data-np-placeholder", ph);
      let chip = hero.querySelector(":scope > .np-hero-ph");
      if (ph) {
        if (!chip) { chip = el("span", { class: "np-hero-ph" }); hero.appendChild(chip); }
        setText(chip, S("placeholder"));
      } else if (chip) chip.remove();
      // Ziel immer aktuell halten (Homepage kann href nachträglich ändern)
      if (hero.tagName === "A" && it.href) {
        hero.setAttribute("href", it.href);
        hero.setAttribute("target", it.target);
        hero.setAttribute("rel", "noreferrer");
      }
    });
  }

  // ── Theme ──────────────────────────────────────────────────────────────────
  const isDark = () => document.documentElement.classList.contains("dark");

  function setTheme(mode) {
    if ((mode === "dark") === isDark()) return;
    // Homepage-eigenen Toggle (Footer, per CSS versteckt) auslösen → React-State bleibt konsistent
    const toggle = $("#theme svg.cursor-pointer");
    if (toggle) {
      toggle.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    } else {
      // Fallback: Homepage liest theme-mode beim Laden
      try { localStorage.setItem("theme-mode", mode); } catch { /* ignore */ }
      location.reload();
    }
  }

  function initThemeOnce() {
    try {
      if (localStorage.getItem(CONFIG.themeInitKey)) return true;
      if (!$("#theme svg.cursor-pointer")) return false; // Toggle noch nicht gerendert
      localStorage.setItem(CONFIG.themeInitKey, "1");
      setTheme(CONFIG.defaultTheme);
      return true;
    } catch {
      return true;
    }
  }

  // ── Header ─────────────────────────────────────────────────────────────────
  // Links: Logo, Titel, Begrüßung · Mitte: Sektions-Tabs (Scrollspy) ·
  // Rechts: Wetter-Pille, Suche, Hinweise (Glocke), Profil (Dark Mode + Sprache).
  const POPS = [["np-apps-btn", "np-apps-pop"], ["np-bell-btn", "np-bell-pop"], ["np-avatar-btn", "np-profile-pop"], ["np-more-btn", "np-more-pop"]];
  const initials = (name) => (name || "").trim().split(/\s+/).slice(0, 2).map((w) => (w[0] || "").toUpperCase()).join("") || "•";
  let tabTargets = [];
  let activeTab = -1;

  // Logo: Bild, dessen Kreis genau so hoch ist wie die beiden Textzeilen (Größe kommt aus CSS, .np-logo).
  function buildLogo() {
    const box = el("span", { class: "np-logo", "aria-hidden": "true" });
    const img = el("img", { src: CONFIG.logo, alt: "", draggable: "false", decoding: "async" });
    img.addEventListener("error", () => { img.remove(); box.classList.add("np-logo-fallback"); });
    box.appendChild(img);
    return box;
  }

  function buildHeader() {
    if ($("#np-header")) return;
    const circle = (id, label, svg) => {
      const b = el("button", { id, class: "np-circle", type: "button", "aria-label": label, title: label });
      b.innerHTML = svg;
      return b;
    };

    // Logo = Knopf für die Tool-Übersicht (App-Launcher: Favoriten oben, dann alle übrigen Tools)
    const appsBtn = el("button", {
      id: "np-apps-btn", class: "np-apps-btn", type: "button",
      "aria-label": S("openTools"), title: S("openTools"), "aria-haspopup": "true", "aria-expanded": "false",
    }, [buildLogo()]);
    appsBtn.addEventListener("click", (e) => { e.stopPropagation(); togglePop("np-apps-pop"); });
    const appsPop = el("div", { id: "np-apps-pop", class: "np-popover np-apps-pop", hidden: "" });
    appsPop.addEventListener("click", (e) => { e.stopPropagation(); if (e.target.closest("a.np-app")) closePops(); });
    const brand = el("div", { class: "np-brand" }, [
      el("div", { class: "np-pop-wrap np-apps-wrap" }, [appsBtn, appsPop]),
      el("div", { class: "np-brand-text" }, [
        el("div", { class: "np-title" }, [el("b", { text: CONFIG.brandBold }), document.createTextNode(` ${CONFIG.brandLight}`)]),
        el("div", { id: "np-clock", class: "np-subtitle" }),
      ]),
    ]);

    // Mitte: Tabs + Hamburger für überzählige Tabs (siehe layoutTabs)
    const tabs = el("nav", { id: "np-tabs", class: "np-tabs", "aria-label": S("sections") });
    const moreBtn = circle("np-more-btn", S("moreSections"), ICON.menu);
    moreBtn.classList.add("np-more");
    moreBtn.hidden = true;
    moreBtn.setAttribute("aria-haspopup", "true");
    moreBtn.setAttribute("aria-expanded", "false");
    moreBtn.addEventListener("click", (e) => { e.stopPropagation(); togglePop("np-more-pop"); });
    const morePop = el("div", { id: "np-more-pop", class: "np-popover np-popover-fixed", hidden: "" });
    morePop.addEventListener("click", (e) => e.stopPropagation());
    const tabsWrap = el("div", { id: "np-tabs-wrap", class: "np-tabs-wrap" }, [tabs, moreBtn, morePop]);

    const weather = el("div", { id: "np-weather", class: "np-weather", hidden: "" });

    // Suche: Icon-Button, der sich zu einem Eingabefeld aufklappt
    const searchBtn = el("button", {
      id: "np-search-btn", class: "np-search-btn", type: "button",
      "aria-label": S("searchLabel"), title: S("searchLabel"), "aria-expanded": "false", "aria-controls": "np-search-input",
    });
    searchBtn.innerHTML = ICON.search;
    searchBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (!searchOpen) openSearch();
      else if (!$("#np-search-input").value.trim()) closeSearch();
      else activateSearchResult();
    });
    const searchInput = el("input", {
      id: "np-search-input", class: "np-search-input", type: "search", autocomplete: "off", spellcheck: "false", tabindex: "-1",
      placeholder: S("search"), "aria-label": S("searchLabel"), role: "combobox", "aria-expanded": "false", "aria-controls": "np-search-pop",
    });
    searchInput.addEventListener("input", renderSearchResults);
    searchInput.addEventListener("keydown", onSearchKey);
    const searchPop = el("div", { id: "np-search-pop", class: "np-popover np-popover-fixed np-results", role: "listbox", hidden: "" });
    searchPop.addEventListener("click", (e) => e.stopPropagation());
    const searchWrap = el("div", { class: "np-pop-wrap np-search-wrap" }, [
      el("div", { id: "np-search", class: "np-search" }, [searchBtn, searchInput]),
      searchPop,
    ]);

    const bellBtn = circle("np-bell-btn", S("alerts"), ICON.bell);
    bellBtn.setAttribute("aria-haspopup", "true");
    bellBtn.setAttribute("aria-expanded", "false");
    bellBtn.appendChild(el("span", { id: "np-bell-dot", class: "np-bell-dot", hidden: "" }));
    bellBtn.addEventListener("click", (e) => { e.stopPropagation(); togglePop("np-bell-pop"); });

    const avatar = el("button", {
      id: "np-avatar-btn", class: "np-avatar", type: "button", text: initials(CONFIG.greetingName),
      "aria-label": S("profile"), title: S("profile"), "aria-haspopup": "true", "aria-expanded": "false",
    });
    avatar.addEventListener("click", (e) => { e.stopPropagation(); togglePop("np-profile-pop"); });

    const pop = (id) => {
      const n = el("div", { id, class: "np-popover", hidden: "" });
      n.addEventListener("click", (e) => e.stopPropagation());
      return n;
    };
    const header = el("header", { id: "np-header" }, [
      el("div", { class: "np-header-inner" }, [
        brand,
        tabsWrap,
        el("div", { class: "np-actions" }, [
          weather,
          searchWrap,
          el("div", { class: "np-pop-wrap" }, [bellBtn, pop("np-bell-pop")]),
          el("div", { class: "np-pop-wrap" }, [avatar, pop("np-profile-pop")]),
        ]),
      ]),
    ]);
    document.body.appendChild(header);
    document.body.classList.add("np-has-header");
    // Ergebnisliste erst nach dem Aufklappen positionieren (die Pille animiert ihre Breite)
    $("#np-search").addEventListener("transitionend", () => placeFixedPops());

    // Höhe des Headers als CSS-Variable (Platzhalter oben, Sprungziele, Scrollspy)
    const syncHeight = () => document.documentElement.style.setProperty("--header-h", `${header.offsetHeight}px`);
    syncHeight();
    if (window.ResizeObserver) new ResizeObserver(syncHeight).observe(header);
    window.addEventListener("resize", syncHeight);

    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => { ticking = false; updateActiveTab(); });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);

    // Tabs neu verteilen, sobald sich der Platz in der Mitte ändert (Fenster, Such-Feld, Schrift geladen)
    if (window.ResizeObserver) new ResizeObserver(() => layoutTabs()).observe(tabsWrap);
    window.addEventListener("resize", () => { layoutTabs(); placeFixedPops(); requestAnimationFrame(alignFavorites); });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => layoutTabs());

    // Nur echte Klicks schließen Popover (setTheme löst einen synthetischen Klick auf Homepages Toggle aus)
    document.addEventListener("click", (e) => {
      if (!e.isTrusted) return;
      closePops();
      if (!e.target.closest || !e.target.closest(".np-search-wrap")) closeSearch();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      if (searchOpen) { closeSearch(); return; }
      closePops();
      setEditing(false);
    });
  }

  // Sektions-Tabs: ein Tab je Gruppe (Favoriten + Gruppen aus services.yaml / bookmarks.yaml)
  let sections = [];
  let hiddenTabs = [];      // Indizes der Sektionen, die im Hamburger-Menü landen
  function renderTabs() {
    const nav = $("#np-tabs");
    if (!nav) return;
    sections = collectSections();
    tabTargets = sections.map((s) => s.target);
    const sig = sections.map((s) => s.label).join("|");
    if (nav.dataset.sig !== sig) {
      nav.dataset.sig = sig;
      nav.innerHTML = "";
      sections.forEach((s) => nav.appendChild(el("button", {
        type: "button", class: "np-tab", text: s.label,
        onclick: () => s.target.scrollIntoView({ behavior: "smooth", block: "start" }),
      })));
      activeTab = -1;
      layoutTabs();
    }
    updateActiveTab();
  }

  // So viele Tabs zeigen, wie in die Mitte passen. Der Rest wandert in einen Hamburger rechts neben den Tabs.
  // Passen weniger als CONFIG.minTabs, ersetzt ein einzelner Hamburger-Button die ganze Leiste.
  function layoutTabs() {
    const wrap = $("#np-tabs-wrap"), track = $("#np-tabs"), more = $("#np-more-btn");
    if (!wrap || !track || !more) return;
    const tabs = $$(".np-tab", track);
    tabs.forEach((t) => { t.hidden = false; });
    track.hidden = false;
    more.hidden = true;
    const avail = wrap.clientWidth;
    const trackPad = 10, gap = 2, moreW = 46 + 8;
    const widths = tabs.map((t) => t.offsetWidth);
    const full = trackPad + widths.reduce((a, w) => a + w, 0) + gap * Math.max(0, widths.length - 1);
    let visible = widths.length;
    if (full > avail) {
      visible = 0;
      let used = trackPad;
      while (visible < widths.length - 1 && used + widths[visible] + (visible ? gap : 0) + moreW <= avail) {
        used += widths[visible] + (visible ? gap : 0);
        visible++;
      }
    }
    if (visible >= widths.length) {
      hiddenTabs = [];
    } else if (visible >= Math.min(CONFIG.minTabs, widths.length)) {
      tabs.forEach((t, i) => { t.hidden = i >= visible; });
      hiddenTabs = widths.map((_, i) => i).filter((i) => i >= visible);
      more.hidden = false;
    } else {
      track.hidden = true;                       // zu schmal: nur noch der Hamburger-Button
      hiddenTabs = widths.map((_, i) => i);
      more.hidden = false;
    }
    activeTab = -1;
    updateActiveTab();
    if (!$("#np-more-pop")?.hasAttribute("hidden")) renderMorePop();
  }

  function renderMorePop() {
    const pop = $("#np-more-pop");
    if (!pop) return;
    pop.innerHTML = "";
    hiddenTabs.forEach((i) => {
      const sec = sections[i];
      if (!sec) return;
      const item = el("button", {
        type: "button", class: "np-nav-item", text: sec.label,
        onclick: () => { closePops(); sec.target.scrollIntoView({ behavior: "smooth", block: "start" }); },
      });
      if (i === activeTab) item.setAttribute("aria-current", "true");
      pop.appendChild(item);
    });
    placeFixedPops();
  }

  function updateActiveTab() {
    const nav = $("#np-tabs");
    if (!nav || !tabTargets.length) return;
    const line = ($("#np-header")?.offsetHeight || 0) + 48;
    let active = 0;
    tabTargets.forEach((t, i) => { if (t.getBoundingClientRect().top <= line) active = i; });
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) active = tabTargets.length - 1;
    if (active === activeTab) return;
    activeTab = active;
    $$(".np-tab", nav).forEach((b, i) => {
      b.classList.toggle("np-tab-active", i === active);
      if (i === active) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current");
    });
    $("#np-more-btn")?.classList.toggle("np-more-active", hiddenTabs.includes(active) && !$("#np-tabs").hidden);
    $$(".np-nav-item", $("#np-more-pop")).forEach((b, k) => {
      if (hiddenTabs[k] === active) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current");
    });
  }

  // Wetter-Pille (Icon + Temperatur) aus Homepages Wetter-Widget; das Widget selbst wird per CSS ausgeblendet
  function updateWeather() {
    const pill = $("#np-weather");
    if (!pill) return;
    const w = $(".information-widget-openmeteo, .information-widget-weather");
    const icon = w && w.querySelector("svg.information-widget-icon");
    const m = w && (w.querySelector(".primary-text")?.textContent || "").match(/-?\d+(?:[.,]\d+)?/);
    if (!icon || !m) {
      pill.hidden = true;
      document.body.classList.remove("np-has-weather");
      return;
    }
    const cond = (w.querySelector(".secondary-text")?.textContent || "").trim();
    const sig = `${icon.innerHTML}|${m[0]}|${cond}`;
    if (pill.dataset.sig !== sig) {
      pill.dataset.sig = sig;
      const svg = icon.cloneNode(true);
      svg.setAttribute("class", "np-weather-icon");
      svg.removeAttribute("height");
      svg.removeAttribute("width");
      pill.replaceChildren(svg, el("span", { class: "np-weather-temp", text: `${m[0]}°` }));
      pill.title = cond;
      pill.setAttribute("aria-label", cond ? `${cond}, ${m[0]}°` : `${m[0]}°`);
    }
    pill.hidden = false;
    document.body.classList.add("np-has-weather");
  }

  // ── Suche: der Button klappt zu einem Eingabefeld auf ──────────────────────────
  // Treffer: Services/Bookmarks (Name + Beschreibung), darunter die Web-Suche (CONFIG.searchUrl).
  let searchOpen = false;
  let searchActive = 0;

  function openSearch() {
    searchOpen = true;
    closePops();
    $("#np-search")?.classList.add("open");
    $(".np-header-inner")?.classList.add("np-searching");
    $("#np-search-btn")?.setAttribute("aria-expanded", "true");
    const input = $("#np-search-input");
    if (!input) return;
    input.tabIndex = 0;
    input.setAttribute("aria-expanded", "true");
    input.focus();
    renderSearchResults();
  }

  function closeSearch() {
    if (!searchOpen) return;
    searchOpen = false;
    $("#np-search")?.classList.remove("open");
    $(".np-header-inner")?.classList.remove("np-searching");
    $("#np-search-btn")?.setAttribute("aria-expanded", "false");
    const input = $("#np-search-input");
    if (input) { input.value = ""; input.tabIndex = -1; input.setAttribute("aria-expanded", "false"); input.blur(); }
    $("#np-search-pop")?.setAttribute("hidden", "");
  }

  function searchRows() { return $$(".np-result", $("#np-search-pop")); }

  function setSearchActive(i) {
    const rows = searchRows();
    if (!rows.length) return;
    searchActive = (i + rows.length) % rows.length;
    rows.forEach((r, k) => {
      r.classList.toggle("np-result-active", k === searchActive);
      r.setAttribute("aria-selected", String(k === searchActive));
    });
    rows[searchActive].scrollIntoView({ block: "nearest" });
  }

  function activateSearchResult() {
    const row = searchRows()[searchActive];
    if (!row) return;
    row.click();
    setTimeout(closeSearch, 0);
  }

  function onSearchKey(e) {
    if (e.key === "ArrowDown") { e.preventDefault(); setSearchActive(searchActive + 1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setSearchActive(searchActive - 1); }
    else if (e.key === "Enter") { e.preventDefault(); activateSearchResult(); }
  }

  function renderSearchResults() {
    const pop = $("#np-search-pop");
    const input = $("#np-search-input");
    if (!pop || !input) return;
    const q = input.value.trim();
    if (!q) { pop.setAttribute("hidden", ""); return; }
    const ql = q.toLowerCase();
    const found = collectItems()
      .filter((it) => it.href && !isGone(it.li))
      .map((it) => ({ it, desc: (it.li.querySelector(".service-description, .bookmark-description")?.textContent || "").trim() }))
      .map((r) => {
        const name = `${tr(r.it.name)} ${r.it.name}`.toLowerCase();
        return { ...r, score: name.startsWith(ql) ? 0 : name.includes(ql) ? 1 : r.desc.toLowerCase().includes(ql) ? 2 : 9 };
      })
      .filter((r) => r.score < 9)
      .sort((a, b) => a.score - b.score)
      .slice(0, 6);

    pop.innerHTML = "";
    found.forEach(({ it, desc }) => {
      const swatch = el("span", { class: "np-result-swatch", "aria-hidden": "true" });
      applyGradient(swatch, it.name);
      pop.appendChild(el("a", {
        class: "np-result", role: "option", href: it.href, target: it.target, rel: "noopener noreferrer",
        onclick: () => setTimeout(closeSearch, 0),
      }, [
        swatch,
        el("span", { class: "np-result-text" }, [
          el("span", { class: "np-result-name", text: tr(it.name) }),
          desc ? el("span", { class: "np-result-desc", text: desc }) : null,
        ]),
      ]));
    });
    const web = el("a", {
      class: "np-result np-result-web", role: "option", href: `${CONFIG.searchUrl}${encodeURIComponent(q)}`, target: "_blank", rel: "noopener noreferrer",
      onclick: () => setTimeout(closeSearch, 0),
    }, [
      el("span", { class: "np-result-swatch", "aria-hidden": "true" }),
      el("span", { class: "np-result-text" }, [el("span", { class: "np-result-name", text: S("webSearch", q) })]),
    ]);
    web.firstChild.innerHTML = ICON.search;
    pop.appendChild(web);
    pop.removeAttribute("hidden");
    setSearchActive(0);
    placeFixedPops();
  }

  // Popover, die unter ihrem Anker an der Fensterbreite ausgerichtet werden (Suchergebnisse, Hamburger-Menü)
  function placeFixedPops() {
    [["np-search", "np-search-pop", 340], ["np-more-btn", "np-more-pop", 260]].forEach(([anchorId, popId, w]) => {
      const pop = $(`#${popId}`), anchor = $(`#${anchorId}`);
      if (!pop || !anchor || pop.hasAttribute("hidden")) return;
      const r = anchor.getBoundingClientRect();
      const width = Math.min(w, window.innerWidth - 24);
      const left = Math.max(12, Math.min(r.right - width, window.innerWidth - 12 - width));
      pop.style.width = `${width}px`;
      pop.style.left = `${left}px`;
      pop.style.right = "auto";
      pop.style.top = `${r.bottom + 12}px`;
    });
  }

  // Hinweise: Services mit Status-Punkt "offline" (rot) oder "langsam" (orange)
  function collectAlerts() {
    const out = [];
    $$("li.service[data-name]").forEach((li) => {
      if (li.closest("#np-favorites") || li.hasAttribute("data-np-hidden") || li.hasAttribute("data-np-ph-hidden")) return;
      const crit = li.querySelector(".service-tag .bg-rose-500");
      const warn = li.querySelector(".service-tag .bg-orange-400");
      if (crit || warn) out.push({ name: li.dataset.name, level: crit ? "critical" : "warning", li });
    });
    return out;
  }

  let alertSig = "";
  function updateBell() {
    const dot = $("#np-bell-dot");
    if (!dot) return;
    const alerts = collectAlerts();
    dot.hidden = !alerts.length;
    dot.dataset.level = alerts.some((a) => a.level === "critical") ? "critical" : "warning";
    const sig = alerts.map((a) => `${a.name}:${a.level}`).join("|");
    if (sig !== alertSig) {
      alertSig = sig;
      if (!$("#np-bell-pop")?.hasAttribute("hidden")) renderBellPop();
    }
  }

  function renderBellPop() {
    const pop = $("#np-bell-pop");
    if (!pop) return;
    pop.innerHTML = "";
    pop.appendChild(el("div", { class: "np-pop-title", text: S("alerts") }));
    const alerts = collectAlerts();
    if (!alerts.length) {
      pop.appendChild(el("div", { class: "np-pop-empty", text: S("noAlerts") }));
      return;
    }
    alerts.forEach((a) => {
      pop.appendChild(el("button", {
        type: "button", class: "np-alert", "data-level": a.level,
        onclick: () => { closePops(); if (!a.li.hasAttribute("data-np-monitor")) a.li.scrollIntoView({ behavior: "smooth", block: "center" }); },
      }, [
        el("span", { class: "np-alert-dot" }),
        el("span", { class: "np-alert-name", text: tr(a.name) }),
        el("span", { class: "np-alert-state", text: a.level === "critical" ? S("offline") : S("slow") }),
      ]));
    });
  }

  function renderProfilePop() {
    const pop = $("#np-profile-pop");
    if (!pop) return;
    pop.innerHTML = "";
    pop.appendChild(el("div", { class: "np-pop-head" }, [
      el("span", { class: "np-avatar np-avatar-sm", "aria-hidden": "true", text: initials(CONFIG.greetingName) }),
      el("span", { class: "np-pop-name", text: CONFIG.greetingName || CONFIG.brandBold }),
    ]));
    pop.appendChild(el("div", { class: "np-menu-sep" }));

    const themeSwitch = el("button", {
      type: "button", id: "np-theme-switch", class: "np-switch", role: "switch",
      "aria-checked": String(isDark()), "aria-label": S("darkMode"),
    }, [el("span", { class: "np-switch-thumb" })]);
    themeSwitch.addEventListener("click", () => setTheme(isDark() ? "light" : "dark"));
    pop.appendChild(el("div", { class: "np-menu-row" }, [
      el("span", { class: "np-menu-label", text: S("darkMode") }),
      themeSwitch,
    ]));

    const seg = el("div", { class: "np-seg", role: "group", "aria-label": S("language") },
      ["en", "de"].map((code) => el("button", {
        type: "button", lang: code, "aria-pressed": String(lang === code), text: code.toUpperCase(),
        onclick: () => setLang(code),
      })));
    pop.appendChild(el("div", { class: "np-menu-row" }, [
      el("span", { class: "np-menu-label", text: S("language") }),
      seg,
    ]));

    const phSwitch = el("button", {
      type: "button", id: "np-ph-switch", class: "np-switch", role: "switch",
      "aria-checked": String(!hidePlaceholders), "aria-label": S("showPlaceholders"),
    }, [el("span", { class: "np-switch-thumb" })]);
    phSwitch.addEventListener("click", () => setHidePlaceholders(!hidePlaceholders));
    pop.appendChild(el("div", { class: "np-menu-row" }, [
      el("span", { class: "np-menu-label", text: S("showPlaceholders") }),
      phSwitch,
    ]));

    if (hidden.length) {
      pop.appendChild(el("div", { class: "np-menu-row" }, [
        el("span", { class: "np-menu-label", text: S("hiddenCards", hidden.length) }),
        el("button", { type: "button", class: "np-pill", text: S("restoreAll"), onclick: restoreHidden }),
      ]));
    }
  }

  // Tool-Übersicht (Klick aufs Logo): kleine Kacheln mit demselben Bildausschnitt wie die Favoriten.
  // Favoriten in ihrer Reihenfolge oben, darunter alle übrigen Karten in Dashboard-Reihenfolge.
  // Ohne ausgeblendete Karten, Platzhalter (kein Ziel) und reine Überwachungs-Karten.
  function appTile(it) {
    const icon = el("span", { class: "np-app-icon", "aria-hidden": "true" });
    applyGradient(icon, it.name);
    if (CONFIG.titledImages.includes(it.name)) icon.classList.add("np-fav-titled");
    heroUrl(it.name).then((url) => {
      if (!url) return;
      icon.classList.add("np-has-hero");
      icon.style.setProperty("--np-hero", `url("${url}")`);
    });
    return el("a", { class: "np-app", href: it.href, target: it.target, rel: "noreferrer", title: tr(it.name) }, [
      icon, el("span", { class: "np-app-name", text: tr(it.name) }),
    ]);
  }
  // Gleiche Liste für die Tool-Übersicht der eigenen Tools (tools/shared/launcher.js): gleiche Origin, also
  // per localStorage "np-apps" (absolute Adressen, Bild schon aufgelöst, deutscher Name). Favoriten-Reihenfolge
  // liest das Tool selbst aus "np-favorites".
  let appsJson = "";
  function publishApps() {
    const usable = collectItems().filter((it) => it.href && !isGone(it.li) && !isPlaceholder(it.li));
    const abs = (u) => new URL(u, location.href).href;
    Promise.all(usable.map((it) => heroUrl(it.name))).then((urls) => {
      const json = JSON.stringify({
        v: 1, dashboard: abs(location.pathname + location.search),
        items: usable.map((it, i) => ({
          name: it.name, de: I18N.de[it.name] || it.name, href: abs(it.href),
          img: urls[i] ? abs(urls[i]) : null, titled: CONFIG.titledImages.includes(it.name), colors: gradientFor(it.name),
        })),
      });
      if (json === appsJson) return;
      appsJson = json;
      try { localStorage.setItem("np-apps", json); } catch { /* privater Modus */ }
    });
  }

  function renderAppsPop() {
    const pop = $("#np-apps-pop");
    if (!pop) return;
    pop.innerHTML = "";
    const usable = collectItems().filter((it) => it.href && !isGone(it.li) && !isPlaceholder(it.li));
    const byName = new Map(usable.map((it) => [it.name, it]));
    const favs = favorites.filter((n) => byName.has(n)).map((n) => byName.get(n));
    const rest = usable.filter((it) => !favorites.includes(it.name));
    [[S("favorites"), favs], [S("allTools"), rest]].forEach(([title, list]) => {
      if (!list.length) return;
      pop.appendChild(el("div", { class: "np-pop-title", text: title }));
      pop.appendChild(el("div", { class: "np-apps-grid" }, list.map(appTile)));
    });
  }

  function renderPop(id) {
    if (id === "np-apps-pop") renderAppsPop();
    else if (id === "np-bell-pop") renderBellPop();
    else if (id === "np-more-pop") renderMorePop();
    else renderProfilePop();
  }

  function closePops(except) {
    POPS.forEach(([btn, pop]) => {
      if (pop === except) return;
      $(`#${pop}`)?.setAttribute("hidden", "");
      $(`#${btn}`)?.setAttribute("aria-expanded", "false");
    });
  }

  function togglePop(id) {
    const pop = $(`#${id}`);
    if (!pop) return;
    const open = pop.hasAttribute("hidden");
    closePops(open ? id : undefined);
    if (open) { closeSearch(); renderPop(id); pop.removeAttribute("hidden"); placeFixedPops(); } else pop.setAttribute("hidden", "");
    $(`#${POPS.find(([, p]) => p === id)[0]}`)?.setAttribute("aria-expanded", String(open));
  }

  // ── Favoriten ──────────────────────────────────────────────────────────────
  function ensureFavoritesSection() {
    let sec = $("#np-favorites");
    const anchor = $("#information-widgets");
    if (!anchor || !anchor.parentNode) return null;
    if (!sec) {
      const editBtn = el("button", {
        type: "button", id: "np-fav-edit", class: "np-pill",
        onclick: (e) => { e.stopPropagation(); setEditing(!editing); },
      });
      sec = el("section", { id: "np-favorites", "aria-label": S("favorites") }, [
        el("div", { class: "np-fav-head" }, [
          el("h2", { class: "np-fav-title", text: S("favorites") }),
          editBtn,
        ]),
        el("div", { class: "np-fav-hint", text: S("hint") }),
        el("ul", { class: "np-fav-grid" }),
      ]);
      initDragAndDrop(sec.querySelector(".np-fav-grid"));
    }
    // Direkt unter den Info-Widgets halten (falls React neu rendert)
    if (anchor.nextSibling !== sec) anchor.parentNode.insertBefore(sec, anchor.nextSibling);
    return sec;
  }

  function renderFavorites(items) {
    const sec = ensureFavoritesSection();
    if (!sec) return;
    if (drag) return;                       // nie mitten im Ziehen neu aufbauen
    const grid = sec.querySelector(".np-fav-grid");
    const byName = new Map(items.map((i) => [i.name, i]));
    grid.innerHTML = "";

    const shown = favorites.filter((n) => byName.has(n) && !isGone(byName.get(n).li));
    shown.forEach((name) => {
      const it = byName.get(name);
      // Ganze Karte = Ausschnitt des Kartenbilds (links: Symbol + Titel), solange kein Bild da ist der Verlauf in der
      // Tool-Farbe. Bilder mit eingebautem Titel (titledImages) brauchen keinen Namen darüber.
      const card = el(it.href ? "a" : "div", {
        class: "np-fav-card", title: tr(name), draggable: "false",
      }, [
        el("span", { class: "np-fav-name", text: tr(name) }),
      ]);
      applyGradient(card, name);
      if (CONFIG.titledImages.includes(name)) card.classList.add("np-fav-titled");
      heroUrl(name).then((url) => {
        if (!url) return;
        card.classList.add("np-has-hero");
        card.style.setProperty("--np-hero", `url("${url}")`);
      });
      if (it.href) { card.setAttribute("href", it.href); card.setAttribute("target", it.target); card.setAttribute("rel", "noreferrer"); }

      const remove = el("button", {
        type: "button", class: "np-fav-remove", "aria-label": S("removeFav", tr(name)), text: "×",
        onclick: (e) => { e.preventDefault(); e.stopPropagation(); toggleFavorite(name); },
      });
      grid.appendChild(el("li", { class: "np-fav-item", "data-name": name }, [card, remove]));
    });

    if (!shown.length) {
      grid.appendChild(el("li", { class: "np-fav-empty", text: editing
        ? S("emptyEditing")
        : S("empty") }));
    }

    // Stern-Markierung an den Original-Karten (nur data-Attribut, kein DOM-Umbau)
    items.forEach((it) => {
      if (favorites.includes(it.name)) it.li.setAttribute("data-np-fav", "");
      else it.li.removeAttribute("data-np-fav");
    });

    applyStaticLabels();
  }

  // KPI-Boxen einfärben (CONFIG.kpiFlags): Ziel-Box bekommt data-np-hot, die Flag-Box wird versteckt
  function kpiLabel(block) {
    const lab = block.querySelector(".service-block-label");
    const n = lab && document.createTreeWalker(lab, NodeFilter.SHOW_TEXT).nextNode();
    if (!n) return "";
    const rec = textRecords.get(n);
    return (rec && rec.shown === n.data ? rec.orig : n.data).trim();     // Original (EN), auch im DE-Modus
  }
  function applyKpiFlags() {
    Object.entries(CONFIG.kpiFlags).forEach(([card, rules]) => {
      const li = $$("li.service[data-name]").find((n) => n.dataset.name === card && !n.closest("#np-favorites"));
      if (!li) return;
      const byLabel = new Map($$(".service-block", li).map((b) => [kpiLabel(b), b]));
      Object.entries(rules).forEach(([target, flag]) => {
        const t = byLabel.get(target), f = byLabel.get(flag);
        if (!t || !f) return;
        const n = parseFloat((f.querySelector(".service-block-value")?.textContent || "").replace(",", "."));
        f.setAttribute("data-np-flag", "");
        if (n > 0) t.setAttribute("data-np-hot", ""); else t.removeAttribute("data-np-hot");
      });
    });
  }

  // ── Favicon (Tab-Icon und Apple-Touch-Icon): das Header-Logo ──────────────────
  // Homepage liefert nur sein eigenes Icon; hier wird es auf das Logo umgebogen (idempotent).
  function ensureFavicon() {
    const href = CONFIG.logo;
    let links = $$('link[rel~="icon"]');
    if (!links.length) { const l = el("link", { rel: "icon", type: "image/png" }); document.head.appendChild(l); links = [l]; }
    links.forEach((l) => { if (l.getAttribute("href") !== href) { l.setAttribute("href", href); l.setAttribute("type", "image/png"); } });
    let a = document.head.querySelector('link[rel="apple-touch-icon"]');
    if (!a) { a = el("link", { rel: "apple-touch-icon" }); document.head.appendChild(a); }
    if (a.getAttribute("href") !== href) a.setAttribute("href", href);
  }

  // ── Versionsanzeige (unten rechts, wie bei den Tools) ───────────────────────
  function ensureVersion() {
    let v = $("#np-version");
    if (!v) { v = el("div", { id: "np-version", class: "np-version", "aria-hidden": "true" }); document.body.appendChild(v); }
    setText(v, `v${VERSION}`);
  }

  // ── Wort des Tages (dezente Fußzeile) ─────────────────────────────────────────
  // Jeden Tag ein neuer Eintrag aus CONFIG.vocabUrl; die deutsche Übersetzung erscheint erst auf Klick.
  let vocabList = null, vocabLoading = false, vocabShown = false, vocabDay = "";
  const todayKey = () => { const n = new Date(); return `${n.getFullYear()}-${n.getMonth() + 1}-${n.getDate()}`; };
  function vocabEntry() {
    if (!vocabList || !vocabList.length) return null;
    const n = new Date();
    const day = Math.floor(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()) / 86400000);
    const [y, m, d] = CONFIG.vocabStart.split("-").map(Number);
    const start = Math.floor(Date.UTC(y, m - 1, d) / 86400000);
    return vocabList[(((day - start) % vocabList.length) + vocabList.length) % vocabList.length];
  }
  function loadVocab() {
    if (vocabList || vocabLoading) return;
    vocabLoading = true;
    fetch(CONFIG.vocabUrl).then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((list) => { if (Array.isArray(list)) vocabList = list; refresh(true); })
      .catch(() => { /* Wortschatz nicht erreichbar: Fußzeile bleibt einfach weg */ });
  }
  function ensureVocab() {
    const wrap = $("#inner_wrapper") || document.body;
    const entry = vocabEntry();
    if (!entry) { loadVocab(); return; }
    let box = $("#np-vocab");
    if (!box) {
      const btn = el("button", { type: "button", class: "np-vocab-btn", "aria-expanded": "false" });
      btn.addEventListener("click", () => { vocabShown = !vocabShown; renderVocab(); });
      box = el("footer", { id: "np-vocab", class: "np-vocab" }, [
        el("span", { class: "np-vocab-label" }),
        el("span", { class: "np-vocab-word" }),
        el("span", { class: "np-vocab-pos" }),
        el("span", { class: "np-vocab-def" }),
        btn,
        el("span", { class: "np-vocab-de", "aria-live": "polite", hidden: "" }),
      ]);
    }
    if (box.parentNode !== wrap || wrap.lastElementChild !== box) wrap.appendChild(box);   // immer ganz unten
    if (vocabDay !== todayKey()) { vocabDay = todayKey(); vocabShown = false; }
    renderVocab();
  }
  function renderVocab() {
    const box = $("#np-vocab"), entry = vocabEntry();
    if (!box || !entry) return;
    const [word, pos, def, de] = entry;
    setText($(".np-vocab-label", box), S("vocabLabel"));
    setText($(".np-vocab-word", box), word);
    setText($(".np-vocab-pos", box), pos);
    setText($(".np-vocab-def", box), def);
    const btn = $(".np-vocab-btn", box), tr_ = $(".np-vocab-de", box);
    setText(btn, vocabShown ? S("vocabHide") : S("vocabShow"));
    btn.setAttribute("aria-expanded", String(vocabShown));
    setText(tr_, de);
    tr_.hidden = !vocabShown;
  }

  // Favoriten bündig mit den Gruppen: Überschrift links und Inhaltskante rechts an der ersten Gruppe messen
  // und den Seitenabstand der Favoriten-Sektion um die Differenz korrigieren (CSS-Variablen --np-fav-dl/-dr).
  let favDl = 0, favDr = 0;
  function alignFavorites() {
    const sec = $("#np-favorites");
    const head = $(".services-group .service-group-name") || $(".bookmark-group .bookmark-group-name");
    const group = head && head.closest(".services-group, .bookmark-group");
    const title = sec && sec.querySelector(".np-fav-title");
    if (!sec || !group || !title) return;
    const gcs = getComputedStyle(group), scs = getComputedStyle(sec);
    const gr = group.getBoundingClientRect(), sr = sec.getBoundingClientRect();
    const targetRight = gr.right - (parseFloat(gcs.paddingRight) || 0) - (parseFloat(gcs.borderRightWidth) || 0);
    const currentRight = sr.right - (parseFloat(scs.paddingRight) || 0);
    const dl = head.getBoundingClientRect().left - title.getBoundingClientRect().left;
    const dr = currentRight - targetRight;
    if (!Number.isFinite(dl) || !Number.isFinite(dr)) return;
    if (Math.abs(dl) < 0.5 && Math.abs(dr) < 0.5) return;
    favDl += dl;
    favDr += dr;
    document.documentElement.style.setProperty("--np-fav-dl", `${favDl}px`);   // auf :root: Favoriten und Fußzeile erben es
    document.documentElement.style.setProperty("--np-fav-dr", `${favDr}px`);
  }

  // Beschriftungen der eigenen Elemente passend zur Sprache/zum Modus setzen
  function applyStaticLabels() {
    $("#np-tabs")?.setAttribute("aria-label", S("sections"));
    [["np-search-btn", "searchLabel"], ["np-bell-btn", "alerts"], ["np-avatar-btn", "profile"], ["np-more-btn", "moreSections"]].forEach(([id, key]) => {
      const b = $(`#${id}`);
      if (b) { b.setAttribute("aria-label", S(key)); b.title = S(key); }
    });
    const si = $("#np-search-input");
    if (si) { si.setAttribute("placeholder", S("search")); si.setAttribute("aria-label", S("searchLabel")); }
    const sec = $("#np-favorites");
    if (sec) {
      sec.setAttribute("aria-label", S("favorites"));
      setText(sec.querySelector(".np-fav-title"), S("favorites"));
      setText(sec.querySelector(".np-fav-hint"), S("hint"));
      setText($("#np-fav-edit"), editing ? S("done") : S("edit"));
    }
  }

  // ── Favoriten sortieren per Drag & Drop (Pointer Events: Maus + Touch) ──────
  // Nur nach Klick auf „Bearbeiten“ (Maus und Touch, ab 6 px Bewegung). Außerhalb des
  // Bearbeiten-Modus öffnet ein Klick die Kachel und Touch-Scrollen bleibt ungestört.
  // Tastatur: Alt + Pfeiltasten auf einer fokussierten Kachel.
  let suppressClick = false;

  function commitOrder(grid) {
    const order = $$(".np-fav-item", grid).map((n) => n.dataset.name);
    // Favoriten ohne aktuell vorhandene Karte (z. B. NAS offline) behalten ihren Platz am Ende
    favorites = [...order, ...favorites.filter((n) => !order.includes(n))];
    saveFavs(favorites);
  }

  // Layout-Position einer Karte (ignoriert laufende Transform-Animationen)
  function slotRect(grid, gr, n) {
    const left = gr.left + (n.offsetLeft - grid.offsetLeft);
    const top = gr.top + (n.offsetTop - grid.offsetTop);
    return { left, top, right: left + n.offsetWidth, bottom: top + n.offsetHeight };
  }

  function moveDragged(x, y) {
    const { item, grid } = drag;
    const others = $$(".np-fav-item", grid).filter((n) => n !== item);
    const gr = grid.getBoundingClientRect();

    const target = others.find((n) => {
      const s = slotRect(grid, gr, n);
      return x >= s.left && x <= s.right && y >= s.top && y <= s.bottom;
    });

    if (target) {
      // FLIP: alte Positionen merken → DOM umsortieren → Karten sanft an den neuen Platz gleiten lassen
      const first = new Map(others.map((n) => [n, n.getBoundingClientRect()]));
      others.forEach((n) => { n.style.transition = "none"; n.style.transform = ""; });
      if (item.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING) target.after(item);
      else target.before(item);
      others.forEach((n) => {
        const a = first.get(n), b = n.getBoundingClientRect();
        const dx = a.left - b.left, dy = a.top - b.top;
        if (!dx && !dy) return;
        n.style.transform = `translate(${dx}px, ${dy}px)`;
        requestAnimationFrame(() => requestAnimationFrame(() => {
          n.style.transition = "transform .18s ease";
          n.style.transform = "";
        }));
      });
    }

    // Gezogene Karte folgt dem Zeiger (Greifpunkt bleibt unter dem Finger/Cursor)
    item.style.transition = "none";
    item.style.transform = "";
    const natural = item.getBoundingClientRect();
    item.style.transform = `translate(${x - drag.offX - natural.left}px, ${y - drag.offY - natural.top}px)`;
  }

  function endDrag(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    if (!d.active) return;                              // war nur ein Klick
    document.body.classList.remove("np-drag-active");
    try { d.item.releasePointerCapture(d.id); } catch { /* ignore */ }
    // sanft in den Slot einrasten
    d.item.style.transition = "transform .18s ease";
    d.item.style.transform = "";
    setTimeout(() => { d.item.classList.remove("np-dragging"); d.item.style.transition = ""; }, 190);
    $$(".np-fav-item", d.grid).forEach((n) => { if (n !== d.item) { n.style.transition = ""; } });
    commitOrder(d.grid);
    suppressClick = true;                               // Klick direkt nach dem Loslassen nicht als Link-Klick werten
    setTimeout(() => { suppressClick = false; }, 60);
  }

  function initDragAndDrop(grid) {
    grid.addEventListener("dragstart", (e) => e.preventDefault());       // native Link-Drags aus
    grid.addEventListener("click", (e) => {
      // Im Bearbeiten-Modus öffnet eine Kachel nichts; direkt nach dem Ziehen ebenfalls nicht
      if (suppressClick || (editing && e.target.closest(".np-fav-card"))) { e.preventDefault(); e.stopPropagation(); suppressClick = false; }
    }, true);

    grid.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || drag) return;
      if (!editing) return;
      if (e.target.closest(".np-fav-remove")) return;
      const item = e.target.closest(".np-fav-item");
      if (!item) return;
      const r = item.getBoundingClientRect();
      drag = { item, grid, id: e.pointerId, active: false, startX: e.clientX, startY: e.clientY, offX: e.clientX - r.left, offY: e.clientY - r.top };
    });

    window.addEventListener("pointermove", (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      if (!drag.active) {
        if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 6) return;
        drag.active = true;
        drag.item.classList.add("np-dragging");
        document.body.classList.add("np-drag-active");
        try { drag.item.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      }
      e.preventDefault();
      moveDragged(e.clientX, e.clientY);
    });
    window.addEventListener("pointerup", endDrag);
    window.addEventListener("pointercancel", endDrag);

    // Tastatur: Alt + ← ↑ (früher) / → ↓ (später)
    grid.addEventListener("keydown", (e) => {
      if (!e.altKey || !/^Arrow(Left|Right|Up|Down)$/.test(e.key)) return;
      const item = e.target.closest && e.target.closest(".np-fav-item");
      if (!item) return;
      e.preventDefault();
      const back = e.key === "ArrowLeft" || e.key === "ArrowUp";
      const sibling = back ? item.previousElementSibling : item.nextElementSibling;
      if (!sibling || !sibling.classList.contains("np-fav-item")) return;
      if (back) sibling.before(item); else sibling.after(item);
      commitOrder(grid);
      item.querySelector(".np-fav-card")?.focus();
    });
  }

  function toggleFavorite(name) {
    favorites = favorites.includes(name) ? favorites.filter((n) => n !== name) : [...favorites, name];
    saveFavs(favorites);
    refresh(true);
  }

  function setEditing(on) {
    if (editing === on) return;
    editing = on;
    document.body.classList.toggle("np-editing", editing);
    refresh(true);
  }

  // Im Bearbeiten-Modus: Klick auf eine Service-/Bookmark-Karte = Favorit umschalten
  document.addEventListener("click", (e) => {
    if (!editing) return;
    const li = e.target.closest && e.target.closest("li.service[data-name], li.bookmark[data-name]");
    if (!li || li.closest("#np-favorites")) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.target.closest(".np-hide-btn")) toggleHidden(li.dataset.name);
    else toggleFavorite(li.dataset.name);
  }, true);

  // ── Sync mit Homepage-Renderzyklus ─────────────────────────────────────────
  function refresh(force = false) {
    const items = collectItems();
    if (!items.length) return;
    ensureHeroes(items);   // läuft bei jedem Durchgang: React kann Cards neu erzeugen
    applyHidden(items);    // nach ensureHeroes (setzt den Platzhalter-Marker), vor Tabs/Favoriten/Hinweisen
    updateClock();
    translateDom();        // vor Tabs/Favoriten: beide lesen Gruppennamen aus dem DOM
    applyKpiFlags();
    updateWeather();
    collapseInfoRow();
    ensureVocab();
    ensureVersion();
    ensureFavicon();
    updateBell();
    renderTabs();
    applyStaticLabels();
    alignFavorites();
    const sig = items.map((i) => i.name).join("|") + "#" + favorites.join("|") + "#" + hidden.join("|") + hidePlaceholders + "#" + editing + "#" + lang + "#" + !!$("#np-favorites");
    if (!force && sig === lastSignature) return;
    lastSignature = sig;
    renderFavorites(items);
    alignFavorites();
    publishApps();
    if (force) POPS.forEach(([, pop]) => { if (!$(`#${pop}`)?.hasAttribute("hidden")) renderPop(pop); });
  }

  let pending = null;
  let themeReady = false;
  const schedule = () => {
    if (pending) return;
    pending = setTimeout(() => {
      pending = null;
      buildHeader();
      if (!themeReady) themeReady = initThemeOnce();
      refresh();
    }, 120);
  };

  const observer = new MutationObserver((mutations) => {
    // Eigene Änderungen ignorieren → keine Endlosschleife
    const foreign = mutations.some((m) => {
      if (m.type === "characterData") {
        const rec = textRecords.get(m.target);
        if (rec && rec.shown === m.target.data) return false;      // unsere eigene Übersetzung
      }
      const t = m.target.nodeType === 1 ? m.target : m.target.parentElement;
      return t && !t.closest("#np-header, #np-favorites, #np-clock, #np-vocab, #np-version");
    });
    if (foreign) schedule();
  });

  const start = () => {
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    // Schalter im Profil-Menü folgt dem Theme (Homepage setzt die Klasse "dark" am <html>)
    new MutationObserver(() => {
      $("#np-theme-switch")?.setAttribute("aria-checked", String(isDark()));
    }).observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    schedule();
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
