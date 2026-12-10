#!/usr/bin/env python3
"""Baut die öffentliche Demo des Dashboards (GitHub Pages) aus config/*.yaml, custom.css und custom.js.

Homepage selbst braucht einen Server (Docker) und echte Daten (Home Assistant usw.). Diese Demo
setzt die Karten aus services.yaml/bookmarks.yaml mit Beispielwerten in dasselbe DOM, das
Homepage rendert, und lädt unverändert custom.css/custom.js. So sieht die Seite aus wie das
echte Dashboard, enthält aber keine URLs, Tokens oder Live-Werte.

Aufruf: python3 scripts/build-demo.py <Zielordner>   (benötigt PyYAML)
Schreibt <Zielordner>/index.html; images/ und tools/ kopiert der Workflow dazu.
"""
import re, yaml, html, pathlib, sys
R = pathlib.Path(__file__).resolve().parent.parent
def load(name):
    t = re.sub(r'\{\{[^}]*\}\}', 'x', (R/'config'/name).read_text())
    return yaml.safe_load(t)
services = load('services.yaml') or []; bookmarks = load('bookmarks.yaml') or []
SAMPLE = {
 ('Smart Home','Home'):'2', ('Smart Home','Lights on'):'5', ('Smart Home','Updates'):'1', ('Smart Home','Core'):'2026.11.3',
 ('Smart Home Code','Version'):'5.3.0', ('Smart Home Code','Update'):'No',
 ('Remote Access','Version'):'1.80.0', ('Remote Access','Update'):'No',
 ('Music Player','Playing'):'1', ('Music Player','Paused'):'0', ('Music Player','Players'):'6',
 ('Family Tree','People'):'148', ('Family Tree','Families'):'52', ('Family Tree','Files'):'311',
 ('Meals','Recipes'):'86', ('Meals','Planned'):'4', ('Meals','To buy'):'12',
 ('Money','Accounts'):'3', ('Money','Bookings'):'1240', ('Money','Latest'):'Dec 5',
 ('Games','Titles'):'2061', ('Games','Hours'):'13780', ('Games','Free now'):'2', ('Games','New'):'1',
}
FRITZ = [('Status','Connected'),('Uptime','12d'),('Down','38 Mbit/s'),('Up','6 Mbit/s')]
DOT = {'Smart Home':'ok','Internet':'ok','FRITZ!Repeater 3000 AX':'warn'}
e = html.escape
def href_of(h):
    # Demo ohne echte Adressen: nur die eigenen Tools (relativ) und öffentliche Doku-Links bleiben Links
    h = h or ''
    if h.startswith(('/tools/family/', '/tools/meals/', '/tools/music-player/', '/tools/library/', '/tools/status/', '/tools/health/', '/tools/pdf-editor/', '/tools/money/', '/tools/guns/', '/tools/home/')): return h[1:]   # diese Tools stehen auf der Seite (Music Player, Library, Status, Health und Guns mit Beispieldaten; PDF Editor im Browser-Modus ohne Backend; Money nur mit selbst erzeugten Beispieldaten; Smart Home = Mace Home nur mit dem selbst gezeichneten Beispielhaus und Mock-HA)
    if h.startswith('https://gethomepage.dev'): return h
    return '#'
def card(name, c):
    kp = []
    w = c.get('widget') or {}
    if w.get('type') == 'fritzbox': kp = FRITZ
    for it in (w.get('custom') or []) + (w.get('mappings') or []):   # homeassistant bzw. customapi
        lab = it['label']; kp.append((lab, SAMPLE.get((name, lab), '–')))
    dot = DOT.get(name)
    tags = f'<div class="service-tags"><div class="service-tag"><div class="w-3 h-3 rounded-full {"bg-emerald-500" if dot=="ok" else "bg-orange-400"}"></div></div></div>' if dot else ''
    blocks = ''.join(f'<div class="service-block"><div class="service-block-value">{e(v)}</div><div class="service-block-label">{e(l)}</div></div>' for l, v in kp)
    cont = f'<div class="service-container">{blocks}</div>' if blocks else ''
    # Karte ohne href in services.yaml: kein Link (wie in Homepage) → custom.js setzt den Platzhalter-Marker
    tag, attr = ('a', f' href="{href_of(c.get("href"))}"') if c.get('href') else ('div', '')
    return f'''<li class="service" data-name="{e(name)}"><div class="service-card"><div class="service-title"><{tag} class="service-title-link"{attr}><div class="service-icon"><img alt="" src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=="></div><div class="service-title-text"><div class="service-name">{e(name)}</div><div class="service-description">{e(c.get("description",""))}</div></div></{tag}>{tags}</div>{cont}</div></li>'''
