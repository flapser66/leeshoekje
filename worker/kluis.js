// Kluis voor Jaspers leeshoekje (Cloudflare Worker met R2-opslag).
// Bewaart per leeshoekje de boeken, de leesplek, markeringen en bladwijzers, zodat ze op
// alle apparaten van dat leeshoekje staan.
//
// - Elk leeshoekje heeft een eigen geheime code (gemaakt in de app). De worker bewaart alleen een
//   hash van die code, niet de code zelf. Wie de code niet heeft, kan niets lezen of veranderen.
// - Een nieuw leeshoekje online zetten kan alleen met de uitnodigingscode (geheim UITNODIGING).
//   Zo kan niemand anders jouw opslag vullen.
// - Instellingen in Cloudflare: R2-bucket gekoppeld als BOEKEN, geheim UITNODIGING.

const ALLOWED_ORIGINS = ['https://flapser66.github.io', 'http://localhost:8765', 'http://127.0.0.1:8765']
const MAX_FILE = 95 * 1024 * 1024          // grens van een Cloudflare-verzoek (gratis plan: 100 MB)
const MAX_PER_KLUIS = 4 * 1024 ** 3        // 4 GB per leeshoekje (gratis R2: 10 GB in totaal)
const CODE_RE = /^[A-Z2-9]{4}(-[A-Z2-9]{4}){4}$/
const ID_RE = /^[a-z0-9]{6,40}$/

async function sha256(text) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('')
}

// vergelijken zonder dat de tijdsduur iets verraadt
function same(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false
    let d = 0
    for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i)
    return d === 0
}

export default {
    async fetch(request, env) {
        const origin = request.headers.get('Origin') || ''
        const okOrigin = ALLOWED_ORIGINS.includes(origin)
        const cors = {
            'Access-Control-Allow-Origin': okOrigin ? origin : ALLOWED_ORIGINS[0],
            'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type, If-Match, X-Kluis, X-Uitnodiging',
            'Access-Control-Expose-Headers': 'ETag, Content-Length, Content-Type',
            'Access-Control-Max-Age': '86400',
            'Vary': 'Origin',
        }
        const reply = (body, status = 200, extra = {}) => new Response(
            typeof body === 'string' || body === null || body instanceof ReadableStream ? body : JSON.stringify(body),
            { status, headers: { ...cors, ...(typeof body === 'object' && !(body instanceof ReadableStream) && body !== null ? { 'Content-Type': 'application/json' } : {}), ...extra } })

        if (request.method === 'OPTIONS') return reply(null, 204)
        if (!okOrigin) return reply('Niet toegestaan', 403)
        if (!env.BOEKEN) return reply({ fout: 'De opslag (R2-bucket BOEKEN) is niet gekoppeld.' }, 500)

        const code = request.headers.get('X-Kluis') || ''
        if (!CODE_RE.test(code)) return reply({ fout: 'Geen geldige code.' }, 401)
        const prefix = `k/${await sha256('leeshoekje:' + code)}/`
        const path = new URL(request.url).pathname.replace(/\/+$/, '')

        // nieuw leeshoekje online zetten
        if (path === '/aanmaken' && request.method === 'POST') {
            if (!env.UITNODIGING || !same(request.headers.get('X-Uitnodiging') || '', env.UITNODIGING))
                return reply({ fout: 'De uitnodigingscode klopt niet.' }, 403)
            if (!await env.BOEKEN.head(prefix + 'kluis.json'))
                await env.BOEKEN.put(prefix + 'kluis.json', JSON.stringify({ aangemaakt: new Date().toISOString() }))
            return reply({ ok: true })
        }

        // alles hieronder alleen voor een bestaand leeshoekje
        if (!await env.BOEKEN.head(prefix + 'kluis.json')) return reply({ fout: 'Deze code is onbekend.' }, 404)

        if (path === '/status') return reply({ ok: true })

        // overzicht: boeken, leesplek, markeringen (één JSON-bestand)
        if (path === '/staat') {
            const key = prefix + 'staat.json'
            if (request.method === 'GET') {
                const obj = await env.BOEKEN.get(key)
                if (!obj) return reply({}, 200, { ETag: '"leeg"' })
                return reply(obj.body, 200, { ETag: obj.httpEtag, 'Content-Type': 'application/json', 'Cache-Control': 'no-store, no-transform' })
            }
            if (request.method === 'PUT') {
                const body = await request.text()
                if (body.length > 20 * 1024 * 1024) return reply({ fout: 'Te groot.' }, 413)
                try { JSON.parse(body) } catch { return reply({ fout: 'Geen geldige gegevens.' }, 400) }
                // alleen opslaan als niemand anders er intussen iets aan veranderd heeft
                // Cloudflare kan onderweg W/"…" van het versienummer maken; die vorm ook accepteren
                const want = (request.headers.get('If-Match') || '').replace(/^W\//i, '')
                const current = await env.BOEKEN.head(key)
                const currentTag = current ? current.httpEtag : '"leeg"'
                if (want && want !== currentTag) return reply({ fout: 'Intussen gewijzigd.' }, 412)
                const obj = current
                    ? await env.BOEKEN.put(key, body, { onlyIf: { etagMatches: current.etag } })
                    : await env.BOEKEN.put(key, body)
                if (!obj) return reply({ fout: 'Intussen gewijzigd.' }, 412)
                return reply({ ok: true }, 200, { ETag: obj.httpEtag })
            }
        }

        // boekbestanden
        const m = path.match(/^\/boek\/([a-z0-9]+)$/)
        if (m && ID_RE.test(m[1])) {
            const key = prefix + 'boeken/' + m[1]
            if (request.method === 'GET') {
                const obj = await env.BOEKEN.get(key)
                if (!obj) return reply({ fout: 'Niet gevonden.' }, 404)
                return reply(obj.body, 200, {
                    'Content-Type': obj.httpMetadata?.contentType || 'application/octet-stream',
                    'Content-Length': String(obj.size),
                })
            }
            if (request.method === 'PUT') {
                const size = Number(request.headers.get('Content-Length') || 0)
                if (!size) return reply({ fout: 'Leeg bestand.' }, 400)
                if (size > MAX_FILE) return reply({ fout: 'Dit boek is te groot om online te bewaren.' }, 413)
                let used = 0, cursor
                do {
                    const list = await env.BOEKEN.list({ prefix: prefix + 'boeken/', cursor })
                    for (const o of list.objects) if (o.key !== key) used += o.size
                    cursor = list.truncated ? list.cursor : undefined
                } while (cursor)
                if (used + size > MAX_PER_KLUIS) return reply({ fout: 'De online opslag van dit leeshoekje is vol.' }, 507)
                await env.BOEKEN.put(key, request.body, {
                    httpMetadata: { contentType: request.headers.get('Content-Type') || 'application/octet-stream' },
                })
                return reply({ ok: true })
            }
            if (request.method === 'DELETE') {
                await env.BOEKEN.delete(key)
                return reply({ ok: true })
            }
        }
        return reply({ fout: 'Onbekend verzoek.' }, 404)
    },
}
