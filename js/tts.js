// Voorlezen met de stemmen die op het apparaat zelf staan (Web Speech API).
// Er gaat geen tekst naar internet. Hoe natuurlijk het klinkt, hangt af van de stemmen
// op het apparaat; daarom kiezen we vanzelf de best klinkende stem die er is.

import { PiperVoice, BUILTIN_VOICES } from './piper.js'
import { speakable } from './numerals.js'

export const ttsSupported = () => 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window

// ---------- stemmen ----------
// Oude "novelty"- en Eloquence-stemmen van Apple klinken als een robot
const ROBOTIC = /^(Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Good News|Jester|Organ|Superstar|Trinoids|Whisper|Wobble|Zarvox|Junior|Ralph|Fred|Kathy|Eddy|Flo|Grandma|Grandpa|Reed|Rocko|Sandy|Shelley)\b/i

export function voiceScore(v) {
    let s = 0
    const n = v.name
    if (/premium/i.test(n)) s += 6
    if (/enhanced|verbeterd|neural|natural|wavenet|studio/i.test(n)) s += 4
    if (/siri/i.test(n)) s += 3
    if (/google/i.test(n)) s += 2
    if (!v.localService) s += 1
    if (/compact|espeak|robot/i.test(n)) s -= 5
    if (ROBOTIC.test(n)) s -= 10
    return s
}

const langOf = l => String(l || '').toLowerCase().replace('_', '-').split('-')[0]

export function voicesFor(lang) {
    const want = langOf(lang) || 'nl'
    return speechSynthesis.getVoices()
        .filter(v => langOf(v.lang) === want)
        .sort((a, b) => voiceScore(b) - voiceScore(a)
            || (/-nl$/i.test(b.lang) - /-nl$/i.test(a.lang)) // Nederlands uit Nederland iets voor Vlaams
            || a.name.localeCompare(b.name))
}

export function voicesReady() {
    if (!ttsSupported()) return Promise.resolve([])
    const now = speechSynthesis.getVoices()
    if (now.length) return Promise.resolve(now)
    return new Promise(resolve => {
        const done = () => resolve(speechSynthesis.getVoices())
        speechSynthesis.addEventListener('voiceschanged', done, { once: true })
        setTimeout(done, 1500)
    })
}

// ---------- tekst in zinnen ----------
const BLOCK = /^(P|LI|H[1-6]|BLOCKQUOTE|DD|DT|TD|TH|PRE|FIGCAPTION|CAPTION|DIV|SECTION|ARTICLE|BODY|TR|HEADER|FOOTER|MAIN|NAV)$/
const SKIP = 'script, style, rt, rp, noscript, svg, math'

