import type { Guess, Heard, Settings } from '../shared/types'
import {
  calledJarvis,
  normalise,
  parse,
  ticketRef,
  tokenise,
  type Intent,
  type Parsed,
  type TicketRef
} from './nlu/parse'
import { projectsIn } from './nlu/projects'

/*
 * Every sentence is read four times: Hindi and English, each freely and with the words of the
 * commands in mind. The command reading understands noisy speech far better, the free one keeps
 * names and dictated text.
 */
type Corrections = Settings['corrections']

/** These carry words of the person: the free reading has them right, the other one cannot. */
const DICTATED = new Set([
  'MESSAGE',
  'REPLY',
  'TICKET_COMMENT',
  'SEARCH',
  'REMIND',
  'OPEN',
  'CLOSE',
  'SCAN'
])
const COMMAND_WEIGHT = 0.8
/** Talk in the room must not turn into a command, just because commands were expected. */
const SURE_IN_ROOM = 0.7

/** One reading often has the project and another one the number: the whole of it wins. */
const ticketPoints = (p: Parsed): number => {
  if (!p.intent) return 0
  const tokens = tokenise(p.text)
  const project = projectsIn(tokens.map((t) => t.raw)).length > 0
  const number = ticketRef(tokens)?.number !== undefined
  return (project ? 0.12 : 0) + (project && number ? 0.1 : 0)
}

const nameOf = (i: Intent): string => (i.name === 'SKILL' ? i.id : i.name)

interface Reading extends Parsed {
  said: string
  value: number
  free: boolean
  points: number
}

const read = (h: Heard, corrections: Corrections): Reading[] => {
  const g = h.guesses
  if (!g) return []
  const all = [...g.free, ...g.command]
  const longest = Math.max(0.1, ...all.map((x) => x.seconds))
  const one = (x: Guess, free: boolean): Reading => {
    const p = parse(x.text, corrections)
    const share = (x.sure * x.seconds) / longest
    const points = ticketPoints(p)
    const value = share * (free ? 1 : COMMAND_WEIGHT) + p.score * 0.3 + points
    return { ...p, said: x.text, free, points, value }
  }
  return [...g.free.map((x) => one(x, true)), ...g.command.map((x) => one(x, false))]
}

/** The most likely command; the sentence stays as it is when none is in it. */
export const settle = (h: Heard, corrections: Corrections): Heard => {
  if (h.typed || !h.guesses) return h
  const readings = read(h, corrections)
    .filter((r) => r.intent)
    .sort((a, b) => b.value - a.value)
  let best = readings[0]
  if (!best?.intent) return h
  const name = nameOf(best.intent)
  if (!best.free) {
    const same = readings.find((r) => r.free && r.intent && nameOf(r.intent) === name)
    const heardAll = best.value - best.points - best.score * 0.3 >= COMMAND_WEIGHT * 0.85
    if (same && same.points >= best.points && (DICTATED.has(name) || !heardAll)) best = same
    else if ((h.open || h.background) && !same) {
      const sure = (best.value - best.points - best.score * 0.3) / COMMAND_WEIGHT
      if (sure < SURE_IN_ROOM) return h
    }
  }
  return { ...h, en: best.said, hi: best.said }
}

/** The command readings alone: for "haan", "ruko" or a choice that was not heard freely. */
export const commandOnly = (h: Heard): Heard | null => {
  const [en, hi] = h.guesses?.command ?? []
  if (h.typed || (!en?.text && !hi?.text)) return null
  return { en: en?.text ?? '', hi: hi?.text ?? '', print: h.print }
}

export const saysJarvis = (h: Heard): boolean => {
  if (calledJarvis(h)) return true
  const sure = (h.guesses?.command ?? []).filter((g) => g.sure >= 0.85).map((g) => g.text)
  return sure.some((t) => calledJarvis({ en: t, hi: t }))
}

/**
 * Every reading of an answer to "which ticket?", the clearest first. A short number is easily
 * misheard by one of them, so they vote.
 */
export const ticketAnswers = (
  h: Heard
): { texts: string[]; refs: TicketRef[]; numbers: number[] } => {
  const all = h.guesses ? [...h.guesses.free, ...h.guesses.command] : []
  const longest = Math.max(0.1, ...all.map((g) => g.seconds))
  const said = (
    h.typed || !all.length
      ? [...new Set([h.hi, h.en])].map((text) => ({ text, weight: 1 }))
      : all.map((g) => ({ text: g.text, weight: (g.sure * g.seconds) / longest }))
  )
    .filter((x) => x.text.trim())
    .sort((a, b) => b.weight - a.weight)
    .map((x) => ({ ...x, text: normalise(`ticket ${x.text}`) }))
  const refs: TicketRef[] = []
  const votes = new Map<number, number>()
  for (const x of said) {
    const ref = ticketRef(tokenise(x.text))
    if (!ref) continue
    refs.push(ref)
    // No ticket has the number 0: that is a cut-off "zero zero two".
    if (ref.number) votes.set(ref.number, (votes.get(ref.number) ?? 0) + x.weight)
  }
  // "One hundred" next to "one hundred two": the first one missed the end.
  for (const [n, v] of votes) {
    const whole = n % 100 === 0 ? [...votes.keys()].find((x) => x > n && x < n + 100) : 0
    if (whole) votes.set(whole, (votes.get(whole) ?? 0) + v)
  }
  return {
    texts: said.map((x) => x.text),
    refs,
    numbers: [...votes].sort((a, b) => b[1] - a[1]).map(([n]) => n)
  }
}
