import '../lib/foliate-js/view.js'
import { Overlayer } from '../lib/foliate-js/overlayer.js'
import * as CFI from '../lib/foliate-js/epubcfi.js'
import * as S from './store.js'
import {
    openBookFile, formatInfo, FriendlyError, SUPPORTED_LIST,
    formatTitle, formatAuthor, makeThumbnail, titleFromFileName,
} from './convert.js'
import { initDiscover } from './discover.js'
import * as Backup from './backup.js'
import { lookup as lookupWord, wordFromSelection, OfflineError } from './dictionary.js'
import * as Piper from './piper.js'
import * as Sync from './sync.js'
import { ReadAloud, ttsSupported, voicesFor, voicesReady, sampleVoice, voiceScore } from './tts.js'

const APP_VERSION = '1.9.5'
const $ = s => document.querySelector(s)
const $$ = s => [...document.querySelectorAll(s)]
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms) } }
const pct = f => `${Math.round((f ?? 0) * 100)}%`

const DEFAULTS = {
    theme: 'papier', font: 'original', fontSize: 100, lineHeight: 1.5, margin: 5,
    justify: true, flow: 'paginated', columns: 'auto', warmth: 0, dim: 0, paper: 'echt', einkFlash: true,
    autoNight: false, nightFrom: '20:00', nightTo: '07:00',
    ttsRate: 1, ttsVoices: {},
    sort: 'recent', filter: 'all', appTheme: 'auto',
}
let settings = S.loadSettings(DEFAULTS)
const saveSettings = () => S.saveSettings(settings)

// ================= algemeen =================
let toastTimer
function toast(msg, { error = false, ms = 3200 } = {}) {
    const t = $('#toast')
    t.textContent = msg
    t.classList.toggle('error', error)
    t.classList.add('show')
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => t.classList.remove('show'), ms)
}
const hideToast = () => $('#toast').classList.remove('show')

let dialogResolve = null
function openDialog(html) {
    const d = $('#dialog')
    d.innerHTML = html
    $('#scrim').classList.add('show')
    d.classList.add('show')
    return d
}
function closeDialog(value) {
    $('#dialog').classList.remove('show')
    $('#scrim').classList.remove('show')
    const r = dialogResolve
    dialogResolve = null
    r?.(value)
}
$('#scrim').addEventListener('click', () => closeDialog(false))

function confirmDialog(title, text, okLabel = 'OK', danger = false) {
    return new Promise(resolve => {
        dialogResolve = resolve
        const d = openDialog(`<h3>${esc(title)}</h3><p>${esc(text)}</p>
            <div class="actions"><button class="btn ghost" data-no>Annuleren</button>
            <button class="btn ${danger ? 'danger' : 'primary'}" data-yes>${esc(okLabel)}</button></div>`)
        d.querySelector('[data-no]').onclick = () => closeDialog(false)
        d.querySelector('[data-yes]').onclick = () => closeDialog(true)
    })
}

function showScreen(name) {
    for (const s of $$('.screen')) s.classList.toggle('active', s.id === name)
    updateThemeColor()
}

function applyAppTheme() {
    const root = document.documentElement
    if (settings.appTheme === 'auto') delete root.dataset.theme
    else root.dataset.theme = settings.appTheme
    updateThemeColor()
}
function updateThemeColor() {
    const meta = document.querySelector('meta[name="theme-color"]')
    if ($('#reader').classList.contains('active')) meta.content = THEMES[readerTheme()].bg
    else meta.content = getComputedStyle(document.body).backgroundColor || '#14213d'
}

// ================= boekenkast =================
let books = []

const PALETTE = ['#355c7d', '#6c5b7b', '#b05a73', '#2a6f6a', '#8a5a44', '#3d5a80', '#6f4a8e', '#4f6f52', '#9c4f2e', '#264653', '#7a3e48', '#41548a']
const hash = s => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h) }

function coverHTML(b) {
    if (b.cover) return `<div class="cover"><img src="${b.cover}" alt="" loading="lazy"></div>`
    const color = PALETTE[hash(b.title + b.author) % PALETTE.length]
    return `<div class="cover generated" style="--gen: linear-gradient(160deg, rgba(255,255,255,.10), rgba(0,0,0,.28)), ${color}">
        <div><div class="g-title">${esc(b.title)}</div><div class="g-orn"></div></div>
        <div class="g-author">${esc(b.author || b.format)}</div></div>`
}

const isDone = b => b.finished || b.progress >= 0.995
const statusOf = b => isDone(b) ? 'done' : b.lastRead ? 'reading' : 'new'

function greeting() {
    const h = new Date().getHours()
    return h < 6 ? 'Goedenacht' : h < 12 ? 'Goedemorgen' : h < 18 ? 'Goedemiddag' : 'Goedenavond'
}

async function refreshLibrary() {
    books = await S.getAllBooks()
    renderLibrary()
}

function renderLibrary() {
    $('#greeting').textContent = greeting()
    const has = books.length > 0
    $('#empty').hidden = has
    $('#lib-toolbar').hidden = !has
    $('#shelf').hidden = !has

    // verder lezen
    const current = books.filter(b => b.lastRead && !isDone(b)).sort((a, b) => b.lastRead - a.lastRead)[0]
    const cont = $('#continue')
    cont.hidden = !current
    if (current) {
        cont.innerHTML = `${coverHTML(current)}
            <div class="continue-info">
                <div class="continue-kicker">Verder lezen</div>
                <div class="continue-title">${esc(current.title)}</div>
                <div class="continue-author">${esc(current.author)}</div>
                <div class="continue-bar"><i style="width:${pct(current.progress)}"></i></div>
                <div class="continue-meta">${pct(current.progress)} gelezen${current.chapter ? ` · ${esc(current.chapter)}` : ''}</div>
            </div>
            <button class="btn">Lees verder</button>`
        cont.onclick = () => openReader(current.id)
    }

    // filter, zoek en sorteer
    const q = $('#lib-search').value.trim().toLowerCase()
    let list = books.filter(b => settings.filter === 'all' || statusOf(b) === settings.filter)
    if (q) list = list.filter(b => `${b.title} ${b.author}`.toLowerCase().includes(q))
    const by = {
        recent: (a, b) => (b.lastRead || b.added) - (a.lastRead || a.added),
        added: (a, b) => b.added - a.added,
        title: (a, b) => a.title.localeCompare(b.title, 'nl'),
        author: (a, b) => (a.author || '~').localeCompare(b.author || '~', 'nl') || a.title.localeCompare(b.title, 'nl'),
    }
    list.sort(by[settings.sort] ?? by.recent)

    for (const t of $$('#filter-tabs button')) t.classList.toggle('active', t.dataset.filter === settings.filter)
    $('#lib-sort').value = settings.sort

    const shelf = $('#shelf')
    if (has && !list.length) {
        shelf.innerHTML = `<p class="muted" style="grid-column:1/-1;color:var(--muted)">Geen boeken gevonden.</p>`
        return
    }
    shelf.innerHTML = list.map(b => {
        const st = statusOf(b)
        const badge = (st === 'new' ? '<span class="badge">Nieuw</span>' : st === 'done' ? '<span class="badge done">Uit</span>' : '')
            + (b.storedIn === 'cloud' ? '<span class="badge cloud" title="Staat online; wordt gedownload als je het opent"><svg viewBox="0 0 24 24"><path d="M7 18h10a4 4 0 0 0 .5-8 6 6 0 0 0-11.5 1.5A3.5 3.5 0 0 0 7 18z"/><path d="M12 10v6m-2.5-2.5L12 16l2.5-2.5"/></svg></span>' : '')
        return `<div class="book" data-id="${b.id}">
            <div style="position:relative">${coverHTML(b)}${badge}
                <button class="book-more" data-more aria-label="Meer over ${esc(b.title)}"><svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/></svg></button>
            </div>
            <div class="book-info">
                <div class="book-title">${esc(b.title)}</div>
                <div class="book-author">${esc(b.author || b.format)}</div>
                ${st === 'reading' ? `<div class="book-progress"><span class="bar"><i style="width:${pct(b.progress)}"></i></span>${pct(b.progress)}</div>` : ''}
            </div></div>`
    }).join('')
}

// klikken en lang indrukken op een boek
let pressTimer = null, pressed = false
$('#shelf').addEventListener('pointerdown', e => {
    const el = e.target.closest('.book')
    if (!el || e.target.closest('[data-more]')) return
    pressed = false
    pressTimer = setTimeout(() => { pressed = true; bookMenu(el.dataset.id) }, 550)
})
for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) $('#shelf').addEventListener(ev, () => clearTimeout(pressTimer))
$('#shelf').addEventListener('scroll', () => clearTimeout(pressTimer), true)
$('#library').addEventListener('scroll', () => clearTimeout(pressTimer))
$('#shelf').addEventListener('contextmenu', e => { if (e.target.closest('.book')) e.preventDefault() })
$('#shelf').addEventListener('click', e => {
    const el = e.target.closest('.book')
    if (!el) return
    if (e.target.closest('[data-more]')) return bookMenu(el.dataset.id)
    if (pressed) { pressed = false; return }
    openReader(el.dataset.id)
})

$('#filter-tabs').addEventListener('click', e => {
    const f = e.target.closest('button')?.dataset.filter
    if (!f) return
    settings.filter = f; saveSettings(); renderLibrary()
})
$('#lib-sort').addEventListener('change', e => { settings.sort = e.target.value; saveSettings(); renderLibrary() })
$('#lib-search').addEventListener('input', debounce(renderLibrary, 150))

const fmtSize = n => !n ? '0 MB'
    : n >= 1073741824 ? `${(n / 1073741824).toFixed(1).replace('.', ',')} GB`
    : n >= 1048576 ? `${(n / 1048576).toFixed(1).replace('.', ',')} MB`
    : `${Math.max(1, Math.round(n / 1024))} kB`
const fmtDate = t => t ? new Date(t).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' }) : 'nog niet'

