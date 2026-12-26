import type { Heard, Reply, Settings } from '../shared/types'
import { settle, ticketAnswers } from './hearing'
import {
  names,
  normalise,
  parseMany,
  rawTexts,
  ticketRef,
  tokenise,
  type TicketRef
} from './nlu/parse'
import {
  allProjects,
  callName,
  MAIN,
  knownProject,
  projectsIn,
  setProjects,
  type Known
} from './nlu/projects'
import { similar } from './nlu/similar'
import { saidPlace } from './nlu/when'
import { FILLERS } from './nlu/words'
import { projectFolders } from './actions/files'
import { join, line, type Line } from './say'
import { loadSettings } from './settings'
import {
  callTikora,
  forgetTickets,
  setMainProfile,
  matchTickets,
  myTickets,
  type Data,
  type Ticket
} from './tikora'

/** What a command answers: a sentence, and maybe a question that waits for its answer. */
export interface Answer {
  line: Line
  list?: string[]
  ask?: Question
}

export type Question =
  | {
      kind: 'YES_NO'
      yes: () => Promise<Answer>
      no?: () => Promise<Answer>
      /** Other answers than yes and no ("15 minute baad"); null = not one of these. */
      other?: (heard: Heard) => Answer | null | Promise<Answer | null>
      quiet?: boolean
      /** false: somebody already answered on the screen. */
      open?: () => boolean
    }
  | {
      kind: 'TEXT'
      /** null: this was no answer but a new command. */
      take: (heard: Heard) => Promise<Answer | null>
      /** "Nahi" leaves this one out instead of ending everything. */
      none?: () => Promise<Answer>
    }

export const done = line('Ho gaya.', 'हो गया।', 'Done.')
export const cancelled = line('Theek hai, nahi kiya.', 'ठीक है, नहीं किया।', 'Okay, I did not do it.')

/** Set by index.ts. */
export const hooks = {
  settings: async (change: Partial<Settings>): Promise<unknown> => change,
  /** Project folders that are known besides the ones in the settings. */
  folders: async (): Promise<string[]> => [],
  /** Says it at once, whatever Jarvis is doing. */
  say: (r: Reply): void => void r,
  /** Shows the countdown before a shutdown on the screen; returns how to take it away. */
  countdown: (o: {
    title: string
    message: string
    until: number
    cancel: () => void
    now: () => void
  }): (() => void) => {
    void o
    return () => undefined
  }
}

/* ---------------- Time ---------------- */

export const two = (n: number): string => String(n).padStart(2, '0')
export const clock = (d: Date): string => `${two(d.getHours())}:${two(d.getMinutes())}`
export const day = (d: Date): string =>
  `${d.getDate()} ${d.toLocaleString('en-GB', { month: 'short' })} ${d.getFullYear()}`
export const isoDay = (which: 'today' | 'yesterday'): string => {
  const d = new Date()
  if (which === 'yesterday') d.setDate(d.getDate() - 1)
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}

/* ---------------- Tikora ---------------- */

/** "Is ticket" means the one that was talked about last. */
export let lastTicket: Ticket | null = null
export const remember = (t: Ticket): Ticket => (lastTicket = t)

/** A change that was already agreed to: preview and confirm in one go. */
export const commit = async (tool: string, args: Record<string, unknown>): Promise<Data> => {
  let r = await callTikora(tool, args)
  if (r?.preview && r.confirm_token)
    r = await callTikora(tool, { ...args, confirm_token: r.confirm_token })
  forgetTickets()
  return r?.result ?? r
}

/**
 * A change in Tikora: always asks first. Normally Tikora checks the change and gives a
 * preview; when its own confirmation is switched off, Jarvis still asks before the call.
 */
