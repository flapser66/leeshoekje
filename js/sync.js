// Synchroniseren met de online kluis (zie worker/kluis.js).
// Boeken, leesplek, markeringen en bladwijzers staan in één overzicht ("staat"); de boekbestanden
// apart. Bij elke ronde: overzicht ophalen, samenvoegen met wat op dit apparaat staat (het nieuwste
// wint), lokaal bijwerken, ontbrekende bestanden uploaden en het samengevoegde overzicht terugzetten.

import * as S from './store.js'
import { KLUIS_URL } from './config.js'

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'   // zonder 0/O, 1/I/L
export function newCode() {
    const r = crypto.getRandomValues(new Uint8Array(20))
    const chars = [...r].map(b => ALPHABET[b % ALPHABET.length])
    return [0, 4, 8, 12, 16].map(i => chars.slice(i, i + 4).join('')).join('-')
}
export const normalizeCode = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/(.{4})(?=.)/g, '$1-')
export const validCode = c => /^[A-Z2-9]{4}(-[A-Z2-9]{4}){4}$/.test(c)
export const kluisConfigured = () => !!KLUIS_URL

export class KluisError extends Error {
    constructor(msg, status) { super(msg); this.status = status }
}

async function call(code, path, { method = 'GET', body, headers = {}, onProgress } = {}) {
    let res
    try {
        res = await fetch(KLUIS_URL.replace(/\/$/, '') + path, {
            method, body, cache: 'no-store',
            headers: { 'X-Kluis': code, ...headers },
        })
    } catch { throw new KluisError(navigator.onLine ? 'De online opslag is niet bereikbaar.' : 'Geen internet.', 0) }
    if (!res.ok) {
        let msg = ''
        try { msg = (await res.json()).fout } catch {}
        throw new KluisError(msg || `Fout ${res.status}`, res.status)
    }
    return res
}

export async function createKluis(code, invite) {
    await call(code, '/aanmaken', { method: 'POST', headers: { 'X-Uitnodiging': invite } })
}
export async function checkKluis(code) {
    await call(code, '/status')
}
// naam van een online leeshoekje (bij koppelen op een nieuw apparaat)
export async function remoteName(code) {
    try { return (await (await call(code, '/staat')).json()).name || '' } catch { return '' }
}

// velden die alleen op dit apparaat horen
const LOCAL_ONLY = ['storedIn']
const strip = b => { const o = { ...b }; for (const k of LOCAL_ONLY) delete o[k]; return o }
const stamp = x => x?.updatedAt || x?.modified || x?.created || x?.added || 0

