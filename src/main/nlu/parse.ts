import { CONCEPTS, FILLERS, joinSpelled, NO, YES } from './words'
import { roman } from './roman'
import { soundKey } from './similar'

export type Intent =
  | { name: 'ATTENDANCE'; action: 'time_in' | 'time_out' | 'status' }
  | { name: 'TIMESHEET_SHOW'; day: 'today' | 'yesterday' }
  | { name: 'TIMESHEET_FILL'; day: 'today' | 'yesterday' }
  | { name: 'LOG_TIME'; ticket: TicketRef; minutes: number }
  | { name: 'MY_WORK' }
  | { name: 'TICKET_STATUS'; ticket: TicketRef }
  | { name: 'TICKET_MOVE'; ticket: TicketRef; to: string }
  | { name: 'TICKET_COMMENT'; ticket: TicketRef; text: string }
  | { name: 'OPEN'; what: string; kind: 'any' | 'folder' | 'file'; inCode: boolean }
  | { name: 'CLOSE'; what: string }
  | { name: 'SEARCH'; where: 'google' | 'youtube'; what: string }
  | { name: 'MESSAGE'; app: 'slack' | 'whatsapp' | null; to: string; text: string }
  | { name: 'REPLY'; text: string }
  | { name: 'READ_NOTIFICATIONS' }
  | { name: 'NOTIFICATIONS'; on: boolean }
  | { name: 'GUARD'; on: boolean }
  | { name: 'LOCK' }
  | { name: 'TIME' }
  | { name: 'DATE' }
  | { name: 'BATTERY' }
  | { name: 'VOLUME'; to: 'up' | 'down' | 'mute' }
  | { name: 'MEDIA'; key: 'play' | 'next' | 'previous' }
  | { name: 'SCREENSHOT' }
  | { name: 'REMIND'; minutes?: number; hour?: number; minute?: number; text: string }
  | { name: 'HELP' }

/** How a ticket was named: letters + number, words of its title, or "this one". */
export interface TicketRef {
  prefix?: string
  number?: number
  words?: string
  last?: boolean
}

export interface Parsed {
  intent: Intent | null
  /** 0..1: how much of the sentence Jarvis understood. */
  score: number
  text: string
}

export interface Token {
  raw: string
  c: string | null
}

const EXACT = new Map<string, string>()
const SOUND = new Map<string, string>()
for (const [concept, list] of Object.entries(CONCEPTS))
  for (const w of list.split(' ')) {
    if (!EXACT.has(w)) EXACT.set(w, concept)
    const k = soundKey(w)
    // Short sounds fit too many words ("call" and "khol").
    if (k.length >= 4 && !SOUND.has(k)) SOUND.set(k, concept)
  }

