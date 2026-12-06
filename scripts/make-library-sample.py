#!/usr/bin/env python3
"""Erzeugt eine kleine Beispiel-Bibliothek für Komga (Mace Library), ohne urheberrechtlich geschützte Inhalte.

    python3 scripts/make-library-sample.py [ZIEL]      # Standard: ./library-sample (gitignored)

Ergebnis (zwei Ordner = zwei Komga-Bibliotheken):
    ZIEL/comics/  Starfall Patrol (3 CBZ, Seiten mit verschiedenen Seitenverhältnissen),
                  Moon Garden (Manga, rechts nach links), Long Road (Webtoon, lange Streifen)
    ZIEL/ebooks/  Harbor Lights (umfließendes Text-EPUB mit Inhaltsverzeichnis),
                  Atlas of Small Things (Fixed-Layout-EPUB, Bildband),
                  Field Notes Magazine (2 PDF-Hefte)
Braucht nur Pillow (pip install pillow). Alle Bilder sind generierte Flächen und Formen.
"""
import io
import random
import sys
import zipfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

OUT = Path(sys.argv[1] if len(sys.argv) > 1 else "library-sample")


def font(size):
    for name in ("DejaVuSans-Bold.ttf", "Arial Bold.ttf", "arialbd.ttf"):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            pass
    return ImageFont.load_default()


