// UI text is English; German comes from this dictionary (exact English → German),
// the same approach as I18N.de in config/custom.js. Language and theme are shared
// with the dashboard through its localStorage keys (np-lang, theme-mode).

const DE = {
  "Music": "Musik",
  "Back to dashboard": "Zurück zum Dashboard",
  "Profile: dark mode and language": "Profil: Dunkelmodus und Sprache",
  "Dark mode": "Dunkelmodus",
  "Language": "Sprache",
  "Connection": "Verbindung",
  "Music Assistant URL": "Music-Assistant-URL",
  "Access token": "Zugriffstoken",
  "Save and connect": "Speichern und verbinden",
  "Stored only in this browser.": "Wird nur in diesem Browser gespeichert.",
  "Sample library (mock)": "Beispielbibliothek (Mock)",
  "Song lists": "Titellisten",
  "Playback": "Wiedergabe",
  "List": "Liste",
  "View": "Ansicht",
  "Group by": "Gruppieren nach",
  "Tracks": "Titel",
  "Artists": "Interpreten",
  "Albums": "Alben",
  "Genres": "Genres",
  "Playlists": "Playlists",
  "Results": "Ergebnisse",
  "Search title, artist, album": "Titel, Interpret, Album suchen",
  "Search": "Suche",
  "Close search": "Suche schließen",
  "Choose columns": "Spalten auswählen",
  "Columns": "Spalten",
  "Reset to default": "Standard wiederherstellen",
  "Filters": "Filter",
  "Filters, {n} active": "Filter, {n} aktiv",
  "Artist": "Interpret",
  "Album": "Album",
  "Genre": "Genre",
  "Year": "Jahr",
  "Title": "Titel",
  "Length": "Länge",
  "Rating": "Bewertung",
  "Lyrics": "Liedtext",
  "Yes": "Ja",
  "No": "Nein",
  "Filter by {name}": "Nach {name} filtern",
  "Filter values": "Werte filtern",
  "Clear": "Leeren",
  "Clear all": "Alle entfernen",
  "Done": "Fertig",
  "Remove filter {name}": "Filter {name} entfernen",
  "No matches": "Keine Treffer",
  "Load more": "Mehr laden",
  "Loading…": "Lädt …",
  "Loading library": "Bibliothek wird geladen",
  "Your library is empty": "Deine Bibliothek ist leer",
  "Add a music provider in Music Assistant, let it sync, then reload this page.": "Füge in Music Assistant einen Musikanbieter hinzu, lass ihn synchronisieren und lade die Seite neu.",
  "Nothing matches these filters": "Nichts passt zu diesen Filtern",
  "Change the search or remove a filter.": "Ändere die Suche oder entferne einen Filter.",
  "Reload": "Neu laden",
  "Add to playlist": "Zur Playlist hinzufügen",
  "Add {title} to playlist": "{title} zur Playlist hinzufügen",
  "Current playlist": "Aktuelle Wiedergabeliste",
  "Add to {name}": "Zu {name} hinzufügen",
  "Remove from {name}": "Aus {name} entfernen",
  "New playlist…": "Neue Playlist …",
  "New playlist": "Neue Playlist",
  "Playlist name": "Name der Playlist",
  "Create": "Erstellen",
  "Cancel": "Abbrechen",
  "Create playlist from this track": "Playlist aus diesem Titel erstellen",
  "Same artist": "Gleicher Interpret",
  "Same genre": "Gleiches Genre",
  "Same year": "Gleiches Jahr",
  "Playlist": "Wiedergabeliste",
  "Playlist actions": "Playlist-Aktionen",
  "Playlist is empty.": "Die Wiedergabeliste ist leer.",
  "Double-click a track or use Add to playlist.": "Doppelklicke einen Titel oder nutze „Zur Playlist hinzufügen“.",
  "Rename playlist": "Playlist umbenennen",
  "Shuffle": "Zufallswiedergabe",
  "Repeat: off": "Wiederholen: aus",
  "Repeat: all": "Wiederholen: alle",
  "Repeat: one track": "Wiederholen: ein Titel",
  "Save playlist": "Playlist speichern",
  "Clear playlist": "Wiedergabeliste leeren",
  "Clear this playlist?": "Diese Wiedergabeliste leeren?",
  "Saved as {name}.": "Als {name} gespeichert.",
  "{n} tracks": "{n} Titel",
  "{n} track": "{n} Titel",
  "{n} min": "{n} Min.",
  "Drag to reorder, Alt+arrow keys to move": "Ziehen zum Sortieren, Alt+Pfeiltasten zum Verschieben",
  "Remove {title} from playlist": "{title} aus der Wiedergabeliste entfernen",
  "Now playing": "Läuft gerade",
  "Rate": "Bewerten",
  "Rate this track": "Diesen Titel bewerten",
  "{n} star": "{n} Stern",
  "{n} stars": "{n} Sterne",
  "Favorite": "Favorit",
  "Favorite in Music Assistant": "Favorit in Music Assistant",
  "Favorite syncs with Music Assistant. Stars are kept in this browser.": "Favoriten werden mit Music Assistant synchronisiert. Sterne bleiben in diesem Browser.",
  "Favorite syncs with Music Assistant. Stars are saved to your Home Assistant user and appear on all your devices.": "Favoriten werden mit Music Assistant synchronisiert. Sterne werden in deinem Home-Assistant-Benutzer gespeichert und erscheinen auf allen deinen Geräten.",
  "Expand playlist": "Wiedergabeliste vergrößern",
  "Collapse playlist": "Wiedergabeliste verkleinern",
  "Connection blocked": "Verbindung blockiert",
  "This page uses HTTPS, so the browser blocks an http address. Use an https address for Music Assistant.": "Diese Seite nutzt HTTPS, deshalb blockiert der Browser eine http-Adresse. Trage für Music Assistant eine https-Adresse ein.",
  "Server URL": "Server-URL",
  "Your access token": "Dein Zugriffstoken",
  "Signed in as {name}": "Angemeldet als {name}",
  "Not connected: {msg}": "Nicht verbunden: {msg}",
  "Connecting…": "Verbinde …",
  "Optional: avatar and ratings on all your devices.": "Optional: Avatar und Bewertungen auf allen deinen Geräten.",
  "Track info": "Titelinfo",
  "Close": "Schließen",
  "Fullscreen": "Vollbild",
  "Exit fullscreen": "Vollbild beenden",
  "Press Esc to exit": "Esc beendet das Vollbild",
  "Synced lyrics": "Synchronisierter Liedtext",
  "No lyrics available": "Kein Liedtext verfügbar",
  "Format": "Format",
  "Bitrate": "Bitrate",
  "Source": "Quelle",
  "Seek": "Position",
  "Volume": "Lautstärke",
  "{name} volume": "Lautstärke {name}",
  "Previous track": "Vorheriger Titel",
  "Next track": "Nächster Titel",
  "Play": "Abspielen",
  "Pause": "Pause",
  "Nothing playing": "Es läuft nichts",
  "Pick a track to start": "Wähle einen Titel zum Starten",
  "No cover art": "Kein Cover",
  "Cover: {name}": "Cover: {name}",
  "Output": "Ausgabe",
  "Selected": "Ausgewählt",
  "Playing": "Spielt",
  "Paused": "Pausiert",
  "Idle": "Bereit",
  "Unavailable": "Nicht verfügbar",
  "No players found": "Keine Player gefunden",
  "Source: {name}": "Quelle: {name}",
  "All providers": "Alle Anbieter",
  "All sources": "Alle Quellen",
  "Music Assistant unreachable": "Music Assistant nicht erreichbar",
  "Showing the last known library. Reconnecting in {n} s (attempt {a}).": "Zeigt den letzten bekannten Stand. Neuer Versuch in {n} s (Versuch {a}).",
  "Reconnecting…": "Verbinde neu …",
  "Retry now": "Jetzt erneut versuchen",
  "Connecting to Music Assistant…": "Verbinde mit Music Assistant …",
  "Offline · last update {time}": "Offline · letzte Aktualisierung {time}",
  "Music Assistant is not set up": "Music Assistant ist nicht eingerichtet",
  "Enter the server URL and an access token under Profile › Connection.": "Trage unter Profil › Verbindung die Server-URL und ein Zugriffstoken ein.",
  "Set up connection": "Verbindung einrichten",
  "The access token was rejected": "Das Zugriffstoken wurde abgelehnt",
  "Create a new long-lived token in Music Assistant and enter it under Profile › Connection.": "Erstelle in Music Assistant ein neues langlebiges Token und trage es unter Profil › Verbindung ein.",
  "Music Assistant · {n} tracks": "Music Assistant · {n} Titel",
  "Something went wrong: {msg}": "Etwas ist schiefgelaufen: {msg}",
  "Added to {name}.": "Zu {name} hinzugefügt.",
  "Removed from {name}.": "Aus {name} entfernt.",
  "Playlist {name} created.": "Playlist {name} erstellt.",
  "Collapse {name}": "{name} einklappen",
  "Expand {name}": "{name} ausklappen",
  "Keyboard: arrows move, Enter plays, A adds to playlist, left/right collapse groups.": "Tastatur: Pfeile bewegen, Enter spielt, A fügt zur Playlist hinzu, links/rechts klappt Gruppen ein und aus.",
};