export const change = async (
  tool: string,
  args: Record<string, unknown>,
  ask: (preview: Data) => { line: Line; list?: string[] },
  after: (result: Data) => Promise<Answer> | Answer
): Promise<Answer> => {
  const commit = async (token?: string): Promise<Answer> => {
    let r = await callTikora(tool, token ? { ...args, confirm_token: token } : args)
    if (r?.preview && r.confirm_token)
      r = await callTikora(tool, { ...args, confirm_token: r.confirm_token })
    forgetTickets()
    return after(r?.result ?? r)
  }
  const level = (await callTikora('connection_status'))?.confirm_level
  if (level !== 'ALWAYS') return { ...ask({}), ask: { kind: 'YES_NO', yes: () => commit() } }
  const p = await callTikora(tool, args)
  if (!p?.preview) return after(p?.result ?? p)
  return {
    ...ask(p.will_change ?? {}),
    ask: { kind: 'YES_NO', yes: () => commit(p.confirm_token) }
  }
}

export const row = (t: Ticket): string => `${t.key}  [${t.status}]  ${t.title}`

const fromTikora = (t: Data): Ticket => ({
  key: String(t.key),
  title: String(t.title ?? ''),
  status: String(t.status ?? '').replace(/_/g, ' '),
  priority: String(t.priority ?? ''),
  type: String(t.type ?? ''),
  project: String(t.project ?? ''),
  due: t.due ?? t.dueDate ?? null,
  updated: String(t.updated ?? '')
})

/** The letters before the number: "CLMA-". */
const startOf = (t: Ticket): string => t.key.replace(/\d+$/, '')
const numberOf = (t: Ticket): number => Number(t.key.match(/(\d+)$/)?.[1])

const LEARN_MS = 10 * 60_000
const LIVE_MS = 20_000
let learned = 0
let learning: Promise<void> | null = null
/** Every project of the account, from the ticket system itself; my own ones are ready first. */
let whole: Promise<void> = Promise.resolve()

const readProjects = async (): Promise<void> => {
  const [targets, mine] = await Promise.all([
    callTikora('list_targets').catch(() => null),
    myTickets().catch((): Ticket[] => [])
  ])
  const found = new Map<string, Known>()
  const add = (key: string, name: string, system?: string): void => {
    const k = key.toLowerCase()
    if (key && !found.has(k)) found.set(k, { key, name, system })
  }
  type Profile = {
    name: string
    system: string
    default_project?: string | null
    my_companies?: Data[]
  }
  const profiles = ((targets?.profiles ?? []) as Profile[]).sort(
    (a, b) => Number(b.system === MAIN) - Number(a.system === MAIN)
  )
  for (const p of profiles)
    for (const x of p.my_companies ?? []) add(String(x.key), String(x.name ?? x.key), p.system)
  for (const t of mine)
    if (![...found.values()].some((k) => isIn(t, [k.key]))) add(t.project, t.project, t.system)

  const mapped = (targets?.mapped_folders ?? []) as { name: string; projects: string[] }[]
  const { roots } = await loadSettings()
  const folders = await projectFolders(await hooks.folders(), roots).catch((): string[] => [])
  const apply = (): void => {
    for (const p of found.values())
      p.folders = mapped
        .filter((m) => m.projects.some((k) => [p.key, p.name].some((n) => similar(k, n) === 1)))
        .map((m) => m.name)
    if (found.size) setProjects([...found.values()], folders)
  }
  // While the whole list is on its way, the projects known before stay known.
  for (const p of allProjects()) add(p.key, p.name, p.system)
  apply()
  // Without an answer (Tikora not set up, no internet) it is tried again soon.
  learned = targets ? Date.now() : Date.now() - LEARN_MS + 30_000

  const main = profiles.find((p) => p.system === MAIN)
  const any =
    main?.my_companies?.[0]?.key ??
    main?.default_project ??
    mine.find((t) => t.system === MAIN)?.project
  if (!main || !any) return
  setMainProfile(main.name)
  whole = callTikora('list_metadata', { project: String(any), profile: main.name })
    .then((d) => {
      for (const x of (d?.projects ?? []) as Data[]) {
        const k = String(x.key).toLowerCase()
        found.set(k, { key: String(x.key), name: String(x.name ?? x.key), system: MAIN })
      }
      apply()
    })
    .catch(() => undefined)
}

