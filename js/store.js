// Opslag op het apparaat zelf. Niets gaat naar internet.
// - Boekbestanden: eigen map "Boeken" in de privé-opslag van de app (OPFS).
//   Lukt dat niet (oudere browser), dan in IndexedDB.
// - Gegevens over boeken, markeringen en bladwijzers: IndexedDB.

const DB_NAME = 'jasper-leest'
const DB_VERSION = 1
let dbPromise

const req = r => new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
})

const openDB = () => dbPromise ??= new Promise((resolve, reject) => {
    const r = indexedDB.open(DB_NAME, DB_VERSION)
    r.onupgradeneeded = () => {
        const db = r.result
        if (!db.objectStoreNames.contains('books')) db.createObjectStore('books', { keyPath: 'id' })
        if (!db.objectStoreNames.contains('files')) db.createObjectStore('files')
        if (!db.objectStoreNames.contains('notes')) {
            const notes = db.createObjectStore('notes', { keyPath: 'id' })
            notes.createIndex('bookId', 'bookId')
        }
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
export const putBook = async book => req((await store('books', 'readwrite')).put(book))
export const updateBook = async (id, changes) => {
    const book = await getBook(id)
    if (!book) return
    Object.assign(book, changes)
    await putBook(book)
    return book
}

// ---- bestanden ----
const booksDir = async () => {
    const root = await navigator.storage.getDirectory()
    return root.getDirectoryHandle('Boeken', { create: true })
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
    for (const n of await getNotes(meta.id)) await deleteNote(n.id)
}

// ---- markeringen en bladwijzers ----
export const getNotes = async bookId =>
    req((await store('notes')).index('bookId').getAll(bookId))
export const getAllNotes = async () => req((await store('notes')).getAll())
export const getNote = async id => req((await store('notes')).get(id))
export const putNote = async note => req((await store('notes', 'readwrite')).put(note))
export const deleteNote = async id => req((await store('notes', 'readwrite')).delete(id))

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
