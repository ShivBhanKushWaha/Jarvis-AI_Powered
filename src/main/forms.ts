import type { Heard } from '../shared/types'
import { cancelled, change, commit, isoDay, type Answer } from './core'
import { normalise, pickText, saidMinutes } from './nlu/parse'
import { allProjects, projectsIn } from './nlu/projects'
import { bestMatch } from './nlu/similar'
import { saidDates, saidPlace, saidTimes } from './nlu/when'
import { join, line, type Line } from './say'
import { callTikora, myTickets, type Data } from './tikora'

/* Questions one after the other, until a command has everything it needs. */

export const both = (h: Heard): string => `${normalise(h.hi)} ${normalise(h.en)}`
export const spoken = (h: Heard): string => normalise(pickText(h))
/** The two models' texts, the likely one first. */
export const texts = (h: Heard): string[] =>
  h.typed
    ? [normalise(h.en)]
    : [
        spoken(h),
        normalise(h.hi),
        normalise(h.en),
        ...(h.guesses?.command ?? []).map((g) => normalise(g.text)).filter(Boolean)
      ]
const firstOf = <T>(h: Heard, read: (t: string) => T | null | undefined): T | null => {
  for (const t of texts(h)) {
    const v = read(t)
    if (v !== null && v !== undefined) return v
  }
  return null
}

type Values = Record<string, unknown>
export interface Field {
  name: string
  ask: Line
  /** null = not understood, asked again. */
  read: (h: Heard, v: Values) => unknown
  list?: () => Promise<string[]> | string[]
  /** "Nahi" leaves it out. */
  optional?: boolean
}

const again = line('Samajh nahi aaya.', 'समझ नहीं आया।', 'I did not get that.')

export const fill = async (
  fields: Field[],
  v: Values,
  then: (v: Values) => Promise<Answer>,
  /** false: enough is known already, the rest is not asked. */
  more: (v: Values) => boolean = () => true
): Promise<Answer> => {
  const f = more(v) ? fields.find((x) => !(x.name in v)) : undefined
  if (!f) return then(v)
  const next = (value: unknown): Promise<Answer> =>
    fill(fields, { ...v, [f.name]: value }, then, more)
  const ask = async (missed: number): Promise<Answer> => ({
    line: missed ? join(again, f.ask) : f.ask,
    list: await f.list?.(),
    ask: {
      kind: 'TEXT',
      ...(f.optional ? { none: () => next(undefined) } : {}),
      take: async (h) => {
        const value = await f.read(h, v)
        if (value !== null && value !== undefined && value !== '') return next(value)
        return missed >= 2 ? { line: cancelled } : ask(missed + 1)
      }
    }
  })
  return ask(0)
}

/* ---------------- Reading answers ---------------- */

export const readText = (h: Heard): string => (h.typed ? h.en : pickText(h)).trim()
export const readDate =
  (lean: 'past' | 'future') =>
  (h: Heard): string | null =>
    firstOf(h, (t) => saidDates(t, lean)[0])
export const readTime = (h: Heard): string | null => firstOf(h, (t) => saidTimes(t)[0])
export const readMinutes = (h: Heard): number | null =>
  saidMinutes(h) ?? firstOf(h, (t) => (/^\d+$/.test(t) && Number(t) <= 24 ? Number(t) * 60 : null))

export const choice =
  <T extends string>(options: [T, RegExp][]) =>
  (h: Heard): T | null =>
    firstOf(h, (t) => options.find(([, re]) => re.test(t))?.[0])

/** One of a shown list: "doosra", "number 3" or its name. */
export const pickFrom = <T>(h: Heard, items: T[], nameOf: (x: T) => string): T | null =>
  firstOf(h, (t) => {
    const n = saidPlace(t)
    return (n !== null && items[n]) || bestMatch(t, items, nameOf, 0.7) || null
  })

