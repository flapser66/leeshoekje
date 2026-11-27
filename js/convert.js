// Opent elk ondersteund bestand als "boek" voor de lezer.
// EPUB, MOBI, AZW3, FB2, CBZ en PDF gaan via foliate-js.
// TXT, Markdown, HTML, DOCX, ODT, RTF en afbeeldingen zet ik hier om naar HTML-hoofdstukken.

import { makeBook } from '../lib/foliate-js/view.js'

export class FriendlyError extends Error {}

const FOLIATE = {
    epub: 'EPUB', kepub: 'Kobo EPUB', mobi: 'MOBI', azw: 'Kindle (AZW)', azw3: 'Kindle (AZW3)',
    prc: 'MOBI', fb2: 'FictionBook', fbz: 'FictionBook', cbz: 'Strip (CBZ)', pdf: 'PDF',
}
const CONVERT = {
    txt: 'Tekst', text: 'Tekst', md: 'Markdown', markdown: 'Markdown',
    html: 'HTML', htm: 'HTML', xhtml: 'HTML', docx: 'Word', odt: 'OpenDocument', rtf: 'RTF',
    jpg: 'Afbeelding', jpeg: 'Afbeelding', png: 'Afbeelding', gif: 'Afbeelding', webp: 'Afbeelding',
}
const UNSUPPORTED = {
    cbr: 'CBR-strips (RAR) kan de browser niet uitpakken. Zet ze om naar CBZ, bijvoorbeeld met Calibre.',
    cb7: 'CB7-strips (7-Zip) kan de browser niet uitpakken. Zet ze om naar CBZ.',
    rar: 'RAR-bestanden kan de browser niet uitpakken.',
    djvu: 'DjVu wordt niet ondersteund. Zet het om naar PDF.',
    lit: 'Microsoft LIT is een verouderd formaat. Zet het om naar EPUB met Calibre.',
    lrf: 'Sony LRF is een verouderd formaat. Zet het om naar EPUB met Calibre.',
    doc: 'Oude Word-bestanden (.doc) kan ik niet lezen. Sla het in Word op als .docx.',
    kfx: 'KFX is het beveiligde Kindle-formaat. Dat kan geen andere lezer openen.',
    azw4: 'AZW4 is een beveiligd Kindle-formaat voor PDF\'s.',
    acsm: 'Een .acsm-bestand is geen boek, maar een downloadbewijs voor Adobe Digital Editions (met DRM).',
    pdb: 'Dit oude Palm-formaat wordt niet ondersteund. Zet het om naar EPUB.',
}

export const SUPPORTED_LIST = 'EPUB, Kobo EPUB, MOBI, AZW, AZW3, FB2, CBZ, PDF, TXT, Markdown, HTML, DOCX, ODT, RTF en afbeeldingen'

export const extOf = name => {
    const n = name.toLowerCase()
    if (n.endsWith('.fb2.zip')) return 'fbz'
    if (n.endsWith('.kepub.epub')) return 'kepub'
    const m = n.match(/\.([a-z0-9]+)$/)
    return m ? m[1] : ''
}

export const formatInfo = name => {
    const ext = extOf(name)
    if (FOLIATE[ext]) return { kind: 'foliate', label: FOLIATE[ext], ext }
    if (CONVERT[ext]) return { kind: 'convert', label: CONVERT[ext], ext }
    if (UNSUPPORTED[ext]) return { kind: 'unsupported', label: ext.toUpperCase(), ext, reason: UNSUPPORTED[ext] }
    return { kind: 'unknown', label: ext ? ext.toUpperCase() : '?', ext }
}

export const titleFromFileName = name =>
    name.replace(/\.kepub\.epub$|\.fb2\.zip$/i, '').replace(/\.[^.]+$/, '')
        .replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Naamloos'

// ---------- DRM-controle ----------
const zipModule = () => import('../lib/foliate-js/vendor/zip.js')