/** Which projects there are, so that their names are understood in a sentence. */
export const learnProjects = (): Promise<void> => {
  if (Date.now() - learned < LEARN_MS) return Promise.resolve()
  learning ??= readProjects().finally(() => (learning = null))
  return learning
}

/**
 * A name that is not known yet: maybe a project that is new, or that I have no ticket in.
 * Asks the ticket system now, before the sentence is understood.
 */
export const learnNames = async (h: Heard): Promise<void> => {
  await learnProjects()
  const unknown = rawTexts(h).some((raw) => {
    const tokens = tokenise(normalise(raw))
    if (projectsIn(tokens.map((t) => t.raw)).length) return false
    const ref = ticketRef(tokens)
    return (
      (ref?.prefix !== undefined || tokens.some((t) => t.c === 'TICKET' || t.raw === 'project')) &&
      names(tokens).length >= 3
    )
  })
  if (!unknown) return
  if (Date.now() - learned > LIVE_MS) {
    learned = 0
    await learnProjects()
  }
  await whole
}

/** Is the ticket in one of these projects? Systems give the key or the name of a project. */
export const isIn = (t: Ticket, keys: string[]): boolean =>
  keys.some((key) => {
    const p = allProjects().find((x) => x.key === key)
    // Two systems can use the same letters.
    if (p?.system && t.system && p.system !== t.system) return false
    return [key, p?.name].some(
      (n) => n && [t.project, startOf(t).replace(/\W+$/, '')].some((x) => similar(x, n) === 1)
    )
  })
const nameOf = (keys: string[]): string =>
  [
    ...new Set(
      allProjects()
        .filter((p) => keys.includes(p.key))
        .map((p) => callName(p.name))
    )
  ].join(', ')

/** The project that was talked about last: "number 2" means that one. */
let lastProject: { keys: string[]; until: number } | null = null
export const talkAbout = (keys: string[]): void => {
  lastProject = { keys, until: Date.now() + 5 * 60_000 }
}

/** Tickets of other people, or closed ones: by the exact number, else by the words. */
const elsewhere = async (ref: TicketRef): Promise<Ticket[]> => {
  if (ref.number !== undefined && (ref.prefix || ref.project)) {
    const mine = await myTickets()
    // The way this project writes its numbers: CLMA-2 or CLMA-002.
    const starts = ref.project
      ? ref.project
          .map((key) => ({ key, t: mine.find((x) => isIn(x, [key])) }))
          // Where I work comes first.
          .sort((a, b) => Number(!!b.t) - Number(!!a.t))
          .map(({ key, t }) => (t ? startOf(t) : `${key}-`))
      : [
          [...new Set(mine.map(startOf))]
            .map((p) => ({ p, s: similar(ref.prefix ?? '', p.replace(/\W+$/, '')) }))
            .filter((x) => x.s >= 0.7)
            .sort((a, b) => b.s - a.s)[0]?.p ?? `${ref.prefix?.toUpperCase()}-`
        ]
    const n = String(ref.number)
    for (const start of [...new Set(starts)].slice(0, 4))
      for (const number of [...new Set([n.padStart(3, '0'), n])]) {
        const t = await callTikora('get_ticket', { key: `${start}${number}` }).catch(() => null)
        if (!t?.key) continue
        return [fromTikora(t)]
      }
    return []
  }
  const text = (ref.words ?? '').trim()
  if (text.length < 4) return []
  const d = await callTikora('search_tickets', { text }).catch(() => null)
  return ((d?.tickets ?? []) as Data[]).slice(0, 8).map(fromTikora)
}

type Then = (t: Ticket) => Promise<Answer>
const SHOWN = 40

/** Asks which of these it is: by number, by place or by name. */
export const askWhich = (
  before: Line,
  list: Ticket[],
  then: Then,
  project?: string[],
  missed = 0
): Answer => {
  const numbers = [...new Set(list.map(numberOf))].filter((n) => !Number.isNaN(n))
  const some = numbers.length > 1 && numbers.length <= 5 ? ` ${numbers.join(', ')}.` : ''
  return {
    line: join(
      before,
      line(
        `${some ? `Number${some} ` : ''}Kaunsa number?`,
        `${some ? `नंबर${some} ` : ''}कौन सा नंबर?`,
        `${some ? `Numbers${some} ` : ''}Which number?`
      )
    ),
    list: list.slice(0, SHOWN).map(row),
    ask: { kind: 'TEXT', take: (h) => pickTicket(h, then, list, project, missed) }
  }
}

