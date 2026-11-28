// Ingebouwde stemmen (Piper, open source). Een stem wordt één keer gedownload van HuggingFace
// en daarna op het apparaat bewaard; het voorlezen zelf gebeurt helemaal op het apparaat.

const HF = 'https://huggingface.co/rhasspy/piper-voices/resolve/main/'
const CACHE = 'jl-voices'

export const BUILTIN_VOICES = {
    // De vrouw en de man zitten in hetzelfde model: één download (79 MB) voor allebei
    'en-us-vrouw': {
        label: 'Amerikaanse vrouw', lang: 'en', model: 'en/en_US/libritts_r/medium/en_US-libritts_r-medium', size: 79,
        speaker: 434, noiseScale: 0.5, noiseW: 0.4, lengthScale: 1.06,
        credit: 'Stem “LibriTTS-R spreker 434”: Piper (MIT), getraind op LibriTTS-R (Koizumi e.a., Google, CC BY 4.0), gebaseerd op LibriVox-opnames uit het publiek domein',
    },
    'en-us-man': {
        label: 'Amerikaanse man', lang: 'en', model: 'en/en_US/libritts_r/medium/en_US-libritts_r-medium', size: 79,
        speaker: 533, noiseScale: 0.5, noiseW: 0.4, lengthScale: 1.06,
        credit: 'Stem “LibriTTS-R spreker 533”: Piper (MIT), getraind op LibriTTS-R (Koizumi e.a., Google, CC BY 4.0), gebaseerd op LibriVox-opnames uit het publiek domein',
    },
}
// Stemmen die eerder ingebouwd waren; hun bestanden worden opgeruimd
const RETIRED = {
    'en-gb-man': { model: 'en/en_GB/vctk/medium/en_GB-vctk-medium', next: 'en-us-man' },
    'en-gb-vrouw': { model: 'en/en_GB/cori/medium/en_GB-cori-medium', next: 'en-us-vrouw' },
}
export const builtinFor = lang => Object.entries(BUILTIN_VOICES).filter(([, v]) => v.lang === String(lang || '').toLowerCase().split(/[-_]/)[0])
export const piperSupported = () => typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined' && 'caches' in window && typeof AudioContext !== 'undefined'

const urls = key => {
    const v = BUILTIN_VOICES[key]
    return { model: HF + v.model + '.onnx', config: HF + v.model + '.onnx.json' }
}

export async function isDownloaded(key) {
    try {
        const c = await caches.open(CACHE)
        const u = urls(key)
        return !!(await c.match(u.model)) && !!(await c.match(u.config))
    } catch { return false }
}

export async function download(key, onProgress) {
    const u = urls(key)
    const c = await caches.open(CACHE)
    const cfg = await fetch(u.config)
    if (!cfg.ok) throw new Error(`HTTP ${cfg.status}`)
    const res = await fetch(u.model)
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)
    const total = Number(res.headers.get('content-length')) || BUILTIN_VOICES[key].size * 1e6
    const reader = res.body.getReader()
    const chunks = []
    let loaded = 0
    for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        chunks.push(value); loaded += value.length
        onProgress?.(Math.min(1, loaded / total))
    }
    await c.put(u.config, new Response(await cfg.blob(), { headers: { 'Content-Type': 'application/json' } }))
    await c.put(u.model, new Response(new Blob(chunks), { headers: { 'Content-Type': 'application/octet-stream' } }))
    // ook de onderdelen van het programma alvast ophalen, zodat het straks offline werkt
    const base = new URL('../lib/piper/', import.meta.url).href
    await Promise.all(['piper_phonemize.data', 'piper_phonemize.wasm', 'ort-wasm-simd.wasm', 'ort.wasm.min.js', 'piper_phonemize.js']
        .map(f => fetch(base + f).catch(() => null)))
}

