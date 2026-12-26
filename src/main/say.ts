import type { Language, Reply } from '../shared/types'

/** One sentence in three forms: Hinglish to read, Hindi to speak, English for both. */
export interface Line {
  hinglish: string
  hindi: string
  english: string
}

export const line = (hinglish: string, hindi: string, english: string): Line => ({
  hinglish,
  hindi,
  english
})

export const duration = (minutes: number): Line => {
  const h = Math.floor(minutes / 60)
  const m = Math.round(minutes % 60)
  const part = (a: string, b: string): string =>
    [h && `${h} ${a}`, m && `${m} ${b}`].filter(Boolean).join(' ') || `0 ${b}`
  return line(
    part(h === 1 ? 'ghanta' : 'ghante', 'minute'),
    part(h === 1 ? 'घंटा' : 'घंटे', 'मिनट'),
    part(h === 1 ? 'hour' : 'hours', m === 1 ? 'minute' : 'minutes')
  )
}

/** Several sentences after each other. */
export const join = (...lines: Line[]): Line =>
  line(
    lines.map((l) => l.hinglish).join(' '),
    lines.map((l) => l.hindi).join(' '),
    lines.map((l) => l.english).join(' ')
  )

export const reply = (
  l: Line,
  lang: Language,
  extra: Pick<Reply, 'list' | 'listen' | 'yesNo'> = {}
): Reply =>
  lang === 'ENGLISH'
    ? { show: l.english, say: l.english, lang: 'en', ...extra }
    : { show: l.hinglish, say: l.hindi, lang: 'hi', ...extra }