# Karten, die nie in der öffentlichen Demo stehen dürfen (sensible eigene Tools: Mace Guns)
SKIP = set()   # Guns steht seit 2026-12-10 auf Dennis' Wunsch mit erfundenen Beispieldaten in der Demo
groups = ''
for g in services:
    gname = list(g)[0]
    lis = ''.join(card(list(c)[0], list(c.values())[0]) for c in g[gname] if list(c)[0] not in SKIP)
    groups += f'<div class="services-group"><div class="service-group-head"><h2 class="service-group-name">{e(gname)}</h2></div><ul class="services-list">{lis}</ul></div>'
bm = ''
for g in bookmarks:
    gname = list(g)[0]; lis = ''
    for b in g[gname]:
        n = list(b)[0]; d = b[n][0]
        lis += f'<li class="bookmark" data-name="{e(n)}"><a href="{href_of(b[n][0].get('href'))}"><div class="bookmark-icon"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/></svg></div><div class="bookmark-text"><div class="bookmark-name">{e(n)}</div>' + (f'<div class="bookmark-description">{e(d["description"])}</div>' if d.get('description') else '') + '</div></a></li>'
    bm += f'<div class="bookmark-group"><div class="service-group-head"><h2 class="bookmark-group-name">{e(gname)}</h2></div><ul class="bookmark-list">{lis}</ul></div>'

