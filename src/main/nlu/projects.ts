import { similar, soundKey } from './similar'
import { CONCEPTS, FILLERS } from './words'

/** The projects of this account: "kaveri ka ticket" is only clear when Kaveri is known. */
export interface Known {
  key: string
  name: string
  system?: string
  /** Names of its folders on this computer. */
  folders?: string[]
}

/** Words that many projects and many sentences have. */
const COMMON = new Set([
  ...Object.values(CONCEPTS).flatMap((l) => l.split(' ')),
  ...FILLERS,
  ...'manager management mobile portal website admin group india limited private solution solutions service services platform product company internal test demo online digital global'.split(
    ' '
  )
])

/** With tickets in several systems this one is meant. */
export const MAIN = 'VELOCITYX'

/** "Kaveri (North) - Harbour Mobile App" is just "Kaveri" when spoken. */
export const callName = (name: string): string => name.split(/\s+[-–(|:]|[(|:]/)[0].trim() || name

let known: Known[] = []
let byWord = new Map<string, Known[]>()
/** Folders without a project: their names can be in the title of a ticket. */
let folderWords = new Set<string>()

const split = (names: string[]): string[] => [
  ...new Set(
    names
      .flatMap((n) => n.split(/[^\p{L}\p{N}]+|(?<=[a-z])(?=[A-Z])/u))
      .map((w) => w.toLowerCase().replace(/[^\p{L}]/gu, ''))
      .filter((w) => w.length >= 3 && !COMMON.has(w))
  )
]

export const setProjects = (list: Known[], folders: string[] = []): void => {
  known = list
  const words = new Map<string, Known[]>()
  const add = (w: string, p: Known): unknown => words.set(w, [...(words.get(w) ?? []), p])
  for (const p of list) for (const w of split([p.key, p.name])) add(w, p)
  // A word that a third of all names have ("Harbour") says nothing.
  for (const [w, l] of words)
    if (new Set(l.map((x) => x.name)).size > Math.max(3, list.length / 3)) words.delete(w)
  // The name of a project counts more than a folder that is called the same.
  const own = new Set(words.keys())
  for (const p of list) for (const w of split(p.folders ?? [])) if (!own.has(w)) add(w, p)
  byWord = words
  folderWords = new Set(split(folders).filter((w) => w.length >= 4 && !words.has(w)))
}
export const isFolderWord = (word: string): boolean => folderWords.has(word.toLowerCase())
/** Words to listen for. Letters like "CLMA" are spelled, so they need no word. */
export const projectNames = (): string[] => {
  const spoken = new Set(split(known.flatMap((p) => [p.name, ...(p.folders ?? [])])))
  return [...new Set([...[...byWord.keys()].filter((w) => spoken.has(w)), ...folderWords])]
}
export const allProjects = (): Known[] => known

/** The projects one spoken word can mean ("kaveri", "kaaveri"). */
export const knownProject = (word: string): Known[] => {
  const w = word.toLowerCase()
  const exact = byWord.get(w)
  if (exact) return exact
  if (w.length < 4 || COMMON.has(w)) return []
  let best = 0
  let hit: Known[] = []
  for (const [name, list] of byWord) {
    // Short names have too little sound to go by it alone.
    const s =
      name.length < 4 || w[0] !== name[0] || soundKey(name).length < 3 ? 0 : similar(w, name)
    if (s >= 0.84 && s > best) {
      best = s
      hit = list
    }
  }
  return hit
}

/** All projects a sentence names; "kaveri ports" is one of the Kaveri projects. */
export const projectsIn = (words: string[]): Known[] => {
  const hits = new Map<Known, number>()
  for (const w of new Set(words))
    for (const p of knownProject(w)) hits.set(p, (hits.get(p) ?? 0) + 1)
  const most = Math.max(0, ...hits.values())
  const found = [...hits].filter(([, n]) => n === most).map(([p]) => p)
  // The same customer in two ticket systems: the main one is meant.
  const main = found.filter((p) => p.system === MAIN)
  return main.length ? main : found
}

const VOWEL: Record<string, [string, string][]> = {
  a: [
    ['अ', ''],
    ['आ', 'ा']
  ],
  aa: [['आ', 'ा']],
  e: [['ए', 'े']],
  ee: [['ई', 'ी']],
  i: [
    ['ई', 'ी'],
    ['इ', 'ि']
  ],
  o: [
    ['ओ', 'ो'],
    ['ऑ', 'ॉ']
  ],
  oo: [['ऊ', 'ू']],
  u: [
    ['उ', 'ु'],
    ['यू', 'ू']
  ],
  ai: [['ऐ', 'ै']],
  au: [['औ', 'ौ']],
  y: [['य', 'ी']]
}
const CONSONANT: Record<string, string[]> = Object.fromEntries(
  'b:ब bh:भ c:क ch:च d:ड,द dh:ध,ढ f:फ g:ग gh:घ h:ह j:ज jh:झ k:क kh:ख l:ल m:म n:न,ण p:प ph:फ q:क r:र s:स sh:श t:ट,त th:थ,ठ v:व w:व x:क्स z:ज'
    .split(' ')
    .map((p) => p.split(':'))
    .map(([k, v]) => [k, v.split(',')])
)
const SPELLINGS = 32

/** "kaveri" -> कावेरी, कावेरी, ... The speech engine takes those it knows as words. */
export const inHindi = (word: string): string[] => {
  let out = ['']
  let afterConsonant = false
  const parts = word.toLowerCase().match(/aa|ee|oo|ai|au|[bcdgjkpst]h|[a-z]/g) ?? []
  parts.forEach((p, i) => {
    const vowel = p === 'y' && !afterConsonant ? undefined : VOWEL[p]
    const adds = vowel
      ? vowel
          .map(([alone, sign]) => (afterConsonant ? sign : alone))
          // A name that ends in "a" always says it.
          .filter((x) => x || i < parts.length - 1)
      : p === 'y'
        ? ['य']
        : // "st": स्ट or सट
          (CONSONANT[p] ?? []).flatMap((c) => (afterConsonant ? [`\u094d${c}`, c] : [c]))
    out = out.flatMap((x) => adds.map((a) => x + a)).slice(0, SPELLINGS)
    afterConsonant = !vowel
  })
  return out.filter(Boolean)
}

export const spokenNames = (): { hi: string[]; en: string[] } => {
  const en = projectNames().slice(0, 25)
  return { en, hi: en.flatMap(inHindi) }
}