async function bookMenu(id) {
    const b = books.find(x => x.id === id) ?? await S.getBook(id)
    if (!b) return
    const d = openDialog(`
        <div class="detail-head">${coverHTML(b)}
            <div style="min-width:0">
                <h3>${esc(b.title)}</h3>
                <p style="margin:0">${esc(b.author || 'Onbekende schrijver')}</p>
                <dl class="detail-list">
                    <dt>Formaat</dt><dd>${esc(b.format)}</dd>
                    <dt>Grootte</dt><dd>${fmtSize(b.size)}</dd>
                    <dt>Voortgang</dt><dd>${pct(b.progress)}${isDone(b) ? ' (uitgelezen)' : ''}</dd>
                    <dt>Toegevoegd</dt><dd>${fmtDate(b.added)}</dd>
                    <dt>Gelezen</dt><dd>${fmtDate(b.lastRead)}</dd>
                    <dt>Bestand</dt><dd>${esc(b.fileName)}</dd>
                </dl>
            </div>
        </div>
        <div class="menu-list">
            <button data-a="read">📖&nbsp; ${b.lastRead ? 'Verder lezen' : 'Beginnen met lezen'}</button>
            ${['PDF', 'Strip (CBZ)', 'Afbeelding'].includes(b.format) ? '' : '<button data-a="listen">🔊&nbsp; Voorlezen</button>'}
            <button data-a="done">${isDone(b) ? '↺&nbsp; Markeer als niet uitgelezen' : '✓&nbsp; Markeer als uitgelezen'}</button>
            ${b.lastRead ? '<button data-a="restart">⏮&nbsp; Opnieuw beginnen</button>' : ''}
            <button data-a="save">⤓&nbsp; Kopie van het bestand opslaan</button>
            <button data-a="delete" class="danger">🗑&nbsp; Verwijderen uit boekenkast</button>
        </div>`)
    d.querySelector('.menu-list').onclick = async e => {
        const a = e.target.closest('button')?.dataset.a
        if (!a) return
        if (a === 'read') { closeDialog(); openReader(id) }
        if (a === 'listen') {
            Piper.unlockAudio() // geluid mag alleen starten na een tik
            closeDialog()
            await openReader(id)
            for (let i = 0; i < 20 && R?.meta.id === id && !R.loc; i++) await new Promise(r => setTimeout(r, 150))
            if (R?.meta.id === id && !R.fixed) startReadAloud()
        }
        if (a === 'done') {
            const done = !isDone(b)
            await S.updateBook(id, { finished: done, progress: done ? Math.max(b.progress, 1) : Math.min(b.progress, 0.99) })
            closeDialog(); refreshLibrary()
        }
        if (a === 'restart') {
            await S.updateBook(id, { location: null, progress: 0, finished: false })
            closeDialog(); openReader(id)
        }
        if (a === 'save') {
            try {
                const file = await S.loadFile(b)
                const url = URL.createObjectURL(file)
                const link = Object.assign(document.createElement('a'), { href: url, download: b.fileName })
                document.body.append(link); link.click(); link.remove()
                setTimeout(() => URL.revokeObjectURL(url), 10000)
            } catch (err) { console.error(err); toast('Het bestand kon niet worden opgeslagen.', { error: true }) }
        }
        if (a === 'delete') {
            closeDialog()
            const ok = await confirmDialog('Boek verwijderen?',
                `"${b.title}" en je markeringen en bladwijzers daarin worden van dit apparaat verwijderd. Dit kun je niet ongedaan maken. Het originele bestand op je apparaat blijft gewoon staan.`,
                'Verwijderen', true)
            if (!ok) return
            await S.deleteBook(b)
            toast('Boek verwijderd')
            refreshLibrary()
        }
    }
}

// ---------- boeken toevoegen ----------
const pickFiles = () => $('#file-input').click()
$('#btn-add').onclick = pickFiles
$('#btn-add-empty').onclick = pickFiles
$('#file-input').addEventListener('change', e => {
    const files = [...e.target.files]
    e.target.value = ''
    importFiles(files)
})

let importing = false
async function importFiles(files, extra = null) {
    if (!files.length) return
    if (importing) return toast('Even geduld, ik ben nog bezig met toevoegen.')
    importing = true
    let ok = 0
    const fails = [], backups = []
    try {
        books = await S.getAllBooks()
        for (const [i, file] of files.entries()) {
            if (await Backup.isBackupFile(file)) { backups.push(file); continue }
            toast(files.length > 1 ? `Bezig met toevoegen… ${i + 1} van ${files.length}` : `Bezig met toevoegen…`, { ms: 120000 })
            try { await importOne(file, extra); ok++ }
            catch (e) {
                console.error(file.name, e)
                fails.push({ name: file.name, msg: e instanceof FriendlyError ? e.message : 'Er ging iets mis bij het lezen van dit bestand.' })
            }
        }
    } finally { importing = false }
    hideToast()
    for (const b of backups) await restoreFromFile(b)
    if (backups.length && !ok && !fails.length) return
    await refreshLibrary()
    if (ok) S.requestPersist()
    if (fails.length) {
        openDialog(`<h3>${ok ? `${ok} toegevoegd, ${fails.length} niet gelukt` : 'Niet gelukt'}</h3>
            ${fails.map(f => `<div class="info-block"><strong>${esc(f.name)}</strong>${esc(f.msg)}</div>`).join('')}
            <div class="actions"><button class="btn primary" data-ok>OK</button></div>`)
            .querySelector('[data-ok]').onclick = () => closeDialog()
    } else if (ok) toast(ok === 1 ? 'Boek toegevoegd aan je boekenkast' : `${ok} boeken toegevoegd`)
}

async function importOne(file, extra = null) {
    if (books.some(b => (b.fileName === file.name && b.size === file.size) || (extra?.sourceId && b.sourceId === extra.sourceId)))
        throw new FriendlyError('Dit boek staat al in je boekenkast.')
    const book = await openBookFile(file)
    const title = (formatTitle(book.metadata?.title) || '').trim() || extra?.title || titleFromFileName(file.name)
    const author = (formatAuthor(book.metadata?.author) || '').trim() || extra?.author || ''
    let cover = null
    try { cover = await makeThumbnail(await book.getCover?.()) } catch (e) { console.warn(e) }
    try { book.destroy?.() } catch {}
    const id = S.makeId()
    const storedIn = await S.saveFile(id, file)
    const meta = {
        id, title, author, cover, storedIn,
        fileName: file.name, size: file.size, mime: file.type, format: formatInfo(file.name).label,
        added: Date.now(), lastRead: 0, progress: 0, location: null, finished: false, chapter: '',
        sourceId: extra?.sourceId ?? null,
    }
    await S.putBook(meta)
    books.push(meta)
}

// slepen en neerzetten (handig op een computer)
let dragDepth = 0
const dropHint = Object.assign(document.createElement('div'), { className: 'drop-hint', textContent: 'Laat los om toe te voegen', hidden: true })
document.body.append(dropHint)
window.addEventListener('dragenter', e => { if ([...e.dataTransfer.types].includes('Files')) { dragDepth++; dropHint.hidden = false } })
window.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; dropHint.hidden = true } })
window.addEventListener('dragover', e => e.preventDefault())
window.addEventListener('drop', e => {
    e.preventDefault(); dragDepth = 0; dropHint.hidden = true
    if ($('#library').classList.contains('active')) importFiles([...e.dataTransfer.files])
})

// bestanden die via "Delen" binnenkomen (Android)
async function checkInbox() {
    try {
        if (!('caches' in window)) return
        const cache = await caches.open('jl-share-inbox')
        const keys = await cache.keys()
        if (!keys.length) return
        const files = []
        for (const k of keys) {
            const res = await cache.match(k)
            const blob = await res.blob()
            const name = decodeURIComponent(res.headers.get('X-Name') || 'boek')
            files.push(new File([blob], name, { type: blob.type }))
            await cache.delete(k)
        }
        await importFiles(files)
    } catch (e) { console.warn('inbox', e) }
    finally { if (location.search) history.replaceState(history.state, '', location.pathname) }
}

// ---------- over en opslag ----------
let installPrompt = null
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e })

