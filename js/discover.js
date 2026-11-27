// Ontdekken: gratis boeken zoeken bij Project Gutenberg, Internet Archive en
// Standard Ebooks, en betaalde boeken doorlinken naar winkels.
import { PROXY_URL } from './config.js'

const $ = s => document.querySelector(s)
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

export const CATEGORIES = [
    { key: 'romans', label: 'Romans & klassiekers', icon: '📚', topic: 'fiction', ia: 'subject:(fiction OR novels)', se: 'fiction', seTag: 'fiction' },
    { key: 'thriller', label: 'Thriller & spanning', icon: '🔪', topic: 'suspense', ia: 'subject:(thrillers OR "suspense fiction" OR crime)', se: 'suspense', seTag: 'mystery' },
    { key: 'drama', label: 'Drama & toneel', icon: '🎭', topic: 'drama', ia: 'subject:(drama OR plays OR tragedy)', se: 'drama', seTag: 'drama', ws: 'treurspel' },
    { key: 'geschiedenis', label: 'Geschiedenis', icon: '🏛️', topic: 'history', ia: 'subject:history', se: 'history', ws: 'geschiedenis' },
    { key: 'middeleeuwen', label: 'Middeleeuwen', icon: '🏰', topic: 'middle ages', ia: 'subject:("middle ages" OR medieval OR chivalry OR knights)', se: 'medieval', ws: 'middeleeuwen' },
    { key: 'wapens', label: 'Wapens & harnassen', icon: '⚔️', topic: 'military', ia: 'subject:(armor OR "arms and armor" OR weapons OR swords OR "military art and science")', se: 'war' },
    { key: 'archeologie', label: 'Archeologie', icon: '🏺', topic: 'archaeology', ia: 'subject:(archaeology OR antiquities OR excavations)', se: 'archaeology' },
    { key: 'oorlog', label: 'Oorlog', icon: '🛡️', topic: 'war', ia: 'subject:(war OR battles OR "military history")', se: 'war', ws: 'oorlog' },
    { key: 'mythologie', label: 'Mythen & sagen', icon: '🐉', topic: 'mythology', ia: 'subject:(mythology OR legends OR sagas)', se: 'mythology', ws: 'sage' },
    { key: 'avontuur', label: 'Avontuur', icon: '🧭', topic: 'adventure', ia: 'subject:("adventure stories")', se: 'adventure', seTag: 'adventure', ws: 'avontuur' },
    { key: 'detective', label: 'Detective', icon: '🔍', topic: 'detective', ia: 'subject:("detective and mystery stories")', se: 'mystery', seTag: 'mystery' },
    { key: 'sprookjes', label: 'Sprookjes & fantasy', icon: '✨', topic: 'fairy tales', ia: 'subject:("fairy tales" OR fantasy)', se: 'fantasy', seTag: 'fantasy', ws: 'sprookje' },
    { key: 'scifi', label: 'Sciencefiction', icon: '🚀', topic: 'science fiction', ia: 'subject:("science fiction")', se: 'science fiction', seTag: 'science-fiction' },
    { key: 'liefde', label: 'Liefde & romans', icon: '💌', topic: 'love stories', ia: 'subject:("love stories" OR romance)', se: 'romance', ws: 'liefde' },
    { key: 'horror', label: 'Griezel', icon: '👻', topic: 'horror', ia: 'subject:("horror tales" OR "ghost stories")', se: 'horror', seTag: 'horror' },
    { key: 'kinderen', label: 'Kinderboeken', icon: '🧸', topic: 'children', ia: 'subject:("juvenile fiction" OR "children\'s stories")', se: 'children', seTag: 'childrens', ws: 'kinderen' },
    { key: 'poezie', label: 'Poëzie', icon: '🪶', topic: 'poetry', ia: 'subject:poetry', se: 'poetry', seTag: 'poetry', ws: 'gedicht' },
    { key: 'filosofie', label: 'Filosofie', icon: '🤔', topic: 'philosophy', ia: 'subject:philosophy', se: 'philosophy', seTag: 'philosophy', ws: 'wijsbegeerte' },
    { key: 'religie', label: 'Religie', icon: '🕯️', topic: 'religion', ia: 'subject:(religion OR bible OR theology)', se: 'spirituality', seTag: 'spirituality', ws: 'bijbel' },
    { key: 'natuur', label: 'Natuur & wetenschap', icon: '🔭', topic: 'science', ia: 'subject:(science OR "natural history" OR astronomy)', se: 'science', ws: 'natuur' },
    { key: 'kunst', label: 'Kunst', icon: '🎨', topic: 'art', ia: 'subject:(art OR painting OR architecture)', se: 'art', ws: 'schilderkunst' },
    { key: 'reizen', label: 'Reizen', icon: '🗺️', topic: 'travel', ia: 'subject:(travel OR voyages)', se: 'travel', seTag: 'travel', ws: 'reis' },
    { key: 'biografie', label: 'Biografieën', icon: '👤', topic: 'biography', ia: 'subject:biography', se: 'biography', seTag: 'biography', ws: 'levensbeschrijving' },
    { key: 'humor', label: 'Humor', icon: '😄', topic: 'humor', ia: 'subject:(humor OR wit)', se: 'comedy', seTag: 'comedy' },
    { key: 'koken', label: 'Koken', icon: '🍲', topic: 'cookery', ia: 'subject:(cookery OR cooking)', se: 'cooking' },
]

// De eigen indeling van Standard Ebooks (zoals op hun site), met Nederlandse namen
const SE_TAGS = [
    ['fiction', 'Fictie & romans', '📚'], ['adventure', 'Avontuur', '🧭'], ['mystery', 'Mysterie & detective', '🔍'],
    ['fantasy', 'Fantasy', '✨'], ['science-fiction', 'Sciencefiction', '🚀'], ['horror', 'Horror', '👻'],
    ['drama', 'Drama', '🎭'], ['comedy', 'Komedie', '😄'], ['satire', 'Satire', '🃏'], ['shorts', 'Korte verhalen', '📝'],
    ['poetry', 'Poëzie', '🪶'], ['childrens', 'Kinderboeken', '🧸'], ['nonfiction', 'Non-fictie', '🏛️'],
    ['biography', 'Biografie', '👤'], ['autobiography', 'Autobiografie', '✍️'], ['memoir', 'Memoires', '📔'],
    ['philosophy', 'Filosofie', '🤔'], ['spirituality', 'Spiritualiteit', '🕯️'], ['travel', 'Reizen', '🗺️'],
].map(([key, label, icon]) => ({ key: `se-${key}`, seTag: key, label, icon }))

const SOURCE_TABS = [
    { key: '', label: 'Alle bronnen' }, { key: 'pdl', label: 'Public Domain Library' }, { key: 'gutenberg', label: 'Gutenberg' },
    { key: 'archive', label: 'Internet Archive' }, { key: 'standard', label: 'Standard Ebooks' },
    { key: 'wikisource', label: 'Wikisource' }, { key: 'storyweaver', label: 'Prentenboeken' },
]

const LANGS = [
    { key: '', label: 'Alle talen', g: '', ia: '' },
    { key: 'nl', label: 'Nederlands', g: 'nl', ia: 'language:(dut OR Dutch OR nl)' },
    { key: 'en', label: 'Engels', g: 'en', ia: 'language:(eng OR English OR en)' },
    { key: 'de', label: 'Duits', g: 'de', ia: 'language:(ger OR German OR de)' },
    { key: 'fr', label: 'Frans', g: 'fr', ia: 'language:(fre OR French OR fr)' },
]