const checkEpubDRM = async file => {
    try {
        const { configure, ZipReader, BlobReader, TextWriter } = await zipModule()
        configure({ useWebWorkers: false })
        const reader = new ZipReader(new BlobReader(file))
        const entries = await reader.getEntries()
        const names = entries.map(e => e.filename)
        if (names.includes('META-INF/rights.xml')) return true
        const enc = entries.find(e => e.filename === 'META-INF/encryption.xml')
        if (!enc) return false
        const xml = await enc.getData(new TextWriter())
        const doc = new DOMParser().parseFromString(xml, 'application/xml')
        for (const data of doc.getElementsByTagNameNS('*', 'EncryptedData')) {
            const alg = data.getElementsByTagNameNS('*', 'EncryptionMethod')[0]?.getAttribute('Algorithm') ?? ''
            const uri = data.getElementsByTagNameNS('*', 'CipherReference')[0]?.getAttribute('URI') ?? ''
            const isFontObfuscation = alg.includes('idpf.org/2008/embedding') || alg.includes('ns.adobe.com/pdf/enc#RC')
            const isFont = /\.(otf|ttf|woff2?)$/i.test(uri)
            if (!isFontObfuscation && !isFont) return true
        }
        return false
    } catch { return false }
}

const checkMobiDRM = async file => {
    try {
        const head = new DataView(await file.slice(0, 96).arrayBuffer())
        const rec0 = head.getUint32(78)
        const pd = new DataView(await file.slice(rec0, rec0 + 16).arrayBuffer())
        return pd.getUint16(12) !== 0
    } catch { return false }
}

const DRM_MESSAGE = 'Dit boek is beveiligd met DRM (kopieerbeveiliging). Zulke boeken kan alleen de app van de winkel openen, bijvoorbeeld de Kobo- of Kindle-app.'

// ---------- tekst hulpjes ----------
const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

const decodeText = buffer => {
    let bytes = new Uint8Array(buffer)
    if (bytes[0] === 0xFF && bytes[1] === 0xFE) return new TextDecoder('utf-16le').decode(bytes.subarray(2))
    if (bytes[0] === 0xFE && bytes[1] === 0xFF) return new TextDecoder('utf-16be').decode(bytes.subarray(2))
    if (bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) bytes = bytes.subarray(3)
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
    catch { return new TextDecoder('windows-1252').decode(bytes) }
}

const HEADING_RE = /^(hoofdstuk|chapter|deel|part|boek|book|proloog|epiloog|prologue|epilogue|inleiding|voorwoord|nawoord)\b.{0,60}$|^[IVXLC]{1,7}\.?$|^\d{1,3}\.?$/i

const txtToHtml = text => {
    text = text.replace(/\r\n?/g, '\n')
    const lines = text.split('\n')
    const blank = lines.filter(l => !l.trim()).length
    const nonBlank = lines.length - blank
    // weinig lege regels: elke regel is een alinea
    const blocks = blank < nonBlank / 8
        ? lines.filter(l => l.trim())
        : text.split(/\n\s*\n/).map(b => b.replace(/\n/g, ' ')).filter(b => b.trim())
    return blocks.map(b => {
        const t = b.trim()
        return t.length < 70 && HEADING_RE.test(t) ? `<h2>${esc(t)}</h2>` : `<p>${esc(t)}</p>`
    }).join('\n')
}

const mdInline = s => esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/!\[([^\]]*)\]\(([^)\s]+)[^)]*\)/g, '<img alt="$1" src="$2">')
    .replace(/\[([^\]]+)\]\(([^)\s]+)[^)]*\)/g, '<a href="$2">$1</a>')
    .replace(/(\*\*|__)(\S(?:.*?\S)?)\1/g, '<strong>$2</strong>')
    .replace(/(\*|_)(\S(?:.*?\S)?)\1/g, '<em>$2</em>')
    .replace(/~~(.+?)~~/g, '<del>$1</del>')