css = (R/'config/custom.css').read_text() + '''
.demo-note { position: fixed; right: 12px; bottom: 24px; z-index: 50; padding: 5px 11px; border-radius: 999px;
  font: 600 11px/1 "Inter", sans-serif; letter-spacing: .02em; color: var(--text-2); background: var(--surface, #fff);
  box-shadow: inset 0 0 0 1px var(--line); pointer-events: none; }
'''
js = (R/'config/custom.js').read_text()
js, n = re.subn(r'greetingName: "[^"]*"', 'greetingName: "Guest"', js)
assert n == 1, 'greetingName nicht gefunden'   # kein echter Name auf der öffentlichen Seite
# in der Demo ist Guns sichtbar (im echten Dashboard standardmäßig ausgeblendet)
js, n = re.subn(r'defaultHidden: \[[^\]]*\]', 'defaultHidden: []', js)
assert n == 1, 'defaultHidden nicht gefunden'
base_css = '''
  /* ── Nachbau der Homepage-Grundlayouts (Tailwind), damit custom.css wie im echten Dashboard greift ── */
  *, ::before, ::after { box-sizing: border-box; }   /* Tailwind-Preflight wie in Homepage */
  html { font-size: 16px; }
  body { margin: 0; }
  #page_wrapper { min-height: 100vh; }
  #inner_wrapper { max-width: 1536px; margin: 0 auto; box-sizing: border-box; padding: 32px max(16px, env(safe-area-inset-left, 0px)) 64px; display: flex; flex-direction: column; gap: 8px; }
  #information-widgets { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 8px 16px; font-size: 14px; font-weight: 600; }
  .information-widget-datetime { font-weight: 600; }
  .widget-inner { display: flex; flex-direction: row; align-items: center; justify-content: flex-end; }
  .widget-inner-icon { display: flex; flex-direction: column; align-items: center; }
  .information-widget-icon { width: 40px; height: 40px; color: var(--text); }
  .widget-inner-text { display: flex; flex-direction: column; margin-left: 12px; text-align: left; }
  .primary-text { font-size: 14px; } .secondary-text { font-size: 12px; font-weight: 400; }
  .information-widget-search input { width: 240px; box-sizing: border-box; padding: 8px 16px; font: 400 14px Inter, sans-serif; }
  .services-group, .bookmark-group { padding: 0 GPADpx; margin-top: 20px; }
  .service-group-head { margin-bottom: 12px; }
  .service-group-name, .bookmark-group-name { margin: 0; }
  .services-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 12px; grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .bookmark-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 12px; grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .service { min-width: 0; display: flex; }
  .service-card { position: relative; box-sizing: border-box; }
  .service-title { display: block; }
  .service-title-link { display: block; text-decoration: none; color: inherit; }
  .service-tags { position: absolute; display: flex; z-index: 5; }
  .service-tag { display: flex; }
  .w-3 { width: 12px; } .h-3 { height: 12px; } .rounded-full { border-radius: 50%; }
  .bg-emerald-500 { background: #10b981; } .bg-orange-400 { background: #fb923c; }
  .service-container { display: flex; }
  .service-block { flex: 1 1 0; min-width: 0; text-align: center; box-sizing: border-box; }
  .bookmark a { display: flex; align-items: center; overflow: hidden; text-decoration: none; }
  .bookmark-icon { display: grid; place-items: center; width: 48px; align-self: stretch; flex: none; color: var(--accent-text); }
  .bookmark-text { padding: 10px 14px; min-width: 0; }
  #footer { display: none; }
  @media (max-width: 900px) { .services-list { grid-template-columns: repeat(2, minmax(0, 1fr)); } .bookmark-list { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  @media (max-width: 640px) { #inner_wrapper { padding-top: 16px; } .services-list, .bookmark-list { grid-template-columns: minmax(0, 1fr); } #information-widgets { flex-wrap: wrap; } .information-widget-search { width: 100%; } .information-widget-search input { width: 100%; } .services-group, .bookmark-group { padding: 0 4px; } }
'''
boot = '''
  // Stand-in für Homepages Theme-Wechsel (Klasse "dark" am <html>, Wahl in localStorage "theme-mode")
  (function () {
    var h = document.documentElement; h.classList.add('theme-slate');
    try { if (localStorage.getItem('theme-mode') === 'dark') h.classList.add('dark'); } catch (e) {}
    window.addEventListener('DOMContentLoaded', function () {
      var svg = document.querySelector('#theme svg');
      svg.addEventListener('click', function () {
        var d = h.classList.toggle('dark');
        try { localStorage.setItem('theme-mode', d ? 'dark' : 'light'); } catch (e) {}
      });
    });
    window.NP_IMAGE_BASE = 'images/tiles/'; window.NP_LOGO = 'images/logo.png'; window.NP_VOCAB = 'images/vocab/words.json';
  })();
'''
page = f'''<!doctype html>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Mace Toolbox</title>
<meta name="robots" content="noindex, nofollow">
<meta name="claude:viewport-fit-sides" content="cover">
<style>
{css}
{base_css}
</style>
<div id="page_wrapper"><div id="inner_wrapper">
 <div id="information-widgets"><div class="information-widget-datetime">Wednesday, 2 December · 13:19</div><div class="information-widget-openmeteo widget-container"><div class="widget-inner"><div class="widget-inner-icon"><svg class="information-widget-icon" viewBox="0 0 30 30" fill="currentColor" aria-hidden="true"><path d="M9 3.5a.9.9 0 0 1 1.8 0v1.6a.9.9 0 0 1-1.8 0zM2.6 9.9a.9.9 0 0 1 0-1.8h1.6a.9.9 0 0 1 0 1.8zM4.3 4.3a.9.9 0 0 1 1.3 0l1.1 1.1a.9.9 0 0 1-1.3 1.3L4.3 5.6a.9.9 0 0 1 0-1.3zM14 5.4l1.1-1.1a.9.9 0 1 1 1.3 1.3l-1.1 1.1A.9.9 0 0 1 14 5.4zM6.4 11.7A4.6 4.6 0 0 1 14 9.4a7 7 0 0 1 1.9.5 5.7 5.7 0 0 0-3.2-.9 5.8 5.8 0 0 0-5.3 3.4zM13.5 11a5.8 5.8 0 0 1 5.6 4.3 4.6 4.6 0 0 1 .5 9.2H10.5a4.6 4.6 0 0 1-.9-9.1 5.8 5.8 0 0 1 3.9-4.4z"/></svg></div><div class="widget-inner-text"><span class="primary-text">4 °C</span><span class="secondary-text">Partly Cloudy</span></div></div></div></div>
 <div id="services">{groups}</div>
 <div id="bookmarks">{bm}</div>
 <div id="footer"><div id="theme"><svg class="cursor-pointer" width="16" height="16"></svg></div></div>
</div></div>
<script>{boot}</script>
<script>{js}</script>
<div class="demo-note">Demo · sample data</div>
'''
import os
page = page.replace('GPADpx', os.environ.get('GPAD','16')+'px')
out = pathlib.Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
(out/'index.html').write_text(page)
print(len(page))
