# Maakt data/pdl.json: de boekenlijst van publicdomainlibrary.org, als reserve voor de app
# (de app leest de lijst zelf in via het doorgeefluik; lukt dat niet, dan gebruikt hij dit bestand).
# Gebruik:  python -I tools/maak-pdl-lijst.py
import html
import json
import re
import urllib.request
from pathlib import Path

BASE = 'https://publicdomainlibrary.org'
out = Path(__file__).resolve().parent.parent / 'data' / 'pdl.json'


def get(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'JaspersLeeshoekje/1.0'})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read().decode('utf-8')


def parse(page_html):
    items = []
    for block in page_html.split('class="pdl-book-preview"')[1:]:
        def find(rx):
            m = re.search(rx, block, re.S)
            return html.unescape(m.group(1).strip()) if m else ''
        title = find(r'pdl-book-preview__title">(.*?)<')
        author = find(r'pdl-book-preview__author">(.*?)<')
        epub = find(r'class="pdl-book-preview__cta cta" href="([^"]+)"')
        view = find(r'class="pdl-book-preview__view" href="([^"]+)"')
        img = find(r'<img class="pdl-book__image[^"]*"\s+src="([^"]+)"')
        if title and epub:
            items.append({'title': title, 'author': author, 'epub': epub, 'view': view, 'cover': img})
    pages = [int(n) for n in re.findall(r'ebooks\?page=(\d+)', page_html)]
    return items, max(pages or [1])


first, last = parse(get(f'{BASE}/en/ebooks?aposRefresh=1&page=1'))
books = list(first)
for n in range(2, last + 1):
    books += parse(get(f'{BASE}/en/ebooks?aposRefresh=1&page={n}'))[0]
seen, uniq = set(), []
for b in books:
    if b['epub'] not in seen:
        seen.add(b['epub'])
        uniq.append(b)
out.parent.mkdir(exist_ok=True)
out.write_text(json.dumps(uniq, ensure_ascii=False, indent=0), encoding='utf-8')
print(f'{len(uniq)} boeken uit {last} pagina\'s -> {out}')