// Cloudflare maakt van een versienummer onderweg soms een "zwakke" versie (W/"abc") als het antwoord
// gecomprimeerd wordt. De kluis kent alleen "abc"; zonder dit weigert hij elke keer met 'intussen gewijzigd'.
const cleanTag = t => String(t || '"leeg"').replace(/^W\//i, '')

let running = null
let again = false

// Eén synchronisatieronde. Geeft een kort verslag terug.
export function sync(code, opts) {
    if (running) { again = true; return running }
    running = (async () => {
        let report
        try {
            do { again = false; report = await syncOnce(code, opts) } while (again)
        } finally { running = null }
        return report
    })()
    return running
}

async function syncOnce(code, { onProgress, onUpdate, name } = {}) {
    for (let attempt = 0; attempt < 4; attempt++) {
        const res = await call(code, '/staat')
        const etag = cleanTag(res.headers.get('ETag'))
        const remote = await res.json()
        const rBooks = remote.books ?? {}, rNotes = remote.notes ?? {}, rDeleted = remote.deleted ?? {}

        const localBooks = Object.fromEntries((await S.getAllBooks()).map(b => [b.id, b]))
        const localNotes = Object.fromEntries((await S.getAllNotes()).map(n => [n.id, n]))
        const tomb = Object.fromEntries((await S.getTombstones()).map(t => [t.id, t.at]))
        const deleted = { ...rDeleted }
        for (const [id, at] of Object.entries(tomb)) deleted[id] = Math.max(deleted[id] || 0, at)

        const books = {}, notes = {}
        const report = { added: 0, removed: 0, uploaded: 0, tooBig: [] }

        // boeken samenvoegen: de nieuwste versie wint, verwijderen wint als dat later gebeurde
        for (const id of new Set([...Object.keys(rBooks), ...Object.keys(localBooks)])) {
            const r = rBooks[id], l = localBooks[id]
            const newest = !r ? l : !l ? r : (stamp(l) >= stamp(r) ? l : r)
            if (deleted[id] && deleted[id] >= stamp(newest)) continue
            books[id] = strip(newest)
            if (r?.cloudFile || l?.cloudFile) books[id].cloudFile = true
        }
        for (const id of new Set([...Object.keys(rNotes), ...Object.keys(localNotes)])) {
            const r = rNotes[id], l = localNotes[id]
            const newest = !r ? l : !l ? r : (stamp(l) >= stamp(r) ? l : r)
            if (deleted[id] && deleted[id] >= stamp(newest)) continue
            if (!books[newest.bookId]) continue
            notes[id] = newest
        }

        // 1. eerst het overzicht online zetten, zodat andere apparaten de boeken meteen zien
        const state = { version: 1, name: name || remote.name || '', books, notes, deleted: prune(deleted), updated: Date.now() }
        report.name = state.name
        let tag
        try {
            tag = cleanTag((await call(code, '/staat', { method: 'PUT', body: JSON.stringify(state), headers: { 'Content-Type': 'application/json', 'If-Match': etag } })).headers.get('ETag'))
        } catch (e) {
            if (e.status === 412) continue
            throw e
        }

        // 2. dit apparaat bijwerken
        await S.quietly(async () => {
            for (const [id, b] of Object.entries(books)) {
                const l = localBooks[id]
                if (!l) { await S.putBook({ ...b, storedIn: 'cloud' }); report.added++ }
                else if (stamp(b) > stamp(l) || (b.cloudFile && !l.cloudFile)) await S.putBook({ ...b, storedIn: l.storedIn })
            }
            for (const id of Object.keys(localBooks)) {
                if (!books[id]) { await S.deleteBook(localBooks[id]); report.removed++ }
            }
            for (const [id, n] of Object.entries(notes)) {
                const l = localNotes[id]
                if (!l || stamp(n) > stamp(l)) await S.putNote(n)
            }
            for (const id of Object.keys(localNotes)) if (!notes[id]) await S.deleteNote(id)
            for (const id of Object.keys(tomb)) await S.removeTombstone(id)
        })
        onUpdate?.(report)

        // 3. ontbrekende bestanden uploaden; na elk boek het overzicht bijwerken
        const uploads = Object.values(books).filter(b => !b.cloudFile && localBooks[b.id] && localBooks[b.id].storedIn !== 'cloud')
        for (const [i, b] of uploads.entries()) {
            onProgress?.(`Boek online zetten (${i + 1} van ${uploads.length})…`)
            let file
            try { file = await S.loadFile(localBooks[b.id]) } catch { continue }
            try {
                await call(code, `/boek/${b.id}`, { method: 'PUT', body: file, headers: { 'Content-Type': file.type || 'application/octet-stream' } })
            } catch (e) {
                if (e.status === 413 || e.status === 507) { report.tooBig.push(b.title); continue }
                throw e
            }
            b.cloudFile = true
            report.uploaded++
            await S.quietly(() => S.updateBook(b.id, { cloudFile: true }, { local: true }))
            state.updated = Date.now()
            try {
                tag = cleanTag((await call(code, '/staat', { method: 'PUT', body: JSON.stringify(state), headers: { 'Content-Type': 'application/json', 'If-Match': tag } })).headers.get('ETag'))
            } catch (e) {
                // iemand anders veranderde intussen iets: de volgende ronde voegt alles weer samen
                if (e.status === 412) { again = true; break }
                throw e
            }
        }

        // bestanden van verwijderde boeken online opruimen
        for (const id of Object.keys(deleted)) {
            if ((rBooks[id]?.cloudFile || localBooks[id]?.cloudFile) && !books[id])
                call(code, `/boek/${id}`, { method: 'DELETE' }).catch(() => {})
        }
        return report
    }
    throw new KluisError('Het lukte niet om bij te werken; probeer het zo nog eens.', 412)
}

// oude verwijder-markeringen na 90 dagen vergeten
function prune(deleted) {
    const cutoff = Date.now() - 90 * 86400e3
    return Object.fromEntries(Object.entries(deleted).filter(([, at]) => at > cutoff))
}

// Een boek dat alleen online staat ophalen en op dit apparaat bewaren
export async function downloadBook(code, meta, onProgress) {
    const res = await call(code, `/boek/${meta.id}`)
    const total = Number(res.headers.get('Content-Length')) || meta.size || 0
    const reader = res.body.getReader()
    const chunks = []
    let loaded = 0
    for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        chunks.push(value); loaded += value.length
        if (total) onProgress?.(Math.min(1, loaded / total))
    }
    const file = new File(chunks, meta.fileName || meta.id, { type: res.headers.get('Content-Type') || meta.mime || '' })
    const storedIn = await S.saveFile(meta.id, file)
    await S.updateBook(meta.id, { storedIn }, { local: true })
    return { ...meta, storedIn }
}