export const numbered = (rows: string[]): string[] => rows.map((r, i) => `${i + 1}.  ${r}`)

export const PRIORITY: [string, RegExp][] = [
  ['critical', /\b(critical|kritikal|urgent|arjent|highest)\b/],
  ['high', /\b(high|haai|hai|zyada|jyada|unchi)\b/],
  ['medium', /\b(medium|midiyam|mediam|normal|naarmal|beech)\b/],
  ['low', /\b(low|lo|kam|kaam|lowest)\b/]
]

/* ---------------- Projects and people ---------------- */

export interface Project {
  key: string
  name: string
  profile: string
  system: string
}

/** Projects of this account; VelocityX first, when two systems have the same one. */
export const projects = async (): Promise<Project[]> => {
  const [t, mine] = await Promise.all([
    callTikora('list_targets').catch(() => null),
    myTickets().catch(() => [])
  ])
  const profiles = (t?.profiles ?? []) as Data[]
  const order = (s: string): number => (s === 'VELOCITYX' ? 0 : 1)
  const list = profiles
    .flatMap((p): Project[] =>
      ((p.my_companies ?? []) as Data[]).map((c) => ({
        key: String(c.key),
        name: String(c.name ?? c.key),
        profile: String(p.name),
        system: String(p.system)
      }))
    )
    .sort((a, b) => order(a.system) - order(b.system))
  const home = [...profiles].sort((a, b) => order(a.system) - order(b.system))[0]
  for (const key of new Set(mine.map((x) => x.project)))
    if (key && home && !list.some((p) => p.key.toLowerCase() === key.toLowerCase()))
      list.push({ key, name: key, profile: String(home.name), system: String(home.system) })
  // Also the projects that are not picked in Tikora.
  if (home)
    for (const p of allProjects())
      if (
        p.system === home.system &&
        !list.some((x) => x.key.toLowerCase() === p.key.toLowerCase())
      )
        list.push({
          key: p.key,
          name: p.name,
          profile: String(home.name),
          system: String(home.system)
        })
  return list
}

export const findProject = (said: string, list: Project[], min = 0.72): Project | null => {
  // "Kaveri" for "Kaveri (North) - Harbour Mobile App"
  const hits = projectsIn(said.split(' '))
  const known = list.find((p) => hits.some((k) => k.key === p.key && k.system === p.system))
  if (known) return known
  const names = list.flatMap((p) => [
    { p, n: p.key },
    { p, n: p.name }
  ])
  return bestMatch(said, names, (x) => x.n, min)?.p ?? null
}

/** A project named somewhere in a longer sentence. */
export const projectIn = (words: string[], list: Project[]): Project | null => {
  for (const size of [3, 2, 1])
    for (let i = 0; i + size <= words.length; i++) {
      const said = words.slice(i, i + size).join(' ')
      const hit = said.length >= 3 ? findProject(said, list, 0.86) : null
      if (hit) return hit
    }
  return null
}

export const projectField = (list: Project[]): Field => ({
  name: 'project',
  ask: line('Kis project me?', 'किस प्रोजेक्ट में?', 'In which project?'),
  list: () => numbered(list.slice(0, 15).map((p) => `${p.name} (${p.key})`)),
  read: (h) =>
    pickFrom(h, list.slice(0, 15), (p) => p.name) ?? firstOf(h, (t) => findProject(t, list))
})