const mdToHtml = md => {
    const lines = md.replace(/\r\n?/g, '\n').split('\n')
    const out = []
    let para = [], list = null, quote = [], code = null
    const flushPara = () => { if (para.length) out.push(`<p>${mdInline(para.join(' '))}</p>`); para = [] }
    const flushList = () => { if (list) out.push(`<${list.type}>${list.items.map(i => `<li>${mdInline(i)}</li>`).join('')}</${list.type}>`); list = null }
    const flushQuote = () => { if (quote.length) out.push(`<blockquote>${mdToHtml(quote.join('\n'))}</blockquote>`); quote = [] }
    const flushAll = () => { flushPara(); flushList(); flushQuote() }
    for (const line of lines) {
        if (code !== null) {
            if (/^```/.test(line)) { out.push(`<pre><code>${esc(code.join('\n'))}</code></pre>`); code = null }
            else code.push(line)
            continue
        }
        if (/^```/.test(line)) { flushAll(); code = []; continue }
        const h = line.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/)
        if (h) { flushAll(); out.push(`<h${h[1].length}>${mdInline(h[2])}</h${h[1].length}>`); continue }
        if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { flushAll(); out.push('<hr>'); continue }
        const q = line.match(/^>\s?(.*)$/)
        if (q) { flushPara(); flushList(); quote.push(q[1]); continue }
        else flushQuote()
        const ul = line.match(/^\s*[-*+]\s+(.*)$/)
        const ol = line.match(/^\s*\d+[.)]\s+(.*)$/)
        if (ul || ol) {
            flushPara()
            const type = ul ? 'ul' : 'ol'
            if (list && list.type !== type) flushList()
            list ??= { type, items: [] }
            list.items.push((ul || ol)[1])
            continue
        }
        if (!line.trim()) { flushPara(); flushList(); continue }
        if (list && /^\s{2,}/.test(line)) { list.items[list.items.length - 1] += ' ' + line.trim(); continue }
        flushList()
        para.push(line.trim())
    }
    if (code !== null) out.push(`<pre><code>${esc(code.join('\n'))}</code></pre>`)
    flushAll()
    return out.join('\n')
}

const RTF_SKIP = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'object', 'header', 'footer',
    'headerl', 'headerr', 'headerf', 'footerl', 'footerr', 'footerf', 'fldinst', 'themedata', 'colorschememapping',
    'datastore', 'latentstyles', 'generator', 'xmlnstbl', 'listtable', 'listoverridetable', 'rsidtbl', 'mmathPr',
    'pgdsctbl', 'listtext', 'pntext', 'pntxta', 'pntxtb', 'bkmkstart', 'bkmkend', 'field', 'nonshppict', 'shp'])
const RTF_CHARS = { emdash: '—', endash: '–', lquote: '‘', rquote: '’', ldblquote: '“',
    rdblquote: '”', bullet: '•', tab: '\t', line: '\n', emspace: ' ', enspace: ' ' }