$('#btn-lib-settings').onclick = async () => {
    const est = await S.estimate()
    const persisted = await S.isPersisted()
    const total = books.reduce((n, b) => n + (b.size || 0), 0)
    const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone
    const d = openDialog(`
        <div class="detail-head"><img src="icons/logo.svg" alt="" style="width:72px;height:72px;border-radius:18px">
            <div><h3>Jaspers leeshoekje</h3><p style="margin:0">Versie ${APP_VERSION} · jouw eigen e-reader</p></div></div>
        <div class="info-block"><strong>Je boeken blijven op dit apparaat</strong>
            ${books.length} ${books.length === 1 ? 'boek' : 'boeken'} (${fmtSize(total)}) in de map <em>Boeken</em> van deze app.
            Je boeken, markeringen en notities worden niet naar internet gestuurd.
            ${est?.quota ? `<div class="meter"><i style="width:${Math.min(100, (est.usage / est.quota) * 100).toFixed(1)}%"></i></div>
            <span style="color:var(--muted);font-size:.85rem">${fmtSize(est.usage || 0)} gebruikt van ${fmtSize(est.quota)} beschikbaar</span>` : ''}
        </div>
        <div class="info-block"><strong>${persisted ? '✓ Opslag is vastgezet' : 'Opslag vastzetten'}</strong>
            ${persisted ? 'Je apparaat ruimt je boeken niet vanzelf op.'
                : 'Zo voorkom je dat je apparaat je boeken opruimt als de opslag vol raakt. Tip: zet de app op je beginscherm, dan lukt dit het best.'}
            ${persisted ? '' : '<div style="margin-top:10px"><button class="btn ghost" data-persist>Vastzetten</button></div>'}
        </div>
        ${standalone ? '' : `<div class="info-block"><strong>Op je beginscherm zetten</strong>
            <b>iPad:</b> tik in Safari op het deel-icoon (vierkantje met pijl) en kies <em>Zet op beginscherm</em>.<br>
            <b>Android:</b> tik in Chrome op ⋮ en kies <em>App installeren</em> of <em>Toevoegen aan startscherm</em>.
            ${installPrompt ? '<div style="margin-top:10px"><button class="btn primary" data-install>Nu installeren</button></div>' : ''}</div>`}
        ${onlineBlockHTML()}
        <div class="info-block"><strong>Reservekopie</strong>
            Bewaar je boeken, markeringen, notities en leesplek in één bestand. Daarmee zet je alles terug
            op een nieuw apparaat, of zet je je boeken over van je tablet naar je telefoon.
            <span style="display:block;color:var(--muted);font-size:.85rem;margin-top:6px">${Backup.lastBackup()
                ? `Laatste kopie: ${new Date(Backup.lastBackup()).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' })}`
                : 'Je hebt nog geen kopie gemaakt.'}</span>
            <div class="backup-btns">
                <button class="btn primary" data-backup="full">Kopie maken</button>
                <button class="btn ghost" data-backup="light">Alleen markeringen en leesplek</button>
                <button class="btn ghost" data-restore>Kopie terugzetten</button>
            </div></div>
        <div class="info-block"><strong>Kleuren van de boekenkast</strong>
            <div class="tabs" data-apptheme style="margin-top:6px">
                <button data-v="auto">Automatisch</button><button data-v="light">Licht</button><button data-v="dark">Donker</button></div></div>
        <div class="info-block"><strong>Stemmen en licenties</strong>
            <span style="font-size:.85rem">${Object.values(Piper.BUILTIN_VOICES).map(v => esc(v.credit)).join('<br>')}<br>
            Spraaktechniek: Piper (MIT), espeak-ng (GPL-3.0) en ONNX Runtime (MIT). Woordenboek: WikiWoordenboek (CC BY-SA).</span></div>
        <div class="info-block"><strong>Ondersteunde formaten</strong>${SUPPORTED_LIST}.
            Boeken met DRM (kopieerbeveiliging) uit winkels zoals Kobo of Amazon kan geen andere app openen.</div>
        <div class="actions"><button class="btn primary" data-ok>Sluiten</button></div>`)
    d.querySelector('[data-ok]').onclick = () => closeDialog()
    wireOnlineBlock(d)
    for (const btn of d.querySelectorAll('[data-backup]')) btn.onclick = () => createBackup(btn.dataset.backup === 'full')
    d.querySelector('[data-restore]').onclick = () => $('#restore-input').click()
    d.querySelector('[data-persist]')?.addEventListener('click', async () => {
        const ok = await S.requestPersist()
        toast(ok ? 'Opslag is vastgezet' : 'Je apparaat staat het nu niet toe. Zet de app eerst op je beginscherm.', { error: !ok, ms: 4500 })
        if (ok) closeDialog()
    })
    d.querySelector('[data-install]')?.addEventListener('click', async () => {
        installPrompt.prompt(); await installPrompt.userChoice; installPrompt = null; closeDialog()
    })
    const tabs = d.querySelector('[data-apptheme]')
    const mark = () => tabs.querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.v === settings.appTheme))
    mark()
    tabs.onclick = e => {
        const v = e.target.closest('button')?.dataset.v
        if (!v) return
        settings.appTheme = v; saveSettings(); applyAppTheme(); mark()
    }
}

// ================= leeshoekjes en online kluis =================
// Elk leeshoekje heeft een eigen boekenkast op dit apparaat (en eventueel online een kluis met code)
const loadProfiles = () => { try { return JSON.parse(localStorage.getItem('jl-profiles') || '[]') } catch { return [] } }
const saveProfiles = list => { try { localStorage.setItem('jl-profiles', JSON.stringify(list)) } catch {} }
let profiles = loadProfiles()
let profile = null
let lastSync = 0, syncError = ''

function setWordmark(name) {
    const n = String(name || 'Leeshoekje').trim()
    const i = n.indexOf(' ')
    $('#wordmark').innerHTML = i > 0 ? `<span class="wm-small">${esc(n.slice(0, i))}</span> <em>${esc(n.slice(i + 1))}</em>` : `<em>${esc(n)}</em>`
    document.title = n
    $('#brand-sync').hidden = !profile?.kluis
}

async function activateProfile(p) {
    if (R) await closeReader(true)
    profile = p
    S.setProfile(p.id)
    try { localStorage.setItem('jl-profile-active', p.id) } catch {}
    setWordmark(p.name)
    showScreen('library')
    await refreshLibrary()
    if (p.kluis) runSync()
}

function renderProfiles({ welcome = false } = {}) {
    $('#profiles-title').textContent = welcome ? 'Welkom!' : 'Welk leeshoekje?'
    $('#profiles-sub').textContent = welcome
        ? 'Maak je eigen leeshoekje, of koppel een leeshoekje dat al online staat.'
        : 'Kies een leeshoekje om te openen.'
    $('#profiles-list').innerHTML = profiles.map(p => `<button class="profile-tile" data-id="${esc(p.id)}">
        <span class="profile-avatar">${esc((p.name || '?').trim()[0]?.toUpperCase() || '?')}</span>
        <span class="profile-name">${esc(p.name)}</span>
        ${p.kluis ? '<span class="profile-online">online</span>' : ''}</button>`).join('')
    showScreen('profiles')
}
$('#profiles-list').addEventListener('click', e => {
    const id = e.target.closest('.profile-tile')?.dataset.id
    const p = profiles.find(x => x.id === id)
    if (p) activateProfile(p)
})
$('#btn-switch-profile').onclick = () => renderProfiles()

function askName(title, value = '') {
    return new Promise(resolve => {
        dialogResolve = resolve
        const d = openDialog(`<h3>${esc(title)}</h3>
            <p>Bijvoorbeeld <em>Jaspers leeshoekje</em>. Je kunt het later nog veranderen.</p>
            <input class="text-input" id="profile-name" maxlength="40" value="${esc(value)}" placeholder="Naam van je leeshoekje">
            <div class="actions"><button class="btn ghost" data-no>Annuleren</button><button class="btn primary" data-yes>OK</button></div>`)
        const input = d.querySelector('#profile-name')
        setTimeout(() => input.focus(), 50)
        const ok = () => { const v = input.value.trim(); if (v) closeDialog(v) }
        d.querySelector('[data-no]').onclick = () => closeDialog(null)
        d.querySelector('[data-yes]').onclick = ok
        input.onkeydown = e => { if (e.key === 'Enter') ok() }
    })
}

async function newProfile() {
    const name = await askName('Nieuw leeshoekje')
    if (!name) return
    // het eerste leeshoekje op een apparaat gebruikt de oorspronkelijke opslag
    const id = profiles.some(p => p.id === '') ? S.makeId() : ''
    const p = { id, name }
    profiles.push(p); saveProfiles(profiles)
    await activateProfile(p)
}
$('#btn-new-profile').onclick = newProfile

async function linkProfile() {
    if (!Sync.kluisConfigured()) return toast('De online opslag is nog niet ingesteld.', { error: true })
    const code = await new Promise(resolve => {
        dialogResolve = resolve
        const d = openDialog(`<h3>Leeshoekje koppelen</h3>
            <p>Vul de code in van een leeshoekje dat al online staat. Je vindt die op je andere apparaat onder
            <em>Over → Online bewaren → Code tonen</em>.</p>
            <input class="text-input code-input" id="link-code" maxlength="29" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX" autocapitalize="characters" autocomplete="off" spellcheck="false">
            <div class="actions"><button class="btn ghost" data-no>Annuleren</button><button class="btn primary" data-yes>Koppelen</button></div>`)
        const input = d.querySelector('#link-code')
        setTimeout(() => input.focus(), 50)
        input.oninput = () => { const pos = input.value.length; input.value = Sync.normalizeCode(input.value); input.setSelectionRange(pos + 1, pos + 1) }
        d.querySelector('[data-no]').onclick = () => closeDialog(null)
        d.querySelector('[data-yes]').onclick = () => closeDialog(Sync.normalizeCode(input.value))
    })
    if (!code) return
    if (!Sync.validCode(code)) return toast('Die code klopt niet. Een code bestaat uit 5 groepjes van 4 tekens.', { error: true, ms: 5000 })
    if (profiles.some(p => p.kluis === code)) return toast('Dat leeshoekje staat al op dit apparaat.')
    try {
        toast('Code controleren…', { ms: 30000 })
        await Sync.checkKluis(code)
        const remote = await Sync.remoteName(code)
        hideToast()
        const name = remote || await askName('Hoe heet dit leeshoekje?')
        if (!name) return
        const id = profiles.some(p => p.id === '') ? S.makeId() : ''
        const p = { id, name, kluis: code }
        profiles.push(p); saveProfiles(profiles)
        fastSyncUntil = Date.now() + 10 * 60000
        await activateProfile(p)
        toast(`${name} is gekoppeld. Je boeken komen eraan.`, { ms: 4000 })
    } catch (e) {
        hideToast()
        toast(e.status === 404 ? 'Deze code is onbekend.' : e.message || 'Koppelen lukte niet.', { error: true, ms: 5000 })
    }
}
$('#btn-link-profile').onclick = linkProfile

// ---------- synchroniseren ----------
let syncTimer = null
function syncSoon(ms = 2000) {
    if (!profile?.kluis) return
    clearTimeout(syncTimer)
    syncTimer = setTimeout(runSync, ms)
}
async function runSync({ manual = false } = {}) {
    if (!profile?.kluis || !Sync.kluisConfigured()) return
    const p = profile
    try {
        const r = await Sync.sync(p.kluis, {
            name: p.name,
            onProgress: manual ? msg => toast(msg, { ms: 60000 }) : null,
            // de boekenkast meteen verversen zodra de lijst binnen is, niet pas na het uploaden
            onUpdate: r => { if (profile === p && (r.added || r.removed) && $('#library').classList.contains('active')) refreshLibrary() },
        })
        if (profile !== p) return
        lastSync = Date.now(); syncError = ''
        if (manual) hideToast()
        if (r.added || r.removed) {
            if ($('#library').classList.contains('active')) refreshLibrary()
        }
        if (r.tooBig.length) toast(`Te groot om online te bewaren: ${r.tooBig.join(', ')}`, { ms: 6000 })
        else if (manual) toast('Alles is bijgewerkt')
    } catch (e) {
        syncError = e.message
        if (manual) toast(e.message, { error: true, ms: 5000 })
        else console.warn('synchroniseren', e)
    }
    updateOnlineStatus()
}
S.changes.addEventListener('change', () => syncSoon())
// zolang de app open is elke 20 seconden; vlak na koppelen of online zetten elke 10 seconden
let fastSyncUntil = 0, lastAuto = 0
setInterval(() => {
    if (document.visibilityState !== 'visible') return
    const every = Date.now() < fastSyncUntil ? 10000 : 20000
    if (Date.now() - lastAuto >= every) { lastAuto = Date.now(); runSync() }
}, 5000)
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncSoon(800) })
window.addEventListener('online', () => syncSoon(1000))

const fmtTime = t => new Date(t).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })
function onlineStatusText() {
    if (syncError) return `Bijwerken lukte niet: ${syncError}`
    return lastSync ? `Bijgewerkt om ${fmtTime(lastSync)}` : 'Bezig met bijwerken…'
}
function updateOnlineStatus() {
    const el = document.querySelector('[data-online-status]')
    if (el) el.textContent = onlineStatusText()
}

function onlineBlockHTML() {
    if (!Sync.kluisConfigured()) return ''
    if (!profile?.kluis) return `<div class="info-block"><strong>Online bewaren</strong>
        Zet dit leeshoekje online, dan staan je boeken, leesplek, markeringen en bladwijzers op al je apparaten.
        Zo voeg je een boek toe op je tablet en luister je het op je pc. Alleen wie de code heeft, kan erbij.
        <div class="backup-btns"><button class="btn primary" data-online-on>Online zetten</button>
        <button class="btn ghost" data-switch>Ander leeshoekje</button></div></div>`
    return `<div class="info-block"><strong>✓ Online bewaard</strong>
        Dit leeshoekje staat op al je gekoppelde apparaten.
        <span style="display:block;color:var(--muted);font-size:.85rem;margin-top:6px" data-online-status>${esc(onlineStatusText())}</span>
        <div class="backup-btns"><button class="btn ghost" data-sync-now>Nu bijwerken</button>
        <button class="btn ghost" data-show-code>Code tonen</button>
        <button class="btn ghost" data-switch>Ander leeshoekje</button>
        <button class="txt-btn" data-online-off>Loskoppelen</button></div></div>`
}

function wireOnlineBlock(d) {
    d.querySelector('[data-switch]')?.addEventListener('click', () => { closeDialog(); renderProfiles() })
    d.querySelector('[data-sync-now]')?.addEventListener('click', () => runSync({ manual: true }))
    d.querySelector('[data-show-code]')?.addEventListener('click', () => showCode(profile.kluis))
    d.querySelector('[data-online-on]')?.addEventListener('click', goOnline)
    d.querySelector('[data-online-off]')?.addEventListener('click', async () => {
        closeDialog()
        const ok = await confirmDialog('Loskoppelen?',
            'Dit apparaat werkt dan niet meer bij met de online kluis. Je boeken blijven hier staan, en online blijft alles bewaard voor je andere apparaten. Boeken die nog niet op dit apparaat gedownload waren, verdwijnen hier.',
            'Loskoppelen', true)
        if (!ok) return
        const cloudOnly = (await S.getAllBooks()).filter(b => b.storedIn === 'cloud')
        await S.quietly(async () => { for (const b of cloudOnly) await S.deleteBook(b) })
        delete profile.kluis; saveProfiles(profiles); setWordmark(profile.name)
        refreshLibrary()
    })
}

function showCode(code) {
    const d = openDialog(`<h3>Code van ${esc(profile.name)}</h3>
        <p>Met deze code koppel je een ander apparaat, zoals je pc: open daar de app, kies
        <em>Ik heb al een code</em> en vul hem in. Bewaar de code goed en deel hem alleen met wie bij dit leeshoekje mag.</p>
        <div class="code-box">${esc(code)}</div>
        <div class="actions"><button class="btn ghost" data-copy>Kopieer</button><button class="btn primary" data-ok>Klaar</button></div>`)
    d.querySelector('[data-ok]').onclick = () => closeDialog()
    d.querySelector('[data-copy]').onclick = async () => {
        try { await navigator.clipboard.writeText(code); toast('Code gekopieerd') } catch { toast('Kopiëren lukte niet; schrijf de code over.') }
    }
}

async function goOnline() {
    closeDialog()
    const invite = await new Promise(resolve => {
        dialogResolve = resolve
        const d = openDialog(`<h3>Online zetten</h3>
            <p>Vul de uitnodigingscode in. Die heb je zelf ingesteld in Cloudflare (het geheim <em>UITNODIGING</em>);
            zo kan niemand anders je online opslag gebruiken. Daarna krijg je een eigen code voor dit leeshoekje.</p>
            <input class="text-input" id="invite" type="password" autocomplete="off" placeholder="Uitnodigingscode">
            <div class="actions"><button class="btn ghost" data-no>Annuleren</button><button class="btn primary" data-yes>Online zetten</button></div>`)
        const input = d.querySelector('#invite')
        setTimeout(() => input.focus(), 50)
        d.querySelector('[data-no]').onclick = () => closeDialog(null)
        d.querySelector('[data-yes]').onclick = () => closeDialog(input.value.trim())
    })
    if (!invite) return
    const code = Sync.newCode()
    try {
        toast('Online zetten…', { ms: 60000 })
        await Sync.createKluis(code, invite)
        profile.kluis = code; saveProfiles(profiles); setWordmark(profile.name)
        fastSyncUntil = Date.now() + 10 * 60000
        await runSync({ manual: true })
        showCode(code)
    } catch (e) {
        hideToast()
        toast(e.status === 403 ? 'De uitnodigingscode klopt niet.' : e.message || 'Online zetten lukte niet.', { error: true, ms: 5000 })
    }
}

// ---------- reservekopie ----------
async function createBackup(withBooks) {
    closeDialog()
    try {
        toast('Kopie maken…', { ms: 120000 })
        const { file, count, missing } = await Backup.makeBackup({
            withBooks, appVersion: APP_VERSION,
            onProgress: (i, n) => toast(`Kopie maken… boek ${i} van ${n}`, { ms: 120000 }),
        })
        hideToast()
        const how = await Backup.saveBackupFile(file)
        if (how === 'cancelled') return toast('Kopie niet bewaard.')
        toast(`${how === 'shared' ? 'Kopie klaar' : 'Kopie bewaard bij je downloads'}: ${count} ${count === 1 ? 'boek' : 'boeken'}`
            + (missing.length ? ` (${missing.length} niet gelukt)` : ''), { ms: 5000 })
    } catch (e) {
        console.error(e)
        toast('De kopie maken is niet gelukt.', { error: true })
    }
}

async function restoreFromFile(file) {
    try {
        toast('Kopie terugzetten…', { ms: 120000 })
        const r = await Backup.restoreBackup(file, {
            onProgress: (i, n) => toast(`Kopie terugzetten… ${i} van ${n}`, { ms: 120000 }),
        })
        hideToast()
        await refreshLibrary()
        S.requestPersist()
        const lines = []
        if (r.added) lines.push(`${r.added} ${r.added === 1 ? 'boek' : 'boeken'} teruggezet`)
        if (r.updated) lines.push(`leesplek bijgewerkt bij ${r.updated} ${r.updated === 1 ? 'boek' : 'boeken'}`)
        if (r.notes) lines.push(`${r.notes} ${r.notes === 1 ? 'markering of bladwijzer' : 'markeringen en bladwijzers'} toegevoegd`)
        openDialog(`<h3>Kopie teruggezet</h3>
            <p>${lines.length ? esc(lines.join(', ')) + '.' : 'Alles stond er al, er was niets nieuws.'}</p>
            ${r.noFile.length ? `<div class="info-block"><strong>Niet teruggezet</strong>
                Deze boeken zaten niet in de kopie (het was een kopie zonder boeken) en staan ook niet op dit apparaat:
                ${esc(r.noFile.join(', '))}. Voeg ze eerst zelf toe en zet de kopie daarna nog eens terug.</div>` : ''}
            <div class="actions"><button class="btn primary" data-ok>OK</button></div>`)
            .querySelector('[data-ok]').onclick = () => closeDialog()
    } catch (e) {
        console.error(e)
        hideToast()
        toast(e.message?.includes('leeshoekje') ? e.message : 'Deze kopie kon niet worden teruggezet.', { error: true, ms: 5000 })
    }
}
$('#restore-input').addEventListener('change', e => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (f) restoreFromFile(f)
})

// ================= lezer =================
// 's avonds vanzelf Nacht, als dat aanstaat
const toMinutes = t => { const [h, m] = String(t || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0) }
function isNightNow(d = new Date()) {
    const now = d.getHours() * 60 + d.getMinutes()
    const from = toMinutes(settings.nightFrom), to = toMinutes(settings.nightTo)
    return from <= to ? now >= from && now < to : now >= from || now < to
}
const readerTheme = () => settings.autoNight && isNightNow() ? 'nacht' : settings.theme

const THEMES = {
    dag: { bg: '#ffffff', fg: '#1d1d1f', link: '#2a62c9' },
    papier: { bg: '#e9e1d0', fg: '#2b2620', link: '#8a4a1f' },
    sepia: { bg: '#f4e8cf', fg: '#4a3624', link: '#8a4a1f' },
    nacht: { bg: '#11141c', fg: '#cfcac0', link: '#8fb4ff' },
    eink: { bg: '#e3e1db', fg: '#121212', link: '#121212' },
}
const FONTS = {
    original: null,
    serif: "Georgia, 'Iowan Old Style', 'Palatino Linotype', Palatino, 'Noto Serif', serif",
    literata: "'Literata', Georgia, serif",
    sans: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', sans-serif",
    atkinson: "'Atkinson Hyperlegible', Verdana, sans-serif",
}
const FONT_IMPORT = {
    literata: "@import url('https://fonts.googleapis.com/css2?family=Literata:ital,opsz,wght@0,7..72,400;0,7..72,700;1,7..72,400&display=swap');",
    atkinson: "@import url('https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible:ital,wght@0,400;0,700;1,400&display=swap');",
}
const HL = { yellow: '#ffd54a', green: '#7fd98a', blue: '#6cb8ff', pink: '#ff8fbf' }

let R = null // het geopende boek

function readerCSS() {
    const theme = readerTheme()
    const t = THEMES[theme] ?? THEMES.papier
    const f = FONTS[settings.font]
    const forceColors = theme !== 'dag'
    // e-ink houdt de kleuren die het boek zelf gebruikt (plaatjes, gekleurde tekst)
    const keepColors = theme === 'eink'
    return `${FONT_IMPORT[settings.font] ?? ''}
    @namespace epub "http://www.idpf.org/2007/ops";
    html { color-scheme: ${theme === 'nacht' ? 'dark' : 'light'}; font-size: ${settings.fontSize}% !important; }
    html, body { background: ${t.bg} !important; color: ${t.fg} !important; }
    ${forceColors ? `body *:not(img):not(svg):not(svg *):not(video):not(mark) { ${keepColors ? '' : 'color: inherit !important; '}background-color: transparent !important; }` : ''}
    ${f ? `body, body p, body div, body span, body li, body blockquote, body td, body th, body dd, body dt,
        body h1, body h2, body h3, body h4, body h5, body h6, body a, body em, body strong, body i, body b, body cite, body small {
        font-family: ${f} !important; }` : ''}
    p, li, blockquote, dd {
        line-height: ${settings.lineHeight} !important;
        text-align: ${settings.justify ? 'justify' : 'start'};
        -webkit-hyphens: ${settings.justify ? 'auto' : 'manual'}; hyphens: ${settings.justify ? 'auto' : 'manual'};
        widows: 2; orphans: 2;
    }
    [align="left"] { text-align: left; } [align="right"] { text-align: right; } [align="center"] { text-align: center; }
    a:link, a:visited { color: ${t.link}${keepColors ? '' : ' !important'}; }
    img, svg, video { max-width: 100%; }
    pre { white-space: pre-wrap !important; }
    aside[epub|type~="footnote"], aside[epub|type~="endnote"], aside[epub|type~="rearnote"], aside[epub|type~="note"] { display: none; }
    ::selection { background: rgba(242, 154, 82, .4); }
    ::highlight(jl-tts) { background-color: ${theme === 'nacht' ? 'rgba(242, 154, 82, .3)' : theme === 'eink' ? 'rgba(0, 0, 0, .14)' : 'rgba(242, 154, 82, .32)'}; }
    ${theme === 'eink' ? `
    a:link, a:visited { text-decoration: underline !important; }
    ::selection { background: rgba(0, 0, 0, .18); }` : ''}`
}

function applyReaderTheme() {
    const reader = $('#reader')
    reader.dataset.theme = readerTheme()
    $('#light-warmth').style.opacity = (settings.warmth / 100) * 0.32
    $('#light-dim').style.opacity = settings.dim / 100
    updatePaper()
    const view = R?.view
    if (view) {
        const night = readerTheme() === 'nacht'
        view.style.setProperty('--overlayer-highlight-opacity', night ? '.35' : '.4')
        view.style.setProperty('--overlayer-highlight-blend-mode', night ? 'normal' : 'multiply')
        $('#viewer').classList.toggle('invert', !!R.fixed && night && R.meta.format === 'PDF')
    }
    updateThemeColor()
}

// papierlaag over het boek: korrel, zachte randen en een rug tussen twee bladzijden
function updatePaper() {
    const reader = $('#reader')
    // strips en PDF's houden hun eigen uiterlijk
    reader.dataset.paper = R?.fixed ? 'uit' : settings.paper
    const heads = R?.view?.renderer?.heads
    reader.classList.toggle('spread', settings.flow === 'paginated' && heads?.length === 2)
}

function applyReaderSettings() {
    applyReaderTheme()
    if (!R?.view?.renderer) return
    const r = R.view.renderer
    if (R.fixed) {
        r.setAttribute('zoom', 'fit-page')
    } else {
        r.setAttribute('flow', settings.flow)
        r.setAttribute('gap', `${3 + settings.margin * 1.25}%`)
        r.setAttribute('margin', '20px')
        r.setAttribute('max-inline-size', '780px')
        r.setAttribute('max-column-count', settings.columns === '1' ? '1' : '2')
        r.setStyles?.(readerCSS())
    }
}

async function openReader(id) {
    const meta = await S.getBook(id)
    if (!meta) return
    if (R) await closeReader(true)
    closePanels(); setBars(false); hideSelPop()
    $('#r-title').textContent = meta.title
    $('#r-author').textContent = meta.author
    $('#q-title').textContent = meta.title
    $('#q-left').textContent = ''
    $('#q-right').textContent = ''
    $('#viewer').replaceChildren()
    showScreen('reader')
    applyReaderTheme()
    if (history.state?.reader !== id) history.pushState({ reader: id }, '')

    let book
    try {
        if (meta.storedIn === 'cloud') {
            if (!profile?.kluis) throw new FriendlyError('Dit boek staat online, maar dit leeshoekje is niet meer gekoppeld.')
            toast('Boek ophalen…', { ms: 600000 })
            try {
                Object.assign(meta, await Sync.downloadBook(profile.kluis, meta, f => toast(`Boek ophalen… ${Math.round(f * 100)}%`, { ms: 600000 })))
            } catch (e) {
                throw new FriendlyError(e?.status === 404
                    ? 'Dit boek wordt nog online gezet vanaf je andere apparaat. Laat de app daar openstaan en probeer het zo nog eens.'
                    : e instanceof Sync.KluisError ? `Ophalen lukte niet: ${e.message}` : 'Ophalen lukte niet.')
            }
            hideToast()
        }
        const file = await S.loadFile(meta)
        book = await openBookFile(file)
    } catch (e) {
        console.error(e)
        toast(e instanceof FriendlyError ? e.message : 'Dit boek kon niet worden geopend.', { error: true, ms: 5000 })
        return leaveReader()
    }

    const view = document.createElement('foliate-view')
    $('#viewer').append(view)
    R = { meta, view, book, notes: await S.getNotes(id), fixed: false, loc: null, sel: null, annotationAt: 0, swipeAt: 0 }

    view.addEventListener('relocate', onRelocate)
    view.addEventListener('load', onDocLoad)
    view.addEventListener('create-overlay', onCreateOverlay)
    view.addEventListener('draw-annotation', onDrawAnnotation)
    view.addEventListener('show-annotation', onShowAnnotation)
    view.addEventListener('click', e => handleTap(e.clientX))
    addSwipe(view)

    try {
        await view.open(book)
    } catch (e) {
        console.error(e)
        toast('Dit boek kon niet worden weergegeven.', { error: true })
        return leaveReader()
    }
    if (R?.view !== view) return
    R.fixed = !!view.isFixedLayout
    $('#r-btn-tts').hidden = R.fixed || !ttsSupported()
    $('#r-tts-quick').hidden = R.fixed || !ttsSupported()
    applyReaderSettings()
    buildTOC()
    renderNoteLists()

    try {
        if (meta.location) await view.init({ lastLocation: meta.location })
        else await view.init({})
        if (meta.location && !R.loc && meta.progress) await view.goToFraction(meta.progress)
    } catch (e) {
        console.warn('Herstellen van de leesplek mislukt', e)
        try { await view.goToFraction(meta.progress || 0) } catch { await view.next() }
    }
    S.updateBook(id, { lastRead: Date.now() })
}

const saveProgress = debounce(() => {
    if (!R?.loc) return
    const { meta, loc } = R
    const changes = { location: loc.cfi, progress: loc.fraction ?? 0, lastRead: Date.now(), chapter: loc.tocItem?.label ?? '' }
    if ((loc.fraction ?? 0) >= 0.995) changes.finished = true
    Object.assign(meta, changes)
    S.updateBook(meta.id, changes)
}, 600)

async function closeReader(silent = false) {
    if (R) {
        const { view, book, meta, loc } = R
        if (loc) {
            const changes = { location: loc.cfi, progress: loc.fraction ?? 0, lastRead: Date.now(), chapter: loc.tocItem?.label ?? '' }
            if ((loc.fraction ?? 0) >= 0.995) changes.finished = true
            await S.updateBook(meta.id, changes)
        }
        R.tts?.destroy()
        updateTtsBar({ active: false })
        R = null
        try { view.close?.() } catch {}
        try { book.destroy?.() } catch {}
        view.remove()
    }
    closePanels(); hideSelPop(); setBars(false)
    if (!silent) {
        showScreen('library')
        refreshLibrary()
        syncSoon(500)
    }
}

const popHandlers = []
window.addEventListener('popstate', () => {
    if ($('#dialog').classList.contains('show')) closeDialog(false)
    if ($('#reader').classList.contains('active') && !history.state?.reader) closeReader()
    for (const fn of popHandlers) fn()
})
function leaveReader() {
    if (history.state?.reader) history.back() // popstate sluit de lezer
    else closeReader()
}
$('#r-back').onclick = leaveReader

// e-readers verversen het scherm om de paar bladzijden met een korte zwarte flits
let einkTurns = 0, einkLastPage = null
function einkRefresh(d) {
    const page = `${d.section?.current ?? d.index}:${d.location?.current ?? d.fraction}`
    if (page === einkLastPage) return
    const first = einkLastPage === null
    einkLastPage = page
    if (first || readerTheme() !== 'eink' || !settings.einkFlash) return
    if (++einkTurns % 6) return
    const f = $('#eink-flash')
    f.classList.remove('go'); void f.offsetWidth; f.classList.add('go')
}

function onRelocate(e) {
    if (!R) return
    updatePaper()
    einkRefresh(e.detail)
    const d = e.detail
    R.loc = d
    R.tts?.onRelocate()
    const f = d.fraction ?? 0
    $('#r-slider').value = f
    $('#r-percent').textContent = pct(f)
    const chapter = d.tocItem?.label?.trim() ?? ''
    $('#r-chapter').textContent = chapter
    let right
    if (R.fixed) {
        const total = R.book.sections.length
        const page = (d.section?.current ?? 0) + 1
        right = `Pagina ${page} van ${total}`
        $('#r-time').textContent = right
    } else {
        const mins = Math.round(d.time?.section ?? 0)
        const minsTotal = Math.round(d.time?.total ?? 0)
        $('#r-time').textContent = minsTotal ? `Nog ${fmtMinutes(minsTotal)} in boek` : ''
        right = mins > 0 ? `${pct(f)} · nog ${fmtMinutes(mins)} in hoofdstuk` : pct(f)
    }
    $('#q-left').textContent = chapter
    $('#q-right').textContent = right
    updateBookmarkButton()
    markCurrentTOC()
    saveProgress()
}
const fmtMinutes = m => m < 60 ? `${m} min` : `${Math.floor(m / 60)} u ${m % 60} min`

$('#r-slider').addEventListener('change', e => R?.view.goToFraction(parseFloat(e.target.value)))
$('#r-slider').addEventListener('input', e => { $('#r-percent').textContent = pct(parseFloat(e.target.value)) })
$('#r-prev').onclick = () => R?.view.goLeft()
$('#r-next').onclick = () => R?.view.goRight()

// ---------- voorlezen ----------
const bookLang = () => {
    const l = R?.book?.metadata?.language
    return (Array.isArray(l) ? l[0] : l) || R?.view?.renderer?.getContents?.()?.[0]?.doc?.documentElement?.lang || 'nl'
}
const RATES = [0.8, 0.9, 1, 1.1, 1.25, 1.5]
const fmtRate = r => `${String(Math.round(r * 100) / 100).replace('.', ',')}×`

function updateTtsBar({ active, playing, ended }) {
    const bar = $('#tts-bar')
    bar.hidden = !active
    $('#reader').classList.toggle('tts', !!active)
    $('#r-btn-tts').classList.toggle('on', !!active)
    bar.classList.toggle('playing', !!playing)
    bar.querySelector('[data-tts="toggle"]').setAttribute('aria-label', playing ? 'Pauze' : 'Verder voorlezen')
    bar.querySelector('[data-tts="rate"]').textContent = fmtRate(settings.ttsRate || 1)
    if (ended) toast('Einde van het boek')
    if (arguments[0]?.fallback) toast('De ingebouwde stem lukt hier niet; ik gebruik de stem van je apparaat.', { ms: 5000 })
}

async function startReadAloud() {
    if (!R || R.fixed) return
    if (!ttsSupported()) return toast('Voorlezen kan niet in deze browser.', { error: true })
    await voicesReady()
    const l2 = String(bookLang()).toLowerCase().split(/[-_]/)[0]
    const builtin = settings.ttsVoices?.[l2]?.startsWith('builtin:')
    if (!builtin && !voicesFor(bookLang()).length) return voiceDialog()
    R.tts ??= new ReadAloud({
        view: R.view, lang: bookLang(), getLocation: () => R?.loc, settings, onState: updateTtsBar,
    })
    setBars(false)
    if (!await R.tts.start()) toast('Voorlezen lukt hier niet.', { error: true })
}
$('#r-btn-tts').onclick = () => { Piper.unlockAudio(); R?.tts?.active ? R.tts.toggle() : startReadAloud() }
$('#r-tts-quick').onclick = e => { e.stopPropagation(); Piper.unlockAudio(); startReadAloud() }
$('#tts-bar').addEventListener('click', e => {
    const act = e.target.closest('button')?.dataset.tts
    if (!act || !R?.tts) return
    if (act === 'toggle') { Piper.unlockAudio(); R.tts.toggle() }
    else if (act === 'prev') R.tts.skip(-1)
    else if (act === 'next') R.tts.skip(1)
    else if (act === 'stop') R.tts.stop()
    else if (act === 'voice') voiceDialog()
    else if (act === 'rate') {
        const i = RATES.findIndex(r => r >= (settings.ttsRate || 1) - 0.001)
        settings.ttsRate = RATES[(i + 1) % RATES.length]
        saveSettings(); updateTtsBar(R.tts); R.tts.refresh()
    }
})

const SAMPLE = {
    nl: 'Het was een stille avond in het kleine dorp aan de rivier. De lantaarns brandden zacht.',
    en: 'It was a quiet evening in the little village by the river. The lanterns glowed softly.',
    de: 'Es war ein stiller Abend in dem kleinen Dorf am Fluss. Die Laternen leuchteten sanft.',
    fr: 'C\'était une soirée calme dans le petit village au bord de la rivière.',
}
async function voiceDialog() {
    await voicesReady()
    const lang = R ? bookLang() : 'nl'
    const l2 = String(lang).toLowerCase().split(/[-_]/)[0]
    const list = ttsSupported() ? voicesFor(lang) : []
    const chosen = settings.ttsVoices?.[l2]
    const current = list.find(v => v.voiceURI === chosen) ?? list[0]
    const apple = /iPad|iPhone|iPod|Macintosh/.test(navigator.userAgent)
    const tips = `<div class="info-block"><strong>Mooiere stemmen downloaden (gratis)</strong>
        ${apple ? `Op iPad en iPhone: <em>Instellingen → Toegankelijkheid → Gesproken materiaal → Stemmen → Nederlands</em>.
            Download een stem met <b>Verbeterd</b> of <b>Premium</b> erbij, bijvoorbeeld Xander of Claire. Die klinken veel natuurlijker.
            Sluit daarna de app helemaal af en open hem opnieuw.`
        : `Op Android: <em>Instellingen → Systeem → Talen → Tekst-naar-spraak</em>. Kies <b>Google</b> als engine,
            tik op het tandwiel → <em>Spraakgegevens installeren</em> → Nederlands, en kies een stem.
            Sluit daarna de app helemaal af en open hem opnieuw.`}</div>`
    if (!list.length && !(Piper.piperSupported() && Piper.builtinFor(lang).length)) {
        openDialog(`<h3>Geen stem gevonden</h3>
            <p>Op dit apparaat staat nog geen stem voor de taal van dit boek${l2 ? ` (${esc(l2)})` : ''}.</p>${tips}
            <div class="actions"><button class="btn primary" data-ok>OK</button></div>`)
            .querySelector('[data-ok]').onclick = () => closeDialog()
        return
    }
    const builtins = Piper.piperSupported() ? Piper.builtinFor(lang) : []
    const isBuiltin = String(chosen || '').startsWith('builtin:')
    const d = openDialog(`<h3>Voorlezen</h3>
        ${builtins.length ? `<div class="setting"><div class="setting-label">Ingebouwde stemmen</div>
            <p class="builtin-note">Deze klinken het natuurlijkst. ${new Set(builtins.map(([, v]) => v.model)).size === 1 && builtins.length > 1
                ? 'Ze zitten samen in één download en werken daarna ook zonder internet.'
                : 'Ze worden één keer gedownload en werken daarna ook zonder internet.'}</p>
            <div class="builtin-list">${builtins.map(([key, v]) => `<div class="builtin-row" data-key="${key}">
                <div class="builtin-name"><strong>${esc(v.label)}</strong><span class="builtin-size">${v.size} MB</span></div>
                <div class="builtin-act"></div></div>`).join('')}</div></div>` : ''}
        ${list.length ? `<div class="setting"><div class="setting-label">${builtins.length ? 'Of een stem van je apparaat' : 'Stem'}</div>
            <select id="tts-voice" class="tts-select">${isBuiltin ? '<option value="" selected>Kies een stem van je apparaat…</option>' : ''}${list.map((v, i) => `<option value="${esc(v.voiceURI)}"${!isBuiltin && v === current ? ' selected' : ''}>${esc(v.name)}${i === 0 ? ' (klinkt het best)' : voiceScore(v) < 0 ? ' (klinkt robotachtig)' : ''}</option>`).join('')}</select></div>` : ''}
        <div class="setting"><div class="setting-label">Snelheid <span id="tts-rate-label">${fmtRate(settings.ttsRate || 1)}</span></div>
            <input type="range" id="tts-rate" min="0.6" max="1.8" step="0.05" value="${settings.ttsRate || 1}"></div>
        ${builtins.length ? '' : tips}
        <div class="actions"><button class="btn ghost" data-try>Laat horen</button><button class="btn primary" data-ok>Klaar</button></div>`)
    const setVoice = value => {
        settings.ttsVoices = { ...settings.ttsVoices, [l2]: value }
        saveSettings(); R?.tts?.refresh()
    }
    // ingebouwde stemmen: downloaden, kiezen, verwijderen
    const renderBuiltin = async row => {
        const key = row.dataset.key
        const act = row.querySelector('.builtin-act')
        const inUse = settings.ttsVoices?.[l2] === `builtin:${key}`
        if (row.dataset.busy) return
        if (!await Piper.isDownloaded(key)) {
            act.innerHTML = '<button class="btn ghost small" data-dl>Downloaden</button>'
            act.querySelector('[data-dl]').onclick = async () => {
                row.dataset.busy = '1'
                act.innerHTML = '<div class="meter dl"><i style="width:0%"></i></div><span class="muted dl-pct">0%</span>'
                try {
                    await Piper.download(key, f => {
                        act.querySelector('.meter i').style.width = `${Math.round(f * 100)}%`
                        act.querySelector('.dl-pct').textContent = `${Math.round(f * 100)}%`
                    })
                    S.requestPersist()
                    setVoice(`builtin:${key}`)
                    const sel = d.querySelector('#tts-voice'); if (sel) sel.value = ''
                } catch (e) {
                    console.warn(e)
                    toast(navigator.onLine ? 'Downloaden is niet gelukt. Probeer het later nog eens.' : 'Voor het downloaden heb je internet nodig.', { error: true })
                }
                delete row.dataset.busy
                renderAll()
            }
            return
        }
        act.innerHTML = inUse
            ? '<span class="builtin-on">✓ In gebruik</span><button class="txt-btn" data-rm>Verwijderen</button>'
            : '<button class="btn primary small" data-use>Gebruiken</button><button class="txt-btn" data-rm>Verwijderen</button>'
        act.querySelector('[data-use]')?.addEventListener('click', () => {
            setVoice(`builtin:${key}`)
            const sel = d.querySelector('#tts-voice'); if (sel) sel.value = ''
            renderAll()
        })
        act.querySelector('[data-rm]').onclick = async () => {
            await Piper.removeVoice(key)
            if (settings.ttsVoices?.[l2] === `builtin:${key}`) setVoice(list[0]?.voiceURI ?? '')
            renderAll()
        }
    }
    const renderAll = () => d.querySelectorAll('.builtin-row').forEach(renderBuiltin)
    renderAll()
    d.querySelector('#tts-voice')?.addEventListener('change', e => { if (e.target.value) { setVoice(e.target.value); renderAll() } })
    d.querySelector('#tts-rate').oninput = e => {
        settings.ttsRate = parseFloat(e.target.value)
        d.querySelector('#tts-rate-label').textContent = fmtRate(settings.ttsRate)
        saveSettings(); updateTtsBar(R?.tts ?? { active: false })
    }
    d.querySelector('#tts-rate').onchange = () => R?.tts?.refresh()
    let sampler = null
    d.querySelector('[data-try]').onclick = async () => {
        Piper.unlockAudio()
        R?.tts?.pause()
        const text = SAMPLE[l2] ?? SAMPLE.en
        const cur = settings.ttsVoices?.[l2] ?? ''
        if (cur.startsWith('builtin:') && await Piper.isDownloaded(cur.slice(8))) {
            try {
                if (sampler?.key !== cur.slice(8)) { sampler?.destroy(); sampler = new Piper.PiperVoice(cur.slice(8)) }
                d.querySelector('[data-try]').textContent = 'Even geduld…'
                const buf = await sampler.get(text, settings.ttsRate || 1)
                d.querySelector('[data-try]').textContent = 'Laat horen'
                sampler.play(buf)
            } catch (e) { console.warn(e); toast('Afspelen lukte niet.', { error: true }) }
            return
        }
        const v = list.find(x => x.voiceURI === cur) ?? list[0]
        sampleVoice(v, settings.ttsRate, text)
    }
    d.querySelector('[data-ok]').onclick = () => { sampler?.destroy(); closeDialog() }
}
$('#set-voice').onclick = () => { closePanels(); voiceDialog() }

// ---------- tikken en vegen ----------
function setBars(show) {
    $('#reader').classList.toggle('bars', show)
    if (!show) hideSelPop()
}
const barsVisible = () => $('#reader').classList.contains('bars')

function handleTap(x) {
    if (!R) return
    if (panelOpen()) return closePanels()
    if (!$('#sel-pop').hidden) return hideSelPop()
    if (barsVisible()) return setBars(false)
    const w = innerWidth
    if (x < w * 0.28) R.view.goLeft()
    else if (x > w * 0.72) R.view.goRight()
    else setBars(true)
}

function frameToScreen(doc, x, y) {
    const frame = doc.defaultView?.frameElement
    if (!frame) return { x, y }
    const r = frame.getBoundingClientRect()
    const sx = frame.offsetWidth ? r.width / frame.offsetWidth : 1
    const sy = frame.offsetHeight ? r.height / frame.offsetHeight : 1
    return { x: r.left + x * sx, y: r.top + y * sy }
}

function addSwipe(target, doc = null) {
    let start = null
    target.addEventListener('touchstart', e => {
        const t = e.changedTouches[0]
        start = e.touches.length === 1 ? { x: t.screenX, y: t.screenY, time: Date.now() } : null
    }, { passive: true })
    target.addEventListener('touchend', e => {
        if (!start || !R?.fixed) return
        const t = e.changedTouches[0]
        const dx = t.screenX - start.x, dy = t.screenY - start.y
        const dt = Date.now() - start.time
        start = null
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5 && dt < 800) {
            const sel = doc?.getSelection?.()
            if (sel && !sel.isCollapsed) return
            R.swipeAt = Date.now()
            if (dx < 0) R.view.goRight(); else R.view.goLeft()
        }
    }, { passive: true })
}

function onDocLoad(e) {
    const { doc, index } = e.detail
    doc.addEventListener('keydown', onKey)
    addSwipe(doc, doc)
    doc.addEventListener('click', ev => {
        setTimeout(() => {
            if (!R || ev.defaultPrevented) return
            if (Date.now() - R.annotationAt < 500 || Date.now() - R.swipeAt < 500) return
            const sel = doc.getSelection()
            if (sel && !sel.isCollapsed && sel.toString().trim()) return
            if (ev.target.closest?.('a[href]')) return
            handleTap(frameToScreen(doc, ev.clientX, ev.clientY).x)
        }, 0)
    })
    doc.addEventListener('selectionchange', debounce(() => showSelPop(doc, index), 300))
}

function onKey(e) {
    if (!R || !$('#reader').classList.contains('active')) return
    if (e.target?.closest?.('input, textarea, select')) return
    const k = e.key
    if (k === 'ArrowLeft' || k === 'PageUp') { e.preventDefault(); R.view.goLeft() }
    else if (k === 'ArrowRight' || k === 'PageDown' || k === ' ') { e.preventDefault(); R.view.goRight() }
    else if (k === 'Escape') { if (panelOpen()) closePanels(); else if (barsVisible()) setBars(false) }
}
document.addEventListener('keydown', onKey)

// ---------- selecteren en markeren ----------
function showSelPop(doc, index) {
    if (!R) return
    const sel = doc.getSelection()
    const text = sel?.toString().trim()
    if (!sel || sel.isCollapsed || !text || !sel.rangeCount) {
        if (R.sel?.doc === doc) hideSelPop()
        return
    }
    const range = sel.getRangeAt(0)
    const rects = [...range.getClientRects()].filter(r => r.width > 0)
    const first = rects[0] ?? range.getBoundingClientRect()
    const last = rects[rects.length - 1] ?? first
    const top = frameToScreen(doc, first.left, first.top)
    const bottom = frameToScreen(doc, last.left, last.bottom)
    R.sel = { doc, index, range: range.cloneRange(), text }
    const pop = $('#sel-pop')
    pop.querySelector('[data-act="define"]').hidden = !wordFromSelection(text)
    pop.hidden = false
    const w = pop.offsetWidth, h = pop.offsetHeight
    let x = Math.min(Math.max(8, top.x - w / 2 + 40), innerWidth - w - 8)
    let y = top.y - h - 14
    if (y < 60) y = bottom.y + 14
    if (y + h > innerHeight - 10) y = innerHeight / 2 - h / 2
    pop.style.left = `${x}px`
    pop.style.top = `${y}px`
}
function hideSelPop() {
    $('#sel-pop').hidden = true
    if (R) R.sel = null
}

$('#sel-pop').addEventListener('click', async e => {
    const btn = e.target.closest('button')
    if (!btn || !R?.sel) return
    const { doc, text } = R.sel
    if (btn.dataset.color) return addHighlight(btn.dataset.color)
    const act = btn.dataset.act
    if (act === 'note') return addHighlight('yellow', true)
    if (act === 'copy') {
        try { await navigator.clipboard.writeText(text) }
        catch { try { doc.execCommand('copy') } catch {} }
        doc.getSelection().removeAllRanges(); hideSelPop()
        toast('Gekopieerd')
    }
    if (act === 'define') {
        doc.getSelection().removeAllRanges(); hideSelPop()
        return showDefinition(wordFromSelection(text))
    }
    if (act === 'search') {
        doc.getSelection().removeAllRanges(); hideSelPop()
        openDrawer('drawer-search')
        $('#book-search').value = text.slice(0, 100)
        runSearch(text.slice(0, 100))
    }
})

// ---------- woord opzoeken ----------
function definitionHTML(entries) {
    return entries.map(e => `<div class="def-pos">${esc(e.pos)}</div>
        <ol class="def-list">${e.defs.map(d => `<li>${esc(d.text)}</li>`).join('')}</ol>`).join('')
}
async function showDefinition(word) {
    if (!word) return
    const d = openDialog(`<h3 class="def-word">${esc(word)}</h3><p class="muted" data-body>Betekenis opzoeken…</p>
        <div class="actions"><button class="btn primary" data-ok>Sluiten</button></div>`)
    d.querySelector('[data-ok]').onclick = () => closeDialog()
    const body = d.querySelector('[data-body]')
    try {
        const r = await lookupWord(word, bookLang())
        if (!d.classList.contains('show') || !d.contains(body)) return
        if (!r) {
            body.outerHTML = `<p>Dit woord staat niet in het WikiWoordenboek. Misschien is het een naam, of een woord dat daar nog ontbreekt.</p>`
            return
        }
        const lemma = r.lemma ? `<div class="def-lemma"><h4>${esc(r.lemma.word)}</h4>${definitionHTML(r.lemma.entries)}</div>` : ''
        d.querySelector('.def-word').textContent = r.word
        body.outerHTML = `<div class="def">${definitionHTML(r.entries)}${lemma}
            <p class="def-source">Bron: <a href="${esc(r.url)}" target="_blank" rel="noopener">WikiWoordenboek</a></p></div>`
    } catch (e) {
        console.warn(e)
        if (d.contains(body)) body.outerHTML = `<p>${e instanceof OfflineError
            ? 'Voor de betekenis heb je internet nodig. Probeer het nog eens als je verbinding hebt.'
            : 'Het opzoeken lukte nu niet. Probeer het straks nog eens.'}</p>`
    }
}

async function addHighlight(color, withNote = false) {
    if (!R?.sel) return
    const { doc, index, range, text } = R.sel
    let cfi
    try { cfi = R.view.getCFI(index, range) } catch (e) { console.error(e) }
    doc.getSelection().removeAllRanges()
    hideSelPop()
    if (!cfi) return toast('Markeren lukt hier niet.', { error: true })
    const note = {
        id: S.makeId(), bookId: R.meta.id, type: 'highlight', cfi, index, color,
        text: text.slice(0, 3000), note: '', created: Date.now(),
        label: R.loc?.tocItem?.label ?? '', fraction: R.loc?.fraction ?? 0,
    }
    await S.putNote(note)
    R.notes.push(note)
    try { await R.view.addAnnotation({ value: cfi, color }) } catch (e) { console.warn(e) }
    renderNoteLists()
    if (withNote) editNote(note)
}

function onCreateOverlay(e) {
    if (!R) return
    const { index } = e.detail
    for (const n of R.notes) if (n.type === 'highlight' && n.index === index)
        R.view.addAnnotation({ value: n.cfi, color: n.color }).catch?.(() => {})
}
function onDrawAnnotation(e) {
    const { draw, annotation } = e.detail
    draw(Overlayer.highlight, { color: HL[annotation.color] ?? annotation.color ?? HL.yellow })
}
function onShowAnnotation(e) {
    if (!R) return
    R.annotationAt = Date.now()
    const note = R.notes.find(n => n.cfi === e.detail.value)
    if (note) editNote(note)
}

function editNote(note) {
    const d = openDialog(`<h3>Markering</h3>
        <div class="quote" style="--hl:${HL[note.color]}">${esc(note.text)}</div>
        <div class="chips" data-colors style="margin:10px 0 14px">
            ${Object.entries(HL).map(([k, v]) => `<button class="chip" data-c="${k}" style="background:${v};color:#222;${k === note.color ? 'box-shadow:inset 0 0 0 3px #222' : ''}">${{ yellow: 'Geel', green: 'Groen', blue: 'Blauw', pink: 'Roze' }[k]}</button>`).join('')}
        </div>
        <textarea placeholder="Schrijf hier je notitie…">${esc(note.note)}</textarea>
        <div class="actions">
            <button class="btn ghost" data-del style="margin-right:auto;color:#c0392b">Verwijderen</button>
            <button class="btn ghost" data-cancel>Annuleren</button>
            <button class="btn primary" data-save>Opslaan</button>
        </div>`)
    let color = note.color
    d.querySelector('[data-colors]').onclick = e => {
        const c = e.target.closest('button')?.dataset.c
        if (!c) return
        color = c
        d.querySelectorAll('[data-colors] button').forEach(b => b.style.boxShadow = b.dataset.c === c ? 'inset 0 0 0 3px #222' : '')
        d.querySelector('.quote').style.setProperty('--hl', HL[c])
    }
    d.querySelector('[data-cancel]').onclick = () => closeDialog()
    d.querySelector('[data-save]').onclick = async () => {
        const changedColor = color !== note.color
        note.note = d.querySelector('textarea').value.trim()
        note.color = color
        note.modified = Date.now()
        await S.putNote(note)
        if (changedColor && R) {
            try { await R.view.deleteAnnotation({ value: note.cfi }); await R.view.addAnnotation({ value: note.cfi, color }) } catch {}
        }
        closeDialog(); renderNoteLists()
    }
    d.querySelector('[data-del]').onclick = async () => {
        await S.deleteNote(note.id)
        if (R) {
            R.notes = R.notes.filter(n => n.id !== note.id)
            try { await R.view.deleteAnnotation({ value: note.cfi }) } catch {}
        }
        closeDialog(); renderNoteLists(); toast('Markering verwijderd')
    }
}

// ---------- bladwijzers ----------
function currentBookmark() {
    if (!R?.loc) return null
    const { cfi, fraction } = R.loc
    return R.notes.find(n => n.type === 'bookmark' && (n.cfi === cfi || Math.abs((n.fraction ?? -1) - fraction) < 0.0006))
}
function updateBookmarkButton() {
    const on = !!currentBookmark()
    $('#r-btn-bookmark').classList.toggle('on', on)
    $('#r-btn-bookmark').setAttribute('aria-label', on ? 'Bladwijzer weghalen' : 'Bladwijzer toevoegen')
}
$('#r-btn-bookmark').onclick = async () => {
    if (!R?.loc) return
    const existing = currentBookmark()
    if (existing) {
        await S.deleteNote(existing.id)
        R.notes = R.notes.filter(n => n.id !== existing.id)
        toast('Bladwijzer weggehaald')
    } else {
        const excerpt = (R.loc.range?.toString?.() ?? '').replace(/\s+/g, ' ').trim().slice(0, 160)
        const note = {
            id: S.makeId(), bookId: R.meta.id, type: 'bookmark', cfi: R.loc.cfi, fraction: R.loc.fraction ?? 0,
            label: R.loc.tocItem?.label ?? '', text: excerpt, created: Date.now(),
        }
        await S.putNote(note)
        R.notes.push(note)
        toast('Bladwijzer toegevoegd')
    }
    updateBookmarkButton()
    renderNoteLists()
}

const byPosition = (a, b) => {
    try { return CFI.compare(a.cfi, b.cfi) } catch { return (a.fraction ?? 0) - (b.fraction ?? 0) }
}

function renderNoteLists() {
    if (!R) return
    const bms = R.notes.filter(n => n.type === 'bookmark').sort(byPosition)
    const hls = R.notes.filter(n => n.type === 'highlight').sort(byPosition)
    $('#bookmark-list').innerHTML = bms.length ? bms.map(n => `
        <div class="item" data-cfi="${esc(n.cfi)}" data-id="${n.id}">
            <div>${esc(n.text || n.label || 'Bladwijzer')}</div>
            <div class="meta"><span>${esc(n.label)}</span><span>${pct(n.fraction)}</span></div>
        </div>`).join('')
        : '<div class="empty-msg">Nog geen bladwijzers. Tik bovenin op het bladwijzer-icoon om de huidige pagina te bewaren.</div>'
    $('#note-list').innerHTML = hls.length ? hls.map(n => `
        <div class="item" data-cfi="${esc(n.cfi)}" data-id="${n.id}">
            <div class="quote" style="--hl:${HL[n.color]}">${esc(n.text)}</div>
            ${n.note ? `<div class="note-text">${esc(n.note)}</div>` : ''}
            <div class="meta"><span>${esc(n.label)}</span><span>${new Date(n.created).toLocaleDateString('nl-NL')}</span></div>
        </div>`).join('')
        : '<div class="empty-msg">Nog geen markeringen. Houd een woord ingedrukt, sleep over de tekst en kies een kleur.</div>'
}
for (const id of ['#bookmark-list', '#note-list']) {
    $(id).addEventListener('click', e => {
        const item = e.target.closest('.item')
        if (!item || !R) return
        R.view.goTo(item.dataset.cfi)
        closePanels(); setBars(false)
    })
}

// ---------- inhoudsopgave ----------
function buildTOC() {
    const toc = R?.book.toc ?? []
    const build = items => `<ol>${items.map(it => `<li><a href="#" data-href="${esc(it.href ?? '')}">${esc((it.label ?? '').trim() || '…')}</a>${it.subitems?.length ? build(it.subitems) : ''}</li>`).join('')}</ol>`
    $('#toc-list').innerHTML = toc.length ? build(toc) : '<div class="empty-msg">Dit boek heeft geen inhoudsopgave.</div>'
}
$('#toc-list').addEventListener('click', e => {
    const a = e.target.closest('a[data-href]')
    if (!a) return
    e.preventDefault()
    if (!R || !a.dataset.href) return
    R.view.goTo(a.dataset.href)
    closePanels(); setBars(false)
})
function markCurrentTOC() {
    const href = R?.loc?.tocItem?.href
    for (const a of $$('#toc-list a')) a.classList.toggle('current', !!href && a.dataset.href === href)
}

// ---------- zoeken ----------
let searchToken = 0
async function runSearch(q) {
    if (!R) return
    const token = ++searchToken
    try { R.view.clearSearch() } catch {}
    const results = $('#search-results'), status = $('#search-status')
    results.innerHTML = ''
    if (!q.trim()) { status.textContent = ''; return }
    status.textContent = 'Zoeken…'
    let count = 0
    try {
        for await (const r of R.view.search({ query: q })) {
            if (token !== searchToken || !R) return
            if (r === 'done') break
            if (r.progress != null) { status.textContent = `Zoeken… ${pct(r.progress)}`; continue }
            if (r.subitems?.length) {
                const html = (r.label ? `<div class="group">${esc(r.label)}</div>` : '') + r.subitems.map(it => {
                    const ex = it.excerpt ?? {}
                    return `<div class="item" data-cfi="${esc(it.cfi)}"><div class="excerpt">${esc(ex.pre)}<mark>${esc(ex.match)}</mark>${esc(ex.post)}</div></div>`
                }).join('')
                results.insertAdjacentHTML('beforeend', html)
                count += r.subitems.length
                if (count >= 500) break
            }
        }
    } catch (e) { console.error(e) }
    if (token === searchToken) status.textContent = count ? `${count}${count >= 500 ? '+' : ''} keer gevonden` : 'Niets gevonden.'
}
$('#book-search').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); runSearch(e.target.value); e.target.blur() } })
$('#book-search').addEventListener('input', debounce(e => { if (e.target.value.trim().length >= 3) runSearch(e.target.value) }, 600))
$('#search-results').addEventListener('click', e => {
    const item = e.target.closest('.item')
    if (!item || !R) return
    R.view.goTo(item.dataset.cfi)
    closePanels({ keepSearch: true }); setBars(false)
})

// ---------- panelen ----------
const rScrim = Object.assign(document.createElement('div'), { className: 'r-scrim' })
$('#reader').append(rScrim)
rScrim.addEventListener('click', () => closePanels())

const panelOpen = () => !!document.querySelector('#reader .drawer.open, #reader .sheet.open')
function openDrawer(id) {
    closePanels({ keepSearch: id === 'drawer-search' })
    hideSelPop()
    $(`#${id}`).classList.add('open')
    rScrim.classList.add('show')
    if (id === 'drawer-toc') {
        const cur = $('#toc-list a.current')
        cur?.scrollIntoView({ block: 'center' })
    }
    if (id === 'drawer-search') setTimeout(() => $('#book-search').focus(), 250)
}
function openSheet() {
    closePanels()
    hideSelPop()
    syncStyleControls()
    $('#sheet-style').classList.add('open')
    rScrim.classList.add('show')
}
function closePanels({ keepSearch = false } = {}) {
    for (const p of $$('#reader .drawer, #reader .sheet')) p.classList.remove('open')
    rScrim.classList.remove('show')
    if (!keepSearch && R) {
        searchToken++
        try { R.view.clearSearch() } catch {}
    }
}
for (const btn of $$('#reader [data-close]')) btn.onclick = () => closePanels()
$('#r-btn-toc').onclick = () => openDrawer('drawer-toc')
$('#r-btn-search').onclick = () => openDrawer('drawer-search')
$('#r-btn-style').onclick = () => openSheet()
$('#toc-tabs').addEventListener('click', e => {
    const tab = e.target.closest('button')?.dataset.tab
    if (!tab) return
    for (const b of $$('#toc-tabs button')) b.classList.toggle('active', b.dataset.tab === tab)
    for (const p of $$('#drawer-toc [data-pane]')) p.hidden = p.dataset.pane !== tab
})

// ---------- weergave-instellingen ----------
const applyStyleDebounced = debounce(applyReaderSettings, 120)
function syncStyleControls() {
    for (const group of ['theme', 'paper', 'font', 'flow', 'columns'])
        for (const b of $$(`#set-${group} button`)) b.classList.toggle('active', b.dataset.v === String(settings[group]))
    for (const k of ['fontSize', 'lineHeight', 'margin', 'warmth', 'dim']) $(`#set-${k}`).value = settings[k]
    $('#set-justify').checked = settings.justify
    $('#set-einkFlash').checked = settings.einkFlash
    $('#set-autoNight').checked = settings.autoNight
    $('#set-nightFrom').value = settings.nightFrom
    $('#set-nightTo').value = settings.nightTo
    $('#sheet-style').classList.toggle('autonight', settings.autoNight)
    $('#sheet-style').classList.toggle('eink', settings.theme === 'eink')
    const disabled = !!R?.fixed
    for (const el of $$('#set-font button, #set-fontSize, #set-lineHeight, #set-margin, #set-justify, #set-flow button, #set-columns button, [data-step]'))
        el.disabled = disabled
}
for (const group of ['theme', 'paper', 'font', 'flow', 'columns']) {
    $(`#set-${group}`).addEventListener('click', e => {
        const v = e.target.closest('button')?.dataset.v
        if (!v) return
        settings[group] = v; saveSettings(); syncStyleControls(); applyReaderSettings()
    })
}
for (const k of ['fontSize', 'lineHeight', 'margin']) {
    $(`#set-${k}`).addEventListener('input', e => {
        settings[k] = parseFloat(e.target.value); saveSettings(); applyStyleDebounced()
    })
}
for (const k of ['warmth', 'dim']) {
    $(`#set-${k}`).addEventListener('input', e => { settings[k] = parseFloat(e.target.value); saveSettings(); applyReaderTheme() })
}
$('#set-autoNight').addEventListener('change', e => { settings.autoNight = e.target.checked; saveSettings(); syncStyleControls(); applyReaderSettings() })
for (const k of ['nightFrom', 'nightTo'])
    $(`#set-${k}`).addEventListener('change', e => { if (e.target.value) { settings[k] = e.target.value; saveSettings(); applyReaderSettings() } })
// elke minuut kijken of het tijd is om te wisselen
let lastReaderTheme = null
setInterval(() => {
    if (!R || !$('#reader').classList.contains('active')) return
    const t = readerTheme()
    if (lastReaderTheme && t !== lastReaderTheme) applyReaderSettings()
    lastReaderTheme = t
}, 60_000)
$('#set-einkFlash').addEventListener('change', e => { settings.einkFlash = e.target.checked; saveSettings() })
$('#set-justify').addEventListener('change', e => { settings.justify = e.target.checked; saveSettings(); applyReaderSettings() })
for (const b of $$('[data-step]')) {
    b.addEventListener('click', () => {
        const k = b.dataset.step
        const el = $(`#set-${k}`)
        settings[k] = Math.min(+el.max, Math.max(+el.min, settings[k] + parseFloat(b.dataset.d)))
        el.value = settings[k]; saveSettings(); applyReaderSettings()
    })
}

// bewaren als de app naar de achtergrond gaat
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && R?.loc) {
        const { meta, loc } = R
        S.updateBook(meta.id, { location: loc.cfi, progress: loc.fraction ?? 0, lastRead: Date.now(), chapter: loc.tocItem?.label ?? '' })
    }
})