/** "Mujhe" -> me; else the member whose name sounds like it. */
export const person = async (
  said: string,
  project: string,
  profile?: string
): Promise<{ user: string; name: string } | null> => {
  if (/^(mujhe|mujhko|me|mein|main|khud|khudko|apne|apne aap|myself|mere|mera)\b/.test(said))
    return { user: 'me', name: 'me' }
  const d = await callTikora('list_members', { project, ...(profile ? { profile } : {}) })
  const list = (d?.members ?? []) as Data[]
  const clean = said
    .replace(/\b(ko|ke|ka|ki|naam|to)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const hit = bestMatch(clean, list, (m) => String(m.name ?? ''), 0.72)
  return hit ? { user: String(hit.email ?? hit.name), name: String(hit.name) } : null
}

/* ---------------- Asking before a change ---------------- */

const label = (k: string): string => {
  const t = k.replace(/_/g, ' ')
  return t[0].toUpperCase() + t.slice(1)
}
/** Tikora's preview as readable lines. */
export const previewRows = (p: Data): string[] =>
  Object.entries((p ?? {}) as Record<string, unknown>)
    .filter(([k, v]) => k !== 'action' && k !== 'id' && v !== null && v !== undefined && v !== '')
    .filter(([, v]) => !Array.isArray(v) || v.length)
    .map(([k, v]) =>
      `${label(k)}: ${Array.isArray(v) ? v.map((x) => (typeof x === 'object' ? Object.values(x ?? {}).join(' ') : x)).join('; ') : typeof v === 'object' ? JSON.stringify(v) : String(v)}`.slice(
        0,
        300
      )
    )

/** Preview, "haan", then the change. */
export const write = (
  tool: string,
  args: Record<string, unknown>,
  ask: Line,
  said: Line = line('Ho gaya.', 'हो गया।', 'Done.'),
  rows?: string[]
): Promise<Answer> =>
  change(
    tool,
    Object.fromEntries(Object.entries(args).filter(([, v]) => v !== undefined)),
    (p) => ({ line: ask, list: rows ?? previewRows(p) }),
    () => ({ line: said })
  )

/** Yes = all of these at once, after they were shown together. */
export const writeAll = (
  jobs: { tool: string; args: Record<string, unknown>; name: string }[],
  ask: Line
): Answer => ({
  line: ask,
  list: jobs.map((j) => j.name),
  ask: {
    kind: 'YES_NO',
    yes: async () => {
      const failed: string[] = []
      for (const j of jobs)
        await commit(j.tool, j.args).catch((e: Error) => failed.push(`${j.name}: ${e.message}`))
      const ok = jobs.length - failed.length
      return {
        line: failed.length
          ? line(
              `${ok} ho gaye, ${failed.length} nahi ho paye.`,
              `${ok} हो गए, ${failed.length} नहीं हो पाए।`,
              `${ok} done, ${failed.length} failed.`
            )
          : line(`${ok} ho gaye.`, `${ok} हो गए।`, `${ok} done.`),
        list: failed.length ? failed : undefined
      }
    }
  }
})

/* ---------------- Reading data ---------------- */

/** The rows of an answer, whatever the list in it is called. */
export const rowsOf = (d: Data, ...names: string[]): Data[] => {
  if (Array.isArray(d)) return d
  if (!d || typeof d !== 'object') return []
  for (const n of names) if (Array.isArray(d[n])) return d[n]
  return (Object.values(d).find((x) => Array.isArray(x)) as Data[] | undefined) ?? []
}
export const plain = (v: unknown): string =>
  String(v ?? '')
    .replace(/<(br|\/p|\/li|\/div)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim()
/** Cut at a word, for the voice. */
export const short = (t: string, max: number): string => {
  const one = t.replace(/\s+/g, ' ')
  return one.length <= max ? one : `${one.slice(0, one.lastIndexOf(' ', max))} ...`
}
/** The same words in every language: names, titles. */
export const same = (t: string): Line => line(t, t, t)
/** 2026-12-26 -> 26 Dec 2026 */
export const niceDate = (v: unknown): string => {
  const d = new Date(`${String(v ?? '').slice(0, 10)}T00:00:00`)
  return Number.isNaN(d.getTime())
    ? ''
    : `${d.getDate()} ${d.toLocaleString('en-GB', { month: 'short' })} ${d.getFullYear()}`
}
export const isToday = (iso: string): boolean => iso === isoDay('today')
