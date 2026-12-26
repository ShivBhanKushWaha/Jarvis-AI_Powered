import type { Heard } from '../../shared/types'
import { CONCEPTS, FILLERS, NO, YES } from './words'
import { joinSpelled } from './numbers'
import { isFolderWord, knownProject, projectsIn } from './projects'
import { roman } from './roman'
import { soundKey } from './similar'
import { findPower, findSkill, type Power } from './skills'
import { isMonth } from './when'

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
  | { name: 'SKILL'; id: string; text: string }
  | { name: 'POWER'; to: Power['to']; minutes?: number; text: string }
  | { name: 'SCAN'; what: string }
  | { name: 'SCAN_RESULT' }
  | { name: 'HELP' }

/** How a ticket was named: letters + number, words of its title, or "this one". */
export interface TicketRef {
  prefix?: string
  number?: number
  words?: string
  last?: boolean
  /** Keys of the projects that were named: "kaveri ka number 2". */
  project?: string[]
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
  [/\blog in\b/g, 'login'],
  [/\b(over|ovar) (time|taim)\b/g, 'overtime'],
  [/\b(over|ovar) (due|dyu|do|diu)\b/g, 'overdue'],
  [/\b(sub|sab) (task|tasks|task)\b/g, 'subtask'],
  [/\bdead line\b/g, 'deadline'],
  [/\b(time|taim) (bhar|bharo|bhardo|sabmit|submit|seat|sit)\b/g, 'timesheet $2'],
  [/\bis (ticket|tikat|tikit)\b/g, 'iska ticket'],
  [/\b(vulnerable|valnarebal) (niti|nity|ity|t)\b/g, 'vulnerability'],
  [
    /\b(code|kod|kort|court|cord|quote) (sentinel|sentinal|centinel|sentinels|sentimental|sentonal|santinal)\b/g,
    'codesentinel'
  ]
]