// ================= ontdekken =================
const discover = initDiscover({
    showScreen, refreshLibrary, toast, openDialog, closeDialog,
    importFiles, getBooks: () => books,
    onPop: fn => popHandlers.push(fn),
})
$('#btn-discover').onclick = () => discover.open()
$('#btn-discover-empty').onclick = () => discover.open()

// ================= vanzelf bijwerken =================
// Staat er een nieuwe versie online, dan haalt de app die op. Ben je niet aan
// het lezen, dan ververst hij meteen; anders krijg je een melding met een knop.
async function setupUpdates() {
    let reg
    try { reg = await navigator.serviceWorker.register('sw.js') }
    catch (e) { return console.warn('Service worker', e) }
    const hadController = !!navigator.serviceWorker.controller
    let reloading = false
    navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController || reloading) return // eerste installatie: niets te verversen
        if ($('#reader').classList.contains('active')) {
            const t = $('#toast')
            t.innerHTML = 'Er is een nieuwe versie van de app. <button class="btn" style="margin-left:10px;min-height:34px;padding:6px 14px">Vernieuwen</button>'
            t.classList.remove('error'); t.classList.add('show')
            clearTimeout(toastTimer)
            t.querySelector('button').onclick = () => { reloading = true; location.reload() }
        } else { reloading = true; location.reload() }
    })
    const check = () => reg.update().catch(() => {})
    setInterval(check, 60 * 60 * 1000)
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check() })
    // Weer internet na offline lezen: meteen kijken of er een nieuwe versie is
    window.addEventListener('online', check)
}

// ================= start =================
async function start() {
    applyAppTheme()
    $('#formats-empty').textContent = `Ondersteund: ${SUPPORTED_LIST}.`
    if (!profiles.length && await S.hasAnyData()) {
        // bestaand apparaat van voor de leeshoekjes: de boeken die er staan worden het eerste leeshoekje
        profiles = [{ id: '', name: 'Jaspers leeshoekje' }]
        saveProfiles(profiles)
    }
    if (!profiles.length) renderProfiles({ welcome: true })
    else if (profiles.length === 1) await activateProfile(profiles[0])
    else renderProfiles()
    if (history.state) history.replaceState(null, '')
    checkInbox()
    Piper.cleanupRetired(settings, saveSettings)
    const devHost = ['localhost', '127.0.0.1'].includes(location.hostname) && !location.search.includes('sw=1')
    if ('serviceWorker' in navigator && window.isSecureContext && !devHost) setupUpdates()
    setInterval(() => { if ($('#library').classList.contains('active')) $('#greeting').textContent = greeting() }, 60000)
}
start().catch(e => {
    console.error(e)
    toast('De app kon niet starten: ' + e.message, { error: true, ms: 8000 })
})
