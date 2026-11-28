# Jaspers leeshoekje

Een eigen e-reader die in de browser draait en die je als app op je tablet zet (iPad of Android).

**Je boeken blijven op je tablet.** Ze worden bewaard in de map *Boeken* in de opslag van de app op het apparaat zelf. Er gaat niets naar internet. Op internet staat alleen de app zelf, niet je boeken.

## Wat hij kan
- Boekenkast met omslagen, "Verder lezen", zoeken, sorteren en filteren (Bezig, Nieuw, Uitgelezen)
- Bladeren door links of rechts te tikken of te vegen. In het midden tikken toont het menu.
- Inhoudsopgave, zoeken in het boek, bladwijzers
- Markeren in vier kleuren, met notities
- Thema's (Dag, Papier, Sepia, Nacht, E-ink met verversflits; de eigen kleuren van het boek blijven) en Papiergevoel (korrel, zachte randen en een boekrug tussen twee bladzijden), lettertypes, lettergrootte, regelafstand, marges, uitvullen
- Bladzijden of scrollen, twee kolommen in liggende stand
- Leeslicht: warmte en dimmen
- 's Avonds vanzelf het thema Nacht, tussen tijden die je zelf kiest
- Voorlezen: de zin die wordt voorgelezen licht op, en de app bladert vanzelf door. Er gaat geen tekst naar internet.
  - Engelse boeken: twee ingebouwde, natuurlijk klinkende stemmen (een Amerikaanse vrouw en een Amerikaanse man, uit luisterboekopnames, dus ze ademen natuurlijk). Ze zitten samen in één download van 79 MB en werken daarna offline.
  - Andere talen: de stemmen van je apparaat. De app kiest vanzelf de best klinkende.
- Betekenis van een woord: selecteer een woord en tik op *Betekenis* (WikiWoordenboek, alleen het woord gaat naar internet)
- Reservekopie: boeken, markeringen, notities en leesplek in één bestand, om terug te zetten of over te zetten naar een ander apparaat
- Voortgang in procenten en de resterende leestijd per hoofdstuk
- Werkt offline zodra hij één keer geladen is
- Android: boeken via **Delen → Leeshoekje** naar de app sturen (als de app geïnstalleerd is)

## Meerdere leeshoekjes en online bewaren
- **Leeshoekjes:** op één apparaat kunnen meerdere leeshoekjes staan, elk met een eigen boekenkast. Bij het opstarten kies je welk leeshoekje je opent. Tik op het logo linksboven om te wisselen of een nieuw leeshoekje te maken.
- **Online bewaren:** zet een leeshoekje online (*Over → Online bewaren*), dan staan de boeken, leesplek, markeringen en bladwijzers op al je apparaten. Op een ander apparaat kies je *Ik heb al een code* en vul je de code van het leeshoekje in. Boeken die alleen online staan, krijgen een wolkje en worden gedownload zodra je ze opent.
- De boeken staan dan in jouw eigen Cloudflare-opslag. Alleen wie de code van een leeshoekje heeft, kan erbij. Een nieuw leeshoekje online zetten kan alleen met de uitnodigingscode die je zelf in Cloudflare instelt.

### De online kluis instellen (eenmalig, in Cloudflare)
1. Ga naar [dash.cloudflare.com](https://dash.cloudflare.com) → **R2 Object Storage**. Zet R2 aan als dat nog niet is gebeurd (Cloudflare vraagt daarbij om een betaalmethode; tot 10 GB opslag is het gratis, en de kluis houdt zelf maximaal 4 GB per leeshoekje aan). Maak een bucket met de naam `leeshoekje-kluis`.
2. Ga naar **Workers & Pages → Create → Worker**. Noem hem `leeshoekje-kluis` en kies **Deploy**.
3. Kies **Edit code**, vervang alles door de inhoud van [`worker/kluis.js`](worker/kluis.js) en kies **Deploy**.
4. Ga bij de worker naar **Settings → Bindings → Add → R2 bucket**. Variabelenaam: `BOEKEN`, bucket: `leeshoekje-kluis`.
5. Ga naar **Settings → Variables and Secrets → Add**. Type: **Secret**, naam: `UITNODIGING`, waarde: een eigen, lang wachtwoord. Dit is de uitnodigingscode die de app vraagt bij *Online zetten*.
6. Controleer dat het adres van de worker `https://leeshoekje-kluis.flapser66.workers.dev` is. Anders: zet het juiste adres in [`js/config.js`](js/config.js) bij `KLUIS_URL`.

## Formaten
EPUB, Kobo EPUB (kepub), MOBI, AZW, AZW3, FB2, FBZ, CBZ, PDF, TXT, Markdown, HTML, DOCX, ODT, RTF en afbeeldingen.

Niet mogelijk: boeken met DRM (kopieerbeveiliging) uit winkels, CBR, CB7, DjVu, LIT, oude .doc-bestanden.

## Op je tablet zetten
- **iPad (Safari):** open de link, tik op het deel-icoon en kies *Zet op beginscherm*.
- **Android (Chrome):** open de link, tik op ⋮ en kies *App installeren*.

## Techniek
Statische webapp zonder build-stap. De ingebouwde stemmen gebruiken [Piper](https://github.com/rhasspy/piper) via ONNX Runtime en espeak-ng in WebAssembly (zie `lib/piper/README.md` voor herkomst en licenties). Voor het weergeven van boeken gebruikt hij [foliate-js](https://github.com/johnfactotum/foliate-js) (MIT, vaste versie `78914ae`, met PDF.js) en voor Word-bestanden [mammoth.js](https://github.com/mwilliamson/mammoth.js) (BSD-2). Ook lokaal te testen met:

```
python -m http.server 8765
```
