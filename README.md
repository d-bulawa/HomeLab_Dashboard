# HomeLab Dashboard · Homepage

Zentrales Portal für Home Assistant, Netzwerk, NAS und Docker. Läuft mit [Homepage](https://gethomepage.dev) (v2.x).
![Vorschau Light](docs/preview/desktop-light.png)

Ein Compose-File, zwei Umgebungen: **Staging** (Windows-PC) und **Live** (DS225+). Die Unterschiede stehen nur in `.env`.

```
HomeLab_Dashboard/
├── docker-compose.yml     Homepage + read-only Docker-Socket-Proxy + family-api + meals-api
├── .env.example           Vorlage → als .env kopieren (Secrets, URLs)
├── config/
│   ├── settings.yaml      Layout, Theme, Sprache
│   ├── services.yaml      Karten + Live-Widgets (HA, FRITZ!Box, NAS)
│   ├── widgets.yaml       Kopfzeile: Uhrzeit, Wetter, Suche
│   ├── bookmarks.yaml     Link-Pillen (aktuell leer, Gruppe Admin entfernt)
│   ├── docker.yaml        Docker-Host "nas" → Socket-Proxy
│   ├── custom.css         Look: heller Standard + Orange-Verläufe, weiche Schatten, Card-Layout, Header, Favoriten
│   └── custom.js          Header (Tabs, Wetter, Suche, Hinweise, Profil mit Dark Mode + Sprache), Favoriten (Drag & Drop), Card-Bilder
├── images/
│   ├── tiles/             Bilder der Service-Cards (.svg-Platzhalter, eigene Screenshots als .png)
├── tools/
│   ├── design/            tokens.css + bundle.css aus dem Design System (für eigene Tools)
│   ├── shared/            gemeinsame Module der Tools (DOM, Adressen, Sprache/Theme, Popover, Profil-Zeilen)
│   ├── family/            Mace Family: Stammbaum (HTML/CSS/JS, kein Build)
│   ├── meals/             Mace Meals: Rezepte (HTML/CSS/JS, kein Build)
│   ├── pdf-editor/        Mace PDF: PDFs im Browser (pdf-lib/pdf.js unter vendor/, kein Build)
│   └── music-player/      eigener Music Player für Music Assistant (HTML/CSS/JS, kein Build)
├── gateway/               Caddyfile für den Container gateway (Dashboard + /ma → Music Assistant, /pdf → Stirling-PDF, /music-api → music-api)
├── music-api/             Datei-Backend für Mace Music: ID3 in die MP3, BPM, AI Sync (Compose-Profil music)
├── family-api/            Backend für Mace Family und Mace Meals (eine Datei, nur Node-Bordmittel)
├── family-data/           Stammbaum-Daten auf dem Host (nicht im Repo, siehe .gitignore)
├── meals-data/            Rezepte und Fotos auf dem Host (nicht im Repo)
└── icons/                 eigene Icons (optional)
```

---

## Phase 1 · Jetzt: Staging auf dem Windows-PC

1. **Docker Desktop** installieren (WSL2-Backend) und starten.
2. Den Ordner `nas-portal` z. B. nach `C:\docker\nas-portal` legen.
3. `.env.example` → `.env` kopieren und ausfüllen:
   - `HOMEPAGE_VAR_HA_TOKEN`: In HA unter Profil → Sicherheit → *Langlebiges Zugriffstoken* einen eigenen Token „homepage“ erstellen.
   - Wetter: `LAT`/`LON` auf deinen Wohnort setzen.
   - `HOMEPAGE_ALLOWED_HOSTS=localhost:3000` reicht für den Test am PC selbst. Für den Test vom Handy zusätzlich `<PC-IP>:3000` eintragen.
4. FRITZ!Box: Heimnetz → Netzwerk → Netzwerkeinstellungen → **„Zugriff für Anwendungen zulassen“** und **„Statusinformationen über UPnP übertragen“** aktivieren. Ohne diese beiden Häkchen bleibt das FRITZ!Box-Widget leer.
5. Im Ordner starten:
   ```powershell
   docker compose up -d
   docker compose logs -f homepage
   ```
6. http://localhost:3000 öffnen. Änderungen an YAML/CSS werden nach einem Reload übernommen (Refresh-Icon unten rechts). Ein Container-Neustart ist nicht nötig.

**Iterieren:** Gruppen, Karten und Look in `config/` anpassen. Den Ordner am besten als Git-Repo führen. `.env` gehört in `.gitignore`.

---

## Phase 2 · NAS vorbereiten (sobald die DS225+ da ist)

1. **Feste IP** in der FRITZ!Box für das NAS vergeben (z. B. `192.168.178.20`).
2. DSM: **Container Manager** aus dem Paket-Zentrum installieren.
3. Gemeinsamen Ordner `docker` anlegen und darin `docker/nas-portal/` erstellen.
4. **Stats-User für das DSM-Widget** (das Widget verträgt kein 2FA):
   - Neuen User anlegen, z. B. `homepage_stats`, mit starkem Passwort.
   - Gruppe: **Administrators**. Die Synology-API gibt CPU/RAM nur an Admins heraus.
   - Berechtigungen: alle gemeinsamen Ordner auf **Kein Zugriff**.
   - Anwendungen: alle **Verweigern**, nur **DSM** auf Erlauben (optional „Nach IP“ auf die NAS-IP beschränken).
   - Einmal mit diesem User einloggen und die Nutzungsbedingungen bestätigen.
5. Per SSH `id <dein-user>` ausführen und dir UID/GID für `PUID`/`PGID` notieren (typisch `1026`/`100`).

---

## Phase 3 · Go-live

1. Den Ordner `nas-portal` per SMB nach `/volume1/docker/nas-portal/` kopieren, inklusive `.env`.
2. In `.env` die NAS-Werte setzen:
   ```env
   PUID=1026
   PGID=100
   HOMEPAGE_ALLOWED_HOSTS=192.168.178.20:3000
   HOMEPAGE_AUTH_ENABLED=true
   HOMEPAGE_AUTH_SECRET=<openssl rand -base64 32>
   HOMEPAGE_AUTH_PASSWORD=<starkes Passwort>
   HOMEPAGE_EXTERNAL_URL=http://192.168.178.20:3000
   HOMEPAGE_VAR_NAS_URL_BASE=http://192.168.178.20
   HOMEPAGE_VAR_DSM_URL=http://192.168.178.20:5000
   HOMEPAGE_VAR_DSM_USER=homepage_stats
   HOMEPAGE_VAR_DSM_PASS=<…>
   ```
3. In `config/services.yaml` die Karten der Dienste aktivieren, die auf dem NAS laufen: je Karte die `# href`-Zeile einkommentieren (Platzhalter-Marker verschwindet), für Paperless-ngx und Synology DS225+ zusätzlich Status (`server: nas`, `container:` bzw. `siteMonitor:`) und Widget.
4. Container Manager → **Projekt → Erstellen** → Pfad `/docker/nas-portal` → „vorhandene docker-compose.yml verwenden“ → Erstellen.
5. Prüfen: `http://<NAS-IP>:3000` öffnen und einloggen. Alle Karten sollten einen grünen bzw. teal Status-Dot zeigen.
6. Den Container auf dem Windows-PC stoppen: `docker compose down`.

---

## NAS-Container automatisch einbinden (Labels)

Jeder Container auf dem NAS kann seine Karte selbst mitbringen. Dafür ergänzt du die Labels in seinem eigenen Compose-File:

```yaml
labels:
  - homepage.group=NAS & Docker
  - homepage.name=Immich
  - homepage.icon=immich.png
  - homepage.href={{HOMEPAGE_VAR_NAS_URL_BASE}}:2283
  - homepage.description=Fotos sichern, sortieren und teilen.   # One-Liner der Card
  - homepage.server=nas
  - homepage.container=immich_server
  # optional Live-Widget:
  # - homepage.widget.type=immich
  # - homepage.widget.url=http://192.168.178.20:2283
  # - homepage.widget.key=<api-key>
```

Container starten, Homepage neu laden, und die Karte erscheint. Das Bild dazu legst du als `images/tiles/immich.png` ab (Slug = Name in Kleinbuchstaben), sonst erscheint der neutrale Platzhalter. Status (running/stopped) und CPU/RAM kommen über den Socket-Proxy.

---

## Look und Cards

- **Farben:** Light ist Standard: grauer Hintergrund mit sanftem Verlauf (`--bg-top` → `--bg`), weiße Cards mit großen Radien und weichen Schatten, Segment-Tabs und runde Buttons (Stil der Vorlage „Lumen Insights“). Rot (`--red`) steht ausschließlich für Warnungen (Ausfälle). Als Akzent dient eine Orange-Familie (`--accent` `#FF8A1F`, `--accent-2` `#FFB547`, `--accent-grad` für Verläufe). Dark bleibt über den Schalter im Profil-Menü erhalten (Gunmetal `#2A3439`, Akzent `#FF9F1C`). Alle Werte stehen ganz oben in `custom.css` (`:root` bzw. `html.dark`).
- **Aufbau einer Service-Card:** oben das Bild mit dem Titel als Overlay (Klick öffnet das Tool), darunter ein Satz zum Zweck, darunter die KPI-Reihe. Bilder, die den Namen schon enthalten (eigene Tools, Games, Smart Home, Status), stehen in `CONFIG.titledImages`: dort entfallen Titel-Overlay und dunkler Verlauf.
  - **Titel** = `name`, **One-Liner** = `description`, **KPIs** = `widget` in `services.yaml` (bei Home-Assistant-Karten bis zu 4 Werte über `custom`).
  - **Bild:** Screenshot als `images/tiles/<slug>.png` ablegen (auch `.jpg` oder `.webp`). Der Slug ist der Name in Kleinbuchstaben mit `-` statt Sonderzeichen, z. B. `Smart Home Code` → `smart-home-code.png`. Ideal sind 1280×640 px (Seitenverhältnis 2:1). Ohne Screenshot erscheint der mitgelieferte `.svg`-Platzhalter. Abweichende Dateinamen trägst du in `custom.js` unter `tileImages` ein.
  - Karten ohne Widget zeigen keine KPI-Reihe. **KPIs der eigenen Tools:** Family Tree, Meals und Money lesen `/api/summary` ihres Backends (nur Anzahlen, keine Inhalte oder Beträge) über Homepages `customapi`-Widget mit `HA_TOKEN`; die Adressen im Compose-Netz setzt `docker-compose.yml` (`HOMEPAGE_VAR_FAMILY_API` usw., in `.env` überschreibbar). Music Player und Remote Access nutzen Home Assistant. Health (noch ohne Backend) und PDF Editor (läuft nur im Browser) haben keine Daten für KPIs. Platzhalter-Karten tragen ihr Widget als Kommentar, Werte dazu stehen auskommentiert in `.env.example`.
  - **Repeater:** Der FRITZ!Repeater hat keine sichtbare Karte mehr (`CONFIG.monitorOnly`), sein Status-Punkt meldet ihn aber weiter einzeln in der Glocke.
  - **Verlaufsfarbe:** Jedes Tool hat eine eigene Farbe (`toolColors` in `custom.js`). Sie färbt die Favoriten-Kacheln und dient als Hintergrund des Karten-Bilds. Tools ohne Eintrag bekommen automatisch einen Orange-/Bernstein-Verlauf, der aus dem Namen abgeleitet wird.
- **Links der HA-Karten:** Sie nutzen `HOMEPAGE_VAR_HA_LINK` (Standard `http://homeassistant.local:8123`, die Adresse, die dein Browser öffnet) und die Karte Internet `HOMEPAGE_VAR_FRITZ_LINK` (`http://fritzbox.local/`). Die Widgets sprechen weiter über `HA_URL`/`FRITZ_URL` (Container-Sicht, meist per IP). Beide neuen Variablen in deine `.env` übernehmen (siehe `.env.example`).
- **Platzhalter-Karten:** Eine Karte ohne `href` in `services.yaml` (alle geplanten NAS-Dienste, siehe unten) bekommt automatisch den Marker „Platzhalter“ und ein leicht zurückgenommenes Bild. Sobald der Dienst läuft, die auskommentierte `href`-Zeile aktivieren (für den Status-Punkt zusätzlich `server: nas` + `container: <name>` oder `siteMonitor:`, bei Bedarf ein Widget; die Zeilen stehen teils schon als Kommentar in der Karte). Wer die Karte lieber per Compose-Label mitbringen lässt (Abschnitt „NAS-Container automatisch einbinden“), löscht die Platzhalter-Karte, damit sie nicht doppelt erscheint.
- **Gruppen und geplante Dienste:** Die Einordnung folgt dem Nutzen im Alltag, nicht der Technik. Grundlage ist die Notion-Liste „Docker-Apps & Services“ (Spalte „Im Portal“ = Karte); Dienste ohne Weboberfläche (Hyper Backup, Container Manager, Samba, Socket-Proxy, SyncLyrics) und reine Ideen bekommen keine Karte.

  | Gruppe | Karten | Notion-Kategorien |
  |---|---|---|
  | Lifestyle | Family Tree, Guns, Health, Meals, Money, Paperless-ngx | Haushalt, Dokumente |
  | Media | Audiobookshelf, Games, Immich, Jellyfin, Library, Music Player, PDF Editor, Plex | Medien, Dokumente |
  | Network & Security | AdGuard Home, Dozzle, Grafana, Internet (FRITZ!Box), Nginx Proxy Manager, Remote Access (Tailscale), Smart Home, Smart Home Code, Speedtest Tracker, Status, TAK / Meshtastic Node, Uptime Kuma, Vaultwarden, What's Up Docker (FRITZ!Repeater nur als Überwachung) | Netzwerk & Sicherheit, Kommunikation, Monitoring, Automation (HA) |
  | Automation & Dev | Forgejo, n8n, Node-RED | Automation, Entwicklung |
  | NAS & Docker | Portainer, Syncthing, Synology DS225+ | Management, Backup & Sync |

  Offen: **Plex und Jellyfin** erfüllen denselben Zweck (Notion empfiehlt Jellyfin): eine Karte behalten, die andere ausblenden oder löschen. **Meals** in Notion ist Mealie; das Dashboard nutzt stattdessen das eigene Tool Mace Meals. **PDF Editor** in Notion ist Stirling-PDF; die Karte öffnet jetzt das eigene Tool Mace PDF, Stirling-PDF läuft nur noch optional als Backend dahinter (Compose-Profil `pdf`, ohne eigene Karte). **Node-RED** und **n8n** nur eines betreiben. Eine neue Gruppe braucht einen Eintrag in `settings.yaml` (`layout:`) und den deutschen Namen in `I18N.de`.
- **Karten ausblenden:** Unter **Bearbeiten** (Favoriten) zeigt jede Karte neben dem Stern ein **Auge**. Antippen blendet die Karte aus: sie verschwindet aus Gruppe, Tabs, Favoriten, Suche und Hinweisen (eine Gruppe ohne sichtbare Karte samt Tab ebenfalls). Im Bearbeiten-Modus bleiben ausgeblendete Karten abgeblendet sichtbar, das durchgestrichene Auge blendet sie wieder ein. Gespeichert wird pro Browser (`np-hidden`, exakte Kartennamen wie bei den Favoriten); `CONFIG.defaultHidden` ist die Startauswahl. Das Profil-Menü hat den Schalter **Show Placeholders** (blendet alle Platzhalter-Karten auf einmal aus, `np-hide-placeholders`) und, sobald etwas ausgeblendet ist, „Hidden Cards: n“ mit **Show All**.
- **Bookmarks:** `bookmarks.yaml` ist leer (die Gruppe Admin wurde entfernt). Eine neue Gruppe braucht einen Eintrag in `settings.yaml` (`layout:`) und den deutschen Namen in `I18N.de`.
- **KPI-Entitäten prüfen:** Die Templates in `services.yaml` verwenden Entitäten aus deiner `configuration.yaml` (`sensor.games_summary`, `sensor.free_games_tracker`) und Standardnamen für die Add-on-Updates (`update.studio_code_server_update`). Gib die IDs einmal unter Entwicklerwerkzeuge → Zustände ein. Passt eine ID nicht, zeigt die Karte „0“, „Nein“ oder „–“.

---

## Header und Favoriten (`custom.js`)

Homepage hat diese Funktionen nicht eingebaut. `custom.js` ergänzt sie, ohne Homepage selbst zu verändern:

- **Header:** fest oben, ohne Balken direkt auf dem Hintergrund (beim Scrollen mattiertes Glas). **Links:** Logo (`images/logo.png`, siehe unten), „**Mace** Toolbox“ (`brandBold`/`brandLight`) und darunter Datum und Uhrzeit (eigene Uhr in der Sprache des Umschalters, auf Handys kurz: „Wed · 2 Dec · 15:23“). `greetingName` liefert die Initiale im Profil-Button. **Mitte:** Tabs zu Favoriten und jeder Gruppe aus `services.yaml` und `bookmarks.yaml` (automatisch erzeugt, der aktive Tab folgt dem Scrollen). Die Leiste sitzt immer mittig zwischen Marke und Buttons. Wird es eng, wandern die überzähligen Tabs in einen Hamburger-Button rechts neben den Tabs. Passen weniger als drei Tabs (`minTabs`), ersetzt ein einzelner Hamburger-Button die ganze Leiste. **Rechts:** Wetter-Pille (Icon zur aktuellen Wetterlage + Temperatur, aus Homepages Wetter-Widget), Suche, Hinweise (Glocke) und Profil.
- **Suche:** Die Lupe klappt zu einem Eingabefeld auf. Treffer sind Services und Bookmarks (Name + Beschreibung), die letzte Zeile ist die Web-Suche (`searchUrl`, DuckDuckGo). Pfeiltasten wählen, Enter öffnet, Esc schließt. Das Suchfeld-Widget von Homepage ist entfernt (`widgets.yaml`). Auf Handys unter 380 px Breite entfällt der Such-Button.
- **Logo:** `images/logo.png` ist ein Quadrat um den Kreismittelpunkt des Logos (Kantenlänge = 1,2065 × Kreisdurchmesser, transparenter Hintergrund). `custom.css` skaliert es so, dass der Kreis genau so hoch ist wie Titel und Begrüßung zusammen (mit leichtem orangem Schein). Ein anderes Logo: Kreis zentrieren, auf dieses Format zuschneiden und `CONFIG.logo` bzw. den Faktor in `.np-logo img` anpassen. Fehlt die Datei, erscheint die orange Kachel.
- **Hinweise (Glocke):** der Punkt erscheint nur, wenn ein Service ausfällt (rot) oder langsam ist (orange). Ein Klick listet die betroffenen Karten, Antippen springt zur Karte. Grundlage sind die Status-Punkte der Karten (`siteMonitor`/Docker).
- **Profil-Menü:** Schalter für **Dark Mode** und **Sprache** (EN/DE). Light ist Standard (`defaultTheme` im `CONFIG`-Block), die Wahl wird pro Browser gespeichert. Der Schalter steuert Homepages eigenes Theme. Dafür darf in `settings.yaml` **kein** `theme:` gesetzt sein.
- **Sprache:** Standard ist Englisch (`defaultLang` im `CONFIG`-Block), die Wahl wird pro Browser gespeichert. Die YAML-Dateien sind englisch. `custom.js` übersetzt Gruppen, Beschreibungen, KPI-Labels, Bookmark-Namen und die eigene Oberfläche per Wörterbuch (`I18N.de`, `STR`); eigene Uhr statt Homepages Datetime-Widget. Neuer Text in den YAML-Dateien: deutschen Eintrag in `I18N.de` ergänzen, sonst bleibt er englisch. Eingebaute Homepage-Labels (z. B. FRITZ!Box-Widget) bleiben englisch.
- **Favoriten:** quadratische Kacheln mit einem Ausschnitt des Kartenbilds. Bei Bildern mit eingebautem Titel (`titledImages`) ist das der linke Teil mit Symbol und Name, ohne extra Text; bei den übrigen ein mittiger Ausschnitt mit dem Namen unten. Solange kein Bild geladen ist, zeigt die Kachel die Verlaufsfarbe des Tools. Eigene Favoriten-Icons gibt es nicht mehr. Unter **Bearbeiten** erscheint ein Stern auf jeder Karte. Antippen fügt die Karte hinzu oder entfernt sie, das ✕ entfernt sie direkt. Neue Favoriten landen am Ende der Leiste. Das **Auge** daneben blendet die Karte aus (siehe „Karten ausblenden“).
- **Sortieren per Drag & Drop:** Erst **Bearbeiten** klicken, dann die Kachel mit Maus oder Finger an die gewünschte Stelle ziehen (außerhalb des Bearbeiten-Modus öffnet ein Klick das Tool und Scrollen bleibt ungestört). Per Tastatur verschiebt **Alt + Pfeiltaste** die fokussierte Kachel. Die Reihenfolge wird pro Browser gespeichert.
- **Tool-Übersicht:** Ein Klick aufs Logo oben links öffnet alle Tools als Raster kleiner Kacheln (wie das App-Menü auf Microsoft-Seiten), mit demselben Bildausschnitt wie die Favoriten. Oben stehen die Favoriten in ihrer Reihenfolge, darunter alle übrigen Karten mit Link in Dashboard-Reihenfolge. Ausgeblendete Karten und Platzhalter fehlen. Esc oder ein Klick daneben schließt sie. Dieselbe Übersicht öffnet das Logo in jedem eigenen Tool (`tools/shared/launcher.js`, ganz oben eine Kachel zurück zum Dashboard); einen eigenen Home-Button haben die Tools deshalb nicht mehr. Die Liste merkt sich der Browser beim Öffnen des Dashboards (`np-apps`); vorher zeigen die Tools nur die eigenen Tools. Alle Links zu Tools und Diensten (Karten, Favoriten, Suche, Tool-Übersicht) öffnen im selben Fenster (`target: _self` in `settings.yaml`); nur externe Inhalte wie die Websuche oder ein Rezept-Link öffnen einen neuen Tab.
- **Startauswahl** und Titel stehen im `CONFIG`-Block am Anfang von `custom.js` (`defaultFavorites`, exakte Namen aus den YAML-Dateien).

---

## Music Player (`tools/music-player/`)

Eigene Oberfläche für Music Assistant im Look des Dashboards: links Titellisten (Tabs Titel/Interpreten/Alben/Genres/Playlists, Suche, Filter, Spaltenwahl) mit der Wiedergabeliste darunter, rechts die Wiedergabe (Cover, Liedtext, Infos, Bewertung, Ausgabe, Quelle, Vollbild). Auf dem Handy schaltet ein Umschalter zwischen Liste und Wiedergabe. Reines HTML/CSS/JS (ES-Module), kein Build.

- **Aufruf:** Karte „Music Player“ in der Gruppe Media, Adresse `/tools/music-player/index.html` auf dem Dashboard-Host. `docker-compose.yml` mountet `./tools` nach `/app/public/tools` (nach dem Hinzufügen einmal `docker compose up -d`). Gleiche Origin wie das Dashboard, deshalb übernimmt der Player Sprache (`np-lang`) und Hell/Dunkel (`theme-mode`).
- **Ohne Server testen:** `/tools/music-player/index.html?mock=1` lädt eine erfundene Beispielbibliothek. Zustände für Tests: `&state=empty`, `loading`, `offline`, `nocover`, `noartist`.
- **Verbindung einrichten:** Music Assistant spricht eine WebSocket-API (`ws://<host>:8095/ws`) und verlangt ein Token.
  1. In Music Assistant ein **langlebiges Token** erstellen (Benutzereinstellungen der Music-Assistant-Oberfläche; Tokens gelten ein Jahr). Am besten für einen eigenen Benutzer mit möglichst wenig Rechten.
  2. Im Player: Avatar → **Verbindung** → URL (z. B. `http://192.168.1.10:8095`) und Token eintragen → „Speichern und verbinden“. Beides liegt dann nur im localStorage dieses Browsers (`mp-ma-url`, `mp-ma-token`).
  3. Optional **Home Assistant** im selben Formular: URL und **dein eigenes** langlebiges HA-Token (HA → Profil → Sicherheit). Damit zeigt der Avatar das Bild deiner HA-Person, und die Sterne-Bewertungen gelten pro HA-Benutzer auf allen Geräten. Jedes Familienmitglied trägt sein eigenes Token ein. Nicht das Token aus `.env` (`HOMEPAGE_VAR_HA_TOKEN`) verwenden, das gehört Homepage.
  4. Alternativ als Vorgabe für alle Browser: `tools/music-player/config.example.json` nach `config.json` kopieren und `musicAssistantUrl` bzw. `homeAssistantUrl` eintragen. `config.json` ist in `.gitignore`. Ein Music-Assistant-Token gehört dort nur hinein, wenn dir das Risiko unten bewusst ist. HA-Tokens liest der Player bewusst nur aus dem Formular, weil sie den Benutzer bestimmen.
  - Statt einer vollen URL geht auch ein Pfad auf dem Dashboard-Host (z. B. `/ma`), falls ein Reverse Proxy Music Assistant dort durchreicht.
- **Risiko eines Tokens im Browser:** Das Token hat dieselben Rechte wie der Benutzer, für den es erstellt wurde (Bibliothek ändern, Player steuern, Playlists löschen). Im Browser kann jedes Skript der Seite und jeder mit Zugriff auf den Browser oder dessen Profil es auslesen. Eine `config.json` mit Token ist noch offener: Dateien unter `/tools/` liefert Homepage **ohne Login** aus, jeder im LAN kann sie abrufen. Deshalb: nur im LAN/VPN nutzen, eigener Benutzer mit eingeschränkter Rolle, Token lieber pro Browser eintragen als in `config.json`, bei Verdacht in Music Assistant widerrufen.
- **Daten:** Alles kommt aus Music Assistant (Bibliothek, Cover und Künstlerbilder über dessen Image-Proxy, Liedtexte aus den Metadaten). Keine externen Dienste, außer der Schrift Inter von Google Fonts wie im Dashboard. Listen werden seitenweise vom Server geholt und nur die sichtbaren Zeilen gerendert.
- **Favorit und Sterne:** Das Herz setzt den Favoriten in Music Assistant. Sterne (1–5) kennt Music Assistant nicht. Mit Home-Assistant-Verbindung speichert der Player sie in den Benutzerdaten deines HA-Benutzers (Schlüssel `mace_music_ratings`, liegt in HA unter `.storage/frontend.user_data_<id>`), also auf allen Geräten gleich; beim ersten Verbinden übernimmt HA die bisher im Browser gespeicherten Sterne. Ohne HA bleiben sie im localStorage (`mp-ratings`) dieses Browsers. Beides steckt hinter derselben Schnittstelle (`js/data/ratings.js`).
- **Wiedergabeliste vergrößern:** Der Pfeil rechts im Playlist-Kopf zieht die Liste auf die volle Kartenhöhe (die Titelliste tritt so lange zur Seite). Die Wahl wird pro Browser gespeichert.
- **Filter nach Sternen:** Der Filter „Bewertung“ zeigt nur Titel mit den gewählten Sternen (Titel, Interpreten, Alben, Genres und Playlists). Weil Music Assistant keine Sterne kennt, holt der Player genau die bewerteten Titel einzeln ab.
- **Vollbild:** Das Listen-Symbol blendet rechts die Wiedergabeliste als Overlay ein; der Player bleibt in voller Breite, Karaoke-Zeile und Liedtext bleiben links davon und brechen dort um. Der Liedtext steht im Vollbild als mittige Spalte mit großer Schrift.
- **Mehrere Cover:** Hat Music Assistant für Titel oder Album mehrere Bilder (Vorder-, Rückseite, Alternativen), blendet der Player alle 8 Sekunden weich zum nächsten über (bei „Bewegung reduzieren“ alle 16 Sekunden ohne Überblendung). Punkte unten im Cover springen direkt zu einem Bild, beim Überfahren mit der Maus bleibt das aktuelle stehen. Die Bilder kommen nur aus den Metadaten von Music Assistant.
- **Visualisierung (Vollbild):** Im Vollbild öffnet das Equalizer-Symbol die Einstellungen: „Visualisierung zeigen“ ersetzt das Cover durch pulsierende Balken und Ringe in den Farben des Covers, „Karaoke-Liedtext“ legt die aktuelle Zeile groß darüber (füllt sich bis zur nächsten Zeile, darunter die nächste Zeile; geht nur mit synchronisiertem Liedtext). Im Vollbild schaltet auch das Mikrofon-Symbol den Karaoke-Text. **Zum Beat:** Music Assistant spielt auf deinen Lautsprechern, der Browser bekommt den Ton nicht. Standard ist deshalb ein **simulierter Beat** (gleichmäßiges Tempo je Titel, nicht synchron zur Musik). Als Beat-Quelle **Mikrofon** hört der Browser in den Raum und erkennt den Beat am Bass; das geht nur über HTTPS (oder localhost) und nach Freigabe im Browser, der Ton wird nur lokal ausgewertet und nirgends hingeschickt. Beim Verlassen des Vollbilds wird das Mikrofon freigegeben. Oben links steht immer, welche Quelle aktiv ist.
- **Quiz „Tip of the Tongue“ (Tab Quiz):** Auswahl, woher die Titel kommen (ganze Bibliothek, Genre, Jahrzehnt, Playlist oder bewertete Titel ab 4 Sternen), Anzahl der Runden und Cliplänge. Jede Runde spielt einen kurzen Ausschnitt auf dem gewählten Lautsprecher; Titel, Cover und Wiedergabeliste sind solange verdeckt. Antwort per **Multiple Choice** (2 Punkte) oder **Sag es** per Spracherkennung (je 1 Punkt für Interpret und Titel). Danach stellt der Player die Wiedergabeliste wieder her (eingefügte Titel werden entfernt, Wiedergabe pausiert).
- **Karaoke-Wertung (Vollbild):** Im Visualisierungs-Menü „Karaoke-Wertung“ einschalten (braucht synchronisierten Liedtext). Das Mikrofon bewertet pro Zeile, ob gesungen wird (Tonhöhe im Stimmbereich) und, wo der Browser Spracherkennung hat, ob die Wörter stimmen (40 % Stimme, 60 % Wörter, sonst nur Stimme). Oben links steht die laufende Punktzahl, beim nächsten Titel erscheint das Ergebnis. **Ehrlich gesagt eine Schätzung:** Das Mikrofon hört auch die Lautsprecher; leises Mitsingen bei lauter Musik zählt deshalb teilweise mit.
- **Mikrofon und Spracherkennung:** Das Mikrofon geht nur über HTTPS (oder localhost), siehe Gateway unten. Die Tonhöhe wertet der Browser lokal aus. Die **Spracherkennung** (Quiz „Sag es“, Wörter der Karaoke-Wertung) nutzt die des Browsers: Chrome und Edge schicken den Ton dafür an Google bzw. Microsoft, Safari an Apple; Firefox hat keine, dort fehlt „Sag es“ und die Wertung nimmt nur die Stimme.
- **Bestenlisten:** Nach Quiz oder Karaoke lässt sich die Punktzahl mit Namen eintragen. Vorbelegt ist der Vorname des in Home Assistant angemeldeten Benutzers (sonst der zuletzt benutzte Name). Die Listen liegen im localStorage dieses Browsers (`mp-leaderboard`), nicht auf einem Server.
- **Gateway `/ma` (HTTPS mit einem Port):** Der Container `gateway` (Caddy, `gateway/Caddyfile`) zeigt unter `http://<Host>:3080` (`GATEWAY_PORT`) das Dashboard und reicht `/ma/…` an Music Assistant weiter (`MA_UPSTREAM` = IP:Port, z. B. `192.168.178.100:8095`; `.local`-Namen gehen im Container nicht). Im Player dann als Adresse `/ma` eintragen. `HOMEPAGE_ALLOWED_HOSTS` muss den Host mit `:3080` enthalten. Für HTTPS `tailscale serve --bg 3080` statt 3000, dann laufen Dashboard und Music Assistant über dieselbe HTTPS-Adresse und das Mikrofon funktioniert. Der Proxy fügt kein Token hinzu; Music Assistant verlangt weiter seins.
- **Bearbeiten (aus Mp3MetaMaster übernommen):** Stift in „Titelinfo“ (Titel, Version, Nummern, Genres, Tempo mit Messen/Tippen, Cover löschen/hinzufügen/suchen) und im Liedtext bzw. Karaoke (Editor mit Import von lrclib, Einfügen, .lrc-Datei, Tipp-Sync, Zeitleiste, Verschieben/Strecken). Ohne Datei-Backend landen die Änderungen nur in der Bibliothek von Music Assistant.
- **In die MP3-Dateien speichern (`music-api`, Compose-Profil `music`):** Ein kleiner Container neben der Musikfreigabe schreibt die Änderungen zusätzlich in die Datei selbst (ID3: Titel, Nummern, Genres, BPM, Cover, Liedtext und synchronisierter Liedtext; eine vorhandene `.lrc` neben der Datei wird mitgeführt), misst mit **Analysieren** das Tempo über die ganze Datei und bietet im Liedtext-Editor **AI Sync** (Whisper hört die Datei und setzt die Zeiten der Zeilen). Danach liest Music Assistant den Titel neu ein. Vor der ersten Änderung eines Tages kommt eine Kopie der Originaldatei nach `./music-data/backups/<Tag>/` (30 Tage, `MUSIC_BACKUP_DAYS`).
  1. Block „Mace Music: Datei-Backend“ in `.env` ausfüllen: `MUSIC_SHARE` = Musikordner auf dem NAS (derselbe, den Music Assistant als Dateisystem-Quelle liest, z. B. `/volume1/music`), `MUSIC_MA_URL` = Music Assistant aus Sicht des Containers. `PUID`/`PGID` müssen in die Freigabe schreiben dürfen.
  2. `docker compose --profile music up -d --build music-api` und `docker compose up -d gateway` (Route `/music-api`). Das Image bringt ffmpeg und Whisper mit (Debian-Basis, rund 1 GB); das Sprachmodell lädt beim ersten AI Sync aus dem Internet nach `./music-data/models` (je nach Modell einige hundert MB, einmalig).
  3. Im Player ist nichts einzustellen: er findet das Backend über das Gateway (`/music-api`) und meldet sich mit seinem Music-Assistant-Token an. Andere Adresse: `musicApiUrl` in `config.json` oder `mp-files-url` im localStorage.
  - Läuft das Backend nicht, arbeitet der Player wie vorher (nur Bibliothek). Nur MP3 aus Dateisystem-Quellen (lokal oder SMB) wird geschrieben; bei mehreren Quellen `MUSIC_ROOTS` setzen. Ungeprüft bis zum Go-live: Laufzeit von AI Sync auf der DS225+, `music/refresh_item` gegen den echten Server, der Image-Build.
- **Design:** `tools/design/tokens.css` und `bundle.css` stammen aus dem Design System (siehe CLAUDE.md). Token-Werte nur zusammen mit `config/custom.css` und dem Design System ändern.

---

## Mace Family (`tools/family/` + `family-api/`)

Stammbaum der Familie im Look des Dashboards: Baumansicht mit semantischem Zoom (nah: Karten mit Foto und Daten, weiter weg: nur Namen, ganz weit: Punkte), Minikarte, Fokus auf eine Person („Meine Familie“ mit Erweiterungen wie Großeltern oder Familie der Partner:in, andere abgeblendet oder ausgeblendet), Listenansicht, Suche, Detail- und Bearbeitungsansicht, Anhänge (Urkunden, Briefe, Fotos), Verknüpfung mit Personen in Immich und am rechten Rand dezente Jahreszahlen mit Kurzinfos zur Zeit (je nach Zoom Jahrzehnte oder Jahre). In der Detailansicht stehen Ereignisse rund um die Geburt. Dazu Einkaufsliste, Wochenplan, Kochmodus mit Timern und Rezept-Import. Reines HTML/CSS/JS (ES-Module), kein Build, keine Telemetrie; externe Adressen nur, wenn jemand ausdrücklich eine Rezeptseite importiert (lädt der Server, abschaltbar).

- **Aufruf:** Karte „Family Tree“ (deutsch „Stammbaum“) in der Gruppe Home, Adresse `/tools/family/index.html`. Die Karte hieß früher „Mace Family“; gespeicherte Favoriten übernimmt `custom.js` (`renamedServices`). Gleiche Origin wie das Dashboard, deshalb übernimmt das Tool Sprache (`np-lang`) und Hell/Dunkel (`theme-mode`).
- **Ohne Server testen:** `/tools/family/index.html?mock=1` lädt eine erfundene Familie (41 Personen, 5 Generationen, mit allen Sonderfällen: Adoption, Pflege- und Stiefkinder, Scheidung und zweite Ehe, Halbgeschwister, Zwillinge, unbekannte Eltern, ungenaue Daten, private Person). Nichts wird gespeichert. Zustände: `&state=empty`, `loading`, `offline`, `conflict`, `saveerror`; `&immich=off` simuliert ein nicht erreichbares Immich.
- **Warum ein Backend:** Die Daten sind sensibel und sollen für alle Familienmitglieder gleich sein. Dateien unter `/tools/` liefert Homepage ohne Login aus, dort darf nichts Privates liegen. Deshalb speichert der Container `family-api` alles in `./family-data` und verlangt eine Anmeldung. Er läuft im offiziellen Image `node:22-alpine` ohne eigenes Image und ohne npm-Pakete, read-only, ohne Capabilities.
- **Einrichten:**
  1. In `.env` die `FAMILY_*`-Werte setzen (siehe `.env.example`). `FAMILY_ALLOWED_ORIGINS` muss genau die Adresse enthalten, unter der das Dashboard geöffnet wird (z. B. `http://192.168.178.20:3000`).
  2. `docker compose up -d`, dann `docker compose logs family-api` prüfen. Den Ordner `family-data` legt Docker selbst an; der Server übernimmt ihn beim Start für `PUID:PGID` und läuft danach nur noch als dieser Benutzer (ohne Sonderrechte).
  3. Im Tool: Avatar → **Verbindung**. Familienserver leer lassen (= `http://<Dashboard-Host>:8787`) oder eintragen. Bei `FAMILY_AUTH=homeassistant` Home-Assistant-Adresse und **dein eigenes** langlebiges HA-Token (HA → Profil → Sicherheit). Jedes Familienmitglied nimmt sein eigenes Token; im Änderungsprotokoll steht dann der HA-Name. Nicht das Token aus `.env` (`HOMEPAGE_VAR_HA_TOKEN`).
  4. Optional Immich: im selben Formular Adresse und einen **API-Key** mit den Rechten `person.read`, `person.statistics`, `asset.read`, `asset.view`, `server.about` (Immich → Kontoeinstellungen → API-Schlüssel). Liegt nur im localStorage dieses Browsers. Ist `FAMILY_IMMICH_URL` gesetzt, darf die Adresse im Tool leer bleiben (dann fehlt nur der Link „In Immich öffnen“).
  5. Optional als Vorgabe für alle Browser: `tools/family/config.example.json` nach `config.json` kopieren (Adressen, **keine** Tokens; `config.json` ist in `.gitignore`).
- **Jetzt schon nutzen, vor dem NAS (Staging-PC, iPad und Browser):** Es braucht keinen Workaround: derselbe Aufbau läuft auf dem Windows-PC mit Docker Desktop, die Daten liegen dann in `family-data` neben `docker-compose.yml`. Beim Umzug wird nur dieser Ordner kopiert.
  1. Dem PC in der FRITZ!Box eine feste IP geben (Heimnetz → Netzwerk → Gerät → „Immer die gleiche IPv4-Adresse zuweisen“), z. B. `192.168.178.30`.
  2. In `.env` auf dem PC: `HOMEPAGE_ALLOWED_HOSTS=localhost:3000,192.168.178.30:3000` und `FAMILY_ALLOWED_ORIGINS=http://localhost:3000,http://192.168.178.30:3000`, dazu `FAMILY_AUTH`, `FAMILY_HA_URL` (HA im LAN, z. B. `http://192.168.178.100:8123`) und optional das Notfall-Passwort `FAMILY_PASSWORD`. Dann `docker compose up -d`.
  3. Fragt Windows beim ersten Start nach der Firewall, Zugriff im **privaten** Netzwerk erlauben (Ports 3000 und 8787). Energieoptionen: Ruhezustand aus, solange der PC der Server ist, sonst ist das Tool für das iPad weg.
  4. iPad: Safari → `http://192.168.178.30:3000` → Karte „Family Tree“ → Avatar → **Verbindung**: eigenes HA-Token einfügen (Home-Assistant-App → Profil → Sicherheit → Langlebige Zugriffstoken → kopieren). Optional Teilen → „Zum Home-Bildschirm“: Das Tool startet dann wie eine App, fragt dort aber einmal neu nach dem Token (eigener Speicher).
  5. Sicherung: `family-data` liegt auf dem PC, die automatischen Sicherungen im selben Ordner. Den Ordner zusätzlich regelmäßig woanders hin kopieren (USB-Stick, Cloud nur verschlüsselt) oder im Tool „…“ → Archiv exportieren.
- **Ohne Installation per URL (GitHub Pages, Übergang bis zum NAS):** Der Workflow `.github/workflows/tools-pages.yml` veröffentlicht bei jedem Push auf `main` (Änderungen unter `tools/family/`, `tools/meals/`, `tools/shared/`, `tools/design/`, `images/`, `config/custom.*`, `services.yaml`, `bookmarks.yaml`) **nur Code** nach GitHub Pages: die **Demo des Dashboards** als Startseite (siehe unten) sowie Mace Family und Mace Meals mit `config.json` = `{ "storage": "local", "dashboardUrl": "../../" }` (das Haus-Symbol im Tool führt zur Demo). Dort läuft das Tool im **lokalen Modus**: Stammbaum, Dateien, Protokoll und Sicherungen liegen in der IndexedDB **dieses Browsers auf diesem Gerät**, es wird nichts gesendet. Es gibt keinen Abgleich zwischen Geräten, kein Immich und keine HA-Anmeldung (von einer https-Seite blockiert der Browser http-Adressen im LAN). Lokal ausprobieren: `/tools/family/index.html?store=local`.
  0. **Demo des Dashboards:** Homepage braucht einen Server (Docker) und echte Daten, daher ist die Startseite kein Homepage, sondern `scripts/build-demo.py`: Es setzt die Karten aus `services.yaml`/`bookmarks.yaml` mit **Beispielwerten** in dasselbe DOM, das Homepage rendert, und lädt unverändert `custom.css`/`custom.js` (Aussehen, Header, Favoriten, Sprache, Dunkelmodus, Wort des Tages wie im echten Dashboard). Keine URLs, Tokens oder Live-Werte (Links außer zu den eigenen Tools zeigen ins Leere, Begrüßungsname „Guest“, Hinweis „Demo · sample data“). Lokal: `python3 scripts/build-demo.py /tmp/site` (PyYAML), dazu `images/` und `tools/` danebenlegen. Neue Karten brauchen für KPIs einen Eintrag in `SAMPLE` im Skript.
  1. Einmalig einschalten: Repo → Settings → Pages → Source: **GitHub Actions**, dann Actions → „Mace Toolbox (Pages)“ → Run workflow. Adresse: `https://<user>.github.io/<repo>/` (Startseite = Dashboard-Demo, Karten „Family Tree“ und „Meals“ öffnen die Tools). Bei einem **privaten** Repo braucht Pages GitHub Pro/Team; die Seite selbst ist trotzdem öffentlich erreichbar (nur Code, `noindex`). Alternativ ein eigenes öffentliches Repo nur mit dem Tool.
  2. Im Tool: Avatar → **Dieses Gerät** → Name eintragen (steht im Änderungsprotokoll). Dort auch Speicherbelegung, letzter Export, Export/Import und „Alle Daten auf diesem Gerät löschen“.
  3. **Sichern:** Archiv exportieren (enthält hier standardmäßig auch als privat markierte Personen und `changes.json`; nicht weitergeben). Nach 7 Tagen ohne Export erinnert ein Banner. Gesichert ist nur, was exportiert wurde.
  4. **iPad/Safari:** Seite per Teilen → „Zum Home-Bildschirm“ hinzufügen und von dort öffnen; Safari löscht Website-Daten sonst nach 7 Tagen ohne Besuch. Achtung: Home-Bildschirm-App und Safari-Tab haben **getrennte** Speicher. Privates Surfen speichert nichts.
  5. Mehrere Tabs im selben Browser sind erlaubt (Konflikte werden wie beim Server zusammengeführt); verschiedene Geräte oder Browser sehen sich nicht. Eine Person pflegt also am besten auf einem Gerät.
  6. **Umzug auf das NAS:** auf dem Gerät Archiv exportieren (mit privaten Personen), im Tool auf dem NAS „…“ → Archiv importieren. Danach Pages abschalten, den Workflow löschen und auf dem Gerät „Alle Daten auf diesem Gerät löschen“.
- **Umzug auf das NAS:**
  1. Auf dem PC `docker compose stop family-api` (danach keine Änderungen mehr am PC).
  2. Den Ordner `family-data` komplett (mit `files/`, `backups/`, `changes.jsonl`) in den Projektordner auf dem NAS kopieren, z. B. per SMB-Freigabe. Der Server übernimmt ihn beim ersten Start für die PUID des NAS.
  3. Auf dem NAS `.env` mit dessen Adressen (`HOMEPAGE_ALLOWED_HOSTS`, `FAMILY_ALLOWED_ORIGINS` mit NAS-IP), `docker compose up -d`.
  4. Weil die Adresse wechselt, kennt der Browser die Anmeldung nicht mehr (localStorage gilt je Adresse): auf jedem Gerät einmal HA-Token (und Immich-Key) im Tool eintragen. Die Familienserver-Adresse muss niemand ändern, sie folgt der Dashboard-Adresse.
  5. Auf dem PC `docker compose down`; `family-data` dort erst löschen, wenn auf dem NAS alles da ist (Personen, Anhänge, Protokoll).
- **Anmeldung (`FAMILY_AUTH`):** `homeassistant` prüft das Token per WebSocket bei Home Assistant (Ergebnis 12 h zwischengespeichert, `FAMILY_HA_USERS` schränkt auf bestimmte Benutzer ein). `password` ist ein gemeinsames Passwort (Protokoll zeigt dann „family“). **Notfall-Passwort:** Bei `homeassistant` wirkt ein gesetztes `FAMILY_PASSWORD` als Notfallzugang. Das Tool bietet es nur an, wenn der Server Home Assistant nicht erreicht, und der Server nimmt es auch nur dann an (prüft das selbst, Ergebnis 30 s zwischengespeichert). Es gilt nur bis zum Schließen des Tabs (sessionStorage), Änderungen stehen als „family (emergency)“ im Protokoll, ein Banner bietet „Normal anmelden“. Wer sich in den letzten 12 h mit seinem Token angemeldet hat, kommt auch ohne HA weiter hinein. `none` nur zum Testen. Nach 10 Fehlversuchen pro Minute und IP antwortet der Server eine Minute lang mit 429.
- **Immich:** Der Browser spricht Immich nie direkt an (kein CORS), sondern über `family-api`, das nur lesende Aufrufe durchlässt (Personensuche, Person, Statistik, Personen- und Foto-Vorschaubilder, Fotosuche nach Person). Ohne `FAMILY_IMMICH_URL` akzeptiert es nur Adressen, die auf private IPs zeigen. Bilder werden mit dem Key geladen und als Blob angezeigt. Geprüft gegen die Immich-API-Doku: ab Immich 3.2 neue Suchsyntax (`filter.personIds`, `cursor`), davor `personIds`/`page`; das Tool fragt die Version ab und wählt passend.
- **Speichern und Protokoll:** Jede Änderung wird nach kurzer Pause automatisch gespeichert (Rückgängig/Wiederholen mit Strg+Z / Strg+Umschalt+Z). Der Server nimmt nur Änderungen auf dem aktuellen Stand an (`If-Match`); hat jemand anderes gleichzeitig dieselben Einträge geändert, zeigt das Tool beide Fassungen zur Auswahl. Jede Änderung landet mit Zeit und Benutzer in `family-data/changes.jsonl`.
- **Sicherungen:** Bei jedem Speichern legt der Server eine Kopie in `family-data/backups/` ab. Aufbewahrt: alle der letzten 7 Tage, danach eine pro Tag bis 90 Tage, danach eine pro Monat. Wiederherstellen im Tool unter „…“ → Änderungen und Sicherungen (der aktuelle Stand wird vorher gesichert). `family-data` zusätzlich in Hyper Backup aufnehmen.
- **Dateien:** PDF, TXT, JPG, PNG, WebP bis `FAMILY_MAX_FILE_MB` (20 MB). Der Server prüft den Typ am Inhalt, nicht am Namen, speichert unter dem Inhalts-Hash (nie überschrieben) und liefert mit `nosniff` und Sandbox-CSP aus. Profilfotos werden im Browser auf 512 × 512 px zugeschnitten, das Original wird nicht gespeichert. Nicht mehr verwendete Dateien räumt `docker compose run --rm family-api node server.mjs --gc` auf.
- **Export:** „…“ → Archiv exportieren erzeugt eine ZIP-Datei mit `tree.json` und allen Dateien. Als „privat“ markierte Personen fehlen im Export (sonst wirkt „privat“ nicht); nur im lokalen Modus kann man sie einschließen (Standard, da das Archiv dort die Sicherung ist), dann liegt auch `changes.json` bei. Import ersetzt den ganzen Baum und ist rückgängig zu machen.
- **Eingabe und Darstellung:** Namen mit Vorname, zweiten Vornamen, Nachname, Geburtsname und Rufname; ist ein Rufname gesetzt, zeigen Baum und Liste ihn statt des Vornamens, die Detailansicht den vollen Namen. Geschlecht ist eine Auswahl (weiblich, männlich, divers, oder offen) und bestimmt Bezeichnungen wie Tante/Onkel, Mutter/Vater, Cousine/Cousin. Daten bestehen aus Tag, Monat und Jahr, jeweils optional (z. B. nur Tag und Monat, nur der Monat, nur das Jahr), dazu genau/etwa/vor/nach/zwischen; ohne Jahr gibt es kein Alter und keine Einordnung in die Zeitleiste. Kontaktdaten werden nicht mehr erfasst; vorhandene verschwinden, sobald die Person das nächste Mal bearbeitet oder importiert wird.
- **Baum:** Ist ein Elternteil leiblich und der andere Stief-, Adoptiv- oder Pflegeelternteil, führt eine durchgezogene Linie vom leiblichen Elternteil zum Kind und eine gestrichelte vom Paar. Geschwister stehen zusammen auf der Seite ihres Bruders oder ihrer Schwester, angeheiratete Partner außen. Zweige lassen sich einklappen: Person auswählen, dann den Pfeil unten rechts an der Karte (ein eingeklappter Zweig zeigt „+n“). Die Linie zur Ausgangsperson bleibt immer sichtbar; „Alle aufklappen“ steht unten links. Der Zustand gilt pro Browser.
- **Linien und Hinweise:** Elternpaare, deren Kinder-Linien sich überlappen, bekommen verschiedene Höhen, alle anderen liegen auf einer Höhe; die Höhen werden so gestapelt und die Familien so angeordnet, dass möglichst wenige Linien kreuzen (ein Paar, das zwei Familien verbindet, steht am Rand zur jeweils anderen Familie). Wo sich eine Kreuzung nicht vermeiden lässt, springt die senkrechte Linie in einem kleinen Bogen über die waagerechte. Ein Neu-Anordnen-Knopf ist nicht nötig: der Baum wird bei jeder Änderung neu berechnet. Linien tragen keine Beschriftung mehr; mit der Maus darüber zeigt ein Hinweis die Art der Verbindung („Tochter von …“, „Stiefsohn von …“, „Geschieden: …“) und hebt die beteiligten Personen hervor; bei einer Kind-Linie leuchtet auch die Verbindung der Eltern mit. Hervorgehobene Linien liegen immer über den grauen; die grauen Linien sind deckend, damit übereinanderliegende Linien nicht dunkler wirken. Über einer Personenkarte zeigt der Hinweis den Verwandtschaftsgrad zur Ausgangsperson (z. B. Cousine 2. Grades, Großtante, Schwiegervater, Ehemann von Anna (Cousine)) und Zwillinge; die Linien der Person leuchten auf.
- **Getrennte leibliche Eltern:** Steht ein Kind beim neuen Paar (z. B. Mutter und Stiefvater) und beim anderen leiblichen Elternteil allein, und haben die beiden leiblichen Eltern ein eigenes (auch geschiedenes) Paar im Baum, kommt die durchgezogene Linie aus diesem Paar; vom Stiefpaar führt nur eine gestrichelte Linie zum Kind.
- **Beziehungsarten:** verheiratet, Partnerschaft, geschieden, getrennt (nicht verheiratet und nicht mehr zusammen; Strich-Punkt-Linie) oder unbekannt. Schwieger- und Schwagerbezeichnungen gibt es nur über eine bestehende Ehe; sonst heißt es z. B. „Ex-Partner von Sara (Schwester)“, „Ex-Mann von …“ oder „Vater von Helen“.
- **Detailansicht:** Kopf mit Name und Verwandtschaft; „Bearbeiten“ links neben dem Schließen-Kreuz (im Bearbeiten-Modus „Fertig“). Die Ausgangsperson oben links öffnet beim Klick eine Auswahl: die Person zeigen oder eine neue Ausgangsperson wählen.
- **Statistik:** Dritter Reiter neben Stammbaum und Liste (auf dem Handy im Menü „…“). Kennzahlen und Diagramme für die Personen im Fokus: Alterspyramide (Lebende, Verstorbene mit Alter beim Tod, oder alle), Berufe, Geburten pro Jahrzehnt, Lebensdauer nach Geburtsjahrzehnt, Geburtsorte, größte Familien, Todesursachen; jedes Diagramm auch als Tabelle, alle Diagrammkarten gleich groß.
- **Übersetzung von Freitext:** Beruf, Todesursache und bekannte Orte werden in der Anzeige übersetzt, wenn die lokale Wortliste (`tools/family/js/model/glossary.js`) den Eintrag kennt („Lehrerin“ ↔ „Teacher“, „Köln“ ↔ „Cologne“). Gespeichert bleibt der eingegebene Text; das Original steht im Tooltip. Kein Übersetzungsdienst, die Daten verlassen den Browser nicht. Bei Berufen helfen zusätzlich Regeln: weibliche Form auf „-in“ (auch mit Umlaut, „Köchin“ → „Koch“), Meisterberufe („Bäckermeister“ ↔ „Master Baker“), eine Bemerkung in Klammern und Aufzählungen („Bäcker und Konditor“, „Lehrer, später Schulleiter“). Britische und amerikanische Schreibweise gelten gleich. Was trotzdem unübersetzt bleibt, in der Liste ergänzen.
- **Ausgangsperson und Fokus:** Die Auswahl der Ausgangsperson (Klick auf den Chip links in der Fokusleiste) zeigt oben „Favoriten“; mit dem Stern kommen Personen dazu oder fallen weg (pro Browser gespeichert, anfangs Ausgangsperson, Partner:in und Kinder). Liegt der Fokus auf einer anderen Person, wird die Ausgangsperson im Baum grau, die Fokusperson bekommt den orangen Rahmen und die Plakette „Fokus“, und die Tooltips nennen die Verwandtschaft zur Fokusperson.
- **Profilfoto in voller Größe:** Ein Klick auf das Profilfoto in der Detailansicht öffnet das Bild ganz. Seit 0.16.0 wird neben dem quadratischen Ausschnitt (512 px) auch das unbeschnittene Original gespeichert und angezeigt; bei älteren Fotos gibt es nur den Ausschnitt, bis das Foto einmal neu gewählt wird.
- **Direkte Blutlinie:** Unter „Meine Familie“ hebt der Schalter „Direkte Blutlinie“ im Baum alle Vorfahren und Nachkommen der Person im Fokus hervor (nur leibliche Verbindungen, keine Geschwister, Partner:innen, Stief-, Adoptiv- oder Pflegelinien): orange Rahmen und kräftige orange Linien. Diese Personen werden nie abgeblendet. Die Wahl wird pro Browser gespeichert.
- **Liste als Tabelle:** Ein Umschalter oben in der Liste wechselt zwischen Karten und einer Tabelle mit Spalten für Name, Beziehung, Geschlecht, Geburt, Geburtsort, Tod, Sterbeort, Alter, Todesursache, Beruf und Wohnort (Klick auf den Spaltenkopf sortiert innerhalb der Gruppen, erneuter Klick umgekehrt, dritter Klick zurück). Lange Ur-Ketten stehen in der Liste kurz: „Ur²-Großvater“ statt „Ururgroßvater“.
- **Schreibweise:** Englische Oberflächentexte sind in Title Case (alle Wörter groß außer kurzen Füllwörtern wie of, and, for). Nach einem Update von `family-api` (Fehlermeldungen) `docker compose up -d`; bis dahin übersetzt das Tool ältere Meldungen trotzdem.
- **Andere Familie:** In der Fokusleiste zwischen „Meine Familie“ und „Alle“ öffnet „Andere Familie“ eine Liste der Familiennamen (Nachname oder Geburtsname, nach Größe sortiert). Nach der Auswahl heißt der Reiter „Familie <Name>“; im Fokus stehen alle, die den Namen als Nachnamen oder Geburtsnamen tragen (Partner:innen nur, wenn sie selbst so heißen), die anderen werden wie gewohnt abgeblendet oder ausgeblendet.
- **Neue Person:** Der Hinzufügen-Dialog hat dieselben Felder wie das Bearbeiten (Foto mit Zuschnitt, zweite Vornamen, Spitzname, Sterbedaten, Beruf, Wohnort, Notizen, Schlagwörter, privat).
- **Rückfragen zur Verwandtschaft:** Was sich aus dem Stammbaum nicht eindeutig ergibt, muss vor dem Hinzufügen beantwortet werden: neue:r Partner:in bei Kindern ohne zweiten Elternteil (leiblich, Adoptiv-, Pflege- oder nur Stiefelternteil; Stiefelternteile werden nicht als Eltern verknüpft), neues Kind eines Paares (Verhältnis zum/zur Partner:in), zweiter Elternteil (waren beide ein Paar? dann auch für die Geschwister), dritter Elternteil (Partner:in eines der beiden Eltern?). Ein Kind, das schon am Paar hängt, verliert die zusätzliche Einzelverbindung zum selben Elternteil (auch bestehende Doppelungen werden beim Laden einmalig bereinigt).
- **Version:** unten rechts klein eingeblendet (vor dem Start 0.x); Stand und Verlauf in `tools/family/js/version.js`.
- **Ohne Namen:** Personen lassen sich ohne Namen anlegen (z. B. wenn nur ein Foto da ist); sie heißen dann je nach Sprache „Unbekannt“ oder „Unknown“. Früher als Platzhalter gespeicherte Namen „Unbekannt“/„Unknown“ werden beim Laden einmalig geleert und folgen danach ebenfalls der Sprache.
- **Datumsfelder:** Das Monatsfeld zeigt geschlossen das Kürzel (Okt, Nov), in der Liste den vollen Namen; eine Zahl wählt den Monat („5“ oder „05“ ist Mai).
- **Liste:** gruppierbar nach Generation, Nachname, Familie (unter Nachname und Geburtsname, wer beide hat, steht in beiden Gruppen) oder Geburtsjahrzehnt; die Wahl gilt pro Browser (`fam-listgroup`). Nur die Liste scrollt, innerhalb der Karte.
- **Zeitleiste:** Die Jahreszahlen und Ereignisse kommen aus `tools/family/data/events.json` (lokal gepflegt, EN/DE).
- **Design:** neue Bausteine (Personenkarte, Fokusleiste, Minikarte, Zeitleiste, Anhänge) stehen in `tools/design/bundle.css` und im Design System.

---

## Von unterwegs per HTTPS (kostenlos, ohne Port-Freigabe)

Empfehlung: **Tailscale Serve** (nicht Funnel). Die Dienste bekommen echte HTTPS-Zertifikate (Let's Encrypt über `*.ts.net`, automatisch erneuert), bleiben aber nur für Geräte in deinem Tailnet erreichbar. Kostenlos im Personal-Tarif. Eine öffentliche Freigabe (Port-Forwarding, Funnel, DynDNS) ist wegen des Logins ohne Rate-Limit und der Tokens im Browser nicht vorgesehen.

1. Tailscale-Admin-Konsole → DNS: **MagicDNS** und **HTTPS Certificates** einschalten.
2. Auf dem Rechner mit Homepage (Staging: Tailscale für Windows; Live: Tailscale-Paket für DSM) einmalig: `tailscale serve --bg 3000`. Das Dashboard liegt dann unter `https://<rechner>.<tailnet>.ts.net`. Diesen Host in `HOMEPAGE_ALLOWED_HOSTS` ergänzen (ohne Port) und `HOMEPAGE_EXTERNAL_URL` darauf setzen, danach `docker compose up -d`.
3. Home Assistant und Music Assistant müssen dann ebenfalls per HTTPS erreichbar sein, sonst blockiert der Browser die Verbindungen (der Player zeigt „Verbindung blockiert“). Auf dem Beelink das Tailscale-Add-on installieren und HA per HTTPS freigeben (Add-on-Option für den HTTPS-Proxy), danach im Player `https://homeassistant.<tailnet>.ts.net` eintragen. Music Assistant (Port 8095) braucht einen eigenen HTTPS-Weg: am einfachsten den Container `gateway` aus `docker-compose.yml` nutzen und `tailscale serve --bg 3080` statt 3000 (Dashboard und `/ma` unter einer Adresse, im Player URL `/ma`; siehe Music Player → Gateway).
4. Auf iPhone/iPad/Laptop die Tailscale-App installieren und anmelden. Im LAN funktionieren die bisherigen `http://`-Adressen weiter.

---

## Versionsnummer der Toolbox

Unten rechts steht klein die Version der Toolbox-Seite (`VERSION` oben in `config/custom.js`, wie bei den Tools). Sie steht auch in der Demo auf GitHub Pages und zählt automatisch hoch (0.MINOR.PATCH, Verlauf im Kommentar darüber):

- **Automatisch:** Der Git-Hook `.githooks/pre-commit` erhöht PATCH, sobald ein Commit Dashboard-Dateien enthält (`config/custom.*`, die YAML-Dateien, `images/tiles|vocab`, Logo). Aktivieren einmalig mit `git config core.hooksPath .githooks`; Claude-Sessions machen das selbst (`.claude/settings.json`).
- **Neue Kachel, neues Tool oder neue Funktion:** vor dem Commit `node scripts/bump-version.mjs minor "Text"`. Der Hook lässt eine schon erhöhte Version in Ruhe.
- **Sicherheitsnetz:** `node scripts/bump-version.mjs --check` (läuft auch in GitHub Actions, `check.yml`) schlägt fehl, wenn Dashboard-Dateien ohne Versionssprung geändert wurden.

## Wort des Tages (Englisch lernen)

Unter dem Dashboard steht eine dezente Zeile mit einem neuen US-Vokabelwort pro Tag: Wort, Wortart, kurze englische Erklärung und ein kleiner Button **Show German** (auf Deutsch: „Deutsch anzeigen“), der die deutsche(n) Übersetzung(en) aufklappt. Jeden Tag beginnt sie wieder eingeklappt.

- **Wortschatz:** `images/vocab/words.json` mit 366 Einträgen, je `["Wort", "Wortart", "englische Erklärung", "deutsche Übersetzung(en)"]`. Gemischt aus anspruchsvollen Adjektiven, Verben, Nomen, US-Begriffen (sidewalk, faucet, zip code …), Redewendungen und Phrasal Verbs.
- **Ablauf:** Der Eintrag richtet sich nach dem Datum (`vocabStart` im `CONFIG`-Block, Standard 1. Januar 2026): jeden Tag der nächste, nach 366 Tagen beginnt die Liste von vorn. Alle Geräte zeigen am selben Tag dasselbe Wort.
- **Erweitern:** Einträge am Ende anhängen (oder die Datei durch eine längere Liste ersetzen). Neue Einträge am Ende verschieben die bisherige Reihenfolge nicht.
- **Sprache:** Beschriftung und Button folgen dem EN/DE-Schalter, die Erklärung bleibt immer englisch.

## Mace Meals (`tools/meals/` + `meals-api`)

Rezeptdatenbank der Familie im Look des Dashboards: Übersicht mit Suche, Filtern (Kochzeit, Küche, Schlagwörter, „Mit diesen Zutaten“) und Gruppierung (Kategorie, Küche, Hauptzutat, Kochzeit), Rezeptseite mit Portionen-Stepper, Zutaten mit Mengen und Schritten, Bearbeiten mit Autosave und Rückgängig. Dazu Einkaufsliste, Wochenplan, Kochmodus mit Timern und Rezept-Import. Reines HTML/CSS/JS (ES-Module), kein Build, keine Telemetrie; externe Adressen nur, wenn jemand ausdrücklich eine Rezeptseite importiert (lädt der Server, abschaltbar).

- **Aufruf:** Karte „Meals“ (deutsch „Rezepte“) in der Gruppe Home, Adresse `/tools/meals/index.html`. Gleiche Origin wie das Dashboard, deshalb übernimmt das Tool Sprache (`np-lang`) und Hell/Dunkel (`theme-mode`). Die Sprache eines Rezepts ist davon unabhängig (Feld im Rezept); Zahlen und Einheiten folgen der Oberflächensprache („EL“/„Tbsp“).
- **Backend:** eigener Container `meals-api` mit demselben `family-api/server.mjs` (`MACE_COLLECTION=meals`), Port 8788, Daten in `./meals-data` (`recipes.json`, `files/`, `backups/`, `changes.jsonl`). Einstellungen über die `MEALS_*`-Werte in `.env` (gleiche Bedeutung wie `FAMILY_*`): `MEALS_ALLOWED_ORIGINS`, `MEALS_AUTH` (`homeassistant` | `password` | `none`), `MEALS_HA_URL`, `MEALS_HA_USERS`, `MEALS_PASSWORD` (bei `homeassistant` Notfall-Passwort), `MEALS_MAX_FILE_MB` (15). Nur Fotos (JPG, PNG, WebP), Typ am Inhalt geprüft. Kein Immich.
- **Einrichten:** `.env` ergänzen, `docker compose up -d`, `docker compose logs meals-api`. Im Tool: Avatar → **Verbindung**: Server leer lassen (= `http://<Dashboard-Host>:8788`) oder eintragen, dazu das **eigene** HA-Token (wie bei Mace Family). Optional `tools/meals/config.example.json` nach `config.json` kopieren (gitignored, nur Adressen, keine Tokens).
- **Ohne Server:** `?mock=1` lädt Beispielrezepte (Zustände `&state=empty|loading|offline|conflict|saveerror`). `?store=local` bzw. `"storage": "local"` in `config.json` speichert nur im Browser (IndexedDB `mace-meals`); dann erinnert ein Hinweis nach 7 Tagen an den Export.
- **Portionen und Einheiten:** Der Stepper rechnet alle Mengen sofort um (Bereiche wie „2–3“, Brüche wie ½ und ¾, „nach Geschmack“ bleibt stehen, Prisen und Spritzer skalieren nicht, Dosen und Päckchen nur ganzzahlig). Ein Tipp auf die Menge zeigt das Original. Im Profil schaltet **Einheiten** zwischen Metrisch und US um; das gilt für Mengen (g ↔ oz/lb, ml ↔ fl oz, Löffel bleiben Löffel) und Ofentemperaturen im Schritttext (°C ↔ °F). **Tassen werden nie umgerechnet**, weder in Gramm noch in Milliliter, und auf der Einkaufsliste nur mit Tassen addiert. Zeiten bleiben wie geschrieben.
- **Zutaten im Schritt:** Wörter im Schritttext, die zu einer Zutat passen (auch Plural und Beugung, Aliasse), werden hervorgehoben; Maus darüber oder Tippen zeigt die umgerechnete Menge. Passt ein Wort zu mehreren Zutaten, bleibt es unmarkiert, bis jemand es im Editor verknüpft. Im Editor fügt `@` eine Zutat ein; erkannte Wörter stehen als Chips unter dem Schritt (× = „Keine Zutat“).
- **Gemeinsam bearbeiten:** Jede Änderung wird nach kurzer Pause gespeichert. Hat jemand anderes inzwischen gespeichert, führt das Tool beide Stände zusammen; nur wenn beide dasselbe Rezept geändert haben, fragt es nach („Meine nehmen“ / „Deren behalten“). Verlauf und Sicherungen (mit Wiederherstellen) im Menü „…“. Export/Import als eine JSON-Datei mit Fotos; beim Import wird pro geändertem Rezept gefragt.
- **Tests:** `node --test "tools/meals/tests/*.test.mjs"` (Einheiten, Mengen, Zutaten-Erkennung, Modell; ohne Abhängigkeiten). Oberfläche: `NODE_PATH=$(npm root -g) node tools/meals/tests/e2e.mjs [Ordner für Screenshots]` (Playwright global installiert; liefert die Dateien selbst aus, kein Server nötig).
- **Einkaufsliste** (Korb oben bzw. Tab-Leiste am Handy, Zahl = offene Einträge): eine gemeinsame Liste, sortiert nach Abteilungen (Obst und Gemüse, Milchprodukte, …; per „…“ verschiebbar). Zeilen wie „2 l Milch“ eintippen; auf der Rezeptseite „Auf die Einkaufsliste“ übernimmt die Zutaten für die eingestellten Portionen (optionale Zutaten und Wasser nicht). Gleiche Zutaten in passender Einheit werden addiert (200 g + 150 g Mehl), Tassen nur mit Tassen. Abhaken, „Abgehakte entfernen“, „Liste leeren“ (mit Rückfrage, Rückgängig möglich), „Kopieren oder teilen“ als Text.
- **Wochenplan** (Kalender-Symbol): Montag bis Sonntag, je Tag Rezepte mit Portionen oder freier Text („Reste“). Hinzufügen über die Suche (Favoriten und oft Geplantes zuerst), per „…“ Portionen ändern, auf einen anderen Tag verschieben, entfernen. „Woche auf die Einkaufsliste“ übernimmt alle noch nicht übernommenen Rezepte der Woche. Von der Rezeptseite: Kalender-Symbol → Tag und Portionen wählen.
- **Kochmodus** („Kochen“ auf der Rezeptseite, `#/r/<id>/cook`): ein Schritt groß im Vollbild, Zutaten im Text mit Menge für die gewählten Portionen, Zutaten-Checkliste, Pfeiltasten/Wischen zum Blättern, Esc zurück. Timer aus der Schrittzeit oder aus Zeiten im Text („20 Minuten“); sie laufen auf allen Seiten des Tools weiter (unten links), am Ende Ton, Vibration und Hinweis. Der Bildschirm bleibt an (Wake Lock), **das erlaubt der Browser aber nur auf https-Seiten**; über `http://<NAS>:3000` kann er ausgehen (Hinweis im Kochmodus).
- **Rezept importieren** (Menü „…“ oder leere Übersicht): von einer Webseite (die meisten Rezeptseiten enthalten schema.org-Rezeptdaten; sonst wird der Seitentext gelesen) oder aus eingefügtem Text bzw. Seitenquelltext (Strg+U). Vorschau, dann „Rezept anlegen“; der Editor öffnet sich zum Prüfen. Das Foto der Seite wird mittig auf 2:1 zugeschnitten. Die Webseite lädt **der meals-api-Container** (Browser dürfen fremde Seiten wegen CORS nicht lesen): dafür braucht er Internetzugang; Adressen im eigenen Netz (privat, localhost, `.local`, `.lan`, `fritz.box`, …) und andere Ports als 80/443 lehnt er ab, die DNS-Antwort wird bei jeder Verbindung geprüft, höchstens 4 MB, 5 Weiterleitungen, 30 Importe pro Minute und Benutzer. Mit `MEALS_WEB_IMPORT=off` in `.env` ist das aus; dann (und im lokalen Modus/auf Pages) geht nur Einfügen.
- **Version:** unten rechts klein eingeblendet; Stand in `tools/meals/js/version.js`.
- **Am Handy:** Tab-Leiste unten (Rezepte, Wochenplan, Einkaufsliste); im Editor und im Kochmodus ausgeblendet.
- **Rezepte aus Körbchen übernehmen** (Körbchen exportiert nur mit Pro-Account): `tools/meals/import/koerbchen-export.js` auf https://web.koerbchen.app im angemeldeten Browser in die Konsole (F12) einfügen. Das Skript liest nur die eigenen Rezepte (dieselbe Abfrage wie die App) und das erste Foto je Rezept (mittig 2:1) und lädt `koerbchen-export-<datum>.json` herunter; es sendet nichts woandershin, Zugangsdaten bleiben im Browser. In Meals: Menü „…“ → „Archiv importieren“ → Datei wählen. Gleiche Datei erneut importieren findet die Rezepte unverändert. Fotos, deren Webseite das Laden aus dem Browser nicht erlaubt (z. B. Chefkoch), fehlen. Nur mit einem Haushalt geteilte Rezepte sind nicht dabei; ändert Körbchen seine App, kann das Skript brechen.
- **Ohne Installation per URL:** der Pages-Workflow (siehe Mace Family) veröffentlicht Meals mit; dort lokaler Modus, kein Web-Import.
- **Design:** neue Bausteine (Rezeptkarte, Stepper, Zutatenliste, Schritte, Zutat-Hinweis, Vorschläge; Phase 2: Zähler-Badge, Tab-Leiste, Checkliste, Wochentag, Kochmodus, Timer) stehen in `tools/design/bundle.css` und im Design System.

## Mace Library (`tools/library/`, Comics und Ebooks aus Komga)

Schlanker Comic- und Ebook-Reader im Look des Dashboards, als reiner Browser-Client für [Komga](https://komga.org). Komga ist die einzige Datenquelle und der einzige Speicher (Katalog, Cover, Seiten, Lesefortschritt); das Tool hat keine eigene Datenbank und keinen eigenen Container. Reines HTML/CSS/JS (ES-Module), kein Build, keine externen Bibliotheken.

- **Aufruf:** Karte „Library“ in der Gruppe Media, Adresse `/tools/library/index.html`. Gleiche Origin wie das Dashboard, deshalb übernimmt das Tool Sprache und Hell/Dunkel. Gespeicherte Favoriten „Reader“ oder „Komga“ werden automatisch zu „Library“.
- **Funktionen:** Tabs Comics und Ebooks; Cover-Raster (virtualisiert, auch für tausende Serien) mit Sortieren, Gruppieren und Filtern (je Tab gemerkt), Reihe „Weiterlesen“, Serienansicht mit Fortsetzen und Gelesen/Ungelesen. Comic-Reader immer im Vollbild auf Schwarz (Bildschirm/Breite/Höhe, nie verzerrt), Pfeiltasten, Tipp-Zonen, Wischen, Regler, Esc; Doppelseiten mit einzelnem Cover, Leserichtung L→R/R→L, Zoom per Doppeltipp, Webtoon-Modus (pro Serie gemerkt), am Bandende „Nächster Band“. Ebooks: PDFs, Magazine und Fixed-Layout-EPUBs seitenweise wie Comics, Text-EPUBs als durchgehender Text mit Schriftgröße, Zeilenabstand, Hell/Dunkel/Sepia und Inhaltsverzeichnis. Der Fortschritt geht verzögert an Komga zurück und gilt damit auch für andere Komga-Apps.
- **Ohne Server testen:** `/tools/library/index.html?mock=1` (Beispielbibliothek mit Canvas-Bildern; Zustände `&state=empty|loading|offline|error`). Auf GitHub Pages läuft genau diese Demo.
- **Komga einrichten** (NAS, eigener Container laut Komga-Doku, z. B. `gotson/komga`, Port 25600):
  1. Zwei Bibliotheken anlegen, z. B. **Comics** (CBZ/CBR) und **Ebooks** (EPUB/PDF). Im Tool landen Serien automatisch im passenden Tab (EPUB/PDF → Ebooks, sonst Comics); eine feste Zuordnung je Bibliothek geht unter Profil › Bibliotheks-Tabs oder in `config.json` (`libraryTabs`).
  2. **CORS:** Der Browser darf Komga nur abfragen, wenn Komga die Adresse des Dashboards erlaubt: Umgebungsvariable `KOMGA_CORS_ALLOWED_ORIGINS=http://<NAS>:3000` am Komga-Container (mehrere Adressen kommagetrennt, genau wie im Browser, ohne `/` am Ende). Fehlt sie, meldet das Tool „Komga nicht erreichbar“.
  3. **Eigener Benutzer:** In Komga unter Server-Einstellungen › Benutzer einen eigenen Benutzer nur für dieses Tool anlegen, mit der Rolle **Page Streaming** (sonst keine Seiten) und **nur den Bibliotheken, die hier gelesen werden**. Kein Admin.
  4. Als dieser Benutzer anmelden, unter Konto › **API-Schlüssel** einen Schlüssel erzeugen (gibt es ab Komga 1.20; getestet mit 1.30.2).
  5. Im Tool: Avatar › **Verbindung** → Komga-Adresse und API-Schlüssel (oder Benutzer/Passwort) → „Speichern und verbinden“. Das liegt nur im localStorage dieses Browsers (`lb-*`), **nie in `config.json`**: Dateien unter `/tools/` sind ohne Login abrufbar. `config.example.json` → `config.json` (gitignored) nur für die Standardadresse und Bibliotheks-Tabs.
  - Das Dashboard über https, Komga über http? Dann blockiert der Browser die Anfragen (Mixed Content); das Tool sagt das. Beide über dieselbe Art aufrufen.
- **Lese-Apps (iPhone/iPad):** Profil › Lese-Apps zeigt die OPDS-Adressen (`<Komga>/opds/v1.2/catalog`, `/opds/v2/catalog`) zum Kopieren; Apps wie Panels, Chunky oder KOReader lesen Komga damit direkt (mit dem Komga-Benutzer). „In App öffnen“ und `CONFIG.deviceLinks` in `config/custom.js` (Karte → `{ ios: "<URL-Schema>" }`, nur das Schema) bleiben **leer**, bis das Schema einer App aus deren Doku bekannt ist; es wird nichts geraten. Ist es gesetzt, öffnet die Karte auf iPhone/iPad (auch iPadOS) die App, im Tool steht es als `iosAppUrl` in `config.json`.
- **Zum Ausprobieren ohne NAS:** `python3 scripts/make-library-sample.py` (Pillow) erzeugt unter `./library-sample` selbst gezeichnete Beispielbücher (Comics mit gemischten Seitenformaten, Manga R→L, Webtoon, Text-EPUB, Fixed-Layout-EPUB, PDF-Magazin; gitignored). Dann `docker compose --profile komga up -d komga` (Profil standardmäßig aus; `KOMGA_CORS_ORIGINS` in `.env`), http://localhost:25600 öffnen, Admin anlegen, Bibliotheken `/data/comics` und `/data/ebooks` anlegen, weiter ab Schritt 3. Komga-Daten liegen in `./komga-config` (gitignored).
- **Tests:** `node --test "tools/library/tests/*.test.mjs"` (Logik, deutsches Wörterbuch) und `NODE_PATH=$(npm root -g) node tools/library/tests/e2e.mjs [Ordner]` (Playwright gegen den Mock). Details und die geprüften Komga-Endpunkte: `tools/library/CLAUDE.md`.

## Mace Status (`tools/status/`, Betriebsübersicht)

Eine Seite für die Überwachungstools im Look des Dashboards: **Uptime Kuma** (Dienste oben/unten), **Speedtest Tracker** (Download/Upload/Ping mit Verlauf), **What's Up Docker** (Container mit Update) und **AdGuard Home** (Anfragen, Blockanteil). Reiner Browser-Client ohne eigenen Container; jede Quelle ist einzeln optional, fällt eine aus, bleibt der Rest sichtbar. Aktualisiert sich jede Minute.

- **Aufruf:** Karte „Status“ in der Gruppe Monitoring, Adresse `/tools/status/index.html`. Sprache und Hell/Dunkel kommen vom Dashboard.
- **Ohne Dienste testen:** `/tools/status/index.html?mock=1` (Beispieldaten; Zustände `&state=empty|loading|offline|down`). Auf GitHub Pages läuft diese Demo.
- **Verbinden (nach dem Go-live der Dienste):** Avatar › **Verbindung** → Adresse (und je nach Dienst Schlüssel) eintragen. Das liegt nur im localStorage dieses Browsers (`st-*`), nie in `config.json`.
  - Uptime Kuma: eine **Status-Seite** anlegen und veröffentlichen, deren Kürzel („Slug“) im Tool eintragen.
  - Speedtest Tracker: API-Token im Benutzerprofil erzeugen.
  - AdGuard Home: Benutzer/Passwort, falls gesetzt.
  - **CORS:** Der Browser darf die Dienste nur abfragen, wenn sie die Adresse des Dashboards erlauben (oder man leitet sie über den Nginx Proxy Manager auf die Dashboard-Adresse). Sonst steht „Offline“.
- **Stand:** die Antwortformate der vier Dienste sind aus der Doku gebaut, aber noch nicht gegen laufende Instanzen geprüft; das passiert beim Go-live (siehe `tools/status/CLAUDE.md`).
- **Tests:** `node --test "tools/status/tests/*.test.mjs"` und `NODE_PATH=$(npm root -g) node scripts/check-tools.mjs status`.

## Mace Health (`tools/health/`, Training und Gesundheit)

Fitness- und Gesundheitsübersicht mit Garmin-Connect-Daten, drei Bereiche:

- **Übersicht:** Kennzahlen der Woche (Trainings, Zeit, Distanz, Schritte, Ruhepuls, Body Battery), links die letzten Trainings als Karten (anheftbar), rechts eine Körpersilhouette (vorne/hinten) mit Heatmap der trainierten Muskelzonen der letzten 2/4/6 Wochen. Die Zonen kommen bei Ausdauer aus der Sportart, bei Krafttraining aus den von Garmin erkannten Übungen. Die Heatmap geht von neutral bis Orange, Rot bleibt Fehlern vorbehalten. Ein Klick auf eine Zone (in der Figur oder in der Liste darunter) markiert die Trainings des Zeitraums, die diese Zone trainiert haben; die übrigen werden blass, ein erneuter Klick oder das X hebt die Markierung auf.
- **Coach:** Ziel wählen (10 km laufen, Muskelaufbau mit Schwerpunkt, Abnehmen, Fit bleiben), Trainingstage, Dauer, Start und Uhrzeit. Daraus entsteht ein regelbasierter Plan (offline, immer gleich bei gleicher Eingabe; Startniveau aus den Trainings der letzten vier Wochen, jede vierte Woche Erholung). „Zum Kalender hinzufügen“ lädt eine `.ics`-Datei, die man einmal in den Kalender „Sport“ importiert (Apple Kalender/iCloud, Google, Outlook). „Mit KI verfeinern“ erscheint nur, wenn das Backend ein Sprachmodell meldet, und ergänzt einen Hinweis. Mit Sprachmodell im Backend lässt sich außerdem ein **eigenes Ziel** als Freitext eingeben (z. B. „Skisaison im Februar“), für das die KI den ganzen Plan schreibt; ohne Sprachmodell ist diese Option ausgegraut. Ein Klick auf ein Training (z. B. „Schwerpunkt: Arme“) öffnet eine Anleitung: pro Übung eine Strichzeichnung von Start- und Endposition, Sätze × Wiederholungen, trainierte Muskeln und drei kurze Schritte; bei Lauf- und Ausdauereinheiten allgemeine Tipps.
- **Erfolge:** Garmin-Abzeichen (erreicht und in Arbeit), Bestleistungen, Summen der letzten sechs Wochen, Wochen in Folge und angeheftete Trainings.

- **Aufruf:** Karte „Health“ (deutsch „Gesundheit“) in der Gruppe Home, Adresse `/tools/health/index.html`.
- **Ohne Backend testen:** `/tools/health/index.html?mock=1` (Beispieldaten; Zustände `&state=empty|loading|offline|login`). Auf GitHub Pages läuft diese Demo.
- **Datenweg (geplant, noch nicht gebaut):** ein kleiner Backend-Container `health-api` mit `python-garminconnect`, der sich einmal mit Garmin-Passwort und MFA anmeldet und die Sitzung in seinem Datenordner hält. Der Browser speichert nur Backend-Adresse und optional ein Zugriffstoken (`hl-*` im localStorage), **nie** in `config.json` und nie das Garmin-Passwort. Später kann das Backend auch direkt in den iCloud-Kalender (CalDAV) und den Garmin-Kalender schreiben; der Browser selbst kann das nicht (CORS).
- **Stand:** Die angenommenen Garmin-Felder und die API des Backends stehen in `tools/health/CLAUDE.md` und sind ungeprüft, bis das Backend läuft.
- **Tests:** `node --test "tools/health/tests/*.test.mjs"` und `NODE_PATH=$(npm root -g) node scripts/check-tools.mjs health`.

## Mace PDF (`tools/pdf-editor/`)

PDFs im Look des Dashboards erstellen, zusammenführen, umsortieren, ausfüllen und unterschreiben. Alles läuft **im Browser** (pdf-lib und pdf.js liegen fest unter `tools/pdf-editor/vendor/`, kein CDN): Dateien verlassen das Gerät nicht. Nur zwei Dinge, die ein Browser nicht kann, gehen an ein **optionales** Backend (Stirling-PDF): Office/ODF nach PDF und die digitale Signatur mit Zertifikat.

- **Aufruf:** Karte „PDF Editor“ in der Gruppe Home (Name unverändert, Favoriten bleiben), Adresse `/tools/pdf-editor/index.html`. Sprache und Hell/Dunkel kommen vom Dashboard.
- **Dateien:** Bilder (JPG, PNG, WebP), Textdateien und PDFs per Ziehen oder Dateiwahl, Reihenfolge ändern, zu einem PDF zusammenführen (Seitengröße A4/Letter/passend, Ausrichtung, Rand). Kein Größenlimit; auf dem Handy erscheint ab 50 MB ein Hinweis.
- **Seiten:** Miniaturen (werden erst beim Scrollen gezeichnet, Speicher begrenzt), verschieben per Ziehen oder Alt+Pfeiltasten, drehen, duplizieren, löschen, Bereich wie „1-3, 7“ als PDF herunterladen oder nur diese Seiten behalten. Rückgängig/Wiederholen (auch Strg+Z/Strg+Y). Löschen fragt nicht nach, sondern bietet unten „Rückgängig“ an. Auf dem Handy Raster mit Aktionen im Bottom Sheet.
- **Bearbeiten:** vorhandene Formularfelder ausfüllen; neue Felder (Text, Checkbox, Auswahl, Radio, Schaltfläche) platzieren, benennen, als Pflichtfeld markieren; Textfeld, Bild, Unterschrift (zeichnen oder Bild) und Stempel einfügen, verschieben, skalieren. „Text ersetzen“ legt eine weiße Fläche über den alten Text und schreibt neuen darüber: **Der alte Text bleibt in der Datei** (suchbar, kopierbar), das Tool sagt das auch. Echtes Ersetzen im PDF ist nicht zuverlässig und wird nicht versprochen. Schrift: Standardschriften mit Umlauten; andere Zeichen werden zu „?“ (mit Hinweis).
- **Convert & Sign (Backend):** Word, Excel, PowerPoint, ODF, RTF u. a. nach PDF; Signatur mit Zertifikat (.p12/.pfx oder PEM + Schlüssel), sichtbar oder unsichtbar. Zertifikat und Passwort bleiben nur im Arbeitsspeicher und werden nach dem Signieren verworfen. Ohne Backend sind diese Funktionen ausgegraut mit Hinweis, der Rest läuft.
- **Backend einrichten (optional):**
  1. `docker compose --profile pdf up -d stirling-pdf` (Profil standardmäßig aus; Variablen `STIRLING_*` in `.env`, Version fest auf 3.5.0; Daten in `./stirling-data`, gitignored). Die Weboberfläche von Stirling wird nicht genutzt.
  2. Das Gateway leitet `/pdf/…` an Stirling weiter (`STIRLING_UPSTREAM`), dafür `docker compose up -d gateway` neu starten.
  3. Im Tool: Avatar › **PDF Backend (Stirling-PDF)** → Adresse `/pdf` (über das Gateway auf Port 3080). Direkt ohne Gateway geht auch `http://<nas>:8081`, dann muss die Dashboard-Adresse in `STIRLING_CORS_ORIGINS` stehen. Die Adresse liegt nur im localStorage dieses Browsers (`pe-*`), nie in `config.json`.
  4. `STIRLING_LOGIN=true` schaltet den Login in Stirling ein; dann im Tool den API-Schlüssel eintragen (dieser Weg ist noch ungeprüft).
- **Stand:** Endpunkte, Fehlermeldungen, CORS und Gateway sind gegen Stirling-PDF 3.5.0 geprüft (DOCX/RTF umgewandelt, PKCS12 und PEM signiert, Signatur gültig). Ungeprüft: Login mit API-Schlüssel und HTTPS über `tailscale serve`. Details in `tools/pdf-editor/CLAUDE.md`.
- **Ohne Backend testen:** `/tools/pdf-editor/index.html?mock=1` (Beispielformular; Backend simuliert, Zustände `&state=empty|loading|offline`). Auf GitHub Pages läuft das Tool als Demo im Browser, die Backend-Funktionen sind dort aus.
- **Tests:** `node --test tools/pdf-editor/tests/*.test.mjs`, `NODE_PATH=$(npm root -g) node tools/pdf-editor/tests/e2e.mjs` und `NODE_PATH=$(npm root -g) node scripts/check-tools.mjs pdf-editor`.

---

## Mace Money (`tools/money/` + `money-api/`, Finanzübersicht)

Kontoauszüge mehrerer Konten einlesen, prüfen und speichern. **Alle sechs Stufen sind fertig** (Import, Übersicht, laufende Kosten, Auffälligkeiten, Konten und Freigabe, Anreicherung). Die direkte Bankanbindung (FinTS/PSD2) ist bewusst **nicht gebaut**, siehe unten (Stand: `tools/money/CLAUDE.md`).

- **Aufruf:** Karte „Money“ (deutsch „Finanzen“) in der Gruppe Home, Adresse `/tools/money/index.html`.
- **Übersicht:** Einnahmen und Ausgaben je Monat, Ausgaben nach Kategorie (Klick auf eine Kategorie zeigt die Buchungen) und Kontostandverlauf, je mit Tabellenansicht für Screenreader und zum Nachlesen der Werte. Filter nach Zeitraum, Konto, Kategorie und Suche (auf dem Handy in einem Bottom Sheet). Kategorien kommen aus einem eingebauten Regelwerk (deutsch und englisch) und aus eigenen Regeln: Kategorie einer Buchung ändern, „Für ähnliche Buchungen merken“, oder im Reiter „Kategorien“ eine Regel hinzufügen. Umbuchungen zwischen eigenen Konten (erkannt an der IBAN) zählen weder als Einnahme noch als Ausgabe. Rot bleibt Warnungen vorbehalten.
- **Wiederkehrend:** erkennt laufende Kosten (derselbe Empfänger, ähnlicher Betrag, gleichmäßiger Abstand: wöchentlich, monatlich, vierteljährlich, jährlich; mindestens drei Buchungen, jährliche zwei). Zeigt Betrag, Kosten pro Monat und Jahr, letzte und nächste erwartete Abbuchung, Preisänderungen und beendete Verträge, mit eigenem Filter nach Intervall und Status. Der Kündigungs-Hinweis ist nur ein Text, das Tool kündigt oder ändert nichts.
- **Hinweise (Auffälligkeiten):** in der Übersicht und über die Glocke im Tool-Header: ungewöhnlich hohe Buchung je Kategorie, mögliche Doppelabbuchung, Bankgebühren, Preiserhöhung bei laufenden Kosten, neue laufende Kosten, überzogenes Konto oder Kontostand unter den Fixkosten eines Monats. Jeder Hinweis erklärt kurz, warum er erscheint, und lässt sich mit „In Ordnung“ wegklicken (bei bearbeitbaren Konten für alle mit Zugriff gespeichert, bei nur lesbaren nur in diesem Browser). Die Glocke im Dashboard-Header kann Tool-Hinweise nicht anzeigen (sie speist sich aus dem Status der Dienstkarten), deshalb leben die Hinweise nur im Tool.
- **Mehrere Konten und Freigabe:** Konten lassen sich einzeln, mehrere oder alle auswählen (Filter in Übersicht, Buchungen und Wiederkehrend). Der Eigentümer gibt ein Konto an andere Home-Assistant-Benutzer frei, Rolle „Nur lesen“ oder „Bearbeiten“, sieht auf der Kontokarte, wer Zugriff hat, und kann Zugriff jederzeit entziehen. Die Rechte setzt das Backend durch (Fremde bekommen 404, Bearbeiter können weder freigeben noch umbenennen oder löschen). Eine Person erscheint in der Auswahl, sobald sie Mace Money einmal mit ihrem eigenen Home-Assistant-Konto geöffnet hat.
- **Import:** PDF-Kontoauszüge (Sparkasse und comdirect, je ein Parser), außerdem CSV und CAMT.053 als verlässlicher Weg. Die Dateien werden **im Browser gelesen und nie hochgeladen**; zum Backend gehen nur die fertigen Buchungen. Vor dem Speichern gibt es eine Vorschau mit Korrektur und eine Summenprüfung (Anfangssaldo + Buchungen = Endsaldo). Doppelte Buchungen werden erkannt, ein erneuter Import ändert nichts. Ein unbekanntes Layout ergibt eine klare Meldung statt falscher Zahlen.
- **Ehrlich zum Stand:** Die PDF- und CSV-Layouts von Sparkasse und comdirect sind aus öffentlichen Beschreibungen nachgebaut und **noch nicht gegen echte Auszüge geprüft**. Fällt ein echter Auszug durch, zeigt das Tool eine anonymisierte Layout-Diagnose (Ziffern → 9, Wörter → x), die man ohne Kontodaten weitergeben kann, um den Parser anzupassen. Die Summenprüfung fängt falsch gelesene Zeilen ab.
- **Anreichern (Stufe 6):** In der Buchungsliste öffnet die Büroklammer an einer Buchung eine Auswahl passender **Paperless-ngx**-Dokumente (Betrag, Datum, Korrespondent; mit Begründung) und verknüpft das gewählte; die Verknüpfung lässt sich öffnen und entfernen. Adresse und API-Token unter Profil › Paperless-ngx, nur im Browser (`mn-pl-*`); Paperless muss die Adresse des Dashboards per CORS erlauben (`PAPERLESS_CORS_ALLOWED_HOSTS`). Im Reiter Import ergänzt die Karte „PayPal und Amazon“ Buchungen um Händler und Artikel: PayPal-Aktivitäten-CSV oder Amazon-Bestellverlauf hineinziehen, Vorschau ansehen, „Vermerke ergänzen“. Zugeordnet wird nur, wenn der Buchungstext den Dienst nennt, der Betrag gleich ist und das Datum höchstens vier Tage abweicht; das Ergebnis steht im Vermerk der Buchung. Keine Zugangsdaten zu PayPal oder Amazon, es wird nichts abgerufen. **Ungeprüft:** Endpunkte und Antwortformate von Paperless sowie die Spalten der PayPal- und Amazon-Dateien stammen aus der Dokumentation, nicht aus echten Exporten; unbekannte Dateien werden mit Meldung abgelehnt.
- **Bankanbindung (FinTS/PSD2), Recherche, nichts gebaut:** FinTS erfordert ein bei der Deutschen Kreditwirtschaft registriertes Produkt (Product-ID; kostenlos für Entwickler, ob für ein privates Tool möglich ist offen) und TAN. comdirect bietet eine offizielle REST-API für den Eigengebrauch (Zugang im Konto aktivieren, OAuth-Zugangsdaten, pro Sitzung eine TAN). Für Sparkasse ist keine eigene Schnittstelle bekannt; Aggregatoren (GoCardless, Tink, finAPI u. a.) haben unklare Konditionen und geben Bankdaten an Dritte. Empfehlung: Dateiimport behalten, bei Bedarf zuerst die comdirect-API serverseitig anbinden und bei der Sparkasse nach FinTS für eigene Software fragen. Details und offene Punkte: `tools/money/CLAUDE.md`. Entscheidung beim Nutzer.
- **Ohne Backend testen:** `/tools/money/index.html?mock=1` (erfundene Beispielkonten; Zustände `&state=empty|loading|offline`). Auf GitHub Pages läuft diese Demo, dort wird nichts gespeichert.
- **Backend `money-api`:** eigener Container (Compose-Service `money-api`, Port 8789), Daten in `./money-data` (gitignored: `accounts/`, `backups/`, `trash/`, `users.json`, `changes.jsonl` ohne Inhalte). Anmeldung nur über Home Assistant (der eigene HA-Zugriffstoken des Nutzers, im Tool unter Profil › Verbindung, nur im Browser dieses Geräts); es gibt bewusst **kein Notfall-Passwort**. Rechte je Konto: Eigentümer, „bearbeiten“, „nur lesen“; Fremde bekommen 404. Konflikte bei gleichzeitigem Bearbeiten erkennt das Backend (Version) und meldet sie. Gelöschte Konten wandern in `trash/`, Backups täglich bis 90 Tage, danach monatlich.
- **Verschlüsselung im Ruhezustand (Empfehlung, nicht stillschweigend entschieden):** `./money-data` auf einen **verschlüsselten Synology-Freigabeordner** legen (DSM › Systemsteuerung › Freigegebener Ordner › Verschlüsselung). Den Schlüssel nicht auf dem NAS speichern (Schlüsselverwaltung: manuell beim Start einhängen oder auf einem USB-Stick). Backups liegen im selben Ordner und sind damit mit verschlüsselt; eine zusätzliche Kopie nur auf ebenfalls verschlüsselte Ziele (Hyper Backup mit Verschlüsselung). Ohne Schlüssel sind die Daten nicht lesbar, ein verlorener Schlüssel heißt: Daten weg. Der Schlüssel gehört deshalb zusätzlich in den Passwortmanager.
- **Einrichtung:** Block „Mace Money“ in `.env` ausfüllen (`MONEY_*`, siehe `.env.example`), `docker compose up -d money-api`. Im Tool unter Profil › Verbindung die Backend-Adresse (Standard `http://<Host>:8789`) und den HA-Zugriffstoken eintragen; beides nur im `localStorage` (`mn-*`), nie in `config.json`.
- **Tests:** `node --test tools/money/tests/import.test.mjs` (und `plan.test.mjs`, `enrich.test.mjs`, `i18n.test.mjs`), `node --test money-api/tests/rights.test.mjs`, `NODE_PATH=$(npm root -g) node tools/money/tests/e2e.mjs`, `NODE_PATH=$(npm root -g) node scripts/check-tools.mjs money`. Alle Testdaten und Test-PDFs sind selbst erzeugt, keine echten Kontodaten.

## Mace Guns (`tools/guns/` + `guns-api/`, Sportschießen)

Verwaltung und Auswertung fürs Sportschießen (BDS, derzeit 9 mm Pistole und .223 Büchse). **Stand: Stufe 1 (Bestand) fertig**; Termine, Auswertung und Zielscheiben folgen (Stand: `tools/guns/CLAUDE.md`).

- **Aufruf:** Karte „Guns“ (deutsch „Waffen“) in der Gruppe Lifestyle, Adresse `/tools/guns/index.html`. Die Karte ist **standardmäßig ausgeblendet** (auch in Browsern, die schon eine eigene Auswahl haben, einmalig) und lässt sich im Bearbeiten-Modus über das Auge einblenden. Sie steht **nie** in der öffentlichen Demo auf GitHub Pages.
- **Bestand:** Waffen (Hersteller, Modell, Kaliber, Art, Seriennummer, Erwerb, Erlaubnis-/WBK-Eintrag, Disziplinen, Notizen, Fotos), Zubehör je Waffe (Visier, Optik, Magazine, Schalldämpfer nur als Statusnotiz, Reinigungsset …), Munition (Kaliber, Hersteller, Geschoss, Gewicht, Los). Der Munitionsbestand ist **nie eine getippte Zahl**, sondern die Summe der Buchungen (Kauf, Verbrauch, Korrektur) mit Verlauf; „Zählen“ bucht die Differenz als Korrektur. Kosten je Schuss = gewichteter Durchschnitt der Käufe mit Preis.
- **Datenschutz:** Lagerort, Tresorcode oder -standort und Schlüsselverstecke werden nicht gespeichert (es gibt kein Feld dafür, unbekannte Felder verwirft das Backend; Notizen, die danach klingen, fragt das Tool vor dem Speichern noch einmal ab). Seriennummern sind in der Ansicht maskiert („Zeigen“ für 30 Sekunden). Waffenfotos werden im Browser auf 1600 px verkleinert und verlieren dabei EXIF/GPS; das Backend entfernt Metadaten noch einmal. **Zielscheibenfotos werden nie gespeichert oder hochgeladen**, nur die Trefferkoordinaten.
- **Benutzer:** feste Liste `GUNS_USERS` (z. B. `dennis:write,anna:read`). Leser sehen alles außer Seriennummern und Erlaubnis-Einträgen und können nichts ändern. Wer nicht auf der Liste steht, kommt nicht hinein; es gibt kein Notfall-Passwort.
- **Ohne Backend testen:** `/tools/guns/index.html?mock=1` (erfundene Beispieldaten; `&state=empty|loading|offline`, `&role=read` für die Leseansicht).
- **Backend `guns-api`:** eigener Container (Port 8791, über das Gateway auch unter `/guns-api`), Daten in `./guns-data` (gitignored: `book.json`, `files/` Waffenfotos unter ihrem Inhalts-Hash, `backups/` 7 Tage alle, dann täglich bis 90 Tage, danach monatlich, `changes.jsonl` ohne Inhalte). Konflikte beim gleichzeitigen Bearbeiten erkennt das Backend (Version). Eigener Container statt Collection in family-api: getrennte Rechte, Daten und Backups.
- **Verschlüsselung im Ruhezustand (entschieden 2026-12-10: nur Volume-Ebene):** `./guns-data` auf einen **verschlüsselten Synology-Freigabeordner** legen (DSM › Systemsteuerung › Freigegebener Ordner › Verschlüsselung), Schlüssel nicht auf dem NAS speichern, zusätzlich im Passwortmanager. Backups liegen im selben Ordner; weitere Kopien nur auf verschlüsselte Ziele (Hyper Backup mit Verschlüsselung).
- **Einrichtung:** Block „Mace Guns“ in `.env` ausfüllen (`GUNS_*`, siehe `.env.example`), `docker compose up -d guns-api gateway`. Im Tool unter Profil › Verbindung den eigenen HA-Zugriffstoken eintragen (die Adresse stimmt ohne Einstellung: per HTTPS `/guns-api`, sonst `http://<Host>:8791`); beides nur im `localStorage` (`gn-*`).
- **Tests:** `node --test tools/guns/tests/model.test.mjs tools/guns/tests/i18n.test.mjs`, `node --test guns-api/tests/server.test.mjs`, `node tools/guns/tests/e2e.mjs`, `NODE_PATH=$(npm root -g) node scripts/check-tools.mjs guns`. Alle Testdaten sind erfunden.

## Entwicklung mit Claude Code (kleiner Kontext, einheitlicher Stil)

- **Kontext:** Die Wurzel-`CLAUDE.md` ist kurz. Details stehen in `tools/<name>/CLAUDE.md` und `family-api/CLAUDE.md` und werden nur geladen, wenn dort gearbeitet wird. Pro Tool oder Aufgabe eine eigene Session starten; das Wissen steckt in diesen Dateien, nicht im Chat. Sie sind keine Geheimnisse, werden aber nicht auf die öffentliche Pages-Seite kopiert.
- **Einheitlicher Stil:** `tools/design/tokens.json` ist die einzige Quelle. `node scripts/sync-design.mjs --write` erzeugt `tokens.css` und gleicht `config/custom.css` an; danach das Design-System-Artifact nachziehen.
- **Prüfen:** `NODE_PATH=$(npm root -g) node scripts/check-tools.mjs --shots /tmp/shots` prüft alle Tools (nur Tokens statt fester Farben, kein Emoji/`alert`, Tokens synchron) und rendert sie hell/dunkel auf Desktop und Phone. `--static` läuft ohne Browser und auch als GitHub Action (`check.yml`).
- **Skills:** `/new-tool` (neues Tool bauen und ins Dashboard einhängen) und `/restyle-all` (Look überall ändern).

## Gemeinsame Module (`tools/shared/`)

`dom.js` (Elemente bauen), `net.js` (Adresse oder Pfad → http/ws, Mixed-Content-Prüfung), `prefs.js` (Sprache `np-lang`, Theme `theme-mode`), `popover.js` (Popover, Sheets, Toast; Präfix je Tool) und `profile.js` (Zeilen Dunkelmodus/Sprache im Profil). Family, Music Player und Meals binden sie relativ ein (`../../shared/…`). Änderungen dort betreffen alle Tools: danach alle drei mit `?mock=1` prüfen. Der Pages-Workflow kopiert den Ordner mit.

---

## Grenzen & Fallstricke

| Thema | Verhalten | Workaround |
|---|---|---|
| Login | Eingebauter Passwortschutz, **ohne Rate-Limit** | Nur im LAN bzw. über VPN nutzen. Kein Port-Forwarding und kein Tailscale Funnel auf Port 3000 |
| Fernzugriff | Funnel macht Dienste öffentlich | Für das Portal lieber FRITZ!Box-WireGuard nutzen oder Tailscale auf dem NAS (ohne Funnel) |
| `custom.css` | ist auch ohne Login öffentlich lesbar | keine URLs oder Secrets in die CSS-Datei |
| Fehlende `.env`-Variable | `{{HOMEPAGE_VAR_…}}` bleibt stehen und führt zu YAML-Fehlern (v. a. `widgets.yaml`) | Alle Variablen aus `.env.example` setzen, auch Dummy-Werte |
| DSM mit HTTPS (5001) | selbstsigniertes Zertifikat → Widget-Fehler | intern `http://…:5000` verwenden |
| DSM-Update | kann die Rechte auf `docker.sock` zurücksetzen | Wenn Container-Status leer ist, `docker compose logs dockerproxy` prüfen |
| HA-Ingress-Links | Add-on-Slugs können abweichen | HA → Add-ons → Add-on öffnen → Slug aus der URL übernehmen |
| HAOS | Homepage gehört **nicht** auf den Beelink | Supervisor verwaltet den Docker-Host, deshalb läuft Homepage auf dem NAS |
| Card-Bilder | `custom.js` fügt das Bild in jede Karte ein und liest dafür Homepages Seitenstruktur. Eigene Screenshots mit Zugangsdaten oder Tokens gehören nicht in `images/` (statische Dateien werden von Homepage vermutlich auch ohne Login ausgeliefert) | Screenshots vorher unkenntlich machen |
| Favoriten | Auswahl und Reihenfolge werden pro Browser/Gerät gespeichert (localStorage), nicht zwischen iPhone, iPad und PC synchronisiert | `defaultFavorites` in `custom.js` als gemeinsame Startauswahl pflegen |
| Umbenannter Service | Ein Favorit mit altem Namen verschwindet still aus der Leiste | Neu markieren oder `defaultFavorites` anpassen |
| Homepage-Updates | `custom.js` nutzt Homepage-Klassen/IDs (`li.service[data-name]`, `#information-widgets`, `#theme`) | Nach großen Updates kurz prüfen. Wenn etwas fehlt, ist der Rest von Homepage davon nicht betroffen |
| Standard-Theme | `custom.js` stellt beim ersten Laden einmalig auf den Standard (`defaultTheme`, aktuell hell) um, danach gilt dein Schalter im Profil-Menü. Ein Browser, der zuvor auf dark stand, wird dadurch einmal zurückgesetzt | Danach wieder auf dark schalten, die Wahl bleibt erhalten. Anderen Standard: `defaultTheme` ändern und `themeInitKey` hochzählen |
| Drag & Drop | Touch zieht nur im Bearbeiten-Modus, ein Auto-Scroll am Bildschirmrand fehlt | Bei vielen Favoriten Karten in zwei Schritten verschieben oder Alt + Pfeiltasten nutzen |
| Allowed Hosts | Aufruf über eine andere IP/einen anderen Hostnamen → „Host validation failed“ | Exakten Host aus den Logs in `HOMEPAGE_ALLOWED_HOSTS` übernehmen |
| Music Player über HTTPS | Läuft das Dashboard per HTTPS, blockiert der Browser unverschlüsselte Verbindungen (`ws://`, `http://`) zu Music Assistant und Home Assistant | Beide ebenfalls per HTTPS erreichbar machen (siehe „Von unterwegs per HTTPS“) oder das Dashboard im LAN per HTTP öffnen |
| Sterne ohne Home Assistant | Ohne HA-Verbindung bleiben Bewertungen im jeweiligen Browser | Im Player unter Avatar → Verbindung das eigene HA-Token eintragen |
| Music Player „nicht erreichbar“ | Falsche URL, Server aus oder Token abgelehnt | Banner zeigt den Grund. URL/Token unter Avatar → Verbindung prüfen; der Player verbindet sich selbst neu |
| Mace Family „Familienserver nicht erreichbar“ | Container läuft nicht, Port falsch oder Adresse im Tool falsch | `docker compose logs family-api`; Adresse unter Avatar → Verbindung prüfen |
| Mace Family „Nicht angemeldet“ / 403 | HA-Token falsch, HA-Benutzer nicht in `FAMILY_HA_USERS`, Dashboard-Adresse fehlt in `FAMILY_ALLOWED_ORIGINS` | Token neu anlegen; `.env` ergänzen und `docker compose up -d` |
| Mace Family speichert nicht (500, „EACCES“) | `family-data` gehört nicht dem PUID-Benutzer | Ordner mit dem richtigen Benutzer anlegen bzw. `chown` |
| Mace Meals „Meals Server Unreachable“ | Container `meals-api` läuft nicht, Port 8788 falsch oder Adresse im Tool falsch | `docker compose logs meals-api`; Adresse unter Avatar → Verbindung prüfen |
| Mace Meals „Nicht angemeldet“ / 403 | HA-Token falsch, Benutzer nicht in `MEALS_HA_USERS`, Dashboard-Adresse fehlt in `MEALS_ALLOWED_ORIGINS` | `.env` ergänzen und `docker compose up -d` |