const SOURCES = {
    pdl: { label: 'Public Domain Library', note: 'Bekende klassiekers in een verzorgde uitgave met mooie omslagen (Engels)' },
    gutenberg: { label: 'Project Gutenberg', note: 'Klassiekers als e-book, met plaatjes waar het boek ze heeft' },
    archive: { label: 'Internet Archive', note: 'Ingescande oude boeken: vaak veel afbeeldingen, meestal als PDF' },
    standard: { label: 'Standard Ebooks', note: 'Prachtig verzorgde klassiekers (Engels)' },
    storyweaver: { label: 'StoryWeaver (prentenboeken)', note: 'Moderne, gratis prentenboeken voor kinderen. Downloaden doe je op hun site, met een gratis account.' },
    wikisource: { label: 'Wikisource', note: 'Vrije bibliotheek met veel Nederlandstalige klassiekers, gedichten en historische teksten. Downloaden gaat via je browser.' },
}

// Hetzelfde boek bij verschillende bronnen herkennen: titel (zonder ondertitel/lidwoord) + achternaam schrijver
const normTitle = t => fold(t).split(/[:;(\[]|, or,? /)[0].replace(/^(the|a|an|de|het|een|le|la|les|der|die|das) /, '').replace(/[^a-z0-9]+/g, ' ').trim()
const surname = a => fold(String(a ?? '').split(',')[0].trim()).split(/\s+/).pop() ?? ''
const dedupKey = it => `${normTitle(it.title)}|${surname(it.author)}`

// ---------- ophalen ----------
const proxied = url => PROXY_URL ? `${PROXY_URL}?url=${encodeURIComponent(url)}` : null

async function getJSON(url, { viaProxy = false, timeout = 20000 } = {}) {
    const ctrl = new AbortController()
    const t = setTimeout(() => ctrl.abort(), timeout)
    try {
        const res = await fetch(viaProxy && PROXY_URL ? proxied(url) : url, { signal: ctrl.signal })
        if (!res.ok) throw new Error(`${res.status}`)
        return await res.json()
    } finally { clearTimeout(t) }
}
async function getText(url, { viaProxy = false, timeout = 20000 } = {}) {
    const ctrl = new AbortController()
    const t = setTimeout(() => ctrl.abort(), timeout)
    try {
        const res = await fetch(viaProxy && PROXY_URL ? proxied(url) : url, { signal: ctrl.signal })
        if (!res.ok) throw new Error(`${res.status}`)
        return await res.text()
    } finally { clearTimeout(t) }
}

// Haalt een boekbestand op: eerst direct, anders via het doorgeefluik.
export class NeedsBrowserDownload extends Error {}
export async function downloadBookFile(url, fileName, onProgress) {
    // Sites die direct ophalen blokkeren eerst via het doorgeefluik proberen.
    const host = new URL(url).hostname
    const blocked = /(^|\.)(archive\.org|gutenberg\.org)$/.test(host)
    // ws-export (Wikisource) beschermt zich tegen servers; daar alleen via je eigen browser.
    const noProxy = /wmcloud\.org$/.test(host)
    const attempts = PROXY_URL && !noProxy ? (blocked ? [proxied(url), url] : [url, proxied(url)]) : [url]
    // Ligt gutenberg.org plat, dan hetzelfde boek van de officiële spiegelserver (pglaf.org) halen
    const gid = /gutenberg\.org$/.test(host) && url.match(/\/ebooks\/(\d+)\.epub/)?.[1]
    if (gid && PROXY_URL) {
        attempts.push(proxied(`https://gutenberg.pglaf.org/cache/epub/${gid}/pg${gid}-images-3.epub`))
        attempts.push(proxied(`https://gutenberg.pglaf.org/cache/epub/${gid}/pg${gid}-images.epub`))
    }
    let lastErr
    for (const u of attempts) {
        try {
            const res = await fetch(u)
            if (!res.ok) throw new Error(`HTTP ${res.status}`)
            if (/text\/html|xhtml/i.test(res.headers.get('Content-Type') || '')) throw new Error('kreeg een webpagina in plaats van een boek')
            const total = +res.headers.get('Content-Length') || 0
            if (!res.body || !total || !onProgress) {
                const blob = await res.blob()
                return new File([blob], fileName, { type: blob.type })
            }
            const reader = res.body.getReader()
            const chunks = []
            let got = 0
            for (;;) {
                const { done, value } = await reader.read()
                if (done) break
                chunks.push(value); got += value.length
                onProgress(got / total)
            }
            return new File(chunks, fileName, { type: res.headers.get('Content-Type') || '' })
        } catch (e) { lastErr = e }
    }
    console.warn('Download mislukt', lastErr)
    throw new NeedsBrowserDownload(lastErr?.message || 'download geblokkeerd')
}

// ---------- Project Gutenberg ----------
// De app heeft een eigen catalogus (data/gutenberg.json, gemaakt met tools/maak-gutenberg-catalogus.py),
// zodat zoeken en categorieën direct werken, ook als gutenberg.org of Gutendex traag is of plat ligt.
const fold = t => String(t ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
const LANG_NAMES = { en: 'Engels', nl: 'Nederlands', de: 'Duits', fr: 'Frans', es: 'Spaans', it: 'Italiaans', fi: 'Fins', pt: 'Portugees', la: 'Latijn', sv: 'Zweeds' }
let gbIndex = null
export function loadGutenbergIndex() {
    if (!gbIndex) gbIndex = fetch('data/gutenberg.json')
        .then(r => { if (!r.ok) throw new Error(`catalogus ${r.status}`); return r.json() })
        .then(d => { d.search = d.b.map(b => fold(`${b[1]} ${b[2]}`)); return d })
        .catch(e => { gbIndex = null; throw e })
    return gbIndex
}
const GB_BASE = 'https://gutenberg.pglaf.org' // officiële spiegelserver: blijft werken als gutenberg.org plat ligt
const gbItem = (d, b) => ({
    source: 'gutenberg', id: `gutenberg:${b[0]}`, title: b[1], author: b[2], year: '',
    cover: `${GB_BASE}/cache/epub/${b[0]}/pg${b[0]}.cover.medium.jpg`,
    subjects: b[5].map(i => d.shelves[i]), language: LANG_NAMES[b[3]] ?? b[3], downloads: 0,
    page: `https://www.gutenberg.org/ebooks/${b[0]}`,
    file: { url: `https://www.gutenberg.org/ebooks/${b[0]}.epub3.images`, name: `${b[1].slice(0, 80)}.epub`, format: 'EPUB' },
})
// Nieuwste zonder filters: liefst de actuele lijst van Gutendex (de catalogus in de app loopt wat achter)
async function gutendexNewest(lang, page) {
    const p = new URLSearchParams({ sort: 'descending', page: String(page) })
    if (lang?.g) p.set('languages', lang.g)
    const data = await getJSON(`https://gutendex.com/books/?${p}`, { viaProxy: !!PROXY_URL, timeout: 12000 })
    const items = (data.results ?? []).map(b => {
        const author = (b.authors ?? []).map(a => a.name.split(', ').reverse().join(' ')).join(', ')
        return {
            source: 'gutenberg', id: `gutenberg:${b.id}`, title: b.title, author, year: '',
            cover: `${GB_BASE}/cache/epub/${b.id}/pg${b.id}.cover.medium.jpg`,
            subjects: (b.bookshelves ?? []).map(s => s.replace(/^(Browsing|Category): /, '')).slice(0, 6),
            language: (b.languages ?? []).map(l => LANG_NAMES[l] ?? l).join(', '), downloads: b.download_count,
            page: `https://www.gutenberg.org/ebooks/${b.id}`,
            file: { url: `https://www.gutenberg.org/ebooks/${b.id}.epub3.images`, name: `${b.title.slice(0, 80)}.epub`, format: 'EPUB' },
        }
    })
    return { items, more: !!data.next, total: data.count }
}
async function searchGutenberg({ query, cat, lang, page = 1, sort }) {
    if (sort === 'new' && !query && !cat) {
        try { return await gutendexNewest(lang, page) } catch { /* dan de eigen catalogus */ }
    }
    const d = await loadGutenbergIndex()
    const per = 32
    const words = fold(query).split(/\s+/).filter(Boolean)
    const bit = cat && cat.gbShelf == null ? d.cats.indexOf(cat.key) : -1
    if (cat && cat.gbShelf == null && bit < 0) return { items: [], more: false, total: 0 }
    const hits = []
    for (let i = 0; i < d.b.length; i++) {
        const b = d.b[i]
        if (lang?.g && b[3] !== lang.g) continue
        if (cat && (cat.gbShelf != null ? !b[5].includes(cat.gbShelf) : !(b[4] & (1 << bit)))) continue
        if (words.length && !words.every(w => d.search[i].includes(w))) continue
        hits.push(i)
    }
    // zoekwoord in de titel eerst, daarna op populariteit (de volgorde van de catalogus)
    if (words.length) {
        const inTitle = i => words.every(w => fold(d.b[i][1]).includes(w)) ? 0 : 1
        hits.sort((x, y) => inTitle(x) - inTitle(y) || x - y)
    }
    if (sort === 'new') hits.sort((x, y) => d.b[y][0] - d.b[x][0])
    const slice = hits.slice((page - 1) * per, page * per)
    return { items: slice.map(i => gbItem(d, d.b[i])), more: page * per < hits.length, total: hits.length }
}
// De eigen categorieën van Gutenberg (zoals op hun site), met een passend plaatje
const GB_ICONS = [[/advent/i, '🧭'], [/child|young/i, '🧸'], [/crime|myster|thrill/i, '🔍'], [/science-fiction|fantasy/i, '🚀'],
    [/poetry/i, '🪶'], [/history/i, '🏛️'], [/novel|literature|fiction/i, '📚'], [/romance/i, '💌'], [/humou?r/i, '😄'],
    [/travel|geograph/i, '🗺️'], [/cook|food/i, '🍲'], [/relig|bible/i, '🕯️'], [/philos|ethic/i, '🤔'], [/art|music|architect/i, '🎨'],
    [/play|drama|film/i, '🎭'], [/biograph/i, '👤'], [/war|military/i, '⚔️'], [/science|nature|math|tech/i, '🔭'],
    [/myth|folk|legend/i, '🐉'], [/horror|ghost/i, '👻'], [/law|politic|econom/i, '⚖️'], [/language|essay|letter/i, '✍️']]
const gbCatsFrom = d => d.shelves.map((label, i) => ({ key: `gb-${i}`, gbShelf: i, label, icon: (GB_ICONS.find(([rx]) => rx.test(label)) ?? [0, '📖'])[1] }))
    .sort((a, b) => a.label.localeCompare(b.label))

// ---------- Internet Archive ----------
const IA_LIBRARIES = ['americana', 'toronto', 'europeanlibraries', 'library_of_congress', 'cdl',
    'biodiversity', 'university_of_illinois_urbana-champaign', 'bostonpubliclibrary', 'smithsonian',
    'metropolitanmuseumofart-gallery', 'getty_research_library', 'blc', 'nypl']
async function searchArchive({ query, cat, lang, page = 1, sort }) {
    const parts = []
    if (query) parts.push(`(${query})`)
    if (cat) parts.push(cat.ia)
    if (lang?.ia) parts.push(lang.ia)
    // Alleen ingescande boeken van echte bibliotheken, uitgegeven vóór 1931:
    // die zijn rechtenvrij. Uploads van gebruikers (soms illegaal) vallen zo af.
    parts.push('mediatype:texts', `collection:(${IA_LIBRARIES.join(' OR ')})`, 'year:[1400 TO 1930]',
        '-collection:inlibrary', '-collection:printdisabled', '-collection:lendinglibrary',
        '-access-restricted-item:true', 'format:(PDF OR EPUB)')
    const p = new URLSearchParams({ q: parts.join(' AND '), rows: '24', page: String(page), output: 'json', 'sort[]': sort === 'new' ? 'addeddate desc' : 'downloads desc' })
    for (const f of ['identifier', 'title', 'creator', 'year', 'downloads', 'subject', 'language']) p.append('fl[]', f)
    const data = await getJSON(`https://archive.org/advancedsearch.php?${p}`)
    const docs = data.response?.docs ?? []
    const items = docs.map(d => ({
        source: 'archive', id: `archive:${d.identifier}`, identifier: d.identifier,
        title: Array.isArray(d.title) ? d.title[0] : d.title,
        author: Array.isArray(d.creator) ? d.creator.slice(0, 2).join(', ') : (d.creator ?? ''),
        year: d.year ?? '',
        cover: `https://archive.org/services/img/${d.identifier}`,
        subjects: (Array.isArray(d.subject) ? d.subject : d.subject ? [d.subject] : []).slice(0, 6),
        language: Array.isArray(d.language) ? d.language.join(', ') : (d.language ?? ''),
        downloads: d.downloads,
        page: `https://archive.org/details/${d.identifier}`,
        file: null, // wordt opgehaald bij openen
    }))
    const total = data.response?.numFound ?? 0
    return { items, more: page * 24 < total, total }
}

async function resolveArchiveFile(item) {
    if (item.file) return item.file
    const data = await getJSON(`https://archive.org/metadata/${item.identifier}/files`)
    const files = data.result ?? []
    // De PDF is de echte scan met alle afbeeldingen; de EPUB is automatisch
    // uit tekstherkenning gemaakt en mist vaak de plaatjes.
    const pick = files.find(f => f.format === 'Text PDF')
        ?? files.find(f => /\.pdf$/i.test(f.name) && !/encrypted|_lcp/i.test(f.name))
        ?? files.find(f => /\.epub$/i.test(f.name) && !/encrypted|_lcp/i.test(f.name))
    if (!pick) return null
    const format = /\.epub$/i.test(pick.name) ? 'EPUB' : 'PDF'
    item.file = {
        url: `https://archive.org/download/${item.identifier}/${encodeURIComponent(pick.name).replace(/%2F/g, '/')}`,
        name: pick.name.split('/').pop(), format, size: +pick.size || 0,
    }
    return item.file
}

// ---------- Public Domain Library ----------
// Kleine, verzorgde collectie (±100 bekende klassiekers). We lezen de lijst één keer per dag in.
const PDL = 'https://publicdomainlibrary.org'
let pdlList = null
async function loadPDL() {
    if (pdlList) return pdlList
    try {
        const c = JSON.parse(localStorage.getItem('jl-pdl') || 'null')
        if (c && Date.now() - c.t < 864e5 && c.items?.length) return (pdlList = c.items)
    } catch { }
    const parse = html => {
        const doc = new DOMParser().parseFromString(html, 'text/html')
        const items = []
        for (const c of doc.querySelectorAll('.pdl-book-preview')) {
            const title = c.querySelector('.pdl-book-preview__title')?.textContent.trim()
            const author = c.querySelector('.pdl-book-preview__author')?.textContent.trim() ?? ''
            const epub = c.querySelector('a.pdl-book-preview__cta')?.getAttribute('href') // "Start reading (EPUB)"
            const view = c.querySelector('a.pdl-book-preview__view')?.getAttribute('href')
            const img = c.querySelector('img.pdl-book__image')?.getAttribute('src')
            if (!title || !epub) continue
            const abs = u => new URL(u, PDL).href
            items.push({
                source: 'pdl', id: `pdl:${view ? new URL(view, PDL).pathname : epub}`, title, author, year: '',
                cover: img ? abs(img) : null, subjects: [], language: 'Engels', downloads: 0,
                page: view ? abs(view) : `${PDL}/en/ebooks`,
                file: { url: abs(epub), name: `${title.slice(0, 80)}.epub`, format: 'EPUB' },
                num: +(epub.match(/-(\d{3,5})-/)?.[1] ?? 0), // volgnummer = volgorde van toevoegen
            })
        }
        const pages = [...doc.querySelectorAll('a[href*="ebooks?page="]')].map(a => +new URL(a.getAttribute('href'), PDL).searchParams.get('page') || 1)
        return { items, last: Math.max(1, ...pages) }
    }
    // De site staat rechtstreeks inlezen niet toe, dus via het doorgeefluik.
    // Lukt dat niet, dan de lijst die met de app is meegeleverd (data/pdl.json).
    try {
        const first = parse(await getText(`${PDL}/en/ebooks?aposRefresh=1&page=1`, { viaProxy: true }))
        const rest = await Promise.all(Array.from({ length: Math.min(first.last, 40) - 1 }, (_, i) =>
            getText(`${PDL}/en/ebooks?aposRefresh=1&page=${i + 2}`, { viaProxy: true }).then(parse).catch(() => ({ items: [] }))))
        // De boeken die de site zelf uitlicht (populair, trending) komen bij Populair eerst
        const home = await getText(`${PDL}/en/?aposRefresh=1`, { viaProxy: true }).then(parse).catch(() => ({ items: [] }))
        const featured = [...new Set(home.items.map(i => i.id))]
        const seen = new Set()
        pdlList = [first, ...rest].flatMap(r => r.items).filter(i => !seen.has(i.id) && seen.add(i.id))
        if (!pdlList.length) throw new Error('lege lijst')
        for (const i of pdlList) i.featured = featured.includes(i.id) ? featured.indexOf(i.id) : 999
        try { localStorage.setItem('jl-pdl', JSON.stringify({ t: Date.now(), items: pdlList })) } catch { }
    } catch (e) {
        console.warn('Public Domain Library via doorgeefluik', e)
        const saved = await (await fetch('data/pdl.json')).json()
        pdlList = saved.map(b => ({
            source: 'pdl', id: `pdl:${b.view ? new URL(b.view).pathname : b.epub}`, title: b.title, author: b.author, year: '',
            cover: b.cover || null, subjects: [], language: 'Engels', downloads: 0, page: b.view || `${PDL}/en/ebooks`,
            file: { url: b.epub, name: `${b.title.slice(0, 80)}.epub`, format: 'EPUB' },
            num: +(b.epub.match(/-(\d{3,5})-/)?.[1] ?? 0),
        }))
    }
    return pdlList
}
async function searchPDL({ query, cat, lang, page = 1, sort }) {
    if (lang?.key && lang.key !== 'en') return { items: [], more: false, total: 0 }
    let list = await loadPDL()
    const words = fold(query).split(/\s+/).filter(Boolean)
    if (words.length) list = list.filter(i => words.every(w => fold(`${i.title} ${i.author}`).includes(w)))
    if (cat) {
        // De site heeft geen categorieën: die lenen we van hetzelfde boek in de Gutenberg-catalogus
        const d = await loadGutenbergIndex().catch(() => null)
        if (!d) return { items: [], more: false, total: 0 }
        if (!d.byKey) { d.byKey = new Map(); for (const b of d.b) { const k = dedupKey({ title: b[1], author: b[2] }); if (!d.byKey.has(k)) d.byKey.set(k, b) } }
        const bit = d.cats.indexOf(cat.key)
        list = list.filter(i => { const b = d.byKey.get(dedupKey(i)); return b && (cat.gbShelf != null ? b[5].includes(cat.gbShelf) : bit >= 0 && (b[4] & (1 << bit))) })
    }
    list = [...list].sort(sort === 'new' ? (a, b) => b.num - a.num : (a, b) => (a.featured ?? 999) - (b.featured ?? 999) || a.num - b.num)
    const per = 24
    return { items: list.slice((page - 1) * per, page * per), more: page * per < list.length, total: list.length }
}

// ---------- Standard Ebooks ----------
async function searchStandard({ query, cat, lang, page = 1, sort }) {
    const popularity = sort === 'new' ? null : 'popularity' // zonder sort: nieuwste eerst
    if (lang?.key && lang.key !== 'en') return { items: [], more: false, total: 0 }
    const p = new URLSearchParams({ view: 'list', 'per-page': '24', page: String(page) })
    const base = 'https://standardebooks.org/ebooks'
    if (cat?.seTag) {
        // Eigen onderwerp van Standard Ebooks. Het onderwerp staat er bewust twee keer in:
        // met één onderwerp stuurt de site door naar een pagina die de app niet mag ophalen.
        p.append('tags[]', cat.seTag); p.append('tags[]', cat.seTag)
        if (query) p.set('query', query)
        else if (popularity) p.set('sort', popularity)
    } else {
        const q = [query, cat?.se].filter(Boolean).join(' ')
        if (q) p.set('query', q)
        else if (popularity) p.set('sort', popularity)
    }
    // Standard Ebooks weigert het doorgeefluik, dus altijd direct ophalen.
    const html = await getText(`${base}?${p}`)
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const items = []
    for (const li of doc.querySelectorAll('li[typeof="schema:Book"]')) {
        if (li.querySelector('.placeholder-cover')) continue // nog niet uitgegeven
        const path = li.getAttribute('about')
        if (!path?.startsWith('/ebooks/')) continue
        const title = li.querySelector('[property="schema:name"]')?.textContent?.trim() ?? ''
        const author = [...li.querySelectorAll('.author a')].map(a => a.textContent.trim()).join(', ')
        const img = li.querySelector('img')?.getAttribute('src')
        const slug = path.replace(/^\/ebooks\//, '').replace(/\//g, '_')
        items.push({
            source: 'standard', id: `standard:${path}`, title, author, year: '',
            cover: img ? `https://standardebooks.org${img}` : null,
            subjects: [], language: 'Engels', downloads: 0,
            page: `https://standardebooks.org${path}`,
            file: { url: `https://standardebooks.org${path}/downloads/${slug}.epub?source=download`, name: `${title}.epub`, format: 'EPUB' },
        })
    }
    // Alleen een echte "Volgende"-link telt: voorbij de laatste pagina stuurt de site
    // stilletjes de laatste pagina nog eens, en dan kreeg je dubbele boeken.
    const more = !!doc.querySelector('nav.pagination a[rel="next"][href]')
    return { items, more, total: 0 } // de site geeft geen totaal door
}

// ---------- Wikisource ----------
// Kranten, wetten en toespraken zijn geen boeken: die laten we weg.
const WS_SKIP = /Jaargang|Courant|Nummer \d|Avondblad|Ochtendblad|Avondpost|Maasbode|Telegraaf|Troonrede|Verdrag|Handelsblad|Dagblad|Koerier|Tijdinghe|Wetboek|Staatsblad|Krant|wet$|Unie van/i
async function searchWikisource({ query, cat, lang, page = 1 }) {
    const wiki = ['nl', 'en', 'de', 'fr'].includes(lang?.key) ? lang.key : 'nl'
    const words = query || (cat ? (wiki === 'nl' ? cat.ws : cat.topic) ?? '' : '')
    if (cat && !words) return { items: [], more: false, total: 0 }
    // Zonder zoekwoord: werken waar afbeeldingen in staan (meestal echte boeken met illustraties)
    const search = words || `insource:"${{ nl: 'Bestand', en: 'File', de: 'Datei', fr: 'Fichier' }[wiki]}"`
    const limit = 50
    const p = new URLSearchParams({ action: 'query', generator: 'search', gsrsearch: search, gsrnamespace: '0',
        gsrlimit: String(limit), gsroffset: String((page - 1) * limit), prop: 'pageimages', piprop: 'thumbnail',
        pithumbsize: '320', pilimit: String(limit), format: 'json', origin: '*' })
    const data = await getJSON(`https://${wiki}.wikisource.org/w/api.php?${p}`)
    const pages = Object.values(data.query?.pages ?? {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    // Hoofdstukken horen bij één werk; een illustratie uit een hoofdstuk wordt de omslag van dat werk.
    const works = new Map()
    const skipped = new Set() // een werk met deelpagina's als "Jaargang 12" is een krant of tijdschrift
    for (const pg of pages) {
        const main = pg.title.split('/')[0]
        if (WS_SKIP.test(pg.title) || WS_SKIP.test(main)) { skipped.add(main); continue }
        const w = works.get(main) ?? { main, cover: null }
        if (!w.cover && pg.thumbnail?.source) w.cover = pg.thumbnail.source
        works.set(main, w)
    }
    // werken met een afbeelding eerst
    const list = [...works.values()].filter(w => !skipped.has(w.main)).sort((a, b) => (b.cover ? 1 : 0) - (a.cover ? 1 : 0))
    const items = list.map(({ main, cover }) => {
        const slug = encodeURIComponent(main.replace(/ /g, '_'))
        return {
            source: 'wikisource', id: `wikisource:${wiki}:${main}`, title: main, author: '', year: '',
            cover, subjects: [], language: { nl: 'Nederlands', en: 'Engels', de: 'Duits', fr: 'Frans' }[wiki],
            page: `https://${wiki}.wikisource.org/wiki/${slug}`,
            file: { url: `https://ws-export.wmcloud.org/?format=epub-3&lang=${wiki}&page=${slug}`, name: `${main.slice(0, 80)}.epub`, format: 'EPUB' },
        }
    })
    return { items, more: !!data['continue'], total: 0 }
}

// ---------- StoryWeaver (prentenboeken) ----------
const SW_LANG = { nl: 'Dutch', en: 'English', de: 'German', fr: 'French' }
// StoryWeaver-leesniveaus, met een leeftijd die er ongeveer bij past
export const AGES = [
    { key: '', label: 'Alle leeftijden' },
    { key: '1', label: '± 3–5 jaar', note: 'beginnen met lezen / voorlezen' },
    { key: '2', label: '± 5–7 jaar', note: 'leren lezen' },
    { key: '3', label: '± 7–9 jaar', note: 'zelf lezen' },
    { key: '4', label: '9+ jaar', note: 'vlot lezen' },
]
async function searchStoryweaver({ query, lang, page = 1, sort, age }) {
    const p = new URLSearchParams({ page: String(page), per_page: '24' })
    if (query) p.set('query', query)
    if (age) p.append('levels[]', age)
    if (lang?.key && SW_LANG[lang.key]) p.append('languages[]', SW_LANG[lang.key])
    else { p.append('languages[]', 'Dutch'); p.append('languages[]', 'English') }
    p.set('sort', sort === 'new' ? 'Newest' : 'Ratings')
    const data = await getJSON(`https://storyweaver.org.in/api/v1/books-search?${p}`, { viaProxy: !!PROXY_URL })
    const items = (data.data ?? []).map(b => ({
        source: 'storyweaver', id: `storyweaver:${b.id}`, title: b.title,
        author: (b.authors ?? []).map(a => a.name).join(', '),
        year: b.level ? `Leesniveau ${b.level}` : '',
        cover: b.coverImage?.sizes?.[2]?.url ?? b.coverImage?.sizes?.[0]?.url ?? null,
        subjects: b.description ? [b.description] : [], language: { Dutch: 'Nederlands', English: 'Engels' }[b.language] ?? b.language,
        page: `https://storyweaver.org.in/nl/stories/${b.slug}`,
        file: null, external: true,
    }))
    const meta = data.metadata ?? {}
    return { items, more: page < (meta.totalPages ?? 1), total: meta.hits ?? items.length }
}

// ---------- Open Library (te koop) ----------
async function searchForSale({ query, cat, lang }) {
    const q = query || cat?.topic
    if (!q) return { items: [] }
    // Op relevantie (bekende boeken eerst); ruim ophalen en boeken met een omslag voorrang geven
    const p = new URLSearchParams({ q, limit: '60', fields: 'key,title,author_name,first_publish_year,cover_i,isbn,language' })
    if (lang?.key) p.set('language', { nl: 'dut', en: 'eng', de: 'ger', fr: 'fre' }[lang.key])
    const data = await getJSON(`https://openlibrary.org/search.json?${p}`)
    const seen = new Set()
    const items = (data.docs ?? []).filter(d => (d.first_publish_year ?? 0) >= 1960).map(d => {
        const isbn = d.isbn?.find(i => i.length === 13) ?? d.isbn?.[0] ?? ''
        return {
            source: 'sale', id: `ol:${d.key}`, title: d.title, author: (d.author_name ?? []).slice(0, 2).join(', '),
            year: d.first_publish_year ?? '', isbn,
            // geen omslag-id: dan via het ISBN proberen (default=false geeft een fout in plaats van een leeg plaatje)
            cover: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg`
                : isbn ? `https://covers.openlibrary.org/b/isbn/${isbn}-M.jpg?default=false` : null,
            hasCover: !!d.cover_i,
            page: `https://openlibrary.org${d.key}`,
        }
    }).filter(i => { const k = `${i.title}|${i.author}`.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true })
        .sort((a, b) => (b.hasCover ? 1 : 0) - (a.hasCover ? 1 : 0))
        .slice(0, 18)
    return { items }
}

const STORES = [
    { label: 'bol.com', url: q => `https://www.bol.com/nl/nl/s/?searchtext=${encodeURIComponent(q)}` },
    { label: 'Kobo', url: q => `https://www.kobo.com/nl/nl/search?query=${encodeURIComponent(q)}` },
    { label: 'Tweedehands', url: q => `https://www.boekwinkeltjes.nl/s/?q=${encodeURIComponent(q)}` },
]

// Boek zonder omslag: een ontworpen kaft met titel en schrijver, in een vaste kleur per boek
const GEN_COLORS = ['#41548a', '#7a3b2e', '#2f5d50', '#5b3f6e', '#8a6a2b', '#2d4a6b', '#6b2f3f', '#3f5a2f', '#4a4a5c', '#80522f']
function genCoverHTML(title, author) {
    let h = 0
    for (const c of String(title)) h = (h * 31 + c.charCodeAt(0)) >>> 0
    const t = String(title).slice(0, 70)
    return `<div class="d-nocover" style="--gc:${GEN_COLORS[h % GEN_COLORS.length]}"><span class="gc-title">${esc(t)}</span>${author ? `<span class="gc-rule"></span><span class="gc-author">${esc(String(author).slice(0, 40))}</span>` : ''}</div>`
}

// Plaatje laadt niet: bij Gutenberg eerst de officiële spiegelserver proberen
// (gutenberg.org ligt soms plat), anders het kaartje met de titel.
const COVER_MIRRORS = { 'www.gutenberg.org': 'gutenberg.pglaf.org', 'gutenberg.org': 'gutenberg.pglaf.org', 'gutenberg.pglaf.org': 'www.gutenberg.org' }
window.jlCoverFail = img => {
    try {
        const u = new URL(img.src)
        const alt = COVER_MIRRORS[u.hostname]
        if (alt && !img.dataset.mirror) { img.dataset.mirror = '1'; u.hostname = alt; img.src = u.href; return }
    } catch { }
    const box = document.createElement('div')
    box.innerHTML = genCoverHTML(img.dataset.t || '', img.dataset.a || '')
    img.replaceWith(box.firstElementChild)
}

// ================= scherm =================
export function initDiscover(api) {
    const state = {
        query: '', cat: null, lang: LANGS[0], effLang: LANGS[0], langFallback: false, source: '', sort: 'popular', age: '',
        list: null, keys: new Map(), pending: {}, flushed: false, status: {}, more: {}, pages: {}, sale: null,
        token: 0,
    }
    const screen = $('#discover')

    // bronnen, categorieën en talen tekenen
    let gbCats = null
    const catList = () => state.source === 'standard' ? SE_TAGS : state.source === 'gutenberg' && gbCats ? gbCats : CATEGORIES
    const drawCats = () => {
        $('#d-cats').innerHTML = catList().map(c =>
            `<button class="cat${state.cat?.key === c.key ? ' active' : ''}" data-cat="${c.key}"><span class="cat-icon">${c.icon}</span><span>${esc(c.label)}</span></button>`).join('')
    }
    drawCats()
    $('#d-sources').innerHTML = SOURCE_TABS.map(s => `<button data-source="${s.key}" class="${s.key ? '' : 'active'}">${esc(s.label)}</button>`).join('')
    $('#d-sources').addEventListener('click', e => {
        const b = e.target.closest('[data-source]')
        if (!b) return
        state.source = b.dataset.source
        for (const x of screen.querySelectorAll('[data-source]')) x.classList.toggle('active', x === b)
        // een categorie die bij deze bron niet bestaat vervalt
        if (state.cat && !catList().some(c => c.key === state.cat.key)) state.cat = null
        drawCats(); run()
        // Gutenberg: de eigen categorieën van de site, uit de catalogus
        if (state.source === 'gutenberg' && !gbCats) loadGutenbergIndex().then(d => {
            gbCats = gbCatsFrom(d)
            if (state.source === 'gutenberg') drawCats()
        }).catch(() => { })
    })
    $('#d-langs').innerHTML = LANGS.map(l => `<button data-lang="${l.key}" class="${l.key ? '' : 'active'}">${esc(l.label)}</button>`).join('')

    const open = () => {
        seenBefore = loadSeen() // momentopname: wat je bij vorige bezoeken al zag
        api.showScreen('discover')
        if (!state.list && !state.query && !state.cat) run()
        if (history.state?.discover !== true) history.pushState({ discover: true }, '')
    }
    const close = () => { api.showScreen('library'); api.refreshLibrary() }
    api.onPop(() => { if (screen.classList.contains('active') && !history.state?.discover) close() })
    $('#d-back').onclick = () => history.state?.discover ? history.back() : close()

    $('#d-search-form').addEventListener('submit', e => {
        e.preventDefault()
        state.query = $('#d-search').value.trim()
        $('#d-search').blur()
        run()
    })
    $('#d-cats').addEventListener('click', e => {
        const key = e.target.closest('[data-cat]')?.dataset.cat
        if (!key) return
        state.cat = state.cat?.key === key ? null : catList().find(c => c.key === key)
        markFilters(); run()
    })
    function drawAges(show) {
        const el = $('#d-ages')
        el.hidden = !show
        if (show) el.innerHTML = AGES.map(a => `<button data-age="${a.key}" class="${a.key === state.age ? 'active' : ''}" title="${esc(a.note ?? '')}">${esc(a.label)}</button>`).join('')
    }
    $('#d-ages').addEventListener('click', e => {
        const b = e.target.closest('[data-age]')
        if (!b) return
        state.age = b.dataset.age
        run()
    })
    $('#d-sort').addEventListener('click', e => {
        const b = e.target.closest('[data-sort]')
        if (!b) return
        state.sort = b.dataset.sort
        for (const x of screen.querySelectorAll('[data-sort]')) x.classList.toggle('active', x === b)
        run()
    })
    $('#d-langs').addEventListener('click', e => {
        const b = e.target.closest('[data-lang]')
        if (!b) return
        state.lang = LANGS.find(l => l.key === b.dataset.lang)
        markFilters(); run()
    })
    function markFilters() {
        for (const b of screen.querySelectorAll('[data-cat]')) b.classList.toggle('active', b.dataset.cat === state.cat?.key)
        for (const b of screen.querySelectorAll('[data-lang]')) b.classList.toggle('active', b.dataset.lang === state.lang.key)
    }

    const SEARCHERS = { pdl: searchPDL, standard: searchStandard, gutenberg: searchGutenberg, archive: searchArchive, wikisource: searchWikisource, storyweaver: searchStoryweaver }
    const SOURCE_KEYS = Object.keys(SEARCHERS)
    // Staat hetzelfde boek bij meer bronnen, dan wint de mooiste uitgave
    const PRIORITY = { pdl: 6, standard: 5, gutenberg: 4, storyweaver: 3, wikisource: 2, archive: 1 }

    // Welke bronnen doen mee bij deze keuze?
    function isActive(src) {
        if (state.age) return src === 'storyweaver' // alleen prentenboeken hebben leesniveaus
        if (state.source) return state.source === src
        const lang = state.effLang.key
        if (src === 'storyweaver') return !state.cat || state.cat.key === 'kinderen'
        if ((src === 'standard' || src === 'pdl') && lang && lang !== 'en') return false // alleen Engelse boeken
        if (src === 'wikisource' && state.cat && !state.cat.ws) return false
        if (src === 'wikisource' && !state.cat && !state.query) return false // beginlijst: vooral losse Nederlandse teksten
        return true
    }
    const activeSources = () => SOURCE_KEYS.filter(isActive)
    const settled = () => activeSources().every(s => state.status[s] && state.status[s] !== 'loading')

    function addItems(items) {
        for (const it of items) {
            const k = dedupKey(it)
            const at = state.keys.get(k)
            if (at == null) { state.keys.set(k, state.list.length); state.list.push(it) }
            // betere uitgave van een boek dat er al staat: op dezelfde plek vervangen, niets verspringt
            else if ((PRIORITY[it.source] ?? 0) > (PRIORITY[state.list[at].source] ?? 0)) state.list[at] = it
        }
    }
    // Wat ongeveer tegelijk binnenkomt om en om tonen, zodat niet één bron de hele bovenkant vult
    function flush() {
        // mooiste bronnen eerst en vaker: per ronde 3 van Public Domain Library/Standard Ebooks, 2 van Gutenberg, 1 van de rest
        const batches = Object.entries(state.pending).filter(([, b]) => b.length)
            .sort(([a], [b]) => (PRIORITY[b] ?? 0) - (PRIORITY[a] ?? 0))
            .map(([src, b]) => ({ b, n: Math.max(1, Math.ceil((PRIORITY[src] ?? 1) / 2)), i: 0 }))
        state.pending = {}
        const mixed = []
        while (batches.some(x => x.i < x.b.length))
            for (const x of batches) for (let k = 0; k < x.n && x.i < x.b.length; k++) mixed.push(x.b[x.i++])
        addItems(mixed)
        state.flushed = true
        render()
    }

    async function fetchFrom(src, page, token) {
        state.status[src] = 'loading'
        try {
            const r = await SEARCHERS[src]({ query: state.query, cat: state.cat, lang: state.effLang, page, sort: state.sort, age: state.age })
            if (token !== state.token) return
            state.status[src] = 'done'
            state.more[src] = !!r.more && r.items.length > 0
            state.pending[src] = r.items
            rememberSeen(src, r.items)
        } catch (err) {
            if (token !== state.token) return
            console.warn(src, err)
            state.status[src] = 'error'
            state.more[src] = false
        }
        if (state.flushed || settled()) flush()
        else render()
        // Niets in deze taal gevonden: dan dezelfde keuze in alle talen
        if (settled() && !state.list.length && state.lang.key && !state.langFallback && token === state.token) {
            state.langFallback = true
            state.effLang = LANGS[0]
            startFetch(token)
        }
    }

    function startFetch(token) {
        state.list = []; state.keys = new Map(); state.pending = {}; state.flushed = false
        state.status = {}; state.more = {}; state.pages = {}
        for (const src of activeSources()) { state.pages[src] = 1; fetchFrom(src, 1, token) }
        setTimeout(() => { if (token === state.token && !state.flushed) flush() }, 2500)
        state.sale = !state.source && !state.age && (state.query || state.cat) ? 'loading' : null
        if (state.sale) {
            searchForSale({ query: state.query, cat: state.cat, lang: state.effLang })
                .then(r => { if (token === state.token) { state.sale = r; render() } })
                .catch(() => { if (token === state.token) { state.sale = { items: [] }; render() } })
        }
        render()
    }

    async function run() {
        const token = ++state.token
        // Leeftijdsknoppen alleen bij prentenboeken en kinderboeken
        const kidsMode = state.source === 'storyweaver' || state.cat?.key === 'kinderen' || state.cat?.key === 'se-childrens'
        if (!kidsMode) state.age = ''
        drawAges(kidsMode)
        state.effLang = state.lang
        state.langFallback = false
        const what = [state.query && `"${state.query}"`, state.cat?.label, state.lang.key && state.lang.label].filter(Boolean).join(' · ')
        $('#d-heading').textContent = what ? `Resultaten: ${what}` : state.sort === 'new' ? 'Pas toegevoegd' : 'Populaire gratis boeken'
        startFetch(token)
    }

    // Eén knop: elke bron die nog meer heeft, levert de volgende pagina
    function loadMore() {
        const token = state.token
        const srcs = activeSources().filter(s => state.more[s])
        if (!srcs.length) return
        state.flushed = false
        for (const s of srcs) fetchFrom(s, ++state.pages[s], token)
        setTimeout(() => { if (token === state.token && !state.flushed) flush() }, 2500)
        render()
    }

    const owned = () => new Set(api.getBooks().map(b => b.sourceId).filter(Boolean))

    // "Nieuw": boeken die je bij een vorig bezoek aan Nieuwste nog niet had gezien.
    let seenBefore = null
    const loadSeen = () => { try { return JSON.parse(localStorage.getItem('jl-seen') || '{}') } catch { return {} } }
    const isNew = item => state.sort === 'new' && seenBefore?.[item.source]?.length && !seenBefore[item.source].includes(item.id)
    function rememberSeen(src, items) {
        if (state.sort !== 'new') return
        const all = loadSeen()
        const list = new Set(all[src] ?? [])
        for (const i of items) list.add(i.id)
        all[src] = [...list].slice(-800)
        try { localStorage.setItem('jl-seen', JSON.stringify(all)) } catch {}
    }

    function cardHTML(item, have) {
        const cover = item.cover
            ? `<img src="${esc(item.cover)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="jlCoverFail(this)" data-t="${esc(item.title.slice(0, 70))}" data-a="${esc(item.author ?? '')}">`
            : genCoverHTML(item.title, item.author)
        return `<button class="d-card" data-id="${esc(item.id)}">
            <div class="d-cover">${cover}${have ? '<span class="badge done">In kast</span>' : isNew(item) ? '<span class="badge">Nieuw</span>' : ''}</div>
            <div class="d-title">${esc(item.title)}</div>
            <div class="d-author">${esc(item.author || item.year || '')}</div></button>`
    }

    function render() {
        if (!state.list) return
        const loading = activeSources().filter(s => state.status[s] === 'loading')
        const failed = activeSources().filter(s => state.status[s] === 'error')
        const have = owned()
        let html = ''
        if (state.langFallback) html += `<div class="info-block">Geen ${esc(state.lang.label.toLowerCase())}e boeken gevonden${state.cat ? ` bij ${esc(state.cat.label)}` : ''}. Hieronder dezelfde keuze in alle talen.</div>`
        if (state.list.length) html += `<div class="d-row">${state.list.map(i => cardHTML(i, have.has(i.id))).join('')}</div>`
        else if (loading.length || !state.flushed) html += `<div class="d-loading">Zoeken…</div>`
        else if (!state.langFallback || settled()) html += `<div class="d-empty">Niets gevonden. Probeer een ander woord, een andere categorie of <b>Alle bronnen</b>.</div>`
        if (state.list.length && loading.length) html += `<div class="d-loading">Nog even zoeken bij ${loading.map(s => esc(SOURCES[s].label)).join(', ')}…</div>`
        if (!loading.length && activeSources().some(s => state.more[s])) html += `<button class="btn ghost d-more" data-more>Meer laden</button>`
        if (failed.length && !loading.length) html += `<p class="d-note">Nu niet bereikbaar: ${failed.map(s => esc(SOURCES[s].label)).join(', ')}. Probeer het later nog eens.</p>`
        if (isActive('storyweaver') && state.status.storyweaver === 'error') {
            const p = new URLSearchParams({ language: SW_LANG[state.lang.key] ?? 'Dutch' })
            if (state.age) p.set('level', state.age)
            if (state.query) p.set('query', state.query)
            html += `<div class="info-block">De prentenboeken van StoryWeaver kon ik nu niet in de app inlezen. Je kunt ze wel direct op hun site bekijken${state.age ? ` (leesniveau ${state.age})` : ''}.
                <div style="margin-top:10px"><a class="btn primary" href="https://storyweaver.org.in/nl/stories?${p}" target="_blank" rel="noopener">Prentenboeken bekijken op StoryWeaver</a></div></div>`
        }
        const sale = state.sale
        if (sale) html += `
            <section class="d-section sale"><h3>Ook te koop</h3>
            <p class="d-note">Nieuwere boeken. Tik erop om ze bij een winkel te bekijken; je betaalt daar zelf.</p>
            ${sale === 'loading' ? '<div class="d-loading">Zoeken…</div>'
                : sale.items.length ? `<div class="d-row">${sale.items.map(i => cardHTML(i, false)).join('')}</div>`
                : '<div class="d-empty">Geen nieuwere boeken gevonden.</div>'}
            </section>`
        $('#d-results').innerHTML = html
    }

    const findItem = id => state.list?.find(i => i.id === id) ?? (state.sale?.items ?? []).find(i => i.id === id)

    $('#d-results').addEventListener('click', e => {
        const more = e.target.closest('[data-more]')
        if (more) return loadMore()
        const card = e.target.closest('.d-card')
        if (card) showItem(findItem(card.dataset.id))
    })

    async function showItem(item) {
        if (!item) return
        if (item.source === 'sale') return showSaleItem(item)
        const have = owned().has(item.id)
        const d = api.openDialog(`
            <div class="detail-head">
                <div class="cover d-detail-cover">${item.cover ? `<img src="${esc(item.cover)}" alt="" referrerpolicy="no-referrer" onerror="jlCoverFail(this)" data-t="${esc(item.title.slice(0, 70))}" data-a="${esc(item.author ?? '')}">` : genCoverHTML(item.title, item.author)}</div>
                <div style="min-width:0">
                    <h3>${esc(item.title)}</h3>
                    <p style="margin:0">${esc(item.author || 'Onbekende schrijver')}</p>
                    <dl class="detail-list">
                        <dt>Bron</dt><dd>${esc(SOURCES[item.source].label)}</dd>
                        ${item.year ? `<dt>Jaar</dt><dd>${esc(item.year)}</dd>` : ''}
                        ${item.language ? `<dt>Taal</dt><dd>${esc(item.language)}</dd>` : ''}
                        ${item.external ? '' : `<dt>Formaat</dt><dd data-format>${item.file ? esc(item.file.format) : 'even kijken…'}</dd>`}
                    </dl>
                </div>
            </div>
            ${item.subjects?.length ? `<p style="font-size:.88rem">${item.subjects.map(esc).join(' · ')}</p>` : ''}
            ${item.external ? `
            <div class="info-block"><strong>Zo zet je dit boek in je kast</strong>
                1. Tik op <em>Openen bij StoryWeaver</em> en log daar in met een gratis account (bijv. met Google).<br>
                2. Kies onderaan <em>Download</em> en dan <b>ePub</b>.<br>
                3. Zet het boek in je kast met de <b>+</b>-knop, of op Android via <b>Delen → Leeshoekje</b>.</div>
            <div class="actions"><a class="btn primary" href="${esc(item.page)}" target="_blank" rel="noopener">Openen bij StoryWeaver</a></div>` : `
            <div class="d-progress" hidden><div class="meter"><i style="width:0%"></i></div><span>Downloaden…</span></div>
            <div class="actions">
                <a class="btn ghost" href="${esc(item.page)}" target="_blank" rel="noopener">Bekijk op website</a>
                <button class="btn primary" data-get ${have ? 'disabled' : ''}>${have ? '✓ Staat in je boekenkast' : 'In mijn boekenkast'}</button>
            </div>`}`)
        if (item.external) return
        if (item.source === 'archive' && !item.file) {
            try {
                const f = await resolveArchiveFile(item)
                d.querySelector('[data-format]').textContent = f ? `${f.format}${f.size ? ` · ${(f.size / 1048576).toFixed(1).replace('.', ',')} MB` : ''}` : 'geen downloadbaar bestand'
                if (!f) d.querySelector('[data-get]').disabled = true
            } catch {
                d.querySelector('[data-format]').textContent = 'onbekend'
            }
        }
        d.querySelector('[data-get]').onclick = () => getItem(item, d)
    }

    async function getItem(item, d) {
        const btn = d.querySelector('[data-get]')
        btn.disabled = true
        const prog = d.querySelector('.d-progress')
        let file
        try {
            const f = item.source === 'archive' ? await resolveArchiveFile(item) : item.file
            if (!f) throw new Error('geen bestand')
            prog.hidden = false
            file = await downloadBookFile(f.url, f.name, p => {
                prog.querySelector('i').style.width = `${Math.round(p * 100)}%`
                prog.querySelector('span').textContent = `Downloaden… ${Math.round(p * 100)}%`
            })
        } catch (e) {
            prog.hidden = true
            if (e instanceof NeedsBrowserDownload) {
                const f = item.file
                d.querySelector('.actions').insertAdjacentHTML('beforebegin', `
                    <div class="info-block"><strong>Direct ophalen lukt niet bij deze site</strong>
                    Tik op <em>Download in browser</em>. Het boek komt in je map Downloads.
                    Zet het daarna in je boekenkast met de <b>+</b>-knop, of op Android via <b>Delen → Leeshoekje</b>.
                    <div style="margin-top:10px"><a class="btn primary" href="${esc(f.url)}" target="_blank" rel="noopener" download>Download in browser</a></div></div>`)
            } else {
                api.toast('Dit boek kon niet worden opgehaald.', { error: true })
                btn.disabled = false
            }
            return
        }
        api.closeDialog()
        await api.importFiles([file], { sourceId: item.id, title: item.title, author: item.author })
        render()
    }

    function showSaleItem(item) {
        const q = [item.title, item.author?.split(',')[0]].filter(Boolean).join(' ')
        const d = api.openDialog(`
            <div class="detail-head">
                <div class="cover d-detail-cover">${item.cover ? `<img src="${esc(item.cover)}" alt="" referrerpolicy="no-referrer" onerror="jlCoverFail(this)" data-t="${esc(item.title.slice(0, 70))}" data-a="${esc(item.author ?? '')}">` : genCoverHTML(item.title, item.author)}</div>
                <div style="min-width:0"><h3>${esc(item.title)}</h3><p style="margin:0">${esc(item.author)}</p>
                ${item.year ? `<p style="margin:6px 0 0">Eerste uitgave: ${esc(item.year)}</p>` : ''}</div>
            </div>
            <div class="info-block"><strong>Dit boek is niet gratis</strong>
                Bekijk het bij een winkel en betaal daar. Kies bij een e-book bij voorkeur een versie met
                <em>digitaal watermerk</em>: die kun je na het downloaden in je leeshoekje zetten.
                Boeken met <em>Adobe DRM</em> lees je in de app van de winkel.</div>
            <div class="menu-list">${STORES.map(s => `<a class="btn ghost" style="justify-content:center;margin:4px 8px" href="${esc(s.url(q))}" target="_blank" rel="noopener">Bekijk bij ${esc(s.label)}</a>`).join('')}</div>
            <div class="actions"><a class="btn ghost" href="${esc(item.page)}" target="_blank" rel="noopener">Meer info (Open Library)</a>
            <button class="btn primary" data-ok>Sluiten</button></div>`)
        d.querySelector('[data-ok]').onclick = () => api.closeDialog()
    }

    return { open }
}