const rtfToHtml = rtf => {
    const cp1252 = new TextDecoder('windows-1252')
    const paras = []
    let cur = '', bold = false, italic = false, openB = false, openI = false
    let state = { skip: false, b: false, i: false, uc: 1 }
    const stack = []
    let skipChars = 0
    const syncFormat = () => {
        if (openI && !state.i) { cur += '</em>'; openI = false }
        if (openB && !state.b) { cur += '</strong>'; openB = false }
        if (!openB && state.b) { cur += '<strong>'; openB = true }
        if (!openI && state.i) { cur += '<em>'; openI = true }
    }
    const emit = s => {
        if (state.skip) return
        if (skipChars > 0) { skipChars--; return }
        syncFormat()
        cur += esc(s)
    }
    const endPara = () => {
        if (openI) cur += '</em>'; if (openB) cur += '</strong>'
        openB = openI = false
        paras.push(cur); cur = ''
    }
    for (let i = 0; i < rtf.length; i++) {
        const c = rtf[i]
        if (c === '{') {
            stack.push({ ...state })
            if (rtf.startsWith('\\*', i + 1)) state.skip = true
            continue
        }
        if (c === '}') { state = stack.pop() ?? state; continue }
        if (c === '\\') {
            const n = rtf[i + 1]
            if (n === '\'') {
                const byte = parseInt(rtf.substr(i + 2, 2), 16)
                i += 3
                if (!isNaN(byte)) emit(cp1252.decode(Uint8Array.of(byte)))
                continue
            }
            if (n === '\\' || n === '{' || n === '}') { emit(n); i++; continue }
            if (n === '~') { emit(' '); i++; continue }
            if (n === '-' ) { i++; continue }
            if (n === '_') { emit('-'); i++; continue }
            if (n === '\n' || n === '\r') { if (!state.skip) endPara(); i++; continue }
            const m = /^([a-zA-Z]+)(-?\d+)? ?/.exec(rtf.slice(i + 1, i + 40))
            if (!m) { i++; continue }
            i += m[0].length
            const word = m[1], param = m[2] !== undefined ? parseInt(m[2]) : null
            if (RTF_SKIP.has(word)) { state.skip = true; continue }
            if (state.skip) continue
            if (word === 'par' || word === 'sect' || word === 'page') endPara()
            else if (word === 'b') state.b = param !== 0
            else if (word === 'i') state.i = param !== 0
            else if (word === 'plain') { state.b = false; state.i = false }
            else if (word === 'uc') state.uc = param ?? 1
            else if (word === 'u' && param !== null) {
                emit(String.fromCharCode(param < 0 ? param + 65536 : param))
                skipChars = state.uc
            }
            else if (RTF_CHARS[word]) emit(RTF_CHARS[word])
            continue
        }
        if (c === '\n' || c === '\r') continue
        emit(c)
    }
    endPara()
    return paras.map(p => p.trim()).filter(p => p.replace(/<[^>]+>/g, '').trim())
        .map(p => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('\n')
}

const odtToHtml = async file => {
    const { configure, ZipReader, BlobReader, TextWriter } = await zipModule()
    configure({ useWebWorkers: false })
    const reader = new ZipReader(new BlobReader(file))
    const entries = await reader.getEntries()
    const content = entries.find(e => e.filename === 'content.xml')
    if (!content) throw new FriendlyError('Dit OpenDocument-bestand is beschadigd.')
    const doc = new DOMParser().parseFromString(await content.getData(new TextWriter()), 'application/xml')
    const walk = node => {
        let html = ''
        for (const child of node.childNodes) {
            if (child.nodeType === 3) { html += esc(child.nodeValue); continue }
            if (child.nodeType !== 1) continue
            const name = child.localName
            if (name === 'h') {
                const lvl = Math.min(6, Math.max(1, parseInt(child.getAttribute('text:outline-level')) || 2))
                html += `<h${lvl}>${walk(child)}</h${lvl}>`
            }
            else if (name === 'p') html += `<p>${walk(child) || '&nbsp;'}</p>`
            else if (name === 'list') html += `<ul>${walk(child)}</ul>`
            else if (name === 'list-item') html += `<li>${walk(child)}</li>`
            else if (name === 's') html += '&nbsp;'.repeat(parseInt(child.getAttribute('text:c')) || 1)
            else if (name === 'tab') html += '&emsp;'
            else if (name === 'line-break') html += '<br>'
            else if (name === 'table') html += `<table>${walk(child)}</table>`
            else if (name === 'table-row') html += `<tr>${walk(child)}</tr>`
            else if (name === 'table-cell') html += `<td>${walk(child)}</td>`
            else if (['note', 'annotation', 'tracked-changes', 'sequence-decls', 'table-columns', 'table-column'].includes(name)) continue
            else html += walk(child)
        }
        return html
    }
    const body = doc.getElementsByTagNameNS('*', 'text')[0]
        ?? doc.getElementsByTagNameNS('*', 'body')[0]
    const meta = entries.find(e => e.filename === 'meta.xml')
    let title = null, author = null
    if (meta) {
        const m = new DOMParser().parseFromString(await meta.getData(new TextWriter()), 'application/xml')
        title = m.getElementsByTagNameNS('*', 'title')[0]?.textContent || null
        author = m.getElementsByTagNameNS('*', 'initial-creator')[0]?.textContent || null
    }
    return { html: body ? walk(body) : '', title, author }
}

let mammothPromise
const loadMammoth = () => mammothPromise ??= new Promise((resolve, reject) => {
    if (globalThis.mammoth) return resolve(globalThis.mammoth)
    const s = document.createElement('script')
    s.src = new URL('../lib/mammoth.browser.min.js', import.meta.url).href
    s.onload = () => resolve(globalThis.mammoth)
    s.onerror = () => { mammothPromise = null; reject(new FriendlyError('Het onderdeel voor Word-bestanden kon niet laden.')) }
    document.head.append(s)
})

const readDataURL = file => new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(r.result)
    r.onerror = () => reject(r.error)
    r.readAsDataURL(file)
})

