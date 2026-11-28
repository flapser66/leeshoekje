// Service worker: zorgt dat de app ook zonder internet werkt.
// Boeken staan hier NIET in; die staan in de opslag van de app op het apparaat.
const VERSION = '1.9.2'
const CACHE = `jl-app-${VERSION}`
const FONT_CACHE = 'jl-fonts'
const INBOX = 'jl-share-inbox'

const CORE = [
    './', 'index.html', 'manifest.webmanifest', 'css/app.css',
    'js/app.js', 'js/store.js', 'js/convert.js', 'js/discover.js', 'js/config.js',
    'js/backup.js', 'js/tts.js', 'js/dictionary.js', 'js/piper.js', 'js/piper-worker.js', 'js/sync.js', 'js/numerals.js',
    'icons/logo.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/favicon.png',
    'lib/mammoth.browser.min.js',
    ...['view.js', 'epub.js', 'epubcfi.js', 'paginator.js', 'fixed-layout.js', 'progress.js', 'overlayer.js',
        'text-walker.js', 'search.js', 'footnotes.js', 'mobi.js', 'fb2.js', 'comic-book.js', 'pdf.js',
        'vendor/zip.js', 'vendor/fflate.js', 'vendor/pdfjs/pdf.mjs', 'vendor/pdfjs/pdf.worker.mjs',
        'vendor/pdfjs/text_layer_builder.css', 'vendor/pdfjs/annotation_layer_builder.css',
    ].map(f => `lib/foliate-js/${f}`),
]

self.addEventListener('install', e => {
    // cache: 'reload' = langs de browsercache heen, zodat er nooit een oude kopie in de nieuwe versie belandt
    e.waitUntil(caches.open(CACHE)
        .then(c => c.addAll(CORE.map(u => new Request(u, { cache: 'reload' }))))
        .then(() => self.skipWaiting()))
})

self.addEventListener('activate', e => {
    e.waitUntil((async () => {
        for (const key of await caches.keys())
            if (key.startsWith('jl-app-') && key !== CACHE) await caches.delete(key)
        await self.clients.claim()
    })())
})

self.addEventListener('fetch', e => {
    const req = e.request
    const url = new URL(req.url)

    // Bestanden die via "Delen" naar de app worden gestuurd (Android)
    if (req.method === 'POST' && url.origin === location.origin && url.pathname.endsWith('/share-target')) {
        e.respondWith((async () => {
            try {
                const data = await req.formData()
                const cache = await caches.open(INBOX)
                let i = 0
                for (const file of data.getAll('books')) {
                    if (!(file instanceof File)) continue
                    await cache.put(new Request(`./__inbox/${Date.now()}-${i++}`), new Response(file, {
                        headers: { 'X-Name': encodeURIComponent(file.name), 'Content-Type': file.type || 'application/octet-stream' },
                    }))
                }
            } catch (err) { console.error(err) }
            return Response.redirect('./?inbox=1', 303)
        })())
        return
    }
    if (req.method !== 'GET') return

    // Lettertypen van Google: bewaren voor offline gebruik
    if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
        e.respondWith((async () => {
            const cache = await caches.open(FONT_CACHE)
            const hit = await cache.match(req)
            const fresh = fetch(req).then(res => { if (res.ok || res.type === 'opaque') cache.put(req, res.clone()); return res }).catch(() => null)
            return hit ?? (await fresh) ?? new Response('', { status: 504 })
        })())
        return
    }

    if (url.origin !== location.origin) return

    // Onderdelen voor de ingebouwde stemmen (groot): apart bewaren, blijven staan bij een nieuwe app-versie
    if (url.pathname.includes('/lib/piper/')) {
        e.respondWith((async () => {
            const cache = await caches.open('jl-piper')
            const hit = await cache.match(req)
            if (hit) return hit
            const res = await fetch(req)
            if (res.ok) e.waitUntil(cache.put(req, res.clone()))
            return res
        })())
        return
    }

    // App-bestanden: online altijd eerst de nieuwste versie (langs de browsercache heen),
    // de opgeslagen kopie alleen als er geen of te traag internet is.
    e.respondWith((async () => {
        // De boekencatalogus (data/) apart bewaren: die blijft staan bij een nieuwe app-versie
        const cache = await caches.open(url.pathname.includes('/data/') ? 'jl-data' : CACHE)
        const isPage = req.mode === 'navigate'
        const key = isPage ? 'index.html' : req
        const fresh = fetch(isPage ? new Request(req.url, { cache: 'no-cache', credentials: 'same-origin' }) : new Request(req, { cache: 'no-cache' }))
            .then(res => {
                if (res.ok && res.type === 'basic') e.waitUntil(cache.put(key, res.clone()))
                return res
            }).catch(() => null)
        const slow = new Promise(r => setTimeout(() => r(null), 4000))
        const res = await Promise.race([fresh, slow])
        if (res) return res
        const hit = await cache.match(key, { ignoreSearch: isPage })
        if (hit) return hit
        return (await fresh) ?? new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
    })())
})
