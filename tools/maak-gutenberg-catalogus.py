# Maakt data/gutenberg.json: een compacte catalogus van Project Gutenberg voor de app.
# Bron: het officiële catalogusbestand pg_catalog.csv (gutenberg.org of een spiegelserver).
# Gebruik:  python -I tools/maak-gutenberg-catalogus.py pad/naar/pg_catalog.csv
import csv
import json
import re
import sys
from pathlib import Path

src = Path(sys.argv[1])
out = Path(__file__).resolve().parent.parent / 'data' / 'gutenberg.json'

# De gecombineerde categorieën van de app (zelfde volgorde als CATEGORIES in js/discover.js)
CATS = [
    ('romans', r'\bfiction\b|category: novels'),
    ('thriller', r'suspense|thriller|crime fiction|spy stories|espionage|category: crime'),
    ('drama', r'\bdrama\b|\bplays\b|tragedies|comedies|category: plays'),
    ('geschiedenis', r'-- history|category: history'),
    ('middeleeuwen', r'middle ages|medieval|chivalry|knights and knighthood|crusades|arthurian'),
    ('wapens', r'arms and armor|\barmor\b|weapons|swords|firearms|military art|fortification|archery'),
    ('archeologie', r'archaeolog|antiquities|excavations'),
    ('oorlog', r'\bwar\b|\bwars\b|battles|military history|category: war'),
    ('mythologie', r'mytholog|legends|sagas|folklore|folk literature'),
    ('avontuur', r'adventure'),
    ('detective', r'detective|mystery|mysteries'),
    ('sprookjes', r'fairy tales|fantasy'),
    ('scifi', r'science fiction|science-fiction'),
    ('liefde', r'love stories|romance|courtship|category: romance'),
    ('horror', r'horror|ghost stories|supernatural|vampires'),
    ('kinderen', r'juvenile|children|nursery rhymes|picture books'),
    ('poezie', r'poetry|\bpoems\b|category: poetry'),
    ('filosofie', r'philosophy|\bethics\b'),
    ('religie', r'religion|\bbible\b|christian|theology|sermons|category: religion'),
    ('natuur', r'\bscience\b|natural history|astronomy|botany|zoology|biology|physics|chemistry|geology'),
    ('kunst', r'\bart\b|painting|painters|architecture|sculpture|category: art'),
    ('reizen', r'\btravel\b|voyages|description and travel|category: travel'),
    ('biografie', r'biography|autobiography|memoirs|category: biographies'),
    ('humor', r'humor|humorous|wit and humor|satire|category: humour'),
    ('koken', r'cookery|cooking|recipes|category: cooking'),
]
CAT_RE = [(k, re.compile(rx, re.I)) for k, rx in CATS]
# Lijsten die iets zeggen over hoe bekend/geliefd een boek is
FAMOUS = re.compile(r'best books ever|harvard classics|banned books|bestsellers|pulitzer|nobel|newbery|caldecott|great books', re.I)


def author_name(a):
    first = a.split(';')[0].strip()
    first = re.sub(r',\s*(\d{3,4}\??|-|BCE|BC|fl\.|active|ca\.|approximately)[^,]*$', '', first)  # jaartallen eraf
    first = re.sub(r',\s*\d.*$', '', first)
    parts = [p.strip() for p in first.split(',')]
    if len(parts) >= 2 and parts[1]:
        name = f'{re.sub(r"\s*\(.*?\)", "", parts[1])} {parts[0]}'
    else:
        name = parts[0]
    return re.sub(r'\s+', ' ', name).strip()


shelves = {}
books = []
with src.open(encoding='utf-8', newline='') as f:
    for row in csv.DictReader(f):
        if row['Type'] != 'Text':
            continue
        try:
            gid = int(row['Text#'])
        except ValueError:
            continue
        title = row['Title'].split('\n')[0].strip()
        if not title:
            continue
        if len(title) > 110:
            title = title[:107].rstrip() + '…'
        # alleen echte schrijvers: illustratoren, vertalers en redacteuren staan tussen [haken]
        authors = [a for a in row['Authors'].split(';') if a.strip() and '[' not in a] or [a for a in row['Authors'].split(';') if a.strip()][:1]
        author = ', '.join(author_name(a) for a in authors[:2])
        lang = (row['Language'].split(';')[0] or '').strip()
        subj = row['Subjects']
        shelf_txt = row['Bookshelves']
        blob = f'{subj}; {shelf_txt}'
        catbits = 0
        for i, (_, rx) in enumerate(CAT_RE):
            if rx.search(blob):
                catbits |= 1 << i
        own = [s.strip()[len('Category: '):] for s in shelf_txt.split(';') if s.strip().startswith('Category: ')]
        curated = [s.strip() for s in shelf_txt.split(';') if s.strip() and not s.strip().startswith('Category: ')]
        shelf_ids = []
        for s in own:
            shelves.setdefault(s, len(shelves))
            shelf_ids.append(shelves[s])
        score = 10 * sum(1 for s in curated if FAMOUS.search(s)) + 3 * len(curated) + len(own) + (2 if gid < 20000 else 0)
        books.append([gid, title, author, lang, catbits, shelf_ids, score])

# populairste eerst (array-volgorde = "Populair")
books.sort(key=lambda b: (-b[6], b[0]))
shelf_names = sorted(shelves, key=lambda s: shelves[s])
data = {
    'bron': 'Project Gutenberg, pg_catalog.csv',
    'cats': [k for k, _ in CATS],
    'shelves': shelf_names,
    # [id, titel, schrijver, taal, categoriebits, eigen Gutenberg-categorieën, populariteit]
    'b': [[b[0], b[1], b[2], b[3], b[4], b[5]] for b in books],
}
out.parent.mkdir(exist_ok=True)
out.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
print(f'{len(books)} boeken, {len(shelf_names)} Gutenberg-categorieën, {out.stat().st_size / 1e6:.1f} MB -> {out}')
for name in shelf_names:
    print(' -', name, sum(1 for b in books if shelves[name] in b[5]))