export const withTicket = async (said: TicketRef, then: Then): Promise<Answer> => {
  if (said.last && lastTicket) return then(lastTicket)
  if (said.last)
    return {
      line: line(
        'Kaunsa ticket? Uska number boliye.',
        'कौन सा टिकट? उसका नंबर बोलिए।',
        'Which ticket? Please say its number.'
      ),
      ask: { kind: 'TEXT', take: (h) => pickTicket(h, then) }
    }
  await learnProjects()
  const words = (said.words ?? '').split(' ').filter(Boolean)
  const project = said.project ?? (words.length ? projectsIn(words).map((p) => p.key) : [])
  const ref: TicketRef = {
    ...said,
    ...(project.length ? { project } : {}),
    // The name of the project is no word of the title.
    words: words.filter((w) => !knownProject(w).some((p) => project.includes(p.key))).join(' ')
  }
  if (project.length) talkAbout(project)
  const only = (l: Ticket[]): Ticket[] => (project.length ? l.filter((t) => isIn(t, project)) : l)
  const match = (l: Ticket[]): Ticket[] => {
    const inside = only(l)
    if (ref.number !== undefined)
      return project.length
        ? inside.filter((t) => numberOf(t) === ref.number)
        : matchTickets(ref, inside)
    return ref.words || !project.length ? matchTickets(ref, inside) : inside
  }
  let list = await myTickets()
  let found = match(list)
  if (!found.length) found = match((list = await myTickets(true)))
  if (!found.length && (ref.number !== undefined || !project.length)) found = await elsewhere(ref)
  if (found.length > 1 && ref.number !== undefined && !project.length) {
    const near = lastProject && lastProject.until > Date.now() ? lastProject.keys : []
    const there = found.filter((t) => isIn(t, near))
    if (there.length) found = there
  }
  if (found.length === 1) {
    remember(found[0])
    return then(found[0])
  }
  const name = nameOf(project)
  if (!found.length && project.length && ref.number === undefined) {
    // None of mine: then those of the whole project, as they are now.
    const all = await Promise.all(
      project.slice(0, 3).map((key) =>
        callTikora('project_tickets', { project: key })
          .then((d) => ((d?.tickets ?? []) as Data[]).map(fromTikora))
          .catch((): Ticket[] => [])
      )
    )
    const running = all.flat().filter((t) => !/^(done|closed|completed|cancelled)/i.test(t.status))
    const there = ref.words ? matchTickets(ref, running) : running
    if (there.length === 1 && ref.words) return then(remember(there[0]))
    if (there.length)
      return askWhich(
        line(
          `${name} me aapka khula ticket nahi hai, par project me ${there.length} khule ticket hain.`,
          `${name} में आपका खुला टिकट नहीं है, पर प्रोजेक्ट में ${there.length} खुले टिकट हैं।`,
          `You have no open ticket in ${name}, but the project has ${there.length} open tickets.`
        ),
        there,
        then,
        project
      )
  }
  if (found.length > 1)
    return askWhich(
      line(
        `${name ? `${name} me ` : ''}${found.length} ticket hain.`,
        `${name ? `${name} में ` : ''}${found.length} टिकट हैं।`,
        `${found.length} tickets${name ? ` in ${name}` : ''}.`
      ),
      found,
      then,
      project.length ? project : undefined
    )
  const open = only(list)
  const n = ref.number
  return {
    line:
      n !== undefined
        ? line(
            `${name ? `${name} me ` : ''}${n} number ka ticket nahi mila.`,
            `${name ? `${name} में ` : ''}${n} नंबर का टिकट नहीं मिला।`,
            `I could not find ticket ${n}${name ? ` in ${name}` : ''}.`
          )
        : name && !ref.words
          ? line(
              `${name} me aapka koi khula ticket nahi hai.`,
              `${name} में आपका कोई खुला टिकट नहीं है।`,
              `You have no open tickets in ${name}.`
            )
          : line(
              `${ref.words ? `"${ref.words}" naam ka project ya ticket` : 'Ye ticket'} nahi mila.`,
              `${ref.words ? `"${ref.words}" नाम का प्रोजेक्ट या टिकट` : 'यह टिकट'} नहीं मिला।`,
              `I could not find ${ref.words ? `a project or ticket called "${ref.words}"` : 'this ticket'}.`
            ),
    list: (open.length ? open : list).slice(0, 8).map(row)
  }
}