// ---------- HTML -> boek ----------
const SECTION_STYLE = `
    img, svg, video { max-width: 100%; height: auto; }
    pre { white-space: pre-wrap; }
    table { border-collapse: collapse; max-width: 100%; }
    td, th { border: 1px solid rgba(128,128,128,.4); padding: .2em .4em; }
    h1, h2, h3 { line-height: 1.25; }
    .jl-image-page { margin: 0; text-align: center; }
    .jl-image-page img { max-height: 95vh; }
`

const sectionTemplate = (title, body, lang) => `<!DOCTYPE html>
<html${lang ? ` lang="${esc(lang)}"` : ''}><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>${SECTION_STYLE}</style></head><body>${body}</body></html>`

const makeHtmlBook = ({ title, author, html, cover = null, lang = null }) => {
    const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html')
    for (const el of doc.querySelectorAll('script, iframe, object, embed, link, meta, base, form')) el.remove()
    let root = doc.body
    while (root.children.length === 1 && /^(DIV|SECTION|ARTICLE|MAIN)$/.test(root.firstElementChild.tagName)
        && !root.firstElementChild.querySelector(':scope > div:only-child > img:only-child')) root = root.firstElementChild

    let headingCount = 0
    for (const h of root.querySelectorAll('h1, h2, h3')) if (!h.id) h.id = `jl-h${headingCount++}`

    const MAX = 60000
    const groups = []
    let current = [], size = 0
    for (const node of [...root.childNodes]) {
        if (node.nodeType === 3 && !node.nodeValue.trim()) continue
        const isBreak = node.nodeType === 1 && /^H[12]$/.test(node.tagName)
        const len = node.nodeType === 1 ? node.outerHTML.length : node.nodeValue.length
        if (current.length && (isBreak || size + len > MAX)) { groups.push(current); current = []; size = 0 }
        current.push(node); size += len
    }
    if (current.length) groups.push(current)
    if (!groups.length) groups.push([doc.createTextNode('')])

    const urls = []
    const idMap = new Map()
    const toc = []
    const sections = groups.map((nodes, index) => {
        const wrap = doc.createElement('div')
        for (const n of nodes) wrap.append(n.cloneNode(true))
        for (const el of wrap.querySelectorAll('[id]')) idMap.set(el.id, index)
        let parent = null
        for (const h of wrap.querySelectorAll('h1, h2, h3')) {
            const label = h.textContent.replace(/\s+/g, ' ').trim()
            if (!label) continue
            const item = { label, href: `${index}#${h.id}`, subitems: null }
            if (h.tagName === 'H3' && parent) (parent.subitems ??= []).push(item)
            else { toc.push(item); parent = item }
        }
        const str = sectionTemplate(title, wrap.innerHTML, lang)
        const blob = new Blob([str], { type: 'text/html' })
        const url = URL.createObjectURL(blob)
        urls.push(url)
        return {
            id: index, linear: 'yes',
            load: () => url,
            createDocument: () => new DOMParser().parseFromString(str, 'text/html'),
            size: Math.max(1, wrap.textContent.length),
        }
    })
    if (!toc.length) {
        if (sections.length === 1) toc.push({ label: title, href: '0' })
        else sections.forEach((s, i) => toc.push({ label: `Deel ${i + 1}`, href: `${i}` }))
    }

    return {
        metadata: { title, author: author ? [{ name: author }] : [], language: lang ?? undefined },
        dir: 'ltr',
        sections,
        toc,
        getCover: () => cover,
        resolveHref: href => {
            const [a, b] = href.split('#')
            if (a !== '') return { index: Number(a), anchor: b ? d => d.getElementById(b) : undefined }
            if (!idMap.has(b)) return null
            return { index: idMap.get(b), anchor: d => d.getElementById(b) }
        },
        splitTOCHref: href => {
            const [a, b] = (href ?? '').split('#')
            return [Number(a), b]
        },
        getTOCFragment: (d, id) => d.getElementById(id),
        isExternal: uri => /^\w+:/i.test(uri),
        destroy: () => urls.forEach(u => URL.revokeObjectURL(u)),
    }
}

