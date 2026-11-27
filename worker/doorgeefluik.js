// Doorgeefluik voor Jaspers leeshoekje (Cloudflare Worker).
// Haalt boeken op bij een vaste lijst gratis boekensites en geeft ze door
// aan de app. Alleen de app zelf mag hem gebruiken, en alleen voor deze sites.
const ALLOWED_HOSTS = [/(^|\.)gutenberg\.org$/, /(^|\.)archive\.org$/, /(^|\.)standardebooks\.org$/, /(^|\.)gutendex\.com$/, /(^|\.)dbnl\.org$/, /(^|\.)openlibrary\.org$/, /^ws-export\.wmcloud\.org$/, /(^|\.)wikisource\.org$/, /^storyweaver\.org\.in$/, /(^|\.)pglaf\.org$/, /^publicdomainlibrary\.org$/]
const ALLOWED_ORIGINS = ['https://flapser66.github.io', 'http://localhost:8765', 'http://127.0.0.1:8765']

export default {
  async fetch(request) {
    const origin = request.headers.get('Origin') || ''
    const okOrigin = ALLOWED_ORIGINS.includes(origin)
    const cors = {
      'Access-Control-Allow-Origin': okOrigin ? origin : ALLOWED_ORIGINS[0],
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Expose-Headers': 'Content-Length, Content-Type, Content-Disposition',
      'Vary': 'Origin',
    }
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors })
    if (request.method !== 'GET' || !okOrigin) return new Response('Niet toegestaan', { status: 403, headers: cors })

    let target
    try { target = new URL(new URL(request.url).searchParams.get('url')) }
    catch { return new Response('Geen geldig adres', { status: 400, headers: cors }) }
    if (target.protocol !== 'https:' || !ALLOWED_HOSTS.some(r => r.test(target.hostname)))
      return new Response('Deze site is niet toegestaan', { status: 403, headers: cors })

    let upstream
    try { upstream = await fetch(target.toString(), { headers: { 'User-Agent': 'JaspersLeeshoekje/1.0' }, redirect: 'follow' }) }
    catch { return new Response('De boekensite reageert niet', { status: 502, headers: cors }) }
    const headers = new Headers(upstream.headers)
    for (const [k, v] of Object.entries(cors)) headers.set(k, v)
    headers.delete('Set-Cookie')
    return new Response(upstream.body, { status: upstream.status, headers })
  },
}