function collectSentences(doc, lang, max = 320) {
    const win = doc.defaultView
    const blocks = []
    const hidden = new Map()
    const isHidden = el => {
        if (!hidden.has(el)) {
            const cs = win.getComputedStyle(el)
            hidden.set(el, cs.display === 'none' || cs.visibility === 'hidden')
        }
        return hidden.get(el)
    }
    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
    let cur = null
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const parent = node.parentElement
        if (!parent || parent.closest(SKIP)) continue
        let block = parent
        while (block && !BLOCK.test(block.tagName)) block = block.parentElement
        block ??= doc.body
        if (isHidden(block) || isHidden(parent)) continue
        if (!cur || cur.el !== block) { cur = { el: block, nodes: [], text: '' }; blocks.push(cur) }
        cur.nodes.push({ node, start: cur.text.length })
        cur.text += node.data
    }

    const seg = typeof Intl !== 'undefined' && Intl.Segmenter
        ? new Intl.Segmenter(langOf(lang) || 'nl', { granularity: 'sentence' }) : null
    const out = []
    for (const b of blocks) {
        if (!b.text.trim()) continue
        const pieces = mergeSegments(b.text, seg
            ? [...seg.segment(b.text)].map(s => ({ start: s.index, end: s.index + s.segment.length }))
            : [...b.text.matchAll(/[^.!?…]+[.!?…]*["'”’»)]*\s*/g)].map(m => ({ start: m.index, end: m.index + m[0].length })))
        for (const p of pieces) {
            // heel lange zinnen opknippen bij een komma: sommige browsers stoppen anders halverwege
            for (const part of splitLong(b.text, p.start, p.end, max)) {
                const text = b.text.slice(part.start, part.end)
                if (/[\p{L}\p{N}]/u.test(text)) out.push({ block: b, start: part.start, end: part.end, text: text.replace(/\s+/g, ' ').trim() })
            }
        }
    }
    return out
}

// Afkortingen en voorletters waarna een punt geen einde van de zin is (Engels en Nederlands)
const ABBREV = /(?:^|[\s("“])(?:Mr|Mrs|Ms|Mx|Dr|Drs|St|Jr|Sr|Prof|Capt|Col|Gen|Lt|Sgt|Rev|Hon|Gov|Sen|Rep|Mt|Ft|No|Nos|Vol|Fig|vs|etc|approx|dept|est|ca|cf|al|e\.g|i\.e|a\.m|p\.m|dhr|mevr|mr|dr|drs|ir|ing|prof|bijv|bv|enz|o\.a|m\.a\.w|d\.w\.z|t\.a\.v|blz|nr|jl|resp|ca|zgn|z\.g\.a\.n|[A-Z])\.\s*$/i

// Stukken die de zin-herkenner te vroeg afknipt weer aan elkaar plakken
function mergeSegments(text, pieces) {
    const out = []
    for (const p of pieces) {
        const prev = out.at(-1)
        if (prev) {
            const prevText = text.slice(prev.start, prev.end)
            const cur = text.slice(p.start, p.end)
            const nextStartsLower = /^[\s"'“‘(«—–-]*\p{Ll}/u.test(cur)
            if (ABBREV.test(prevText) || nextStartsLower || !/[\p{L}\p{N}]/u.test(prevText)) { prev.end = p.end; continue }
        }
        out.push({ ...p })
    }
    return out
}

// Heel lange zinnen opknippen (sommige stemmen stoppen anders halverwege), maar alleen bij een
// leesteken zo dicht mogelijk bij het midden, en nooit zo dat er een los staartje overblijft.
const MIN_PART = 60
function splitLong(text, start, end, max = 320) {
    if (end - start <= max) return [{ start, end }]
    const mid = (start + end) / 2
    let best = -1, bestScore = Infinity
    const re = /[,;:—–…)]\s+|\s[—–-]\s/g
    re.lastIndex = start
    for (let m; (m = re.exec(text)) && m.index < end;) {
        const at = m.index + m[0].length
        if (at - start < MIN_PART || end - at < MIN_PART) continue
        const score = Math.abs(at - mid)
        if (score < bestScore) { bestScore = score; best = at }
    }
    if (best < 0) {
        // geen leesteken: bij de spatie het dichtst bij het midden
        for (let i = start + MIN_PART; i < end - MIN_PART; i++) {
            if (text[i] === ' ' && Math.abs(i - mid) < bestScore) { bestScore = Math.abs(i - mid); best = i + 1 }
        }
    }
    if (best < 0) return [{ start, end }]
    return [...splitLong(text, start, best, max), ...splitLong(text, best, end, max)]
}

function rangeFor(doc, item) {
    const { nodes } = item.block
    const find = off => {
        for (let i = nodes.length - 1; i >= 0; i--) if (nodes[i].start <= off) return { node: nodes[i].node, offset: Math.min(off - nodes[i].start, nodes[i].node.length) }
        return { node: nodes[0].node, offset: 0 }
    }
    // spaties aan het begin overslaan, zodat de pagina klopt
    let s = item.start
    const full = item.block.text
    while (s < item.end && /\s/.test(full[s])) s++
    const a = find(s), b = find(item.end)
    const r = doc.createRange()
    r.setStart(a.node, a.offset)
    r.setEnd(b.node, b.offset)
    return r
}

const inRange = (range, node, offset) => {
    try { return range.comparePoint(node, offset) } catch { return null }
}

// ---------- de voorlezer ----------
export class ReadAloud {
    constructor({ view, lang, getLocation, settings, onState }) {
        this.view = view
        this.lang = lang || 'nl'
        this.getLocation = getLocation
        this.settings = settings
        this.onState = onState
        this.items = []
        this.i = 0
        this.doc = null
        this.playing = false
        this.active = false
        this.token = 0
        this.selfTurnUntil = 0
        this.wakeLock = null
        this.onVisible = () => { if (document.visibilityState === 'visible' && this.playing) this.#lockScreen() }
        document.addEventListener('visibilitychange', this.onVisible)
    }

    // ingebouwde stem (Piper) als die voor deze taal gekozen is
    get builtinKey() {
        const chosen = this.settings.ttsVoices?.[langOf(this.lang)]
        const key = chosen?.startsWith('builtin:') ? chosen.slice(8) : null
        return key && BUILTIN_VOICES[key] && !this.piperFailed?.has(key) ? key : null
    }
    #piper() {
        const key = this.builtinKey
        if (!key) return null
        if (this.piper?.key !== key) { this.piper?.destroy(); this.piper = new PiperVoice(key) }
        return this.piper
    }
    #cancelAudio() {
        try { speechSynthesis.cancel() } catch {}
        this.piper?.stop()
    }

    get voice() {
        const list = voicesFor(this.lang)
        const chosen = this.settings.ttsVoices?.[langOf(this.lang)]
        return list.find(v => v.voiceURI === chosen) ?? list[0] ?? null
    }

    #emit() { this.onState?.({ active: this.active, playing: this.playing }) }

    async #lockScreen() {
        try { this.wakeLock = await navigator.wakeLock?.request('screen') } catch {}
    }
    #unlockScreen() {
        try { this.wakeLock?.release() } catch {}
        this.wakeLock = null
    }

    #load() {
        const c = this.view.renderer?.getContents?.()?.[0]
        if (!c?.doc) return false
        this.doc = c.doc
        this.sectionIndex = c.index
        // de ingebouwde stemmen kunnen lange zinnen in één keer; apparaatstemmen stoppen soms halverwege
        this.items = collectSentences(c.doc, this.lang, this.builtinKey ? 600 : 320)
        return true
    }

    // begin bij de eerste zin die op de huidige bladzijde begint
    #startIndexFromLocation() {
        const range = this.getLocation()?.range
        if (!range || range.startContainer?.ownerDocument !== this.doc) return 0
        for (let i = 0; i < this.items.length; i++) {
            const r = rangeFor(this.doc, this.items[i])
            if (inRange(range, r.startContainer, r.startOffset) >= 0) return i
            if (inRange(range, r.endContainer, r.endOffset) >= 0 && i === this.items.length - 1) return i
        }
        return 0
    }

    async start() {
        if (!ttsSupported()) return false
        await voicesReady()
        if (!this.#load()) return false
        this.i = this.#startIndexFromLocation()
        this.active = true
        this.playing = true
        this.#lockScreen()
        this.#emit()
        this.#speak()
        return true
    }

    pause() {
        if (!this.active) return
        this.playing = false
        this.token++
        this.#cancelAudio()
        this.#unlockScreen()
        this.#emit()
    }

    resume() {
        if (!this.active) return this.start()
        this.playing = true
        this.#lockScreen()
        this.#emit()
        this.#speak()
    }

    toggle() { this.playing ? this.pause() : this.resume() }

    stop() {
        this.token++
        this.playing = false
        this.active = false
        this.#cancelAudio()
        this.#clearHighlight()
        this.#unlockScreen()
        this.#emit()
    }

    destroy() {
        this.stop()
        this.piper?.destroy()
        this.piper = null
        document.removeEventListener('visibilitychange', this.onVisible)
    }

    skip(dir) {
        if (!this.active) return
        this.i = Math.max(0, Math.min(this.items.length - 1, this.i + dir))
        if (this.playing) { this.token++; this.#cancelAudio(); this.#speak() }
        else this.#show(this.items[this.i])
    }

    // stem of snelheid veranderd: de huidige zin opnieuw beginnen
    refresh() {
        if (this.active && this.playing) { this.token++; this.#cancelAudio(); this.#speak() }
    }

    // de lezer heeft zelf gebladerd: verder vanaf die bladzijde
    onRelocate() {
        if (!this.active || Date.now() < this.selfTurnUntil) return
        const loc = this.getLocation()
        const item = this.items[this.i]
        const c = this.view.renderer?.getContents?.()?.[0]
        if (c?.doc && c.doc !== this.doc) return this.#restartHere()
        if (!item || !loc?.range) return
        const r = rangeFor(this.doc, item)
        if (inRange(loc.range, r.startContainer, r.startOffset) !== 0) this.#restartHere()
    }

    #restartHere() {
        const wasPlaying = this.playing
        this.token++
        this.#cancelAudio()
        if (!this.#load()) return this.stop()
        this.i = this.#startIndexFromLocation()
        if (wasPlaying) this.#speak()
        else this.#show(this.items[this.i])
    }

    async #nextSection() {
        const before = this.sectionIndex
        this.selfTurnUntil = Date.now() + 3000
        try { await this.view.renderer.nextSection() } catch {}
        const c = this.view.renderer?.getContents?.()?.[0]
        if (!c || c.index === before) { this.stop(); this.onState?.({ active: false, playing: false, ended: true }); return }
        this.#load()
        this.i = 0
        this.#speak()
    }

    async #show(item) {
        if (!item) return
        const r = rangeFor(this.doc, item)
        this.#highlight(r)
        const loc = this.getLocation()
        const visible = loc?.range && loc.range.startContainer?.ownerDocument === this.doc
            && inRange(loc.range, r.startContainer, r.startOffset) === 0
        if (!visible) {
            this.selfTurnUntil = Date.now() + 1500
            try { await this.view.renderer.scrollToAnchor(r) } catch {}
            this.selfTurnUntil = Date.now() + 400
        }
    }

    #speak() {
        if (!this.playing) return
        if (this.i >= this.items.length) return this.#nextSection()
        const piper = this.#piper()
        if (piper) return this.#speakBuiltin(piper)
        const token = ++this.token
        const item = this.items[this.i]
        this.#show(item)
        const u = new SpeechSynthesisUtterance(this.#spoken(item))
        const v = this.voice
        if (v) { u.voice = v; u.lang = v.lang } else u.lang = this.lang
        u.rate = this.settings.ttsRate || 1
        u.onend = () => {
            if (token !== this.token || !this.playing) return
            this.i++
            this.#speak()
        }
        u.onerror = e => {
            if (token !== this.token || e.error === 'interrupted' || e.error === 'canceled') return
            console.warn('voorlezen', e.error)
            if (e.error === 'not-allowed') { this.pause(); return }
            this.i++
            setTimeout(() => token === this.token && this.#speak(), 200)
        }
        // Chrome blijft soms hangen als er nog iets in de wachtrij staat
        if (speechSynthesis.speaking || speechSynthesis.pending) speechSynthesis.cancel()
        speechSynthesis.speak(u)
    }

    async #speakBuiltin(piper) {
        const token = ++this.token
        const item = this.items[this.i]
        this.#show(item)
        const rate = this.settings.ttsRate || 1
        // de volgende zinnen alvast klaarmaken, zodat er geen gaten vallen
        for (let k = 1; k <= 2; k++) { const n = this.items[this.i + k]; if (n) piper.get(this.#spoken(n), rate).catch(() => {}) }
        let buf
        try { buf = await piper.get(this.#spoken(item), rate) }
        catch (e) {
            if (token !== this.token) return
            console.warn('ingebouwde stem', e)
            if (/niet gedownload|stem niet geladen|WebAssembly|wasm/i.test(e.message)) {
                // terugvallen op de stem van het apparaat
                ;(this.piperFailed ??= new Set()).add(piper.key)
                this.onState?.({ active: this.active, playing: this.playing, fallback: true })
            } else this.i++
            return this.#speak()
        }
        if (token !== this.token || !this.playing) return
        const finished = await piper.play(buf)
        if (!finished || token !== this.token || !this.playing) return
        // even stil, zoals een voorlezer die na een zin of alinea pauzeert
        const pause = this.#pauseAfter(item, this.items[this.i + 1]) / Math.max(0.5, rate)
        if (pause > 0) {
            await new Promise(r => setTimeout(r, pause))
            if (token !== this.token || !this.playing) return
        }
        this.i++
        this.#speak()
    }

    // de tekst zoals hij uitgesproken moet worden (Romeinse cijfers als getal)
    #spoken(item) {
        const tag = item.block.el.tagName
        const heading = /^H[1-6]$/.test(tag) || item.block.text.trim() === item.text.trim()
        return speakable(item.text, this.lang, { heading })
    }

    // pauze in milliseconden na een stuk tekst
    #pauseAfter(item, next) {
        if (!next) return 900                                         // einde van het hoofdstuk
        if (/^H[1-6]$/.test(item.block.el.tagName)) return 900        // na een kopje
        if (next.block !== item.block) return 750                     // einde van een alinea
        if (/[.!?…]["'”’»)\]]*\s*$/.test(item.text)) return 420       // einde van een zin
        if (/[;:]\s*$/.test(item.text)) return 300
        return 150                                                    // een opgeknipte lange zin
    }

    #highlight(range) {
        const win = this.doc?.defaultView
        try { if (win?.CSS?.highlights && win.Highlight) win.CSS.highlights.set('jl-tts', new win.Highlight(range)) } catch {}
    }
    #clearHighlight() {
        try { this.doc?.defaultView?.CSS?.highlights?.delete('jl-tts') } catch {}
    }
}

// Een stem even laten horen
export function sampleVoice(voice, rate, text) {
    speechSynthesis.cancel()
    const u = new SpeechSynthesisUtterance(text)
    if (voice) { u.voice = voice; u.lang = voice.lang }
    u.rate = rate || 1
    speechSynthesis.speak(u)
}