// Oude stemmen opruimen (scheelt opslag) en een oude keuze omzetten
export async function cleanupRetired(settings, save) {
    try {
        const c = await caches.open(CACHE)
        for (const { model } of Object.values(RETIRED)) {
            await c.delete(HF + model + '.onnx'); await c.delete(HF + model + '.onnx.json')
        }
        let changed = false
        for (const [lang, choice] of Object.entries(settings.ttsVoices ?? {})) {
            const key = String(choice).startsWith('builtin:') ? choice.slice(8) : null
            if (!key || !RETIRED[key]) continue
            // de opvolger kiezen als die er al is (bijvoorbeeld omdat de andere stem uit hetzelfde model al gedownload is)
            const next = RETIRED[key].next
            if (next && await isDownloaded(next)) settings.ttsVoices[lang] = `builtin:${next}`
            else delete settings.ttsVoices[lang]
            changed = true
        }
        if (changed) save()
    } catch {}
}

export async function removeVoice(key) {
    const c = await caches.open(CACHE)
    const u = urls(key)
    await c.delete(u.model); await c.delete(u.config)
}

// ---------- geluid ----------
let ctx = null
// Moet tijdens een tik worden aangeroepen, anders mag een iPad geen geluid afspelen
export function unlockAudio() {
    try {
        ctx ??= new AudioContext()
        if (ctx.state === 'suspended') ctx.resume()
        // een heel kort stil geluidje, voor oudere iPads
        const b = ctx.createBuffer(1, 1, 22050), s = ctx.createBufferSource()
        s.buffer = b; s.connect(ctx.destination); s.start(0)
    } catch {}
}

// ---------- de stem ----------
export class PiperVoice {
    constructor(key) {
        this.key = key
        this.v = BUILTIN_VOICES[key]
        this.worker = null
        this.ready = null
        this.seq = 0
        this.pending = new Map()
        this.cache = new Map()     // tekst+snelheid → Promise<AudioBuffer>
        this.source = null
    }

    #call(msg, transfer) {
        const id = ++this.seq
        return new Promise((resolve, reject) => {
            this.pending.set(id, { resolve, reject })
            this.worker.postMessage({ ...msg, id }, transfer ?? [])
        })
    }

    init() {
        return this.ready ??= (async () => {
            const c = await caches.open(CACHE)
            const u = urls(this.key)
            const [m, j] = await Promise.all([c.match(u.model), c.match(u.config)])
            if (!m || !j) throw new Error('niet gedownload')
            this.config = await j.json()
            this.worker = new Worker(new URL('./piper-worker.js', import.meta.url))
            this.worker.onmessage = ({ data }) => {
                const p = this.pending.get(data.id)
                if (!p) return
                this.pending.delete(data.id)
                data.ok ? p.resolve(data) : p.reject(new Error(data.error))
            }
            const model = await m.arrayBuffer()
            await this.#call({ type: 'load', model, config: this.config }, [model])
        })()
    }

    // geluid voor één zin; vooruit klaarmaken kan door dit alvast aan te roepen
    get(text, rate = 1) {
        const k = `${rate}|${text}`
        if (!this.cache.has(k)) {
            const p = this.init().then(() => this.#call({
                type: 'synth', text,
                noiseScale: this.v.noiseScale, noiseW: this.v.noiseW,
                lengthScale: this.v.lengthScale / Math.max(0.5, rate), speaker: this.v.speaker,
            })).then(({ pcm, sampleRate }) => {
                ctx ??= new AudioContext()
                const buf = ctx.createBuffer(1, pcm.length, sampleRate)
                buf.copyToChannel(pcm, 0)
                return buf
            })
            p.catch(() => this.cache.delete(k))
            this.cache.set(k, p)
            while (this.cache.size > 8) this.cache.delete(this.cache.keys().next().value)
        }
        return this.cache.get(k)
    }

    // afspelen; resolve als de zin klaar is (true) of is afgebroken (false)
    play(buffer) {
        this.stop()
        ctx ??= new AudioContext()
        if (ctx.state === 'suspended') ctx.resume()
        return new Promise(resolve => {
            const s = ctx.createBufferSource()
            s.buffer = buffer
            s.connect(ctx.destination)
            s.onended = () => { if (this.source === s) { this.source = null; resolve(true) } else resolve(false) }
            this.source = s
            s.start()
        })
    }

    stop() {
        const s = this.source
        this.source = null
        try { s?.stop() } catch {}
    }

    destroy() {
        this.stop()
        this.worker?.terminate()
        for (const p of this.pending.values()) p.reject(new Error('gestopt'))
        this.pending.clear()
    }
}