/** Two words that are one idea, also in the ways the speech engine mishears them. */
const PAIRS: [RegExp, string][] = [
  [/\b(time|taim|times) (sheets?|shit|shet|seat|she's|she|shed|sit|shits?)\b/g, 'timesheet'],
  [/\b(you|yu) (tube|tyub|tub)\b/g, 'youtube'],
  [/\b(whats|vhats|vats|what's) (app|aip|ap|up)\b/g, 'whatsapp'],
  [/\b(we|be|the|v|vs|vi es|bs) (as )?(code|kod|cold)\b/g, 'vscode'],
  [/\b(screen|skrin) (shot|short|shat)\b/g, 'screenshot'],
  [/\bto do\b(?= (mein|me|list))/g, 'todo'],
  [/\b(yaad|yad) (dilana|dilao|dila|dilaana|dilaao|karana|dilaiye|rakhna)\b/g, 'remind'],
  [/\bo'? ?clock\b/g, 'oclock'],
  [/\blog in\b/g, 'login']
]

export const normalise = (
  text: string,
  corrections: { heard: string; meant: string }[] = []
): string => {
  let t = ` ${roman(joinSpelled(text)).toLowerCase()} `
  for (const c of corrections) {
    const heard = roman(c.heard).toLowerCase().trim()
    if (heard) t = t.split(` ${heard} `).join(` ${c.meant.toLowerCase().trim()} `)
  }
  t = t.trim()
  for (const [from, to] of PAIRS) t = t.replace(from, to)
  return t.replace(/\s+/g, ' ').trim()
}

export const tokenise = (text: string): Token[] =>
  text
    .split(' ')
    .filter(Boolean)
    .map((raw) => {
      const exact = EXACT.get(raw)
      if (exact) return { raw, c: exact }
      if (FILLERS.has(raw)) return { raw, c: null }
      const k = soundKey(raw)
      return { raw, c: (k.length >= 4 && SOUND.get(k)) || null }
    })

const DEVICE_WORDS = /^(gana|gaana|song|songs|music|myujik|video|gaane|gane)$/

/** The words that are not commands or fillers: usually a name. */
const names = (tokens: Token[]): string =>
  tokens
    .filter((t) => !t.c && !FILLERS.has(t.raw))
    .map((t) => t.raw)
    .join(' ')

/** Text after a command word, without the little words that link them ("ki", "that"). */
const LINK =
  /^(karo|kar|do|dena|bhejo|bhej|ka|ki|ke|kii|that|saying|say|bolo|bol|likho|likh|write|send|likhna|jisme|to|ko|on|par|slack|whatsapp)$/
const textFrom = (tokens: Token[], from: number): string => {
  let i = from
  while (i < tokens.length && LINK.test(tokens[i].raw)) i++
  return tokens
    .slice(i)
    .map((t) => t.raw)
    .join(' ')
}

const ticketRef = (tokens: Token[]): TicketRef | null => {
  for (let i = 0; i < tokens.length; i++) {
    const m = tokens[i].raw.match(/^([a-z]{2,8})-?(\d{1,5})$/)
    if (m) return { prefix: m[1], number: Number(m[2]) }
    if (!/^\d{1,5}$/.test(tokens[i].raw)) continue
    const unit = tokens[i + 1]?.c
    if (unit === 'HOUR' || unit === 'MINUTE' || unit === 'OCLOCK') continue
    const before = tokens[i - 1]
    if (before && !before.c && /^[a-z]{2,8}$/.test(before.raw) && !FILLERS.has(before.raw))
      return { prefix: before.raw, number: Number(tokens[i].raw) }
    if (tokens.some((t) => t.c === 'TICKET')) return { number: Number(tokens[i].raw) }
  }
  if (tokens.some((t) => t.c === 'IT')) return { last: true }
  return null
}

const targetStage = (has: (...c: string[]) => boolean): string | null => {
  if (has('CLIENT', 'REVIEW')) return 'client review'
  if (has('PROGRESS')) return 'in progress'
  if (has('REVIEW')) return 'review'
  if (has('APPROVED')) return 'approved'
  if (has('BACKLOG')) return 'backlog'
  if (has('HOLD')) return 'hold'
  if (has('TODO')) return 'to do'
  if (has('DONE')) return 'done'
  return null
}

const minutesOf = (tokens: Token[]): number | null => {
  let total = 0
  let found = false
  tokens.forEach((t, i) => {
    const n = Number(tokens[i - 1]?.raw)
    if (t.c !== 'HOUR' && t.c !== 'MINUTE') return
    const half = /^(aadha|adha|aadhe|half)$/.test(tokens[i - 1]?.raw ?? '')
    if (!half && (!tokens[i - 1] || Number.isNaN(n))) return
    found = true
    total += (half ? 0.5 : n) * (t.c === 'HOUR' ? 60 : 1)
  })
  return found ? total : null
}

const findIntent = (tokens: Token[], text: string): Intent | null => {
  const set = new Set(tokens.map((t) => t.c))
  const has = (...c: string[]): boolean => c.every((x) => set.has(x))
  const any = (...c: string[]): boolean => c.some((x) => set.has(x))
  const at = (c: string): number => tokens.findIndex((t) => t.c === c)
  const day = has('YESTERDAY') ? 'yesterday' : 'today'
  const word = (re: RegExp): boolean => tokens.some((t) => re.test(t.raw))

  if (has('REMIND')) {
    const n = tokens.findIndex((t, i) => /^\d+$/.test(t.raw) && tokens[i + 1]?.c === 'OCLOCK')
    const rest = tokens.filter((t, i) => {
      const unit = ['HOUR', 'MINUTE', 'OCLOCK'].includes(t.c ?? '')
      const number = ['HOUR', 'MINUTE', 'OCLOCK'].includes(tokens[i + 1]?.c ?? '')
      return !unit && !number && t.c !== 'AFTER' && t.c !== 'REMIND'
    })
    while (
      rest.length &&
      (LINK.test(rest[0].raw) || /^(me|mujhe|ki|for|about|in)$/.test(rest[0].raw))
    )
      rest.shift()
    const what = rest
      .map((t) => t.raw)
      .filter((w) => w !== 'jarvis' && w !== 'hey')
      .join(' ')
    if (n >= 0) {
      let hour = Number(tokens[n].raw) % 24
      if (hour < 12 && word(/^(shaam|sham|raat|dopahar|evening|night|afternoon|pm)$/)) hour += 12
      return {
        name: 'REMIND',
        hour,
        minute: 0,
        text: what
          .replace(/^(shaam|sham|raat|subah|dopahar)\s*/, '')
          .replace(/^((ko|ki|to|that)\s+)+/, '')
      }
    }
    return { name: 'REMIND', minutes: minutesOf(tokens) ?? undefined, text: what }
  }

  if (has('REPLY')) return { name: 'REPLY', text: textFrom(tokens, at('REPLY') + 1) }

  if (has('COMMENT')) {
    const ref = ticketRef(tokens.slice(0, at('COMMENT'))) ?? ticketRef(tokens)
    if (ref)
      return { name: 'TICKET_COMMENT', ticket: ref, text: textFrom(tokens, at('COMMENT') + 1) }
  }

  if (has('MESSAGE') && !any('READ', 'COMING', 'WHAT')) {
    const m = at('MESSAGE')
    const app = has('WHATSAPP') ? 'whatsapp' : has('SLACK') ? 'slack' : null
    const ko = tokens.findIndex((t) => t.raw === 'ko')
    if (ko >= 0 && ko < m)
      return { name: 'MESSAGE', app, to: names(tokens.slice(0, ko)), text: textFrom(tokens, m + 1) }
    // English: "send a message to rahul on slack that ..." / "message rahul ..."
    let i = m + 1
    while (i < tokens.length && /^(to|on|ko|par|slack|whatsapp)$/.test(tokens[i].raw)) i++
    return { name: 'MESSAGE', app, to: tokens[i]?.raw ?? '', text: textFrom(tokens, i + 1) }
  }

  if (has('GUARD')) return { name: 'GUARD', on: !any('OFF', 'CLOSE') && !/\bhata/.test(text) }
  if (/\b(main|mein|me) (ja|jaa|nikal) (raha|rahi)\b|\bi am (leaving|going)\b/.test(text))
    return { name: 'GUARD', on: true }
  if (/\b(main|mein|me) (aa|wapas|vapas) (gaya|gayi|aa)\b|\bi am back\b/.test(text))
    return { name: 'GUARD', on: false }
  if (has('LOCK')) return { name: 'LOCK' }

  if (has('ATTENDANCE') || /\b(time|taim|punch|panch|check|clock) (in|out|aut)\b/.test(text)) {
    if (/\b(out|aut)\b/.test(text)) return { name: 'ATTENDANCE', action: 'time_out' }
    if (any('MARK', 'FILL', 'WRITE') || /\b(time|taim|punch|panch|check|clock) in\b/.test(text))
      return { name: 'ATTENDANCE', action: 'time_in' }
    if (any('WHAT', 'READ', 'STATUS') || /\b(lagi|laga|hui|hai)\b/.test(text))
      return { name: 'ATTENDANCE', action: 'status' }
    return { name: 'ATTENDANCE', action: 'time_in' }
  }

  const time = minutesOf(tokens)
  const ref = ticketRef(tokens)
  if (time && ref && any('WRITE', 'FILL', 'MARK', 'MOVE', 'TIMESHEET', 'TIME'))
    return { name: 'LOG_TIME', ticket: ref, minutes: time }

  if (has('TIMESHEET')) {
    if (any('FILL', 'WRITE', 'MOVE', 'MARK') && !has('WHAT')) return { name: 'TIMESHEET_FILL', day }
    return { name: 'TIMESHEET_SHOW', day }
  }

  const to = targetStage(has)
  if (to && (ref || has('TICKET')) && (any('MOVE', 'MARK') || !any('WHAT', 'READ')))
    return { name: 'TICKET_MOVE', ticket: ref ?? { words: names(tokens) }, to }
  if (ref && !ref.last) return { name: 'TICKET_STATUS', ticket: ref }
  if (ref?.last && any('STATUS', 'TICKET')) return { name: 'TICKET_STATUS', ticket: ref }
  if (has('TICKET') || (has('WORK') && any('TODAY', 'WHAT', 'READ'))) {
    const said = names(tokens)
    if (said && has('TICKET') && (has('STATUS') || any('READ', 'WHAT')))
      return { name: 'TICKET_STATUS', ticket: { words: said } }
    return { name: 'MY_WORK' }
  }

  if (has('NOTIFICATION') || (has('MESSAGE') && any('READ', 'COMING', 'WHAT'))) {
    if (has('NOTIFICATION') && any('CLOSE', 'OFF', 'MUTE'))
      return { name: 'NOTIFICATIONS', on: false }
    if (has('NOTIFICATION') && any('ON', 'OPEN')) return { name: 'NOTIFICATIONS', on: true }
    return { name: 'READ_NOTIFICATIONS' }
  }

  if (has('SHOT')) return { name: 'SCREENSHOT' }
  if (has('VOLUME') || has('MUTE')) {
    if (has('MUTE') || any('CLOSE')) return { name: 'VOLUME', to: 'mute' }
    if (has('DOWN') || /\b(kam|kaam)\b/.test(text)) return { name: 'VOLUME', to: 'down' }
    if (has('UP')) return { name: 'VOLUME', to: 'up' }
  }

  if (has('SEARCH') || (has('YOUTUBE') && has('PLAY') && names(tokens))) {
    const what = tokens
      .filter(
        (t) =>
          !['SEARCH', 'GOOGLE', 'YOUTUBE', 'PLAY', 'OPEN'].includes(t.c ?? '') &&
          !/^(chrome|krom|crome)$/.test(t.raw)
      )
      .map((t) => t.raw)
      .join(' ')
      .replace(/^((jarvis|hey|on|for|par|pe|mein|me|the|ko|and|aur)\s+)+/, '')
      .replace(/(\s*\b(karo|kar|do|par|pe|on|for|ko|mein|please|in)\b)+$/, '')
      .replace(/^(par|pe|on|for)\s+/, '')
      .trim()
    return { name: 'SEARCH', where: has('YOUTUBE') ? 'youtube' : 'google', what }
  }

  if (has('PAUSE')) return { name: 'MEDIA', key: 'play' }
  if (has('NEXT') && (word(DEVICE_WORDS) || tokens.length <= 3))
    return { name: 'MEDIA', key: 'next' }
  if (has('PREVIOUS') && (word(DEVICE_WORDS) || tokens.length <= 3))
    return { name: 'MEDIA', key: 'previous' }
  if (has('PLAY') && word(DEVICE_WORDS) && !has('YOUTUBE')) return { name: 'MEDIA', key: 'play' }

  if (any('OPEN', 'PLAY', 'CLOSE')) {
    const verb = has('CLOSE') ? 'CLOSE' : 'OPEN'
    const inCode = has('VSCODE') && any('FOLDER', 'FILE')
    const skip = new Set(['OPEN', 'PLAY', 'CLOSE', 'FOLDER', 'FILE', 'VSCODE', 'READ'])
    const what = tokens
      .filter((t) => !skip.has(t.c ?? '') && !FILLERS.has(t.raw))
      .map((t) => t.raw)
      .join(' ')
    const code = has('VSCODE')
    if (verb === 'CLOSE') return { name: 'CLOSE', what: what || (code ? 'visual studio code' : '') }
    if (!what && !code) return null
    if (code && !what)
      return { name: 'OPEN', what: 'visual studio code', kind: 'any', inCode: false }
    const kind = has('FOLDER') || (code && !has('FILE')) ? 'folder' : has('FILE') ? 'file' : 'any'
    return { name: 'OPEN', what, kind, inCode: inCode || code }
  }

  if (has('BATTERY')) return { name: 'BATTERY' }
  if (has('DATE') || /\b(kaun ?sa|what) (din|day)\b/.test(text)) return { name: 'DATE' }
  if (has('TIME') && tokens.length <= 7) return { name: 'TIME' }
  if (has('HELP') || /\bkya kya kar (sakte|sakta)\b|\bwhat can you do\b/.test(text))
    return { name: 'HELP' }
  return null
}

/** Intents with free text count their unknown words as understood. */
const FREE_TEXT = new Set(['MESSAGE', 'REPLY', 'TICKET_COMMENT', 'REMIND', 'SEARCH'])

export const parse = (
  said: string,
  corrections: { heard: string; meant: string }[] = []
): Parsed => {
  const text = normalise(said, corrections)
  const tokens = tokenise(text)
  const intent = findIntent(tokens, text)
  if (!intent || !tokens.length) return { intent: null, score: 0, text }
  const free = FREE_TEXT.has(intent.name) ? 0.8 : 0.5
  const points = tokens.reduce(
    (n, t) => n + (t.c || /^\d+$/.test(t.raw) ? 1 : FILLERS.has(t.raw) ? 0.8 : free),
    0
  )
  return { intent, score: points / tokens.length, text }
}

/** Both models heard the same speech; the sentence that makes more sense wins. */
export const parseBoth = (
  heard: { en: string; hi: string },
  corrections: { heard: string; meant: string }[] = []
): Parsed => {
  const hi = parse(heard.hi, corrections)
  const en = parse(heard.en, corrections)
  if (!hi.intent && !en.intent) return heard.hi.length >= heard.en.length ? hi : en
  return en.score > hi.score ? en : hi
}

/** The sentence that Jarvis goes by, as the speech model wrote it. */
export const heardText = (
  heard: { en: string; hi: string },
  corrections: { heard: string; meant: string }[] = []
): string => {
  const hi = parse(heard.hi, corrections)
  const en = parse(heard.en, corrections)
  if (!hi.intent && !en.intent) return pickText(heard) === heard.en.trim() ? heard.en : heard.hi
  return en.score > hi.score ? heard.en : heard.hi
}

export const yesOrNo = (heard: { en: string; hi: string }): 'YES' | 'NO' | null => {
  const words = [heard.en, heard.hi].flatMap((t) => normalise(t).split(' '))
  const no = words.some((w) => NO.test(w))
  const yes = words.some((w) => YES.test(w))
  if (yes === no) return null
  return yes ? 'YES' : 'NO'
}

const JARVIS = /\b(jarvis|jarves|jarvish|jarviss|javis|zarvis|charvis|jervis|service jarvis)\b/

export const calledJarvis = (heard: { en: string; hi: string }): boolean =>
  JARVIS.test(normalise(heard.en)) || JARVIS.test(normalise(heard.hi))

const AND = / (?:aur phir|aur|and then|and|phir|then) /

/**
 * "chrome kholo aur youtube chalao" -> two commands. Free text ("message karo ki main aur
 * rahul ...") is never cut.
 */
export const parseMany = (
  heard: { en: string; hi: string },
  corrections: { heard: string; meant: string }[] = []
): Parsed[] => {
  const whole = parseBoth(heard, corrections)
  if (!whole.intent || !AND.test(whole.text)) return [whole]
  if (FREE_TEXT.has(whole.intent.name) && whole.intent.name !== 'SEARCH') return [whole]
  const texts = whole.text.split(AND)
  const last = parse(texts[texts.length - 1])
  const verb =
    last.intent?.name === 'OPEN' ? ' open' : last.intent?.name === 'CLOSE' ? ' close' : ''
  const parts = texts.map((t) => {
    const p = parse(t)
    return p.intent || !verb ? p : parse(t + verb)
  })
  return parts.every((p) => p.intent) ? parts : [whole]
}

const ENGLISH = new Set(
  'the a an i you he she it we they is are am was will be to of in on at for and but not have has had do done my your this that there here with from please thanks thank yes no ok okay hi hello good what when where can could come coming going call send need now today tomorrow after before minutes meeting work'.split(
    ' '
  )
)

/** Free text: which model's sentence is real speech, and not another language misheard? */
export const pickText = (heard: { en: string; hi: string }): string => {
  const share = (text: string, known: (w: string) => boolean): number => {
    const words = text.split(' ').filter(Boolean)
    return words.length ? words.filter(known).length / words.length : 0
  }
  const hi = normalise(heard.hi)
  const en = heard.en.trim()
  const hiShare = share(hi, (w) => FILLERS.has(w) || EXACT.has(w))
  return share(en, (w) => ENGLISH.has(w)) > hiShare || !hi ? en : hi
}
