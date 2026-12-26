/** How a word sounds, without vowels: "attendance", "atendens" and "atendans" are all "atndns". */
export const soundKey = (word: string): string => {
  const w = word
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .replace(/ph/g, 'f')
    .replace(/chr/g, 'kr')
    .replace(/ck/g, 'k')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/ch/g, '1')
    .replace(/[cq]/g, 'k')
    .replace(/x/g, 'ks')
    .replace(/g(?=e)/g, 'j')
    .replace(/z/g, 'j')
    .replace(/w/g, 'v')
    .replace(/sh/g, 's')
    .replace(/([kgjtdb])h/g, '$1')
    .replace(/1/g, 'c')
  return (/^[aeiou]/.test(w) ? 'a' : '') + w.replace(/[aeiouy]/g, '').replace(/(.)\1+/g, '$1')
}

export const distance = (a: string, b: string): number => {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length]
}

const squash = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '')

/** 0..1: how alike two names are when spoken. */
export const similar = (a: string, b: string): number => {
  const x = squash(a)
  const y = squash(b)
  if (!x || !y) return 0
  if (x === y) return 1
  const letters = 1 - distance(x, y) / Math.max(x.length, y.length)
  const kx = soundKey(x)
  const ky = soundKey(y)
  const longest = Math.max(kx.length, ky.length)
  const sound = longest < 2 ? 0 : 1 - distance(kx, ky) / longest
  return Math.max(letters, longest < 4 ? letters * 0.4 + sound * 0.58 : sound * 0.95)
}

/** Best match of a spoken name in a list; also when it is only one word of a longer name. */
export const bestMatch = <T>(
  said: string,
  list: T[],
  nameOf: (item: T) => string,
  min = 0.72
): T | null => {
  const words = said.split(/\s+/).filter(Boolean)
  let best: { item: T; score: number } | null = null
  for (const item of list) {
    const name = nameOf(item)
    const parts = name.split(/[\s_\-.]+|(?<=[a-z])(?=[A-Z])/).filter(Boolean)
    let score = similar(said, name)
    if (parts.length > 1 && words.length) {
      const hit = words.map((w) => Math.max(...parts.map((p) => similar(w, p))))
      const every = hit.reduce((x, y) => x + y, 0) / hit.length
      // "chrome" is a good name for "Google Chrome", a little less good than the full name.
      score = Math.max(score, every * 0.97 - 0.02 * Math.max(0, parts.length - words.length))
    }
    if (score >= min && (!best || score > best.score)) best = { item, score }
  }
  return best?.item ?? null
}
