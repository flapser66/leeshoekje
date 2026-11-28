// Opslag op het apparaat zelf. Niets gaat naar internet.
// - Boekbestanden: eigen map "Boeken" in de privé-opslag van de app (OPFS).
//   Lukt dat niet (oudere browser), dan in IndexedDB.
// - Gegevens over boeken, markeringen en bladwijzers: IndexedDB.

// Meerdere leeshoekjes per apparaat: elk heeft een eigen database en een eigen map met boeken.
// Het eerste (oorspronkelijke) leeshoekje heeft id '' en gebruikt de oude namen, zodat bestaande
// boeken gewoon blijven staan.
let PROFILE = ''
const dbName = () => PROFILE ? `jasper-leest-${PROFILE}` : 'jasper-leest'
const dirName = () => PROFILE ? `Boeken-${PROFILE}` : 'Boeken'
const DB_VERSION = 2
let dbPromise
export const setProfile = id => {
    if (id === PROFILE && dbPromise) return
    try { dbPromise?.then(db => db.close()) } catch {}
    PROFILE = id || ''
    dbPromise = null
}
export const currentProfile = () => PROFILE

// Wijzigingen melden (voor het synchroniseren); tijdens het binnenhalen van online wijzigingen stil
export const changes = new EventTarget()
let silent = 0
export async function quietly(fn) { silent++; try { return await fn() } finally { silent-- } }
const changed = what => { if (!silent) changes.dispatchEvent(new CustomEvent('change', { detail: what })) }

const req = r => new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
})

const openDB = () => dbPromise ??= new Promise((resolve, reject) => {
    const r = indexedDB.open(dbName(), DB_VERSION)
    r.onupgradeneeded = () => {
        const db = r.result
        if (!db.objectStoreNames.contains('books')) db.createObjectStore('books', { keyPath: 'id' })
        if (!db.objectStoreNames.contains('files')) db.createObjectStore('files')
        if (!db.objectStoreNames.contains('notes')) {
            const notes = db.createObjectStore('notes', { keyPath: 'id' })
            notes.createIndex('bookId', 'bookId')
        }
        // verwijderde boeken en markeringen onthouden, zodat ze ook op andere apparaten verdwijnen
        if (!db.objectStoreNames.contains('tombstones')) db.createObjectStore('tombstones', { keyPath: 'id' })
    }
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
})

const store = async (name, mode = 'readonly') =>
    (await openDB()).transaction(name, mode).objectStore(name)

export const makeId = () =>
    Date.now().toString(36) + Math.random().toString(36).slice(2, 8)

// ---- boeken ----
export const getAllBooks = async () => req((await store('books')).getAll())
export const getBook = async id => req((await store('books')).get(id))
export const putBook = async (book, { local = false } = {}) => {
    if (!local && !silent) book.updatedAt = Date.now()
    const r = await req((await store('books', 'readwrite')).put(book))
    if (!local) changed('book')
    return r
}
// local: alleen iets dat op dit apparaat hoort (zoals waar het bestand staat); telt niet als wijziging
export const updateBook = async (id, changes, opts) => {
    const book = await getBook(id)
    if (!book) return
    Object.assign(book, changes)
    await putBook(book, opts)
    return book
}

// ---- bestanden ----
const booksDir = async () => {
    const root = await navigator.storage.getDirectory()
    return root.getDirectoryHandle(dirName(), { create: true })
}

export const saveFile = async (id, file) => {
    try {
        if (!navigator.storage?.getDirectory) throw new Error('geen OPFS')
        const dir = await booksDir()
        const handle = await dir.getFileHandle(id, { create: true })
        if (!handle.createWritable) throw new Error('geen createWritable')
        const writable = await handle.createWritable()
        await writable.write(file)
        await writable.close()
        return 'opfs'
    } catch (e) {
        console.info('Opslaan in IndexedDB in plaats van OPFS:', e.message)
        const blob = new Blob([await file.arrayBuffer()], { type: file.type })
        await req((await store('files', 'readwrite')).put(blob, id))
        return 'idb'
    }
}

export const loadFile = async meta => {
    let blob
    if (meta.storedIn === 'opfs') {
        const dir = await booksDir()
        const handle = await dir.getFileHandle(meta.id)
        blob = await handle.getFile()
    } else {
        blob = await req((await store('files')).get(meta.id))
    }
    if (!blob) throw new Error('Bestand niet gevonden in de opslag')
    return new File([blob], meta.fileName, { type: blob.type || meta.mime || '' })
}

const removeFile = async meta => {
    try {
        if (meta.storedIn === 'opfs') await (await booksDir()).removeEntry(meta.id)
        else await req((await store('files', 'readwrite')).delete(meta.id))
    } catch (e) { console.warn(e) }
}

export const deleteBook = async meta => {
    await removeFile(meta)
    await req((await store('books', 'readwrite')).delete(meta.id))
    for (const n of await getNotes(meta.id)) await req((await store('notes', 'readwrite')).delete(n.id))
    if (!silent) await addTombstone(meta.id, 'book')
    changed('book')
}
// alleen het bestand weghalen (het boek blijft in de kast en staat nog online)
export const removeLocalFile = async meta => removeFile(meta)

// ---- verwijderd ----
const addTombstone = async (id, kind) => req((await store('tombstones', 'readwrite')).put({ id, kind, at: Date.now() }))
export const getTombstones = async () => req((await store('tombstones')).getAll())
export const removeTombstone = async id => req((await store('tombstones', 'readwrite')).delete(id))

// ---- markeringen en bladwijzers ----
export const getNotes = async bookId =>
    req((await store('notes')).index('bookId').getAll(bookId))
export const getAllNotes = async () => req((await store('notes')).getAll())
export const getNote = async id => req((await store('notes')).get(id))
export const putNote = async note => {
    if (!silent) note.modified = Date.now()
    const r = await req((await store('notes', 'readwrite')).put(note))
    changed('note')
    return r
}
export const deleteNote = async id => {
    await req((await store('notes', 'readwrite')).delete(id))
    if (!silent) await addTombstone(id, 'note')
    changed('note')
}

// Is er in dit leeshoekje al iets bewaard? (om een nieuw apparaat te herkennen)
export const hasAnyData = async () => {
    try {
        const dbs = await indexedDB.databases?.()
        if (dbs && !dbs.some(d => d.name === dbName())) return false
        return (await getAllBooks()).length > 0
    } catch { return false }
}

// ---- opslagruimte ----
export const requestPersist = async () => {
    try {
        if (await navigator.storage?.persisted?.()) return true
        return await navigator.storage?.persist?.() ?? false
    } catch { return false }
}
export const isPersisted = async () => {
    try { return await navigator.storage?.persisted?.() ?? false } catch { return false }
}
export const estimate = async () => {
    try { return await navigator.storage?.estimate?.() ?? null } catch { return null }
}

// ---- instellingen (klein, per apparaat) ----
export const loadSettings = defaults => {
    try {
        return { ...defaults, ...JSON.parse(localStorage.getItem('jl-settings') || '{}') }
    } catch { return { ...defaults } }
}
export const saveSettings = settings => {
    try { localStorage.setItem('jl-settings', JSON.stringify(settings)) } catch {}
}
