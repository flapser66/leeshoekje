// Reservekopie: alles in één zip-bestand dat je zelf bewaart, en weer terugzet.
// Er gaat niets naar internet; het bestand blijft bij jou.
//
// Inhoud van de zip:
//   leeshoekje.json   boeken (titel, voortgang, omslag), markeringen, notities, bladwijzers
//   boeken/<id>       de boekbestanden zelf (alleen bij een volledige kopie)

import * as S from './store.js'

const MANIFEST = 'leeshoekje.json'

// ---------- zip schrijven (zonder compressie: boeken zijn meestal al gecomprimeerd) ----------
const CRC_TABLE = (() => {
    const t = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
        let c = n
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1
        t[n] = c >>> 0
    }
    return t
})()
function crc32(bytes) {
    let c = 0xFFFFFFFF
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8)
    return (c ^ 0xFFFFFFFF) >>> 0
}
function dosTime(d) {
    return {
        time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
        date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
    }
}

async function makeZip(entries) {
    const enc = new TextEncoder()
    const { time, date } = dosTime(new Date())
    const parts = [], central = []
    let offset = 0
    for (const { name, data } of entries) {
        const bytes = data instanceof Uint8Array ? data : new Uint8Array(await data.arrayBuffer())
        const nameBytes = enc.encode(name)
        const crc = crc32(bytes)
        const local = new DataView(new ArrayBuffer(30))
        local.setUint32(0, 0x04034b50, true)
        local.setUint16(4, 20, true)          // versie
        local.setUint16(6, 0x0800, true)      // namen in UTF-8
        local.setUint16(8, 0, true)           // opgeslagen, niet gecomprimeerd
        local.setUint16(10, time, true)
        local.setUint16(12, date, true)
        local.setUint32(14, crc, true)
        local.setUint32(18, bytes.length, true)
        local.setUint32(22, bytes.length, true)
        local.setUint16(26, nameBytes.length, true)
        local.setUint16(28, 0, true)
        parts.push(local, nameBytes, bytes)

        const cen = new DataView(new ArrayBuffer(46))
        cen.setUint32(0, 0x02014b50, true)
        cen.setUint16(4, 20, true)
        cen.setUint16(6, 20, true)
        cen.setUint16(8, 0x0800, true)
        cen.setUint16(10, 0, true)
        cen.setUint16(12, time, true)
        cen.setUint16(14, date, true)
        cen.setUint32(16, crc, true)
        cen.setUint32(20, bytes.length, true)
        cen.setUint32(24, bytes.length, true)
        cen.setUint16(28, nameBytes.length, true)
        cen.setUint32(42, offset, true)
        central.push(cen, nameBytes)
        offset += 30 + nameBytes.length + bytes.length
    }
    const cenSize = central.reduce((n, p) => n + p.byteLength, 0)
    const end = new DataView(new ArrayBuffer(22))
    end.setUint32(0, 0x06054b50, true)
    end.setUint16(8, entries.length, true)
    end.setUint16(10, entries.length, true)
    end.setUint32(12, cenSize, true)
    end.setUint32(16, offset, true)
    return new Blob([...parts, ...central, end], { type: 'application/zip' })
}

// ---------- kopie maken ----------
export async function makeBackup({ withBooks = true, appVersion = '', onProgress } = {}) {
    const books = await S.getAllBooks()
    const notes = await S.getAllNotes()
    const entries = []
    const missing = []
    if (withBooks) {
        for (const [i, b] of books.entries()) {
            onProgress?.(i + 1, books.length)
            try { entries.push({ name: `boeken/${b.id}`, data: await S.loadFile(b) }) }
            catch (e) { console.warn('Niet in de kopie:', b.title, e); missing.push(b.title) }
        }
    }
    const manifest = {
        app: 'leeshoekje', kind: 'reservekopie', format: 1, appVersion,
        created: new Date().toISOString(), withBooks, books, notes,
    }
    entries.unshift({ name: MANIFEST, data: new TextEncoder().encode(JSON.stringify(manifest)) })
    const blob = await makeZip(entries)
    const day = new Date().toISOString().slice(0, 10)
    const file = new File([blob], `leeshoekje-${withBooks ? 'reservekopie' : 'markeringen'}-${day}.zip`, { type: 'application/zip' })
    try { localStorage.setItem('jl-last-backup', String(Date.now())) } catch {}
    return { file, count: books.length, missing }
}

