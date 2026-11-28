// Achtergrondtaak voor de ingebouwde stemmen (Piper).
// Zet tekst om in klanken (espeak-ng) en laat het stemmodel daar geluid van maken (ONNX Runtime).
// Alles gebeurt op het apparaat; er gaat geen tekst naar internet.
/* global ort, createPiperPhonemize */

const BASE = new URL('../lib/piper/', self.location).href
importScripts(BASE + 'ort.wasm.min.js', BASE + 'piper_phonemize.js')

ort.env.wasm.numThreads = 1          // GitHub Pages staat geen gedeeld geheugen toe
ort.env.wasm.wasmPaths = BASE

let session = null
let config = null

// De klankomzetter wordt per zin opnieuw gestart (zo werkt de wasm-build het betrouwbaarst);
// het bestand met taalgegevens komt dan uit de cache van de browser.
function phonemize(text, voice) {
    return new Promise((resolve, reject) => {
        let done = false
        createPiperPhonemize({
            print: data => {
                if (done) return
                done = true
                try { resolve(JSON.parse(data).phoneme_ids) } catch (e) { reject(e) }
            },
            printErr: msg => { if (!done && /error/i.test(msg)) { done = true; reject(new Error(msg)) } },
            locateFile: url => BASE + (url.endsWith('.wasm') ? 'piper_phonemize.wasm' : url.endsWith('.data') ? 'piper_phonemize.data' : url),
        }).then(module => {
            module.callMain(['-l', voice, '--input', JSON.stringify([{ text }]), '--espeak_data', '/espeak-ng-data'])
            if (!done) setTimeout(() => { if (!done) { done = true; reject(new Error('geen klanken')) } }, 5000)
        }, reject)
    })
}

self.onmessage = async ({ data: msg }) => {
    const { id } = msg
    try {
        if (msg.type === 'load') {
            config = msg.config
            session = await ort.InferenceSession.create(msg.model, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' })
            self.postMessage({ id, ok: true })
        } else if (msg.type === 'synth') {
            if (!session) throw new Error('stem niet geladen')
            const ids = await phonemize(msg.text, config.espeak.voice)
            const feeds = {
                input: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
                input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)])),
                scales: new ort.Tensor('float32', Float32Array.from([msg.noiseScale, msg.lengthScale, msg.noiseW])),
            }
            if (config.num_speakers > 1) feeds.sid = new ort.Tensor('int64', BigInt64Array.from([BigInt(msg.speaker ?? 0)]))
            const { output } = await session.run(feeds)
            const pcm = new Float32Array(output.data)
            // even hard maken als de proefopnames (normaliseren naar een vaste piek)
            let peak = 0
            for (let i = 0; i < pcm.length; i++) { const a = Math.abs(pcm[i]); if (a > peak) peak = a }
            if (peak > 0.01) { const g = Math.min(4, 0.9 / peak); for (let i = 0; i < pcm.length; i++) pcm[i] *= g }
            self.postMessage({ id, ok: true, pcm, sampleRate: config.audio.sample_rate }, [pcm.buffer])
        }
    } catch (e) {
        self.postMessage({ id, ok: false, error: String(e?.message || e) })
    }
}