def page(w, h, seed, label, hue=(40, 70, 120)):
    """A comic-like page: tinted background, a few panels with shapes, a caption."""
    rnd = random.Random(seed)
    img = Image.new("RGB", (w, h), (245, 240, 230))
    d = ImageDraw.Draw(img)
    m = max(12, w // 40)
    rows = rnd.choice([2, 3]) if h >= w else 1
    cols = 1 if h >= w * 1.6 else rnd.choice([1, 2]) if h >= w else 3
    ph = (h - m * (rows + 1)) // rows
    pw = (w - m * (cols + 1)) // cols
    for r in range(rows):
        for c in range(cols):
            x0, y0 = m + c * (pw + m), m + r * (ph + m)
            base = tuple(min(255, max(0, v + rnd.randint(-40, 40))) for v in hue)
            d.rectangle([x0, y0, x0 + pw, y0 + ph], fill=base, outline=(20, 20, 20), width=max(3, w // 200))
            for _ in range(3):
                cx, cy = x0 + rnd.randint(0, pw), y0 + rnd.randint(0, ph)
                rad = rnd.randint(max(8, pw // 12), max(10, pw // 4))
                col = tuple(min(255, v + rnd.randint(30, 110)) for v in base)
                d.ellipse([cx - rad, cy - rad, cx + rad, cy + rad], fill=col)
    f = font(max(18, w // 16))
    d.text((w // 2, h - m * 2), label, fill=(20, 20, 20), font=f, anchor="ms",
           stroke_width=3, stroke_fill=(250, 250, 250))
    return img


def jpg(img, q=78):
    b = io.BytesIO()
    img.save(b, "JPEG", quality=q)
    return b.getvalue()


def comic_info(**kv):
    body = "".join(f"  <{k}>{v}</{k}>\n" for k, v in kv.items())
    return ('<?xml version="1.0" encoding="utf-8"?>\n<ComicInfo xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">\n'
            f"{body}</ComicInfo>\n").encode()


def cbz(path, pages, info):
    path.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(path, "w", zipfile.ZIP_STORED) as z:
        z.writestr("ComicInfo.xml", comic_info(**info))
        for i, img in enumerate(pages, 1):
            z.writestr(f"{i:03d}.jpg", jpg(img))


def comics():
    # Starfall Patrol: mixed aspect ratios (portrait, a wide double spread, a square splash).
    for n in (1, 2, 3):
        sizes = [(800, 1200)] * 3 + [(1600, 1200), (800, 1200), (1000, 1000), (800, 1200), (760, 1240)]
        pages = [page(w, h, n * 100 + i, f"Starfall {n} · p{i + 1}") for i, (w, h) in enumerate(sizes)]
        cbz(OUT / "comics" / "Starfall Patrol" / f"Starfall Patrol {n:03d}.cbz", pages, dict(
            Series="Starfall Patrol", Number=n, Title=f"Signal {n}", Year=2019 + n, Month=4,
            Publisher="Northwind Press", Genre="Science Fiction, Adventure", Tags="space, crew",
            LanguageISO="en", AgeRating="Teen", Summary="A small crew patrols the outer belt.", Manga="No"))
    # Moon Garden: manga, read right to left.
    for n in (1, 2):
        pages = [page(720, 1080, 900 + n * 50 + i, f"Moon {n} · p{i + 1}", hue=(90, 60, 110)) for i in range(10)]
        cbz(OUT / "comics" / "Moon Garden" / f"Moon Garden v{n:02d}.cbz", pages, dict(
            Series="Moon Garden", Number=n, Year=2021, Publisher="Lantern Books", Genre="Fantasy, Slice of Life",
            Tags="manga", LanguageISO="ja", AgeRating="Everyone", Manga="YesAndRightToLeft"))
    # Long Road: webtoon, tall strips.
    pages = [page(800, 3200, 7000 + i, f"Long Road · strip {i + 1}", hue=(30, 90, 80)) for i in range(6)]
    cbz(OUT / "comics" / "Long Road" / "Long Road 001.cbz", pages, dict(
        Series="Long Road", Number=1, Year=2023, Publisher="Scroll House", Genre="Drama",
        LanguageISO="ko", Format="Webtoon", Manga="No"))


CH_TEXT = [
    "The ferry left at six, as it always did, and the harbor lights went out one by one behind it.",
    "Mira counted the buoys. Seven red, six green, and one that had never had a color at all.",
    "On the far shore the town was still asleep, its windows dark and its gulls already loud.",
]


def epub_text(path):
    chapters = []
    for c in range(1, 4):
        paras = "\n".join(f"<p>{CH_TEXT[(c + i) % 3]} ({c}.{i + 1})</p>" for i in range(40))
        chapters.append((f"ch{c}.xhtml", f"Chapter {c}",
                         f'<?xml version="1.0" encoding="utf-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Chapter {c}</title>'
                         f'<link rel="stylesheet" href="style.css"/></head><body><h1>Chapter {c}</h1>\n{paras}</body></html>'))
    nav = "".join(f'<li><a href="{f}">{t}</a></li>' for f, t, _ in chapters)
    files = {
        "OEBPS/nav.xhtml": f'<?xml version="1.0" encoding="utf-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head><body><nav epub:type="toc"><ol>{nav}</ol></nav></body></html>',
        "OEBPS/style.css": "body{font-family:serif;line-height:1.5} h1{font-size:1.4em}",
    }
    for f, _, x in chapters:
        files[f"OEBPS/{f}"] = x
    manifest = "".join(f'<item id="c{i}" href="{f}" media-type="application/xhtml+xml"/>' for i, (f, _, _) in enumerate(chapters))
    spine = "".join(f'<itemref idref="c{i}"/>' for i in range(len(chapters)))
    opf = ('<?xml version="1.0" encoding="utf-8"?>\n<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">'
           '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:uuid:harbor-lights-sample</dc:identifier>'
           '<dc:title>Harbor Lights</dc:title><dc:creator>A. Sample</dc:creator><dc:language>en</dc:language>'
           '<dc:publisher>Quiet Shelf</dc:publisher><dc:date>2020-05-01</dc:date><meta property="dcterms:modified">2026-01-01T00:00:00Z</meta></metadata>'
           f'<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>'
           f'<item id="css" href="style.css" media-type="text/css"/>{manifest}</manifest><spine>{spine}</spine></package>')
    write_epub(path, opf, files)


def epub_fixed(path):
    files, items, spine = {}, [], []
    for i in range(1, 9):
        w, h = (1200, 900) if i % 3 == 0 else (900, 1200)
        files[f"OEBPS/img/p{i}.jpg"] = jpg(page(w, h, 5000 + i, f"Atlas · plate {i}", hue=(60, 110, 90)))
        files[f"OEBPS/p{i}.xhtml"] = (f'<?xml version="1.0" encoding="utf-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Plate {i}</title>'
                                      f'<meta name="viewport" content="width={w}, height={h}"/></head><body style="margin:0">'
                                      f'<img src="img/p{i}.jpg" width="{w}" height="{h}" alt="Plate {i}"/></body></html>')
        items.append(f'<item id="p{i}" href="p{i}.xhtml" media-type="application/xhtml+xml"/><item id="i{i}" href="img/p{i}.jpg" media-type="image/jpeg"{" properties=\"cover-image\"" if i == 1 else ""}/>')
        spine.append(f'<itemref idref="p{i}"/>')
    files["OEBPS/nav.xhtml"] = '<?xml version="1.0" encoding="utf-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head><body><nav epub:type="toc"><ol><li><a href="p1.xhtml">Plates</a></li></ol></nav></body></html>'
    opf = ('<?xml version="1.0" encoding="utf-8"?>\n<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">'
           '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:uuid:atlas-sample</dc:identifier>'
           '<dc:title>Atlas of Small Things</dc:title><dc:creator>B. Sample</dc:creator><dc:language>en</dc:language>'
           '<meta property="rendition:layout">pre-paginated</meta><meta property="dcterms:modified">2026-01-01T00:00:00Z</meta></metadata>'
           f'<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>{"".join(items)}</manifest>'
           f'<spine>{"".join(spine)}</spine></package>')
    write_epub(path, opf, files)


def write_epub(path, opf, files):
    path.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(path, "w") as z:
        z.writestr(zipfile.ZipInfo("mimetype"), "application/epub+zip", compress_type=zipfile.ZIP_STORED)
        z.writestr("META-INF/container.xml", '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>', compress_type=zipfile.ZIP_DEFLATED)
        z.writestr("OEBPS/content.opf", opf, compress_type=zipfile.ZIP_DEFLATED)
        for name, data in files.items():
            z.writestr(name, data, compress_type=zipfile.ZIP_DEFLATED)


def pdfs():
    for n in (1, 2):
        imgs = [page(850, 1100, 3000 + n * 20 + i, f"Field Notes {n} · p{i + 1}", hue=(110, 80, 50)) for i in range(8)]
        p = OUT / "ebooks" / "Field Notes Magazine" / f"Field Notes Magazine {n:02d}.pdf"
        p.parent.mkdir(parents=True, exist_ok=True)
        imgs[0].save(p, "PDF", resolution=100, save_all=True, append_images=imgs[1:])


if __name__ == "__main__":
    comics()
    epub_text(OUT / "ebooks" / "Harbor Lights" / "Harbor Lights.epub")
    epub_fixed(OUT / "ebooks" / "Atlas of Small Things" / "Atlas of Small Things.epub")
    pdfs()
    print(f"ok: {OUT}/comics, {OUT}/ebooks")
