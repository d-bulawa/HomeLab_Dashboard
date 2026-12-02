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
  const CONFIG = {
    brandBold: "Mace",               // Titel im Header: fett + normal ("Mace Dashboard")
    brandLight: "Dashboard",
    greetingName: "Dennis",          // Begrüßung unter dem Titel + Initiale im Profil-Button ("" = ohne Namen)
    defaultLang: "en",               // Standardsprache: "en" | "de" (Umschalter im Profil-Menü, pro Browser gespeichert)
    langKey: "np-lang",
    // Startauswahl, solange im Browser noch nichts gespeichert ist.
    // Exakte Namen aus services.yaml / bookmarks.yaml.
    defaultFavorites: ["Home Assistant", "FRITZ!Box 7690", "Music Assistant", "Games"],
    storageKey: "np-favorites",
    defaultTheme: "light",       // erster Besuch → hell
    // Versionsnummer erhöhen = Standard-Theme wird einmalig neu angewendet
    // (auch in Browsern, die vorher schon auf "dark" gestellt waren).
    themeInitKey: "np-theme-init-v2",

    // Verlaufsfarben je Tool (Favoriten-Karten + Hintergrund der Service-Bilder):
    // [Start, Ende] – Name exakt wie in services.yaml / bookmarks.yaml.
    // Nicht aufgeführte Tools bekommen automatisch einen Orange-/Bernstein-Verlauf.
    toolColors: {
      "Home Assistant":        ["#1AA7E0", "#0B5C94"],
      "FRITZ!Box 7690":        ["#2FB8C9", "#0B6475"],
      "FRITZ!Repeater 3000 AX": ["#5CCFB0", "#14735B"],
      "Music Assistant":       ["#7B6CFF", "#33288F"],
      "Plex":                  ["#F0B21A", "#9A5B00"],
      "Immich":                ["#5B6BE0", "#262F8A"],
      "Komga":                 ["#8CC63F", "#3F6B12"],
      "PDF Editor":            ["#B56BE0", "#5A2A85"],
      "Studio Code Server":    ["#2F8FF2", "#0F4C99"],
      "Tailscale":             ["#46557A", "#1A2238"],
      "Games":                 ["#FFA21F", "#D9480F"],
      "Synology DS225+":       ["#3B82F6", "#1E3A8A"],
      "Paperless-ngx":         ["#3FA34D", "#1B5E2B"],
      "HA Developer Tools":    ["#1AA7E0", "#0B5C94"],
      "HA Add-ons":            ["#22B7D6", "#0B6E8A"],
      "Homepage Docs":         ["#7C5CF0", "#3B2A99"],
    },

    // Bilder der Service-Cards. Datei-Konvention (Ordner ./images/tiles):
    //   <slug>.png | .jpg | .webp | .svg   → slug = Name in Kleinbuchstaben, Sonderzeichen → "-"
    //   z. B. "FRITZ!Box 7690" → fritz-box-7690.png
    // Die ausgelieferten .svg sind Platzhalter; ein Screenshot als .png/.jpg/.webp hat Vorrang.
    imageBase: "/images/tiles/",
    imageExts: ["png", "jpg", "webp", "svg"],
    fallbackImage: "_placeholder.svg",
    // Tool-Icons für die Favoriten-Kacheln (weiße Silhouette im Verlauf, siehe custom.css).
    // Datei liegt in ./images/fav-icons/<datei>.png (Alpha-Kanal = Form); Tools ohne Eintrag bleiben ohne Icon.
    favIconBase: window.NP_FAV_ICON_BASE || "/images/fav-icons/",
    favIcons: {
      "Home Assistant":     "home-assistant",
      "Music Assistant":    "music-assistant",
      "Studio Code Server": "studio-code-server",
      "Games":              "games",
    },

    // Optional: abweichender Dateiname (ohne Endung) je Service
    tileImages: {
      // "FRITZ!Box 7690": "fritzbox",
    },
  };
  // ═══ SPRACHE ═══════════════════════════════════════════════════════════════
  // Quelle der Wahrheit ist Englisch: services.yaml / bookmarks.yaml / settings.yaml sind englisch.
  // I18N.de übersetzt exakt passende Texte aus Homepage (Gruppen, Beschreibungen, KPI-Labels,
  // Bookmark-Namen). Neuer Text in den YAML-Dateien? Hier den deutschen Eintrag ergänzen;
  // fehlt er, bleibt der englische Text stehen.
  const I18N = {
    de: {
      "Media": "Medien", "Network": "Netzwerk",
      "Central control for lights, scenes and automations.": "Zentrale Steuerung für Licht, Szenen und Automationen.",
      "Central control for lights, scenes and automations": "Zentrale Steuerung für Licht, Szenen und Automationen.",
      "Music from every source on any speaker.": "Musik aus allen Quellen auf jedem Lautsprecher.",
      "Edit your HA configuration and dashboards right in the browser.": "HA-Konfiguration und Dashboards direkt im Browser bearbeiten.",
      "Stream movies, shows and videos on any device.": "Filme, Serien und Videos auf jedem Gerät streamen.",
      "Back up, sort and share photos and videos.": "Fotos und Videos sichern, sortieren und teilen.",
      "Read and manage comics, manga and e-books.": "Comics, Manga und E-Books lesen und verwalten.",
      "Merge, split, rotate and edit PDFs.": "PDFs zusammenfügen, teilen, drehen und bearbeiten.",
      "Router, Wi-Fi and internet connection at a glance.": "Router, WLAN und Internetanschluss im Blick.",
      "Mesh repeater for Wi-Fi coverage around the house.": "Mesh-Repeater für die WLAN-Abdeckung im Haus.",
      "Secure remote access to your home network.": "Sicherer Fernzugriff auf das Heimnetz.",
      "Game library with playtime, genres and free games.": "Spielebibliothek mit Playtime, Genres und Gratis-Spielen.",
      "Storage, backups and Docker containers on your home network.": "Speicher, Backups und Docker-Container im Heimnetz.",
      "Scan, tag and archive documents.": "Dokumente scannen, verschlagworten und archivieren.",
      "Home": "Zuhause", "Lights on": "Lichter an", "Playing": "Spielt", "Players": "Player",
      "Titles": "Spiele", "Hours": "Stunden", "Free new": "Gratis neu",
      "Yes": "Ja", "No": "Nein",
      "HA Developer Tools": "HA Entwicklerwerkzeuge", "Check entities": "Entitäten prüfen",
      "Homepage Docs": "Homepage Doku",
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
      welcome: "Welcome back", favorites: "Favorites", edit: "Edit", done: "Done",
      hint: "Drag the tiles to reorder them (keyboard: Alt + arrow keys). Tap the star on a card to add or remove it.",
      empty: "No favorites yet. Use “Edit” to pick some.", emptyEditing: "Tap the stars below to add favorites.",
      sections: "Sections", searchLabel: "Search", alerts: "Alerts", profile: "Profile",
      noAlerts: "All systems running.", offline: "Offline", slow: "Slow",
      darkMode: "Dark mode", language: "Language",
      removeFav: (n) => `Remove ${n} from favorites`, search: "Search...",
    },
    de: {
      welcome: "Willkommen zurück", favorites: "Favoriten", edit: "Bearbeiten", done: "Fertig",
      hint: "Kacheln ziehen, um sie zu sortieren (Tastatur: Alt + Pfeiltasten). Stern an einer Karte antippen, um sie hinzuzufügen oder zu entfernen.",
      empty: "Noch keine Favoriten – über „Bearbeiten“ auswählen.", emptyEditing: "Tippe unten auf die Sterne, um Favoriten hinzuzufügen.",
      sections: "Sektionen", searchLabel: "Suche", alerts: "Hinweise", profile: "Profil",
      noAlerts: "Alles läuft.", offline: "Offline", slow: "Langsam",
      darkMode: "Dark Mode", language: "Sprache",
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
  const greetingText = () => (CONFIG.greetingName ? `${S("welcome")}, ${CONFIG.greetingName}` : S("welcome"));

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
    const search = $(".information-widget-search input");
    if (search) {
      if (search.dataset.npPh === undefined) search.dataset.npPh = search.getAttribute("placeholder") || "";
      search.setAttribute("placeholder", lang === "de" ? S("search") : search.dataset.npPh);
    }
  }

  // Eigene Uhr (Homepages Datetime-Widget ist fest auf eine Sprache gestellt)
  function updateClock() {
    const c = $("#np-clock");
    if (!c) return;
    const loc = lang === "de" ? "de-DE" : "en-GB";
    const now = new Date();
    const weekday = new Intl.DateTimeFormat(loc, { weekday: "long" }).format(now);
    const date = new Intl.DateTimeFormat(loc, { day: "numeric", month: "long" }).format(now);
    const time = new Intl.DateTimeFormat(loc, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);
    setText(c, `${weekday} · ${date} · ${time}`);
  }
  function ensureClock() {
    const dt = $(".information-widget-datetime");
    if (!dt || !dt.parentNode) return;
    let c = $("#np-clock");
    if (!c) c = el("div", { id: "np-clock" });
    if (c.nextSibling !== dt) dt.parentNode.insertBefore(c, dt);   // gleicher Platz, Original wird per CSS ausgeblendet
    updateClock();
  }
  setInterval(updateClock, 20000);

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
      return Array.isArray(parsed) ? parsed : [...CONFIG.defaultFavorites];
    } catch {
      return [...CONFIG.defaultFavorites];
    }
  };
  const saveFavs = (list) => {
    try { localStorage.setItem(CONFIG.storageKey, JSON.stringify(list)); } catch { /* privater Modus */ }
  };
  let favorites = loadFavs();

  // ── Homepage-DOM lesen ─────────────────────────────────────────────────────
  // Liefert alle Services + Bookmarks: { name, href, target, iconNode, li }
  function collectItems() {
    const items = [];
    $$("li.service[data-name], li.bookmark[data-name]").forEach((li) => {
      if (li.closest("#np-favorites")) return;
      const name = li.dataset.name;
      if (!name || items.some((i) => i.name === name)) return;
      const link = li.querySelector("a[href]");
      const iconWrap = li.querySelector(".service-icon, .bookmark-icon");
      items.push({
        name,
        href: link ? link.getAttribute("href") : null,
        target: link ? link.getAttribute("target") || "_blank" : "_blank",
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
      if (h && h.textContent.trim()) sections.push({ label: h.textContent.trim(), target: g });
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
  const POPS = [["np-bell-btn", "np-bell-pop"], ["np-avatar-btn", "np-profile-pop"]];
  const initials = (name) => (name || "").trim().split(/\s+/).slice(0, 2).map((w) => (w[0] || "").toUpperCase()).join("") || "•";
  let tabTargets = [];
  let activeTab = -1;

  function buildHeader() {
    if ($("#np-header")) return;
    const circle = (id, label, svg) => {
      const b = el("button", { id, class: "np-circle", type: "button", "aria-label": label, title: label });
      b.innerHTML = svg;
      return b;
    };

    const brand = el("div", { class: "np-brand" }, [
      el("span", { class: "np-logo", "aria-hidden": "true" }),
      el("div", { class: "np-brand-text" }, [
        el("div", { class: "np-title" }, [el("b", { text: CONFIG.brandBold }), document.createTextNode(` ${CONFIG.brandLight}`)]),
        el("div", { id: "np-greeting", class: "np-subtitle", text: greetingText() }),
      ]),
    ]);

    const tabs = el("nav", { id: "np-tabs", class: "np-tabs", "aria-label": S("sections") });
    const weather = el("div", { id: "np-weather", class: "np-weather", hidden: "" });

    const searchBtn = circle("np-search-btn", S("searchLabel"), ICON.search);
    searchBtn.addEventListener("click", focusSearch);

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
        tabs,
        el("div", { class: "np-actions" }, [
          weather,
          searchBtn,
          el("div", { class: "np-pop-wrap" }, [bellBtn, pop("np-bell-pop")]),
          el("div", { class: "np-pop-wrap" }, [avatar, pop("np-profile-pop")]),
        ]),
      ]),
    ]);
    document.body.appendChild(header);
    document.body.classList.add("np-has-header");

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

    // Nur echte Klicks schließen Popover (setTheme löst einen synthetischen Klick auf Homepages Toggle aus)
    document.addEventListener("click", (e) => { if (e.isTrusted) closePops(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") { closePops(); setEditing(false); } });
  }

  // Sektions-Tabs: ein Tab je Gruppe (Favoriten + Gruppen aus services.yaml / bookmarks.yaml)
  function renderTabs() {
    const nav = $("#np-tabs");
    if (!nav) return;
    const secs = collectSections();
    tabTargets = secs.map((s) => s.target);
    const sig = secs.map((s) => s.label).join("|");
    if (nav.dataset.sig !== sig) {
      nav.dataset.sig = sig;
      nav.innerHTML = "";
      secs.forEach((s) => nav.appendChild(el("button", {
        type: "button", class: "np-tab", text: s.label,
        onclick: () => s.target.scrollIntoView({ behavior: "smooth", block: "start" }),
      })));
      activeTab = -1;
    }
    updateActiveTab();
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
    const cur = $$(".np-tab", nav)[active];
    if (cur && nav.scrollWidth > nav.clientWidth) {
      nav.scrollTo({ left: cur.offsetLeft - (nav.clientWidth - cur.offsetWidth) / 2, behavior: "smooth" });
    }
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

  function focusSearch() {
    const input = $(".information-widget-search input");
    if (!input) return;
    input.scrollIntoView({ behavior: "smooth", block: "center" });
    input.focus({ preventScroll: true });
  }

  // Hinweise: Services mit Status-Punkt "offline" (rot) oder "langsam" (orange)
  function collectAlerts() {
    const out = [];
    $$("li.service[data-name]").forEach((li) => {
      if (li.closest("#np-favorites")) return;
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
        onclick: () => { closePops(); a.li.scrollIntoView({ behavior: "smooth", block: "center" }); },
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
  }

  function renderPop(id) { if (id === "np-bell-pop") renderBellPop(); else renderProfilePop(); }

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
    if (open) { renderPop(id); pop.removeAttribute("hidden"); } else pop.setAttribute("hidden", "");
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

    const shown = favorites.filter((n) => byName.has(n));
    shown.forEach((name) => {
      const it = byName.get(name);
      // Ganze Karte = Verlauf in der Tool-Farbe, Titel unten mittig, optional Tool-Icon als Wasserzeichen (favIcons)
      const card = el(it.href ? "a" : "div", {
        class: "np-fav-card", title: tr(name), draggable: "false",
      }, [
        el("span", { class: "np-fav-name", text: tr(name) }),
      ]);
      applyGradient(card, name);
      const favIcon = CONFIG.favIcons[name];
      if (favIcon) {
        card.classList.add("np-has-icon");
        card.style.setProperty("--np-icon", `url("${CONFIG.favIconBase}${favIcon}.png")`);
      }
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

  // Beschriftungen der eigenen Elemente passend zur Sprache/zum Modus setzen
  function applyStaticLabels() {
    $("#np-tabs")?.setAttribute("aria-label", S("sections"));
    [["np-search-btn", "searchLabel"], ["np-bell-btn", "alerts"], ["np-avatar-btn", "profile"]].forEach(([id, key]) => {
      const b = $(`#${id}`);
      if (b) { b.setAttribute("aria-label", S(key)); b.title = S(key); }
    });
    const sec = $("#np-favorites");
    if (sec) {
      sec.setAttribute("aria-label", S("favorites"));
      setText(sec.querySelector(".np-fav-title"), S("favorites"));
      setText(sec.querySelector(".np-fav-hint"), S("hint"));
      setText($("#np-fav-edit"), editing ? S("done") : S("edit"));
    }
    setText($("#np-greeting"), greetingText());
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
    toggleFavorite(li.dataset.name);
  }, true);

  // ── Sync mit Homepage-Renderzyklus ─────────────────────────────────────────
  function refresh(force = false) {
    const items = collectItems();
    if (!items.length) return;
    ensureHeroes(items);   // läuft bei jedem Durchgang: React kann Cards neu erzeugen
    ensureClock();
    translateDom();        // vor Tabs/Favoriten: beide lesen Gruppennamen aus dem DOM
    updateWeather();
    updateBell();
    renderTabs();
    applyStaticLabels();
    const sig = items.map((i) => i.name).join("|") + "#" + favorites.join("|") + "#" + editing + "#" + lang + "#" + !!$("#np-favorites");
    if (!force && sig === lastSignature) return;
    lastSignature = sig;
    renderFavorites(items);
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
      return t && !t.closest("#np-header, #np-favorites, #np-clock");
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
