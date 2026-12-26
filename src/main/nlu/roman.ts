/** Devanagari -> everyday Roman spelling ("मेरी अटेंडेंस लगा दो" -> "meri atendens laga do"). */
const CONSONANTS: Record<string, string> = {
  क: 'k',
  ख: 'kh',
  ग: 'g',
  घ: 'gh',
  ङ: 'n',
  च: 'ch',
  छ: 'chh',
  ज: 'j',
  झ: 'jh',
  ञ: 'n',
  ट: 't',
  ठ: 'th',
  ड: 'd',
  ढ: 'dh',
  ण: 'n',
  त: 't',
  थ: 'th',
  द: 'd',
  ध: 'dh',
  न: 'n',
  प: 'p',
  फ: 'f',
  ब: 'b',
  भ: 'bh',
  म: 'm',
  य: 'y',
  र: 'r',
  ल: 'l',
  ळ: 'l',
  व: 'v',
  श: 'sh',
  ष: 'sh',
  स: 's',
  ह: 'h'
}
const VOWELS: Record<string, string> = {
  अ: 'a',
  आ: 'a',
  इ: 'i',
  ई: 'i',
  उ: 'u',
  ऊ: 'u',
  ऋ: 'ri',
  ए: 'e',
  ऐ: 'ai',
  ओ: 'o',
  औ: 'au',
  ऑ: 'o',
  ऍ: 'e'
}
const SIGNS: Record<string, string> = {
  'ा': 'a',
  'ि': 'i',
  'ी': 'i',
  'ु': 'u',
  'ू': 'u',
  'ृ': 'ri',
  'े': 'e',
  'ै': 'ai',
  'ो': 'o',
  'ौ': 'au',
  'ॉ': 'o',
  'ॅ': 'e'
}
const VIRAMA = '\u094d'
const NUKTA = '\u093c'
const NASAL = /[\u0901\u0902]/

/** Spellings people use for the commonest words. */
const COMMON: Record<string, string> = {
  men: 'mein',
  han: 'haan',
  ha: 'haan',
  nahin: 'nahi',
  hun: 'hoon',
  vo: 'wo',
  ye: 'ye',
  yah: 'ye',
  vah: 'wo',
  minat: 'minute',
  ofis: 'office',
  miting: 'meeting',
  kol: 'call',
  aj: 'aaj',
  kam: 'kaam',
  maisej: 'message',
  tiket: 'ticket',
  fail: 'file',
  foldar: 'folder',
  klaint: 'client'
}

interface Unit {
  c: string
  v: string
  /** The vowel is the unwritten "a", which is often silent. */
  silent: boolean
  nasal: boolean
}

const romanWord = (word: string): string => {
  const units: Unit[] = []
  for (const ch of word.normalize('NFD')) {
    const last = units[units.length - 1]
    if (CONSONANTS[ch]) units.push({ c: CONSONANTS[ch], v: 'a', silent: true, nasal: false })
    else if (VOWELS[ch]) units.push({ c: '', v: VOWELS[ch], silent: false, nasal: false })
    else if (!last) continue
    else if (SIGNS[ch]) {
      last.v = SIGNS[ch]
      last.silent = false
    } else if (ch === VIRAMA) {
      last.v = ''
      last.silent = false
    } else if (ch === NUKTA) {
      if (last.c === 'j') last.c = 'z'
    } else if (NASAL.test(ch)) {
      last.nasal = true
      if (last.silent) last.silent = false
    }
  }
  for (let i = units.length - 1; i > 0; i--) {
    if (!units[i].silent) continue
    const next = units[i + 1]
    if (!next || (units[i - 1].v && next.v && next.c)) units[i].v = ''
  }
  const out = units
    .map((u, i) => u.c + u.v + (u.nasal ? (/^[pb]/.test(units[i + 1]?.c ?? '') ? 'm' : 'n') : ''))
    .join('')
  return COMMON[out] ?? out
}

export const isHindi = (text: string): boolean => /[\u0900-\u097f]/.test(text)

export const roman = (text: string): string =>
  text
    .split(/\s+/)
    .map((w) => (isHindi(w) ? romanWord(w) : w))
    .filter(Boolean)
    .join(' ')
