// Romeinse cijfers zo omzetten dat de voorleesstem ze als getal uitspreekt in plaats van als
// losse letters ("Chapter IV" → "Chapter 4", "Henry VIII" → "Henry the Eighth").
// Alleen waar het zeker een getal is: veel Romeinse cijfers zijn ook gewone letters of woorden
// (I = ik in het Engels, MIX, DIM, ...). Alleen de uitspraak verandert; de tekst in het boek niet.

const STRICT = /^M{0,3}(CM|CD|D?C{0,3})(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})$/
const VAL = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 }

export function romanToInt(s) {
    const r = String(s).toUpperCase()
    if (!r || !STRICT.test(r)) return 0
    let n = 0
    for (let i = 0; i < r.length; i++) {
        const v = VAL[r[i]], next = VAL[r[i + 1]] || 0
        n += v < next ? -v : v
    }
    return n
}

// woorden waarna een Romeins cijfer een nummer is
const KEYWORDS = {
    en: 'year|anno|chapter|chap|book|part|volume|vol|act|scene|section|canto|letter|appendix|psalm|article|stave|lesson|epistle|number|no|page|plate|figure|fig|stanza|verse|sonnet|tome',
    nl: 'jaar|anno|hoofdstuk|deel|boek|bedrijf|tafereel|zang|brief|psalm|artikel|les|afdeling|bijlage|bladzijde|blz|nummer|nr|band|sonnet|vers|couplet|akte|scène|scene',
}
// rangtelwoorden voor vorsten en pausen
const ORD = {
    en: ['', 'First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth', 'Eleventh', 'Twelfth',
        'Thirteenth', 'Fourteenth', 'Fifteenth', 'Sixteenth', 'Seventeenth', 'Eighteenth', 'Nineteenth', 'Twentieth',
        'Twenty-first', 'Twenty-second', 'Twenty-third', 'Twenty-fourth', 'Twenty-fifth', 'Twenty-sixth', 'Twenty-seventh', 'Twenty-eighth', 'Twenty-ninth', 'Thirtieth'],
    nl: ['', 'Eerste', 'Tweede', 'Derde', 'Vierde', 'Vijfde', 'Zesde', 'Zevende', 'Achtste', 'Negende', 'Tiende', 'Elfde', 'Twaalfde',
        'Dertiende', 'Veertiende', 'Vijftiende', 'Zestiende', 'Zeventiende', 'Achttiende', 'Negentiende', 'Twintigste',
        'Eenentwintigste', 'Tweeëntwintigste', 'Drieëntwintigste', 'Vierentwintigste', 'Vijfentwintigste', 'Zesentwintigste', 'Zevenentwintigste', 'Achtentwintigste', 'Negenentwintigste', 'Dertigste'],
}
const THE = { en: 'the', nl: 'de' }
// woorden met een hoofdletter die geen naam zijn (begin van een zin, voornaamwoorden, ...)
const NOT_NAMES = new Set(('The A An And But Or So Then When If As At In On Of To For With By From That This These Those It He She We They You ' +
    'His Her Their Our My Your Its Is Was Are Were Be Not No Yes Oh Ah Well Now There Here What Who Why How Where Which ' +
    'De Het Een En Maar Of Dan Toen Als Bij In Op Van Naar Voor Met Door Uit Dat Dit Deze Die Hij Zij Ze Wij We Jij Je U ' +
    'Zijn Haar Hun Ons Mijn Jouw Is Was Waren Niet Nee Ja Wat Wie Waarom Hoe Waar Welke Er Hier Daar Nu').split(' '))

const langKey = lang => (String(lang || '').toLowerCase().startsWith('nl') ? 'nl' : 'en')

export function speakable(text, lang, { heading = false } = {}) {
    const L = langKey(lang)
    let t = text

    // 1. na een trefwoord: "Chapter IV" → "Chapter 4", ook "CHAPTER IV."
    const kw = new RegExp(`\\b(${KEYWORDS[L]}|${KEYWORDS[L === 'en' ? 'nl' : 'en']})(\\.?\\s+)([IVXLCDM]+|[ivxlcdm]+)\\b(?!['’]\\w)`, 'gi')
    t = t.replace(kw, (m, word, sp, num) => {
        const n = romanToInt(num)
        // kleine letters alleen na een trefwoord met een punt of als het geen gewoon woord is
        if (!n || (num === num.toLowerCase() && /^(i|mix|mid|dim|lid|civil|did|mild|lil)$/.test(num))) return m
        return `${word}${sp}${n}`
    })

    // 2. vorsten en pausen: "Henry VIII" → "Henry the Eighth" (niet de losse letter I)
    t = t.replace(/(^|[^\p{L}])(\p{Lu}[\p{Ll}'’-]+)\s+([IVXLCDM]{2,}|V|X)\b(?![\p{L}'’])/gu, (m, pre, name, num) => {
        const n = romanToInt(num)
        if (!n || NOT_NAMES.has(name)) return m
        // oorlogen en dergelijke krijgen een gewoon getal: "World War II" → "World War 2"
        if (/^(War|Wars|Oorlog|Wereldoorlog|Vaticanum|Council|Concilie|Type|Mark|Class|Phase|Fase|Level|Niveau)$/i.test(name)) return `${pre}${name} ${n}`
        if (n > 30) return m
        return `${pre}${name} ${THE[L]} ${ORD[L][n]}`
    })

    // 3. een kopje of regel die alleen uit een Romeins cijfer bestaat: "IV." → "4."
    const alone = t.trim().match(/^([IVXLCDM]+)([.:)\]]?)$/)
    if (alone && (heading || alone[1].length > 1)) {
        const n = romanToInt(alone[1])
        if (n) t = t.replace(alone[1], String(n))
    }
    return t
}