export const lastBackup = () => {
    try { return Number(localStorage.getItem('jl-last-backup')) || 0 } catch { return 0 }
}

// Bewaren: op iPad/iPhone via het deel-menu (Bewaar in Bestanden), elders als download.
export async function saveBackupFile(file) {
    const apple = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
    if (apple && navigator.canShare?.({ files: [file] })) {
        try { await navigator.share({ files: [file], title: file.name }); return 'shared' }
        catch (e) { if (e.name === 'AbortError') return 'cancelled' }
    }
    const url = URL.createObjectURL(file)
    const a = Object.assign(document.createElement('a'), { href: url, download: file.name })
    document.body.append(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
    return 'downloaded'
}

// ---------- terugzetten ----------
const zipModule = () => import('../lib/foliate-js/vendor/zip.js')

async function openZip(file) {
    const { configure, ZipReader, BlobReader } = await zipModule()
    configure({ useWebWorkers: false })
    const reader = new ZipReader(new BlobReader(file))
    return { reader, entries: await reader.getEntries() }
}

// Is dit bestand een reservekopie van deze app?
export async function isBackupFile(file) {
    if (!/\.zip$/i.test(file.name) && file.type !== 'application/zip') return false
    try {
        const { reader, entries } = await openZip(file)
        await reader.close()
        return entries.some(e => e.filename === MANIFEST)
    } catch { return false }
}

export async function restoreBackup(file, { onProgress } = {}) {
    const { TextWriter, BlobWriter } = await zipModule()
    const { reader, entries } = await openZip(file)
    try {
        const byName = new Map(entries.map(e => [e.filename, e]))
        const m = byName.get(MANIFEST)
        if (!m) throw new Error('Dit is geen reservekopie van Jaspers leeshoekje.')
        const manifest = JSON.parse(await m.getData(new TextWriter()))
        if (manifest.app !== 'leeshoekje') throw new Error('Dit is geen reservekopie van Jaspers leeshoekje.')

        const result = { added: 0, updated: 0, notes: 0, noFile: [] }
        const present = new Set()
        const backupBooks = manifest.books ?? []
        for (const [i, b] of backupBooks.entries()) {
            onProgress?.(i + 1, backupBooks.length)
            const existing = await S.getBook(b.id)
            if (existing) {
                present.add(b.id)
                // de nieuwste leesplek wint
                if ((b.lastRead || 0) > (existing.lastRead || 0)) {
                    await S.updateBook(b.id, {
                        location: b.location, progress: b.progress, lastRead: b.lastRead,
                        chapter: b.chapter, finished: b.finished || existing.finished,
                    })
                    result.updated++
                }
                continue
            }
            const entry = byName.get(`boeken/${b.id}`)
            if (!entry) { result.noFile.push(b.title); continue }
            const blob = await entry.getData(new BlobWriter(b.mime || 'application/octet-stream'))
            const storedIn = await S.saveFile(b.id, new File([blob], b.fileName || b.id, { type: b.mime || '' }))
            await S.putBook({ ...b, storedIn })
            present.add(b.id)
            result.added++
        }
        // markeringen, notities en bladwijzers samenvoegen
        for (const n of manifest.notes ?? []) {
            if (!present.has(n.bookId)) continue
            const local = await S.getNote(n.id)
            if (!local || (n.modified || n.created || 0) > (local.modified || local.created || 0)) {
                await S.putNote(n)
                if (!local) result.notes++
            }
        }
        return result
    } finally {
        await reader.close().catch(() => {})
    }
}
