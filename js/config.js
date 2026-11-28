// Adres van het doorgeefluik (Cloudflare Worker) dat boeken ophaalt bij sites
// die direct downloaden vanuit de app niet toestaan. Leeg = geen doorgeefluik.
export const PROXY_URL = 'https://leeshoekje-doorgeefluik.flapser66.workers.dev/'

// Adres van de kluis (Cloudflare Worker met R2-opslag, zie worker/kluis.js) waarmee een leeshoekje
// op meerdere apparaten tegelijk kan staan. Leeg = geen online opslag.
export const KLUIS_URL = 'https://leeshoekje-kluis.flapser66.workers.dev/'