const DICTS = { de: DE };
let lang = "en";

export function initLang() {
  try { lang = localStorage.getItem("np-lang") === "de" ? "de" : "en"; } catch { lang = "en"; }
  document.documentElement.lang = lang;
  return lang;
}
export function getLang() { return lang; }
export function setLang(l) {
  lang = l === "de" ? "de" : "en";
  try { localStorage.setItem("np-lang", lang); } catch { /* private mode */ }
  document.documentElement.lang = lang;
}

/** Translate an exact English string and fill {placeholders}. */
export function t(en, vars) {
  let s = (DICTS[lang] && DICTS[lang][en]) || en;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

/** Plural helper for "{n} tracks". */
export function tn(n, one, many) { return t(n === 1 ? one : many, { n: n.toLocaleString(lang === "de" ? "de-DE" : "en-US") }); }

// Theme: Homepage stores "theme-mode" ("dark" | "light"); light is the default.
export function initTheme() {
  let mode = "light";
  try { mode = localStorage.getItem("theme-mode") === "dark" ? "dark" : "light"; } catch { /* ignore */ }
  applyTheme(mode);
  return mode;
}
export function applyTheme(mode) {
  document.documentElement.dataset.theme = mode;
  document.documentElement.classList.toggle("dark", mode === "dark");
}
export function setTheme(mode) {
  applyTheme(mode);
  try { localStorage.setItem("theme-mode", mode); } catch { /* ignore */ }
}