const convertToBook = async (file, info) => {
    const fallbackTitle = titleFromFileName(file.name)
    switch (info.ext) {
        case 'txt': case 'text':
            return makeHtmlBook({ title: fallbackTitle, html: txtToHtml(decodeText(await file.arrayBuffer())) })
        case 'md': case 'markdown':
            return makeHtmlBook({ title: fallbackTitle, html: mdToHtml(decodeText(await file.arrayBuffer())) })
        case 'html': case 'htm': case 'xhtml': {
            const text = decodeText(await file.arrayBuffer())
            const d = new DOMParser().parseFromString(text, 'text/html')
            const styles = [...d.querySelectorAll('style')].map(s => s.outerHTML).join('')
            const title = d.querySelector('title')?.textContent?.trim() || fallbackTitle
            const author = d.querySelector('meta[name="author"]')?.getAttribute('content') || null
            return makeHtmlBook({ title, author, html: styles + d.body.innerHTML, lang: d.documentElement.lang || null })
        }
        case 'docx': {
            const mammoth = await loadMammoth()
            const result = await mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() })
            return makeHtmlBook({ title: fallbackTitle, html: result.value })
        }
        case 'odt': {
            const { html, title, author } = await odtToHtml(file)
            return makeHtmlBook({ title: title || fallbackTitle, author, html })
        }
        case 'rtf':
            return makeHtmlBook({ title: fallbackTitle, html: rtfToHtml(decodeText(await file.arrayBuffer())) })
        default: {
            const url = await readDataURL(file)
            return makeHtmlBook({
                title: fallbackTitle,
                html: `<figure class="jl-image-page"><img src="${url}" alt=""></figure>`,
                cover: file,
            })
        }
    }
}

// Opent een bestand en geeft een boek-object terug, of gooit een FriendlyError.
export const openBookFile = async file => {
    const info = formatInfo(file.name)
    if (info.kind === 'unsupported') throw new FriendlyError(info.reason)
    if (!file.size) throw new FriendlyError('Dit bestand is leeg.')

    if (info.kind === 'convert') {
        try { return await convertToBook(file, info) }
        catch (e) {
            if (e instanceof FriendlyError) throw e
            console.error(e)
            throw new FriendlyError(`Dit ${info.label}-bestand kon ik niet lezen.`)
        }
    }

    if (['epub', 'kepub'].includes(info.ext) && await checkEpubDRM(file)) throw new FriendlyError(DRM_MESSAGE)
    if (['mobi', 'azw', 'azw3', 'prc'].includes(info.ext) && await checkMobiDRM(file)) throw new FriendlyError(DRM_MESSAGE)

    try {
        return await makeBook(file)
    } catch (e) {
        console.error(e)
        if (info.kind === 'unknown') throw new FriendlyError(`Bestanden van het type ${info.label} kan ik niet openen. Ondersteund: ${SUPPORTED_LIST}.`)
        throw new FriendlyError(`Dit ${info.label}-bestand kon ik niet openen. Mogelijk is het beschadigd of beveiligd.`)
    }
}

// Haalt titel, auteur en omslag op voor in de boekenkast.
const formatLang = x => !x ? '' : typeof x === 'string' ? x : x[Object.keys(x)[0]] ?? ''
const formatPerson = p => typeof p === 'string' ? p : formatLang(p?.name)
export const formatAuthor = a => Array.isArray(a) ? a.map(formatPerson).filter(Boolean).join(', ') : formatPerson(a)
export const formatTitle = t => formatLang(t)

export const makeThumbnail = async blob => {
    if (!blob) return null
    try {
        const bmp = await createImageBitmap(blob)
        const w = 320, h = Math.round(bmp.height * (w / bmp.width))
        const canvas = document.createElement('canvas')
        canvas.width = w; canvas.height = Math.min(h, 640)
        canvas.getContext('2d').drawImage(bmp, 0, 0, w, h)
        bmp.close?.()
        return canvas.toDataURL('image/jpeg', 0.82)
    } catch (e) {
        console.warn('Omslag maken mislukt', e)
        return null
    }
}
