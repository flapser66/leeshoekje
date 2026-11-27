// Betekenis van een woord opzoeken in het WikiWoordenboek (nl.wiktionary.org).
// Alleen het opgezochte woord gaat naar internet, verder niets uit het boek.

const API = 'https://nl.wiktionary.org/w/api.php'
const PAGE = 'https://nl.wiktionary.org/wiki/'
// taalcode → naam van de taalsectie in het Nederlandse WikiWoordenboek
const SECTION = {
    nl: 'Nederlands', en: 'Engels', de: 'Duits', fr: 'Frans', es: 'Spaans', it: 'Italiaans',
    pt: 'Portugees', da: 'Deens', sv: 'Zweeds', no: 'Noors', nb: 'Noors', fy: 'Fries', la: 'Latijn',
    af: 'Afrikaans', pl: 'Pools', tr: 'Turks', fi: 'Fins', el: 'Grieks', ru: 'Russisch',
}
const cache = new Map()

export class OfflineError extends Error {}

// Bruikbaar woord uit een selectie halen, of null als het geen los woord is
export function wordFromSelection(text) {
    const t = String(text || '').trim().replace(/^[\s"'“”‘’«»(\[¡¿]+|[\s"'“”‘’«»)\].,;:!?…]+$/g, '')
    if (!t || t.length > 40 || /\s.*\s.*\s/.test(t) || /[\n\r]/.test(t)) return null
    return /\p{L}/u.test(t) ? t : null
}

async function fetchPage(title) {
    if (cache.has(title)) return cache.get(title)
    const url = `${API}?action=parse&page=${encodeURIComponent(title)}&prop=text&format=json&formatversion=2&redirects=1&origin=*`
    let res
    try {
        res = await fetch(url, { headers: { 'Api-User-Agent': 'Jaspers-leeshoekje-ereader/1.7' } })
    } catch { throw new OfflineError('offline') }
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = await res.json()
    const html = data?.parse?.text ?? null
    const out = html ? { title: data.parse.title, html } : null
    cache.set(title, out)
    return out
}

function parseDefinitions(html, lang) {
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const want = SECTION[lang] ?? 'Nederlands'
    const heads = [...doc.querySelectorAll('h2')]
    const h2 = heads.find(h => h.id === want) ?? heads.find(h => h.id === 'Nederlands') ?? heads.find(h => h.id !== 'mw-toc-heading')
    if (!h2) return { section: null, entries: [] }
    const start = h2.closest('.mw-heading') ?? h2
    const entries = []
    let pos = ''
    for (let el = start.nextElementSibling; el; el = el.nextElementSibling) {
        if (el.matches('.mw-heading2, h2')) break
        const h = el.matches('.mw-heading') ? el.querySelector('h3, h4, h5, h6') : el.matches('h3, h4, h5, h6') ? el : null
        if (h) { pos = h.textContent.trim(); continue }
        if (el.tagName !== 'OL') continue
        const defs = []
        for (const li of el.children) {
            if (li.tagName !== 'LI') continue
            const c = li.cloneNode(true)
            c.querySelectorAll('dl, ul, ol, sup, .reference, style, .mw-ext-cite-error').forEach(x => x.remove())
            const text = c.textContent.replace(/\s+/g, ' ').trim()
            const lemma = [...li.querySelectorAll(':scope > a[href^="/wiki/"]')].map(a => decodeURIComponent(a.getAttribute('href').slice(6)).replace(/_/g, ' ')).pop()
            if (text) defs.push({ text, lemma })
        }
        if (defs.length) entries.push({ pos, defs: defs.slice(0, 4) })
        if (entries.length >= 4) break
    }
    return { section: h2.id, entries }
}

const FORM_OF = /\b(vorm|tijd|meervoud|verkleinwoord|vervoeging|deelwoord|enkelvoud|trap|verbuiging|verbogen)\b.*\bvan\b/i

export async function lookup(word, lang = 'nl') {
    const l2 = String(lang || 'nl').toLowerCase().split(/[-_]/)[0]
    const tries = [word]
    if (word !== word.toLowerCase()) tries.push(word.toLowerCase())
    for (const t of tries) {
        const page = await fetchPage(t)
        if (!page) continue
        const { section, entries } = parseDefinitions(page.html, l2)
        if (!entries.length) continue
        const result = { word: page.title, section, entries, url: PAGE + encodeURIComponent(page.title), lemma: null }
        // "verleden tijd van lopen": ook de betekenis van "lopen" laten zien
        const formOf = entries.flatMap(e => e.defs).find(d => d.lemma && FORM_OF.test(d.text) && d.text.length < 90)
        if (formOf && formOf.lemma !== page.title) {
            try {
                const lp = await fetchPage(formOf.lemma)
                const parsed = lp && parseDefinitions(lp.html, l2)
                if (parsed?.entries.length) result.lemma = { word: lp.title, entries: parsed.entries, url: PAGE + encodeURIComponent(lp.title) }
            } catch {}
        }
        return result
    }
    return null
}