/** These only look at a ticket: said as an answer, they are the answer. */
const LOOKS = new Set(['TICKET_STATUS', 'MY_WORK', 'TICKETS', 'COUNT', 'TICKET_SEARCH'])
const ORDINAL =
  /\b(pehla|pahla|pehli|pahli|pehle|pahle|first|dusra|doosra|dusri|dusre|second|tisra|teesra|tisri|third|chautha|chauthi|fourth|panchva|panchwa|fifth)\b/

export const pickTicket = async (
  h: Heard,
  then: Then,
  shown: Ticket[] = [],
  project?: string[],
  missed = 0
): Promise<Answer | null> => {
  const { texts, refs, numbers } = ticketAnswers(h)
  const sure = (t: Ticket): Promise<Answer> => then(remember(t))
  // Words of a title first: "meter report wala" is no command here.
  for (const t of texts) {
    const words = t.split(' ').filter((w) => w !== 'ticket' && !FILLERS.has(w))
    const found = /\d/.test(t) ? [] : matchTickets({ words: words.join(' ') }, shown)
    if (found.length === 1) return sure(found[0])
  }
  const intent = parseMany(settle(h, []))[0].intent
  // "Chrome kholo" or "kaveri 2 ko done karo" while he asks: that is a new command.
  if (intent && !LOOKS.has(intent.name === 'SKILL' ? intent.id : intent.name)) return null
  const said = refs.find((r) => r.project)?.project
  const prefix = refs.find((r) => r.prefix && r.number !== undefined)
  const pool = said ? shown.filter((t) => isIn(t, said)) : shown
  for (const n of numbers) {
    const same = pool.filter((t) => numberOf(t) === n)
    if (same.length === 1) return sure(same[0])
    const named = prefix?.number === n ? matchTickets(prefix, same) : []
    if (named.length === 1) return sure(named[0])
  }
  if (numbers.length) {
    const keys = said ?? project
    const n = numbers[0]
    // Both CLMA-2 and LOG-2 are shown: "2" is the second one.
    if (!said && shown.filter((t) => numberOf(t) === n).length > 1 && shown[n - 1])
      return sure(shown[n - 1])
    const found = await elsewhere({ number: n, prefix: prefix?.prefix, project: keys })
    if (found.length === 1) return sure(found[0])
    if (!shown.length) return withTicket({ number: n, prefix: prefix?.prefix, project: keys }, then)
    if (missed >= 2) return { line: cancelled }
    return askWhich(
      line(`${n} number nahi mila.`, `${n} नंबर नहीं मिला।`, `I could not find number ${n}.`),
      shown,
      then,
      project,
      missed + 1
    )
  }

  for (const t of texts) {
    const place = ORDINAL.test(t) ? saidPlace(t.match(ORDINAL)?.[0] ?? '') : null
    if (place !== null && shown[place]) return sure(shown[place])
  }
  if (said) return withTicket({ project: said }, then)
  if (!shown.length) return withTicket({ words: (texts[0] ?? '').replace(/^ticket /, '') }, then)
  if (missed >= 2) return { line: cancelled }
  return askWhich(
    line('Samajh nahi aaya.', 'समझ नहीं आया।', 'I did not get that.'),
    shown,
    then,
    project,
    missed + 1
  )
}
