/* ─────────────────────────────────────────────────────────────────────────────
   NAS-Portal · custom.js
   Erweitert Homepage um:
     1. Abgesetzten Header (fixed) mit Titel, Hamburger-Menü und Light/Dark-Switch
     2. Sektion "Favoriten" ganz oben – kleine Cards (Icon + Titel), frei wählbar
   Prinzip: Homepage-React-DOM wird nur GELESEN (Services/Bookmarks scrapen) und
   per data-Attribut markiert – nie umgebaut. Eigene UI liegt in #np-* Knoten.
   Favoriten werden pro Browser in localStorage gespeichert.
   ───────────────────────────────────────────────────────────────────────────── */

(() => {
  // ═══ CONFIG ════════════════════════════════════════════════════════════════
  const CONFIG = {
    title: "Mace · Home",
    favoritesTitle: "Favoriten",
    // Startauswahl, solange im Browser noch nichts gespeichert ist.
    // Exakte Namen aus services.yaml / bookmarks.yaml.
    defaultFavorites: ["Home Assistant", "FRITZ!Box 7690", "Music Assistant", "Games"],
    storageKey: "np-favorites",
    defaultTheme: "dark",        // erster Besuch → dark
    themeInitKey: "np-theme-init",
    headerOffset: 76,            // px Abstand für Sprungziele unter dem Header

    // Bilder der Service-Cards. Datei-Konvention (Ordner ./images/tiles):
    //   <slug>.png | .jpg | .webp | .svg   → slug = Name in Kleinbuchstaben, Sonderzeichen → "-"
    //   z. B. "FRITZ!Box 7690" → fritz-box-7690.png
    // Die ausgelieferten .svg sind Platzhalter; ein Screenshot als .png/.jpg/.webp hat Vorrang.
    imageBase: "/images/tiles/",
    imageExts: ["png", "jpg", "webp", "svg"],
    fallbackImage: "_placeholder.svg",
    // Optional: abweichender Dateiname (ohne Endung) je Service
    tileImages: {
      // "FRITZ!Box 7690": "fritzbox",
    },
  };
  // ═══════════════════════════════════════════════════════════════════════════

  if (window.__npLoaded) return;
  window.__npLoaded = true;

  // ── State ──────────────────────────────────────────────────────────────────
  let editing = false;
  let lastSignature = "";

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
    star: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/></svg>',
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
    const sections = [{ label: CONFIG.favoritesTitle, target: $("#np-favorites") }];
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

        const icon = el("span", { class: "np-hero-icon", "aria-hidden": "true" });
        if (it.iconNode) icon.appendChild(it.iconNode.cloneNode(true));
        else icon.style.display = "none";

        hero = el(it.href && it.href !== "#" ? "a" : "div", { class: "np-hero", "aria-hidden": "true", tabindex: "-1" }, [
          img,
          el("span", { class: "np-hero-title" }, [icon, el("span", { class: "np-hero-name", text: it.name })]),
        ]);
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

  // ── Header + Menü ──────────────────────────────────────────────────────────
  function buildHeader() {
    if ($("#np-header")) return;

    const menuBtn = el("button", {
      id: "np-menu-btn", class: "np-icon-btn", type: "button",
      "aria-label": "Menü öffnen", "aria-expanded": "false", "aria-controls": "np-menu",
    });
    menuBtn.innerHTML = ICON.menu;
    menuBtn.addEventListener("click", (e) => { e.stopPropagation(); toggleMenu(); });

    const themeBtn = el("button", {
      id: "np-theme-btn", class: "np-switch", type: "button", role: "switch",
      "aria-label": "Dark Mode",
    });
    themeBtn.innerHTML = `<span class="np-switch-icon np-sun">${ICON.sun}</span><span class="np-switch-track"><span class="np-switch-thumb"></span></span><span class="np-switch-icon np-moon">${ICON.moon}</span>`;
    themeBtn.addEventListener("click", () => setTheme(isDark() ? "light" : "dark"));

    const header = el("header", { id: "np-header" }, [
      menuBtn,
      el("div", { class: "np-title", text: CONFIG.title }),
      el("div", { class: "np-spacer" }),
      themeBtn,
    ]);

    // Menü liegt direkt in <body> – nie in overflow:hidden-Containern (Styleguide-Regel 3)
    const menu = el("nav", { id: "np-menu", "aria-label": "Sektionen", hidden: "" });
    menu.addEventListener("click", (e) => e.stopPropagation());

    document.body.appendChild(header);
    document.body.appendChild(menu);
    document.body.classList.add("np-has-header");

    document.addEventListener("click", () => toggleMenu(false));
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") { toggleMenu(false); setEditing(false); } });
  }

  function renderMenu() {
    const menu = $("#np-menu");
    if (!menu) return;
    menu.innerHTML = "";
    collectSections().forEach((s) => {
      menu.appendChild(el("button", {
        type: "button", class: "np-menu-item", text: s.label,
        onclick: () => { toggleMenu(false); s.target.scrollIntoView({ behavior: "smooth", block: "start" }); },
      }));
    });
    menu.appendChild(el("div", { class: "np-menu-sep" }));
    menu.appendChild(el("button", {
      type: "button", class: "np-menu-item np-menu-action",
      text: editing ? "Favoriten fertig" : "Favoriten bearbeiten",
      onclick: () => {
        toggleMenu(false);
        setEditing(!editing);
        $("#np-favorites")?.scrollIntoView({ behavior: "smooth", block: "start" });
      },
    }));
  }

  function toggleMenu(force) {
    const menu = $("#np-menu");
    const btn = $("#np-menu-btn");
    if (!menu || !btn) return;
    const open = force ?? menu.hasAttribute("hidden");
    if (open) { renderMenu(); menu.removeAttribute("hidden"); } else menu.setAttribute("hidden", "");
    btn.setAttribute("aria-expanded", String(open));
    btn.setAttribute("aria-label", open ? "Menü schließen" : "Menü öffnen");
    btn.innerHTML = open ? ICON.close : ICON.menu;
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
      sec = el("section", { id: "np-favorites", "aria-label": CONFIG.favoritesTitle }, [
        el("div", { class: "np-fav-head" }, [
          el("h2", { class: "np-fav-title", text: CONFIG.favoritesTitle }),
          editBtn,
        ]),
        el("div", { class: "np-fav-hint", text: "Stern an einer Karte antippen, um sie hinzuzufügen oder zu entfernen." }),
        el("ul", { class: "np-fav-grid" }),
      ]);
    }
    // Direkt unter den Info-Widgets halten (falls React neu rendert)
    if (anchor.nextSibling !== sec) anchor.parentNode.insertBefore(sec, anchor.nextSibling);
    return sec;
  }

  function renderFavorites(items) {
    const sec = ensureFavoritesSection();
    if (!sec) return;
    const grid = sec.querySelector(".np-fav-grid");
    const byName = new Map(items.map((i) => [i.name, i]));
    grid.innerHTML = "";

    const shown = favorites.filter((n) => byName.has(n));
    shown.forEach((name) => {
      const it = byName.get(name);
      const icon = el("span", { class: "np-fav-icon" });
      if (it.iconNode) icon.appendChild(it.iconNode.cloneNode(true));
      else icon.textContent = name.charAt(0);

      const card = el(it.href ? "a" : "div", { class: "np-fav-card", title: name }, [
        icon,
        el("span", { class: "np-fav-name", text: name }),
      ]);
      if (it.href) { card.setAttribute("href", it.href); card.setAttribute("target", it.target); card.setAttribute("rel", "noreferrer"); }

      const remove = el("button", {
        type: "button", class: "np-fav-remove", "aria-label": `${name} aus Favoriten entfernen`, text: "×",
        onclick: (e) => { e.preventDefault(); e.stopPropagation(); toggleFavorite(name); },
      });
      grid.appendChild(el("li", { class: "np-fav-item", "data-name": name }, [card, remove]));
    });

    if (!shown.length) {
      grid.appendChild(el("li", { class: "np-fav-empty", text: editing
        ? "Tippe unten auf die Sterne, um Favoriten hinzuzufügen."
        : "Noch keine Favoriten – über „Bearbeiten“ auswählen." }));
    }

    // Stern-Markierung an den Original-Karten (nur data-Attribut, kein DOM-Umbau)
    items.forEach((it) => {
      if (favorites.includes(it.name)) it.li.setAttribute("data-np-fav", "");
      else it.li.removeAttribute("data-np-fav");
    });

    const editBtn = $("#np-fav-edit");
    if (editBtn) editBtn.textContent = editing ? "Fertig" : "Bearbeiten";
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
    const sig = items.map((i) => i.name).join("|") + "#" + favorites.join("|") + "#" + editing + "#" + !!$("#np-favorites");
    if (!force && sig === lastSignature) return;
    lastSignature = sig;
    renderFavorites(items);
    if (!$("#np-menu")?.hasAttribute("hidden")) renderMenu();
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
      const t = m.target.nodeType === 1 ? m.target : m.target.parentElement;
      return t && !t.closest("#np-header, #np-menu, #np-favorites");
    });
    if (foreign) schedule();
  });

  const start = () => {
    observer.observe(document.body, { childList: true, subtree: true });
    schedule();
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