export const normalise = (
  text: string,
  corrections: { heard: string; meant: string }[] = []
): string => {
  // "High" and "is" sound and look the same once they are in Roman spelling.
  let t = ` ${roman(joinSpelled(text.replace(/हाई|हाइ/g, 'high'))).toLowerCase()} `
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
export const names = (tokens: Token[]): string =>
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

/** Between a project and its number: "kaveri ka ticket number 2". */
const BETWEEN = /^(ka|ki|ke|number|nambar|no|ticket|tikat|tikit|project|projekt|wala|vala|wale)$/
const NUMBER = /^\d{1,5}$/

/** A number that is no time, date or amount. */
const isTicketNumber = (tokens: Token[], i: number): boolean => {
  if (!NUMBER.test(tokens[i].raw)) return false
  const next = tokens[i + 1]
  if (['HOUR', 'MINUTE', 'OCLOCK', 'DATE'].includes(next?.c ?? '')) return false
  if (isMonth(next?.raw) || isMonth(tokens[i - 1]?.raw)) return false
  return !/^(din|day|days|percent|pratishat)$/.test(next?.raw ?? '')
}

export const ticketRef = (tokens: Token[]): TicketRef | null => {
  const keys = (list: { key: string }[]): { project?: string[] } =>
    list.length ? { project: list.map((p) => p.key) } : {}
  const inside = keys(projectsIn(tokens.map((t) => t.raw)))
  const numbered =
    tokens.some((t) => t.c === 'TICKET') ||
    (tokens.some((t) => /^(number|nambar)$/.test(t.raw)) &&
      (!!inside.project ||
        !tokens.some((t) => ['OPEN', 'SEARCH', 'PLAY', 'NEXT'].includes(t.c ?? ''))))
  for (let i = 0; i < tokens.length; i++) {
    const m = tokens[i].raw.match(/^([a-z]{2,12})-?(\d{1,5})$/)
    if (m) return { prefix: m[1], number: Number(m[2]), ...keys(knownProject(m[1])) }
    if (!isTicketNumber(tokens, i)) continue
    const number = Number(tokens[i].raw)
    let j = i - 1
    while (j >= 0 && BETWEEN.test(tokens[j].raw)) j--
    const named = j >= 0 ? knownProject(tokens[j].raw) : []
    if (named.length)
      return {
        prefix: tokens[j].raw,
        number,
        // "Kaveri ports 2": both words together say which one.
        project: inside.project?.some((k) => named.some((p) => p.key === k))
          ? inside.project.filter((k) => named.some((p) => p.key === k))
          : named.map((p) => p.key)
      }
    const before = tokens[i - 1]
    if (before && !before.c && /^[a-z]{2,8}$/.test(before.raw) && !FILLERS.has(before.raw))
      return { prefix: before.raw, number, ...(inside.project && numbered ? inside : {}) }
    if (numbered) return { number, ...inside }
  }
  // Nothing but a number with three digits: "zero zero two".
  const only = tokens.filter((t) => !FILLERS.has(t.raw))
  if (only.length === 1 && /^\d{3,5}$/.test(only[0].raw)) return { number: Number(only[0].raw) }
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

const PARTS: Record<string, number> = {
  aadha: 0.5,
  adha: 0.5,
  aadhe: 0.5,
  half: 0.5,
  dedh: 1.5,
  dhai: 2.5
}

const minutesOf = (tokens: Token[]): number | null => {
  let total = 0
  let found = false
  tokens.forEach((t, i) => {
    const n = Number(tokens[i - 1]?.raw)
    if (t.c !== 'HOUR' && t.c !== 'MINUTE') return
    // "dedh ghanta" = 1.5 hours, "sadhe 3 ghante" = 3.5 hours
    const part = PARTS[tokens[i - 1]?.raw ?? '']
    if (!part && (!tokens[i - 1] || Number.isNaN(n))) return
    const more = /^(sadhe|saadhe)$/.test(tokens[i - 2]?.raw ?? '') ? 0.5 : 0
    found = true
    total += (part ?? n + more) * (t.c === 'HOUR' ? 60 : 1)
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

  const ticket = ticketRef(tokens)
  const ideas = tokens.map((t) => t.c ?? t.raw).join(' ')
  const skill = findSkill({ ideas, text, ticket: ticket !== null })
  // Words inside a message, a comment or a web search are no commands.
  const quoted =
    any('MESSAGE', 'REPLY', 'GOOGLE', 'YOUTUBE') ||
    (has('COMMENT') && ticket !== null && skill !== 'COMMENTS' && skill !== 'SCAN_TO_TICKET') ||
    /\bja (raha|rahi)\b/.test(text)
  if (skill && !quoted) return { name: 'SKILL', id: skill, text }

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

  const power = findPower(text)
  if (power?.to === 'lock') return { name: 'LOCK' }
  if (power) return { name: 'POWER', to: power.to, minutes: minutesOf(tokens) ?? undefined, text }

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

  if (any('SCAN', 'VULNERABILITY') || (any('SCANNER', 'SECURITY') && !any('OPEN', 'CLOSE'))) {
    if (has('RESULT') || (has('WHAT') && !has('SCAN'))) return { name: 'SCAN_RESULT' }
    const what = names(tokens)
    // "security" alone is a normal word: it needs "check" / "scan" next to it.
    if (any('SCAN', 'SCANNER', 'VULNERABILITY', 'READ')) return { name: 'SCAN', what }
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
    // "Ticket kaveri ka hai": the next question is which one.
    const project = projectsIn(tokens.map((t) => t.raw)).map((x) => x.key)
    if (project.length && has('TICKET'))
      return { name: 'TICKET_STATUS', ticket: { project, words: said } }
    if (
      has('TICKET') &&
      (tokens.some((t) => isFolderWord(t.raw)) ||
        /\bticket \S+ (ka|ki|ke) (hai|he)\b|\b\S+ (ka|ke|wala|vala) ticket\b/.test(text)) &&
      said
    )
      return { name: 'TICKET_STATUS', ticket: { words: said } }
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
  if ((has('TIME') || has('WHAT', 'OCLOCK')) && tokens.length <= 7) return { name: 'TIME' }
  if (has('HELP') || /\bkya kya kar (sakte|sakta)\b|\bwhat can you do\b/.test(text))
    return { name: 'HELP' }
  return null
}

/** Intents with free text count their unknown words as understood. */
const FREE_TEXT = new Set(['SKILL', 'MESSAGE', 'REPLY', 'TICKET_COMMENT', 'REMIND', 'SEARCH'])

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

/** "Baad me", "15 minute baad", "abhi nahi": ask again later. */
export const wantsLater = (heard: { en: string; hi: string }): boolean =>
  /\b(baad|bad|abhi nahi|abhi nahin)\b/.test(normalise(heard.hi)) ||
  /\b(later|not now|baad|abhi nahi)\b/.test(normalise(heard.en))

/** "Ek ghanta" -> 60, when a length of time was said. */
export const saidMinutes = (heard: { en: string; hi: string }): number | null =>
  minutesOf(tokenise(normalise(heard.hi))) ?? minutesOf(tokenise(normalise(heard.en)))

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

/** What was heard, in every way it was heard: the likely sentence first. */
export const rawTexts = (h: Heard): string[] =>
  [
    ...new Set(
      h.typed ? [h.en] : [pickText(h), h.hi, h.en, ...(h.guesses?.command ?? []).map((g) => g.text)]
    )
  ].filter((t) => t.trim())
