/** Days and clock times in Roman spelled speech ("kal", "25 december", "shaam 6 baje"). */

const MONTHS = [
  /^(january|janvari|janwari|janavari|jan)$/,
  /^(february|farvari|pharvari|farwari|pharavari|feb)$/,
  /^(march|marc|mar)$/,
  /^(april|aprail|aprel|apr)$/,
  /^(may|mai)$/,
  /^(june|jun|joon)$/,
  /^(july|julai|jul)$/,
  /^(august|agast|aug)$/,
  /^(september|sitambar|sitmbar|septembar|sep|sept)$/,
  /^(october|aktubar|aktoobar|oktobar|oct)$/,
  /^(november|navambar|navmbar|novembar|nov)$/,
  /^(december|disambar|dismbar|disembar|dec)$/
]
export const isMonth = (w: string | undefined): boolean =>
  !!w && MONTHS.some((m) => m.test(w)) && w !== 'mar'

const DAYS = [
  /^(sunday|sande|ravivar|raviwar|itvar|itwar)$/,
  /^(monday|mande|somvar|somwar|som)$/,
  /^(tuesday|tyujade|mangalvar|mangalwar|mangal)$/,
  /^(wednesday|venasde|budhvar|budhwar|budh)$/,
  /^(thursday|tharsde|guruvar|guruwar|brihaspativar|virvar)$/,
  /^(friday|fraide|shukravar|shukrawar|shukra)$/,
  /^(saturday|satarde|shanivar|shaniwar|shani)$/
]

const two = (n: number): string => String(n).padStart(2, '0')
export const isoOf = (d: Date): string =>
  `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
export const plusDays = (now: Date, n: number): Date =>
  new Date(now.getFullYear(), now.getMonth(), now.getDate() + n)

/** Every day named in the text, in order. `lean`: is "kal" yesterday or tomorrow here? */
export const saidDates = (text: string, lean: 'past' | 'future', now = new Date()): string[] => {
  const w = text.split(' ').filter(Boolean)
  const sign = lean === 'past' ? -1 : 1
  const out: string[] = []
  const add = (d: Date): number => out.push(isoOf(d))
  for (let i = 0; i < w.length; i++) {
    const n = Number(w[i])
    const next = w[i + 1]
    if (/^\d{4}-\d\d-\d\d$/.test(w[i])) out.push(w[i])
    else if (n >= 1 && n <= 31 && isMonth(next)) {
      const month = MONTHS.findIndex((m) => m.test(next))
      const year = Number(w[i + 2])
      const d = new Date(year > 2000 ? year : now.getFullYear(), month, n)
      // "5 january" said in december is next month, unless the past is meant.
      const days = (d.getTime() - now.getTime()) / 86_400_000
      if (!(year > 2000) && lean === 'future' && days < -90) d.setFullYear(d.getFullYear() + 1)
      if (!(year > 2000) && lean === 'past' && days > 1) d.setFullYear(d.getFullYear() - 1)
      add(d)
      i++
    } else if (isMonth(w[i]) && Number(next) >= 1 && Number(next) <= 31) {
      out.push(...saidDates(`${next} ${w[i]}`, lean, now))
      i++
    } else if (n >= 1 && n <= 31 && /^(tarikh|taarikh|tareekh|th|st|nd|rd)$/.test(next ?? '')) {
      const d = new Date(now.getFullYear(), now.getMonth(), n)
      if (lean === 'future' && isoOf(d) < isoOf(now)) d.setMonth(d.getMonth() + 1)
      if (lean === 'past' && isoOf(d) > isoOf(now)) d.setMonth(d.getMonth() - 1)
      add(d)
      i++
    } else if (n > 0 && /^(din|day|days)$/.test(next ?? '')) {
      const back = /^(pehle|pahle|ago)$/.test(w[i + 2] ?? '')
      const after = /^(baad|bad|later)$/.test(w[i + 2] ?? '') || w[i - 1] === 'in'
      if (back || after) add(plusDays(now, back ? -n : n))
      i++
    } else if (/^(today|aaj|aj)$/.test(w[i])) add(now)
    else if (w[i] === 'tomorrow') add(plusDays(now, 1))
    else if (w[i] === 'yesterday') add(plusDays(now, -1))
    else if (w[i] === 'kal') add(plusDays(now, sign))
    else if (/^(parso|parson|parsoo)$/.test(w[i])) add(plusDays(now, 2 * sign))
    else {
      const d = DAYS.findIndex((x) => x.test(w[i]))
      if (d < 0) continue
      const away =
        lean === 'past' ? -((now.getDay() - d + 7) % 7 || 7) : (d - now.getDay() + 7) % 7 || 7
      add(plusDays(now, away))
    }
  }
  return out
}

/** "Subah 9 baje" -> 09:00; without a word for the part of the day, 1 to 7 is the afternoon. */
export const saidTimes = (text: string): string[] => {
  const w = text.split(' ').filter(Boolean)
  const morning = w.some((x) => /^(subah|morning|am)$/.test(x))
  const evening = w.some((x) => /^(shaam|sham|raat|rat|dopahar|evening|night|pm)$/.test(x))
  return w.flatMap((x, i) => {
    const m = x.match(/^(\d{1,2})(?::(\d{2}))?$/)
    if (!m || (!m[2] && !/^(baje|oclock|am|pm)$/.test(w[i + 1] ?? ''))) return []
    let h = Number(m[1])
    if (h > 23) return []
    if (h < 12 && !morning && (evening || (h >= 1 && h <= 7))) h += 12
    const half = /^(sadhe|saadhe)$/.test(w[i - 1] ?? '') ? '30' : undefined
    return [`${two(h)}:${m[2] ?? half ?? '00'}`]
  })
}

const PLACES = [
  /^(1|ek|pehla|pahla|pehle|pahle|pehli|pahli|first|one)$/,
  /^(2|do|dusra|doosra|dusri|dusre|second|two)$/,
  /^(3|teen|tin|tisra|teesra|tisri|third|three)$/,
  /^(4|char|chaar|chautha|chauthi|fourth|four)$/,
  /^(5|panch|paanch|panchva|panchwa|fifth|five)$/,
  /^(6|chhe|chhah|chhatha|sixth|six)$/,
  /^(7|saat|sat|satva|seventh|seven)$/,
  /^(8|aath|ath|athva|eighth|eight)$/,
  /^(9|nau|nauva|ninth|nine)$/
]
/** "Doosra wala" -> 1 (counted from 0). */
export const saidPlace = (text: string): number | null => {
  const w = text.split(' ').filter((x) => x && !/^(number|nambar|wala|vala|wali|vali)$/.test(x))
  if (w.length > 3) return null
  for (const x of w) {
    const i = PLACES.findIndex((p) => p.test(x))
    if (i >= 0) return i
    if (/^\d+$/.test(x)) return Number(x) - 1
  }
  return null
}
