import {
  askWhich,
  change,
  commit,
  isIn,
  isoDay,
  learnProjects,
  remember,
  row,
  talkAbout,
  withTicket,
  type Answer
} from '../core'
import {
  choice,
  fill,
  niceDate,
  numbered,
  person,
  pickFrom,
  plain,
  previewRows,
  PRIORITY,
  projectField,
  projectIn,
  projects,
  readDate,
  readMinutes,
  readText,
  same,
  short,
  spoken,
  write,
  type Field,
  type Project
} from '../forms'
import { normalise } from '../nlu/parse'
import { callName } from '../nlu/projects'
import { bestMatch } from '../nlu/similar'
import { plusDays, saidDates, isoOf } from '../nlu/when'
import { findPath } from '../actions/files'
import { duration, join, line, type Line } from '../say'
import { callTikora, myTickets, type Data, type Ticket } from '../tikora'
import type { Skill } from './types'

/* ---------------- Lists ---------------- */

const isBug = (t: Ticket): boolean => /bug|defect/i.test(t.type)
const isHigh = (t: Ticket): boolean => /high|critical|urgent|blocker/i.test(t.priority)
const isCritical = (t: Ticket): boolean => /critical|urgent|blocker|highest/i.test(t.priority)
const isLate = (t: Ticket): boolean => !!t.due && t.due < isoDay('today')
const isFinished = (t: Ticket): boolean => /^(done|closed|completed|cancelled)/i.test(t.status)

interface Filter {
  test: (t: Ticket) => boolean
  name: Line
}
const STAGES: [string, RegExp, string][] = [
  ['PROGRESS', /progress/i, 'in progress'],
  ['CLIENT', /client/i, 'client review'],
  ['REVIEW', /review/i, 'review'],
  ['HOLD', /hold|tbd|block/i, 'hold'],
  ['BACKLOG', /backlog/i, 'backlog'],
  ['TODO', /to.?do|new|open|ready/i, 'to do'],
  ['APPROVED', /approved/i, 'approved'],
  ['DONE', /done|closed/i, 'done']
]

const filtersOf = (has: (...c: string[]) => boolean, text: string): Filter[] => {
  const out: Filter[] = []
  const add = (test: Filter['test'], name: Line): number => out.push({ test, name })
  if (
    has('LATE') ||
    (has('DUE') && /\b(nikal|nikli|nikle|gaya|gayi|passed|past|over)\b/.test(text))
  )
    add(isLate, line('due date nikle hue', 'ड्यू डेट निकले हुए', 'overdue'))
  else if (has('DUE')) {
    const today = isoDay('today')
    const until = /\b(hafte|hafta|week)\b/.test(text)
      ? isoOf(plusDays(new Date(), 7))
      : saidDates(text, 'future')[0]
    if (until)
      add(
        (t) => !!t.due && t.due >= (until === today ? '' : today) && t.due <= until,
        line(`${niceDate(until)} tak due`, `${niceDate(until)} तक ड्यू`, `due by ${niceDate(until)}`)
      )
    else add((t) => !!t.due, line('due date wale', 'ड्यू डेट वाले', 'with a due date'))
  }
  if (has('CRITICAL')) add(isCritical, same('critical'))
  else if (has('HIGH')) add(isHigh, line('high priority', 'हाई प्रायोरिटी', 'high priority'))
  else if (has('MEDIUM'))
    add((t) => /medium|normal/i.test(t.priority), line('medium', 'मीडियम', 'medium priority'))
  else if (has('LOW')) add((t) => /low/i.test(t.priority), line('low', 'लो', 'low priority'))
  if (has('BUG')) add(isBug, line('bug', 'बग', 'bug'))
  const stage = STAGES.find(([c]) => has(c))
  if (stage) add((t) => stage[1].test(t.status), same(stage[2]))
  else if (has('PENDING')) add((t) => !isFinished(t), line('pending', 'पेंडिंग', 'pending'))
  if (has('NEW')) {
    const from = isoOf(plusDays(new Date(), -3))
    add(
      (t) => t.updated.slice(0, 10) >= from && /new|open|to.?do|backlog/i.test(t.status),
      line('naye', 'नए', 'new')
    )
  }
  return out
}

const byImportance = (a: Ticket, b: Ticket): number => {
  const rank = (t: Ticket): number =>
    (isLate(t) ? 0 : 4) + (isCritical(t) ? 0 : isHigh(t) ? 1 : /medium/i.test(t.priority) ? 2 : 3)
  return rank(a) - rank(b) || (a.due ?? '9').localeCompare(b.due ?? '9')
}
const fullRow = (t: Ticket): string =>
  `${row(t)}${t.priority ? `  (${t.priority}${t.due ? `, due ${niceDate(t.due)}` : ''})` : ''}`

/** Says how many, the first three, and shows the rest. */
const tell = (list: Ticket[], names: Line[], where?: string): Answer => {
  const pick = (k: keyof Line): string => names.map((n) => n[k]).join(' ')
  const h = [where && `${where} me`, pick('hinglish')].filter(Boolean).join(' ')
  const d = [where && `${where} में`, pick('hindi')].filter(Boolean).join(' ')
  const e = pick('english')
  if (!list.length)
    return {
      line: line(
        `${h ? `${h} ` : ''}koi ticket nahi hai.`,
        `${d ? `${d} ` : ''}कोई टिकट नहीं है।`,
        `There are no ${e ? `${e} ` : ''}tickets${where ? ` in ${where}` : ''}.`
      )
    }
  const sorted = [...list].sort(byImportance)
  const top = [...new Set(sorted.map((t) => t.title))].slice(0, 3).join('. ')
  remember(sorted[0])
  const n = list.length
  return {
    line: line(
      `${h ? `${h} ` : ''}${n} ticket hain. ${n > 3 ? 'Pehle ye: ' : ''}${top}.`,
      `${d ? `${d} ` : ''}${n} टिकट हैं। ${n > 3 ? 'पहले ये: ' : ''}${top}।`,
      `${n} ${e ? `${e} ` : ''}ticket${n === 1 ? '' : 's'}${where ? ` in ${where}` : ''}. ${n > 3 ? 'First: ' : ''}${top}.`
    ),
    list: sorted.slice(0, 40).map(fullRow)
  }
}

const list: Skill = async (s) => {
  await learnProjects()
  const all = await myTickets(true)
  const filters = filtersOf(s.has, s.text)
  const project = s.names ? projectIn(s.names.split(' '), await projects()) : null
  const inside = (t: Ticket): boolean => !project || isIn(t, [project.key])
  const found = all.filter((t) => inside(t) && filters.every((f) => f.test(t)))
  const answer = tell(
    found,
    filters.map((f) => f.name),
    project ? callName(project.name) : undefined
  )
  if (!project) return answer
  talkAbout([project.key])
  if (found.length < 2) return answer
  // "Kaveri me kitne ticket hai" - "5" - "zero zero two": the number is enough.
  const which = askWhich(answer.line, [...found].sort(byImportance), showDetails, [project.key])
  return { ...which, list: answer.list }
}

const groups = (list: Ticket[]): { name: string; list: Ticket[] }[] => {
  const by = new Map<string, Ticket[]>()
  for (const t of list) by.set(t.project, [...(by.get(t.project) ?? []), t])
  return [...by]
    .map(([name, l]) => ({ name, list: l }))
    .sort((a, b) => b.list.length - a.list.length)
}
const groupRow = (g: { name: string; list: Ticket[] }): string => {
  const n = (f: (t: Ticket) => boolean, w: string): string =>
    g.list.some(f) ? `, ${g.list.filter(f).length} ${w}` : ''
  return `${g.name}: ${g.list.length}${n(isHigh, 'high')}${n(isBug, 'bugs')}${n(isLate, 'overdue')}`
}

const count: Skill = async (s) => {
  const known = await projects().catch((): Project[] => [])
  const filters = filtersOf(s.has, s.text)
  const all = (await myTickets(true)).filter((t) => filters.every((f) => f.test(t)))
  if (!all.length)
    return tell(
      all,
      filters.map((f) => f.name)
    )
  const by = groups(all)
  const name = (key: string): string =>
    callName(known.find((p) => p.key.toLowerCase() === key.toLowerCase())?.name ?? key)
  const top = by
    .slice(0, 5)
    .map((g) => `${name(g.name)} ${g.list.length}`)
    .join(', ')
  return {
    line: line(
      `${by.length} project me kul ${all.length} ticket hain. ${top}.`,
      `${by.length} प्रोजेक्ट में कुल ${all.length} टिकट हैं। ${top}।`,
      `${all.length} tickets in ${by.length} projects. ${top}.`
    ),
    list: by.map((g) => groupRow({ ...g, name: name(g.name) }))
  }
}

/* ---------------- One ticket ---------------- */

const commentRows = (d: Data): { who: string; when: string; body: string }[] =>
  ((d?.comments ?? []) as Data[]).map((c) => ({
    who: String(c.author ?? ''),
    when: niceDate(c.created),
    body: plain(c.body)
  }))

const readComments = (t: Ticket, d: Data): Answer => {
  const all = commentRows(d)
  if (!all.length)
    return {
      line: line(
        'Is ticket par koi comment nahi hai.',
        'इस टिकट पर कोई कमेंट नहीं है।',
        'This ticket has no comments.'
      )
    }
  const last = all.slice(-3)
  const say = (w: string): string =>
    last.map((c) => `${c.who} ${w}: ${short(c.body, 260)}`).join('. ')
  const n = all.length
  return {
    line: line(
      `${n} comment hain.${n > 3 ? ' Aakhri teen:' : ''} ${say('ne likha')}`,
      `${n} कमेंट हैं।${n > 3 ? ' आख़िरी तीन:' : ''} ${say('ने लिखा')}`,
      `${n} comment${n === 1 ? '' : 's'}.${n > 3 ? ' The last three:' : ''} ${say('wrote')}`
    ),
    list: [row(t), ...all.slice(-30).map((c) => `${c.who}, ${c.when}: ${c.body}`)]
  }
}

const showDetails = async (t: Ticket): Promise<Answer> => {
  const d = await callTikora('get_ticket', { key: t.key })
  const status = String(d?.status ?? t.status).replace(/_/g, ' ')
  const text = plain(d?.description)
  const due = niceDate(d?.dueDate ?? t.due)
  const who = String(d?.assignee ?? '')
  const comments = commentRows(d)
  remember({ ...t, status })
  const some = (k: string, v: unknown): string[] => (v ? [`${k}: ${String(v)}`] : [])
  const links = (l: Data[], k: string): string[] =>
    l?.length
      ? [`${k}: ${l.map((x) => `${x.type ?? ''} ${x.target ?? x.title ?? ''}`.trim()).join(', ')}`]
      : []
  const priority = String(d?.priority ?? t.priority)
  return {
    line: join(
      line(
        `${t.title}. Status ${status}, priority ${priority || 'nahi'}${who ? `, ${who} ke paas` : ', kisi ko assign nahi'}.`,
        `${t.title}। स्टेटस ${status}, प्रायोरिटी ${priority || 'नहीं'}${who ? `, ${who} के पास` : ', किसी को असाइन नहीं'}।`,
        `${t.title}. Status ${status}, priority ${priority || 'none'}, ${who ? `assigned to ${who}` : 'not assigned'}.`
      ),
      ...(due
        ? [
            isLate({ ...t, due: d?.dueDate ?? t.due })
              ? line(
                  `Due date ${due} thi, nikal chuki hai.`,
                  `ड्यू डेट ${due} थी, निकल चुकी है।`,
                  `It was due on ${due} and is late.`
                )
              : line(`Due date ${due}.`, `ड्यू डेट ${due}।`, `Due on ${due}.`)
          ]
        : []),
      ...(text ? [same(short(text, 420))] : []),
      ...(comments.length
        ? [
            line(
              `${comments.length} comment hain, padhu?`,
              `${comments.length} कमेंट हैं, पढ़ूँ?`,
              `It has ${comments.length} comments. Shall I read them?`
            )
          ]
        : [])
    ),
    list: [
      row({ ...t, status }),
      ...some('Type', d?.type),
      ...some('Project', d?.project),
      ...some('Reporter', d?.reporter),
      ...some('Created', niceDate(d?.created)),
      ...some('Due', due),
      ...some('Labels', (d?.labels ?? []).join(', ')),
      ...Object.entries((d?.fields ?? {}) as Record<string, string>).flatMap(([k, v]) =>
        some(k, v)
      ),
      ...some('Description', text.slice(0, 3000)),
      ...some('Files', ((d?.attachments ?? []) as Data[]).map((x) => x.name).join(', ')),
      ...links(d?.links, 'Links'),
      ...links(d?.mergeRequests, 'Merge requests'),
      ...some('Can move to', ((d?.transitions ?? []) as Data[]).map((x) => x.to).join(', ')),
      ...((d?.history ?? []) as Data[])
        .slice(-5)
        .map((x) => `${niceDate(x.time)} ${x.author ?? ''}: ${x.change ?? ''}`)
    ],
    ask: comments.length
      ? { kind: 'YES_NO', quiet: true, yes: async () => readComments(t, d) }
      : undefined
  }
}
const details: Skill = (s) => withTicket(s.ticket, showDetails)

const comments: Skill = (s) =>
  withTicket(s.ticket, async (t) => readComments(t, await callTikora('get_ticket', { key: t.key })))

/* ---------------- Changing one ticket ---------------- */

const estimateField: Field = {
  name: 'minutes',
  ask: line(
    'Kitne ghante lagenge? Estimate boliye.',
    'कितने घंटे लगेंगे? एस्टीमेट बोलिए।',
    'How many hours will it take?'
  ),
  read: readMinutes
}

const doAssign = async (
  t: Ticket,
  who: { user: string; name: string },
  hours?: number
): Promise<Answer> => {
  const me = who.user === 'me'
  try {
    return await write(
      'assign_ticket',
      { key: t.key, user: who.user, estimate_hours: hours },
      me
        ? line(
            `${t.title}: aapko assign kar du?`,
            `${t.title}: आपको असाइन कर दूँ?`,
            `${t.title}: assign it to you?`
          )
        : line(
            `${t.title}: ${who.name} ko assign kar du?`,
            `${t.title}: ${who.name} को असाइन कर दूँ?`,
            `${t.title}: assign it to ${who.name}?`
          )
    )
  } catch (e) {
    // VelocityX wants an estimate before anybody gets the ticket.
    if (hours || !/estimate/i.test((e as Error).message)) throw e
    return fill([estimateField], {}, (v) => doAssign(t, who, Number(v.minutes) / 60))
  }
}

const assign: Skill = (s) =>
  withTicket(s.ticket, async (t) => {
    const said =
      s.text.match(/(\S+(?: \S+)?) ko\b/)?.[1] ?? s.text.match(/\bto (\S+(?: \S+)?)/)?.[1] ?? ''
    const words = said.replace(/^\d+\s*/, '').trim()
    const known = words ? await person(words, t.project).catch(() => null) : null
    return fill(
      [
        {
          name: 'who',
          ask: line('Kise assign karu?', 'किसे असाइन करूँ?', 'Who shall I assign it to?'),
          read: (h) => person(spoken(h), t.project)
        }
      ],
      known ? { who: known } : {},
      (v) => doAssign(t, v.who as { user: string; name: string })
    )
  })

/** One field of a ticket: taken from the sentence, or asked. */
const setField =
  (
    field: Field,
    from: (text: string) => unknown,
    args: (v: unknown) => Record<string, unknown>,
    show: (v: unknown) => Line
  ): Skill =>
  (s) =>
    withTicket(s.ticket, async (t) => {
      const v = from(s.text)
      return fill([field], v ? { [field.name]: v } : {}, (all) => {
        const l = show(all[field.name])
        return write(
          'update_ticket',
          { key: t.key, ...args(all[field.name]) },
          line(
            `${t.title}: ${l.hinglish} kar du?`,
            `${t.title}: ${l.hindi} कर दूँ?`,
            `${t.title}: set ${l.english}?`
          )
        )
      })
    })

const priorityOf = (text: string): string | undefined =>
  PRIORITY.find(([p, re]) =>
    re.test(p === 'high' ? text.replace(/\bhai\b/g, '') : text.replace(/\b(lo|kaam)\b/g, ''))
  )?.[0]

const priority = setField(
  {
    name: 'priority',
    ask: line(
      'Kaunsi priority? Critical, high, medium ya low.',
      'कौन सी प्रायोरिटी? क्रिटिकल, हाई, मीडियम या लो।',
      'Which priority? Critical, high, medium or low.'
    ),
    read: choice(PRIORITY)
  },
  priorityOf,
  (v) => ({ priority: v }),
  (v) => line(`priority ${v}`, `प्रायोरिटी ${v}`, `the priority to ${v}`)
)
const due = setField(
  {
    name: 'due',
    ask: line('Kaunsi tareekh?', 'कौन सी तारीख़?', 'Which date?'),
    read: readDate('future')
  },
  (t) => saidDates(t, 'future')[0],
  (v) => ({ due_date: v }),
  (v) => line(`due date ${niceDate(v)}`, `ड्यू डेट ${niceDate(v)}`, `the due date to ${niceDate(v)}`)
)
const estimate = setField(
  estimateField,
  (t) => readMinutes({ en: t, hi: t, typed: true }),
  (v) => ({ estimate_hours: Number(v) / 60 }),
  (v) => {
    const d = duration(Number(v))
    return line(`estimate ${d.hinglish}`, `एस्टीमेट ${d.hindi}`, `the estimate to ${d.english}`)
  }
)
const title = setField(
  {
    name: 'title',
    ask: line('Naya title boliye.', 'नया टाइटल बोलिए।', 'Say the new title.'),
    read: readText
  },
  () => undefined,
  (v) => ({ title: v }),
  (v) => line(`title "${v}"`, `टाइटल "${v}"`, `the title to "${v}"`)
)
const description = setField(
  {
    name: 'text',
    ask: line('Description boliye.', 'डिस्क्रिप्शन बोलिए।', 'Say the description.'),
    read: readText
  },
  () => undefined,
  (v) => ({ description: v }),
  (v) =>
    line(
      `description "${short(String(v), 80)}"`,
      `डिस्क्रिप्शन "${short(String(v), 80)}"`,
      `the description to "${short(String(v), 80)}"`
    )
)

/** Changes that need nothing but the ticket. */
const simple =
  (tool: string, ask: (t: Ticket) => Line): Skill =>
  (s) =>
    withTicket(s.ticket, (t) => write(tool, { key: t.key }, ask(t)))

const label: Skill = (s) =>
  withTicket(s.ticket, (t) =>
    fill(
      [
        { name: 'label', ask: line('Kaunsa label?', 'कौन सा लेबल?', 'Which label?'), read: readText }
      ],
      {},
      async (v) => {
        const d = await callTikora('get_ticket', { key: t.key })
        const now = ((d?.labels ?? []) as unknown[]).map(String)
        return write(
          'update_ticket',
          { key: t.key, labels: [...new Set([...now, String(v.label)])] },
          line(
            `Label "${v.label}" laga du?`,
            `लेबल "${v.label}" लगा दूँ?`,
            `Add the label "${v.label}"?`
          )
        )
      }
    )
  )

/** Two tickets in one command: "CLMA 2 ko CLMA 5 se link karo". */
const other =
  (make: (a: Ticket, b: Ticket) => Promise<Answer>): Skill =>
  (s) =>
    withTicket(s.ticket, (a) => {
      const all = [...s.text.matchAll(/\b([a-z]{2,8})[ -]?(\d{1,5})\b/g)]
      const next = (ref: { prefix?: string; number?: number; words?: string }): Promise<Answer> =>
        withTicket(ref, async (b) => {
          remember(a)
          return make(a, b)
        })
      if (all.length > 1) return next({ prefix: all[1][1], number: Number(all[1][2]) })
      return fill(
        [
          {
            name: 'other',
            ask: line('Doosra ticket kaunsa?', 'दूसरा टिकट कौन सा?', 'Which other ticket?'),
            read: spoken
          }
        ],
        {},
        (v) => {
          const m = String(v.other).match(/\b([a-z]{2,8})[ -]?(\d{1,5})\b/)
          return next(m ? { prefix: m[1], number: Number(m[2]) } : { words: String(v.other) })
        }
      )
    })
const link = other((a, b) =>
  write(
    'link_ticket',
    { key: a.key, link_type: 'relates to', other: b.key },
    line(
      `${a.key} ko ${b.key} se jod du?`,
      `${a.key} को ${b.key} से जोड़ दूँ?`,
      `Link ${a.key} to ${b.key}?`
    ),
    undefined,
    [row(a), row(b)]
  )
)
const block = other((a, b) =>
  write(
    'add_dependency',
    { key: a.key, other: b.key, type: 'is_blocked_by' },
    line(
      `${a.key} ko ${b.key} ki wajah se blocked likh du?`,
      `${a.key} को ${b.key} की वजह से ब्लॉक्ड लिख दूँ?`,
      `Mark ${a.key} as blocked by ${b.key}?`
    ),
    undefined,
    [row(a), row(b)]
  )
)

const subtask: Skill = (s) =>
  withTicket(s.ticket, (t) =>
    fill(
      [
        {
          name: 'title',
          ask: line(
            'Sub-task ka naam boliye.',
            'सब-टास्क का नाम बोलिए।',
            'Say the name of the sub-task.'
          ),
          read: readText
        }
      ],
      {},
      (v) =>
        write(
          'add_subtask',
          { key: t.key, title: v.title },
          line(
            `${t.key} me sub-task "${v.title}" bana du?`,
            `${t.key} में सब-टास्क "${v.title}" बना दूँ?`,
            `Add the sub-task "${v.title}" to ${t.key}?`
          )
        )
    )
  )

const attach: Skill = (s) =>
  withTicket(s.ticket, (t) =>
    fill(
      [
        {
          name: 'file',
          ask: line(
            'Kaunsi file? Naam boliye.',
            'कौन सी फ़ाइल? नाम बोलिए।',
            'Which file? Say its name.'
          ),
          read: async (h) => (await findPath(spoken(h), 'file', s.settings.roots))?.path
        }
      ],
      {},
      (v) =>
        write(
          'add_attachment',
          { key: t.key, path: v.file },
          line(
            `${t.key} me ye file laga du?`,
            `${t.key} में यह फ़ाइल लगा दूँ?`,
            `Attach this file to ${t.key}?`
          ),
          undefined,
          [String(v.file)]
        )
    )
  )

const effort: Skill = (s) =>
  withTicket(s.ticket, (t) => {
    const m = readMinutes({ en: s.text, hi: s.text, typed: true })
    return fill([estimateField], m ? { minutes: m } : {}, (v) => {
      const d = duration(Number(v.minutes))
      return write(
        'log_effort',
        { key: t.key, hours: Number(v.minutes) / 60 },
        line(
          `${t.key} par effort ${d.hinglish} likh du?`,
          `${t.key} पर एफ़र्ट ${d.hindi} लिख दूँ?`,
          `Log ${d.english} of effort on ${t.key}?`
        )
      )
    })
  })

/* ---------------- Many tickets, new tickets ---------------- */

const bulkMove: Skill = async (s) => {
  const stages = s.tokens.flatMap((t) => STAGES.filter(([c]) => c === t.c))
  const to = stages[stages.length - 1]
  const from = stages.length > 1 ? stages[0] : null
  const filters = filtersOf((...c) => !STAGES.some(([x]) => c.includes(x)) && s.has(...c), s.text)
  const found = (await myTickets(true)).filter(
    (t) =>
      (!from || from[1].test(t.status)) && !to[1].test(t.status) && filters.every((f) => f.test(t))
  )
  if (!found.length || (!from && !filters.length)) return tell(found, from ? [same(from[2])] : [])
  // Tikora takes 50 tickets in one go.
  const items = found.slice(0, 50).map((t) => ({ key: t.key, status: to[2] }))
  return change(
    'batch_tickets',
    { items },
    () => ({
      line: line(
        `${items.length} ticket ${to[2]} me daal du?`,
        `${items.length} टिकट ${to[2]} में डाल दूँ?`,
        `Move ${items.length} tickets to ${to[2]}?`
      ),
      list: found.slice(0, 50).map((t) => `${row(t)}  ->  ${to[2]}`)
    }),
    (r) => ({ line: line('Ho gaya.', 'हो गया।', 'Done.'), list: previewRows(r).slice(0, 20) })
  )
}

const TYPES: [string, RegExp][] = [
  ['Bug', /\b(bug|bugs|bag|bags|defect|galti|error)\b/],
  ['Improvement', /\b(improvement|sudhar|imprument|enhancement)\b/],
  ['Task', /\b(task|taask|task|tasks|kaam|feature|normal)\b/]
]

const create: Skill = async (s) => {
  const known = await projects()
  const project = s.names ? projectIn(s.names.split(' '), known) : null
  const type = TYPES.find(([, re]) => re.test(s.text))?.[0]
  const p = (v: Record<string, unknown>): Project => v.project as Project
  const fields: Field[] = [
    projectField(known),
    {
      name: 'type',
      ask: line('Bug hai ya task?', 'बग है या टास्क?', 'Is it a bug or a task?'),
      read: choice(TYPES)
    },
    {
      name: 'title',
      ask: line('Ticket ka title boliye.', 'टिकट का टाइटल बोलिए।', 'Say the title of the ticket.'),
      read: readText
    },
    {
      name: 'description',
      optional: true,
      ask: line(
        'Description boliye, ya "nahi" boliye.',
        'डिस्क्रिप्शन बोलिए, या "नहीं" बोलिए।',
        'Say the description, or say "no".'
      ),
      read: readText
    },
    {
      name: 'priority',
      optional: true,
      ask: line(
        'Priority? Critical, high, medium ya low.',
        'प्रायोरिटी? क्रिटिकल, हाई, मीडियम या लो।',
        'Which priority? Critical, high, medium or low.'
      ),
      read: choice(PRIORITY)
    },
    {
      name: 'who',
      optional: true,
      ask: line(
        'Kise assign karu? Naam boliye, "mujhe" ya "kisi ko nahi".',
        'किसे असाइन करूँ? नाम बोलिए, "मुझे" या "किसी को नहीं"।',
        'Who gets it? Say a name, "me" or "no".'
      ),
      read: async (h, v) =>
        /\b(kisi ko nahi|nobody|koi nahi)\b/.test(spoken(h))
          ? 'NOBODY'
          : person(spoken(h), p(v).key, p(v).profile)
    }
  ]
  const make = (v: Record<string, unknown>): Promise<Answer> => {
    const who = v.who && v.who !== 'NOBODY' ? (v.who as { user: string; name: string }) : null
    if (who && !v.minutes) return fill([estimateField], v, make)
    const args = {
      targets: [{ profile: p(v).profile, project: p(v).key }],
      type: v.type,
      title: v.title,
      description: String(v.description ?? v.title),
      ...(v.priority ? { priority: v.priority } : {}),
      ...(who ? { assignee: who.user, estimate_hours: Number(v.minutes) / 60 } : {})
    }
    return change(
      'create_ticket',
      args,
      (d) => {
        const twins = ((d?.create_in ?? []) as Data[]).flatMap((x) => x.possible_duplicates ?? [])
        return {
          line: line(
            `${p(v).name} me ${v.type} "${v.title}" bana du?${twins.length ? ' Milte julte ticket neeche hain.' : ''}`,
            `${p(v).name} में ${v.type} "${v.title}" बना दूँ?${twins.length ? ' मिलते जुलते टिकट नीचे हैं।' : ''}`,
            `Create the ${v.type} "${v.title}" in ${p(v).name}?${twins.length ? ' Similar tickets are shown below.' : ''}`
          ),
          list: [
            `Description: ${args.description}`,
            `Priority: ${v.priority ?? 'default'}`,
            `Assignee: ${who?.name ?? 'nobody'}`,
            ...twins.map((x: string) => `Similar: ${x}`)
          ]
        }
      },
      (r) => {
        const made = ((r?.created ?? []) as Data[])[0]
        if (!made?.ok) throw new Error(String(made?.error ?? 'The ticket was not created.'))
        remember({
          key: String(made.key),
          title: String(v.title),
          status: '',
          priority: String(v.priority ?? ''),
          type: String(v.type),
          project: p(v).key,
          due: null,
          updated: isoDay('today')
        })
        return {
          line: line(
            `Ticket ban gaya, number ${made.key}.`,
            `टिकट बन गया, नंबर ${made.key}।`,
            `The ticket is created: ${made.key}.`
          ),
          list: [`${made.key}  ${v.title}`, ...(made.warnings ?? [])]
        }
      }
    )
  }
  return fill(fields, { ...(project ? { project } : {}), ...(type ? { type } : {}) }, make)
}

const search: Skill = async (s) => {
  const words = s.names.replace(/\b(wala|wale|wali|vala|vale)\b/g, '').trim()
  return fill(
    [
      {
        name: 'text',
        ask: line('Kya dhundhu?', 'क्या ढूँढूँ?', 'What shall I look for?'),
        read: readText
      }
    ],
    words ? { text: words } : {},
    async (v) => {
      const d = await callTikora('search_tickets', { text: v.text })
      return tell(((d?.tickets ?? []) as Data[]).map(asTicket), [])
    }
  )
}

export const asTicket = (t: Data): Ticket => ({
  key: String(t.key),
  title: String(t.title ?? ''),
  status: String(t.status ?? '').replace(/_/g, ' '),
  priority: String(t.priority ?? ''),
  type: String(t.type ?? ''),
  project: String(t.project ?? ''),
  due: t.due ?? null,
  updated: String(t.updated ?? '')
})

const created: Skill = async () => {
  const d = await callTikora('my_created_tickets')
  const rows = (Object.values(d ?? {}).find((x) => Array.isArray(x)) ?? []) as Data[]
  return {
    line: line(
      `Aapne Tikora se ${rows.length} ticket banaye hain.`,
      `आपने टिकोरा से ${rows.length} टिकट बनाए हैं।`,
      `You created ${rows.length} tickets with Tikora.`
    ),
    list: rows
      .slice(0, 30)
      .map((t) =>
        typeof t === 'string'
          ? t
          : [t.key, t.status && `[${t.status}]`, t.title, t.assignee && `(${t.assignee})`]
              .filter(Boolean)
              .join('  ')
      )
  }
}

/* ---------------- The team (leads and managers) ---------------- */

const team: Skill = async (s) => {
  const known = (await projects()).filter((p) => p.system === 'VELOCITYX')
  const project = s.names ? projectIn(s.names.split(' '), known) : null
  return fill([projectField(known)], project ? { project } : {}, async (v) => {
    const p = v.project as Project
    const d = await callTikora('project_tickets', { project: p.key, profile: p.profile })
    const rows = (d?.tickets ?? []) as Data[]
    const who = bestMatch(s.names, (d?.people ?? []) as Data[], (x) => String(x.name), 0.82)
    const filters = filtersOf(s.has, s.text)
    const open = rows
      .map((x) => ({
        t: { ...asTicket(x), project: p.key },
        who: String(x.assignee ?? ''),
        id: x.assigneeId
      }))
      .filter(
        (x) => !isFinished(x.t) && (!who || x.id === who.id) && filters.every((f) => f.test(x.t))
      )
    const by = new Map<string, number>()
    for (const x of open) by.set(x.who || 'Unassigned', (by.get(x.who || 'Unassigned') ?? 0) + 1)
    const people = [...by]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([n, c]) => `${n} ${c}`)
      .join(', ')
    const a = tell(
      open.map((x) => x.t),
      filters.map((f) => f.name),
      who ? String(who.name) : callName(p.name)
    )
    return {
      ...a,
      line:
        who || !open.length
          ? a.line
          : line(
              `${callName(p.name)} me ${open.length} khule ticket hain. ${people}.`,
              `${callName(p.name)} में ${open.length} खुले टिकट हैं। ${people}।`,
              `${callName(p.name)} has ${open.length} open tickets. ${people}.`
            ),
      list: open
        .sort((x, y) => byImportance(x.t, y.t))
        .slice(0, 60)
        .map((x) => `${fullRow(x.t)}  ${x.who || 'Unassigned'}`)
    }
  })
}

const members: Skill = async (s) => {
  const known = await projects()
  const project = s.names ? projectIn(s.names.split(' '), known) : null
  return fill([projectField(known)], project ? { project } : {}, async (v) => {
    const p = v.project as Project
    const d = await callTikora('list_members', { project: p.key, profile: p.profile })
    const list = (d?.members ?? []) as Data[]
    return {
      line: line(
        `${p.name} me ${list.length} log hain: ${list
          .slice(0, 8)
          .map((m) => m.name)
          .join(', ')}.`,
        `${p.name} में ${list.length} लोग हैं: ${list
          .slice(0, 8)
          .map((m) => m.name)
          .join(', ')}।`,
        `${p.name} has ${list.length} people: ${list
          .slice(0, 8)
          .map((m) => m.name)
          .join(', ')}.`
      ),
      list: list.map((m) => `${m.name}  ${m.role ?? ''}`)
    }
  })
}

const ROLES: [string, RegExp][] = [
  ['tech_lead', /\b(lead|leed|lid)\b/],
  ['qa', /\b(qa|tester|testar|testing)\b/],
  ['project_manager', /\b(manager|mainejar|menejar)\b/],
  ['developer', /\b(developer|devlapar|devlopar|develapar|engineer)\b/]
]
const changeMembers =
  (add: boolean): Skill =>
  async (s) => {
    const known = await projects()
    const project = s.names ? projectIn(s.names.split(' '), known) : null
    return fill(
      [
        projectField(known),
        { name: 'who', ask: line('Kiska naam?', 'किसका नाम?', 'Whose name?'), read: readText },
        ...(add
          ? [
              {
                name: 'role',
                ask: line(
                  'Role kya hoga? Developer, tester ya lead.',
                  'रोल क्या होगा? डेवलपर, टेस्टर या लीड।',
                  'Which role? Developer, tester or lead.'
                ),
                read: choice(ROLES)
              }
            ]
          : [])
      ],
      project ? { project } : {},
      async (v) => {
        const p = v.project as Project
        const who = add ? null : await person(normalise(String(v.who)), p.key, p.profile)
        const name = who?.name ?? String(v.who)
        return write(
          'update_members',
          {
            project: p.key,
            profile: p.profile,
            ...(add ? { add: [{ user: name, role: v.role }] } : { remove: [name] })
          },
          add
            ? line(
                `${name} ko ${p.name} me jod du?`,
                `${name} को ${p.name} में जोड़ दूँ?`,
                `Add ${name} to ${p.name}?`
              )
            : line(
                `${name} ko ${p.name} se hata du?`,
                `${name} को ${p.name} से हटा दूँ?`,
                `Remove ${name} from ${p.name}?`
              )
        )
      }
    )
  }

/* ---------------- Sprints and merge requests ---------------- */

const withProject = async (
  s: Parameters<Skill>[0],
  then: (p: Project) => Promise<Answer>
): Promise<Answer> => {
  const known = (await projects()).filter((p) => p.system === 'VELOCITYX')
  const project = s.names ? projectIn(s.names.split(' '), known) : null
  return fill([projectField(known)], project ? { project } : {}, (v) => then(v.project as Project))
}

const sprints: Skill = (s) =>
  withProject(s, async (p) => {
    const d = await callTikora('list_sprints', { project: p.key, profile: p.profile })
    const rows = (Array.isArray(d) ? d : ((d?.items ?? d?.sprints ?? []) as Data[])) as Data[]
    const active = rows.find((x) => /active|running|progress/i.test(String(x.status)))
    const end = niceDate(active?.end_date ?? active?.endDate)
    return {
      line: active
        ? line(
            `${p.name} me abhi ${active.name} chal raha hai${end ? `, ${end} tak` : ''}.`,
            `${p.name} में अभी ${active.name} चल रहा है${end ? `, ${end} तक` : ''}।`,
            `${p.name} is in ${active.name}${end ? ` until ${end}` : ''}.`
          )
        : line(
            `${p.name} me koi sprint chalu nahi hai.`,
            `${p.name} में कोई स्प्रिंट चालू नहीं है।`,
            `${p.name} has no active sprint.`
          ),
      list: rows.map(
        (x) =>
          `${x.name}  [${x.status}]  ${niceDate(x.start_date ?? x.startDate)} - ${niceDate(x.end_date ?? x.endDate)}`
      )
    }
  })

const sprintMove: Skill = (s) =>
  withTicket(s.ticket, async (t) => {
    const d = await callTikora('list_sprints', { project: t.project })
    const rows = (Array.isArray(d) ? d : ((d?.items ?? d?.sprints ?? []) as Data[])) as Data[]
    const open = [
      ...rows
        .filter((x) => !/complete|closed|done/i.test(String(x.status)))
        .map((x) => String(x.name)),
      'backlog'
    ]
    return fill(
      [
        {
          name: 'sprint',
          ask: line('Kaunse sprint me?', 'कौन से स्प्रिंट में?', 'Into which sprint?'),
          list: () => numbered(open),
          read: (h) => pickFrom(h, open, (x) => x)
        }
      ],
      {},
      (v) =>
        write(
          'move_to_sprint',
          { project: t.project, ticket_keys: [t.key], sprint: v.sprint },
          line(
            `${t.key} ko ${v.sprint} me daal du?`,
            `${t.key} को ${v.sprint} में डाल दूँ?`,
            `Move ${t.key} to ${v.sprint}?`
          )
        )
    )
  })

const mergeRows = async (p: Project): Promise<Data[]> => {
  const d = await callTikora('list_merge_requests', { project: p.key, profile: p.profile })
  const m = d?.merge_requests
  return Array.isArray(m) ? m : ((m?.items ?? []) as Data[])
}
const isOpenMerge = (m: Data): boolean => !/merged|closed|reverted/i.test(String(m.status))
const mergeRow = (m: Data): string =>
  `${m.mr_key}  [${m.status_label ?? m.status}]  ${m.title}${m.author?.name ? `  (${m.author.name})` : ''}`

const mergeList: Skill = (s) =>
  withProject(s, async (p) => {
    const open = (await mergeRows(p)).filter(isOpenMerge)
    return {
      line: open.length
        ? line(
            `${p.name} me ${open.length} khuli merge request hain. Pehli: ${open[0].title}.`,
            `${p.name} में ${open.length} खुली मर्ज रिक्वेस्ट हैं। पहली: ${open[0].title}।`,
            `${p.name} has ${open.length} open merge requests. First: ${open[0].title}.`
          )
        : line(
            `${p.name} me koi khuli merge request nahi hai.`,
            `${p.name} में कोई खुली मर्ज रिक्वेस्ट नहीं है।`,
            `${p.name} has no open merge requests.`
          ),
      list: open.map(mergeRow)
    }
  })

const MERGE_ACTIONS: [string, RegExp, Line][] = [
  ['reject', /\b(reject|rijekt|rejekt)\b/, line('reject', 'रिजेक्ट', 'reject')],
  ['approve', /\b(approve|approved|apruv)\b/, line('approve', 'अप्रूव', 'approve')],
  ['start_review', /\breview\b/, line('review shuru', 'रिव्यू शुरू', 'start the review of')],
  ['submit', /\b(submit|sabmit|bhejo)\b/, line('submit', 'सबमिट', 'submit')],
  ['claim', /\b(claim|klem)\b/, line('claim', 'क्लेम', 'claim')],
  ['close', /\b(close|klos|band)\b/, line('close', 'क्लोज़', 'close')],
  ['merge', /\bmerge (karo|kar|kardo)\b/, line('merge', 'मर्ज', 'merge')]
]
const mergeAction: Skill = (s) =>
  withProject(s, async (p) => {
    const open = (await mergeRows(p)).filter(isOpenMerge).slice(0, 15)
    const act = MERGE_ACTIONS.find(([, re]) => re.test(s.text)) ?? MERGE_ACTIONS[1]
    if (!open.length) return mergeList(s)
    return fill(
      [
        {
          name: 'mr',
          ask: line('Kaunsi merge request?', 'कौन सी मर्ज रिक्वेस्ट?', 'Which merge request?'),
          list: () => numbered(open.map(mergeRow)),
          read: (h) => pickFrom(h, open, (m) => String(m.title))
        },
        ...(act[0] === 'reject' || act[0] === 'close'
          ? [
              {
                name: 'note',
                ask: line('Wajah boliye.', 'वजह बोलिए।', 'Say the reason.'),
                read: readText
              }
            ]
          : [])
      ],
      open.length === 1 ? { mr: open[0] } : {},
      (v) => {
        const m = v.mr as Data
        return write(
          'merge_request_action',
          { mr_key: m.mr_key, action: act[0], note: v.note, profile: p.profile },
          line(
            `${m.title}: ${act[2].hinglish} kar du?`,
            `${m.title}: ${act[2].hindi} कर दूँ?`,
            `${act[2].english} "${m.title}"?`
          )
        )
      }
    )
  })

const mergeCreate: Skill = (s) =>
  withTicket(s.ticket, (t) =>
    fill(
      [
        {
          name: 'title',
          ask: line(
            'Merge request ka title boliye, ya "nahi" to ticket ka title lunga.',
            'मर्ज रिक्वेस्ट का टाइटल बोलिए, या "नहीं" तो टिकट का टाइटल लूँगा।',
            'Say the title, or "no" to use the title of the ticket.'
          ),
          optional: true,
          read: readText
        }
      ],
      {},
      (v) =>
        write(
          'create_merge_request',
          { project: t.project, title: v.title ?? t.title, ticket_keys: [t.key] },
          line(
            `${t.key} ki merge request draft bana du?`,
            `${t.key} की मर्ज रिक्वेस्ट ड्राफ़्ट बना दूँ?`,
            `Create a draft merge request for ${t.key}?`
          )
        )
    )
  )

/* ---------------- CodeSentinel results as tickets ---------------- */

const lastScanId = async (): Promise<{ id: string; name: string } | null> => {
  const path = scanned.path
  if (!path) return null
  const d = await callTikora('codesentinel_findings', { path, limit: 1 })
  return d?.scan_id ? { id: String(d.scan_id), name: path.split(/[\\/]/).pop() ?? path } : null
}
/** The folder of the last scan, set by the scan command. */
export const scanned: { path: string | null } = { path: null }
const noScan: Answer = {
  line: line(
    'Pehle kisi folder ka scan karwaiye.',
    'पहले किसी फ़ोल्डर का स्कैन करवाइए।',
    'Please scan a folder first.'
  )
}

const scanTickets: Skill = async () => {
  const scan = await lastScanId()
  if (!scan) return noScan
  return change(
    'codesentinel_raise_tickets',
    { scan_id: scan.id },
    (p) => ({
      line: line(
        `${scan.name} ki kamzoriyon ke ticket bana du?`,
        `${scan.name} की कमज़ोरियों के टिकट बना दूँ?`,
        `Create tickets for the findings of ${scan.name}?`
      ),
      list: previewRows(p)
    }),
    (r) =>
      r?.nothing_to_raise || r?.needs_folder_setup
        ? {
            line: r.nothing_to_raise
              ? line(
                  'High ya critical kuchh nahi hai, ticket ki zarurat nahi.',
                  'हाई या क्रिटिकल कुछ नहीं है, टिकट की ज़रूरत नहीं।',
                  'Nothing high or critical, so no ticket is needed.'
                )
              : line(
                  'Is folder ka project "Project folders" page me chun lijiye.',
                  'इस फ़ोल्डर का प्रोजेक्ट "Project folders" पेज में चुन लीजिए।',
                  'Please choose the project of this folder on the "Project folders" page.'
                )
          }
        : {
            line: line('Ticket ban gaye.', 'टिकट बन गए।', 'The tickets are created.'),
            list: previewRows(r)
          }
  )
}
const scanToTicket: Skill = (s) =>
  withTicket(s.ticket, async (t) => {
    const scan = await lastScanId()
    if (!scan) return noScan
    return write(
      'codesentinel_report_to_ticket',
      { scan_id: scan.id, key: t.key },
      line(
        `Scan ka result ${t.key} par comment kar du?`,
        `स्कैन का रिज़ल्ट ${t.key} पर कमेंट कर दूँ?`,
        `Post the scan result on ${t.key}?`
      )
    )
  })
const scanSchedule: Skill = async (s) => {
  const weekly = /\b(weekly|hafte|hafta|week)\b/.test(s.text)
  return fill(
    [
      {
        name: 'folder',
        ask: line('Kis folder ka?', 'किस फ़ोल्डर का?', 'Which folder?'),
        read: async (h) => (await findPath(spoken(h), 'folder', s.settings.roots))?.path
      }
    ],
    scanned.path ? { folder: scanned.path } : {},
    async (v) => ({
      line: weekly
        ? line(
            'Har hafte 13:00 baje iska scan karu?',
            'हर हफ़्ते 13:00 बजे इसका स्कैन करूँ?',
            'Scan it every week at 13:00?'
          )
        : line(
            'Roz 13:00 baje iska scan karu?',
            'रोज़ 13:00 बजे इसका स्कैन करूँ?',
            'Scan it every day at 13:00?'
          ),
      list: [String(v.folder)],
      ask: {
        kind: 'YES_NO',
        yes: async () => {
          await commit('codesentinel_settings', {
            folder: v.folder,
            schedule: weekly ? 'WEEKLY' : 'DAILY',
            time: '13:00'
          })
          return { line: line('Theek hai, set ho gaya.', 'ठीक है, सेट हो गया।', 'Okay, it is set.') }
        }
      }
    })
  )
}

export const ticketFacts = {
  isBug,
  isHigh,
  isLate,
  isCritical,
  groups,
  groupRow,
  fullRow,
  byImportance
}

export const ticketSkills: Record<string, Skill> = {
  TICKETS: list,
  COUNT: count,
  DETAILS: details,
  COMMENTS: comments,
  ASSIGN: assign,
  PRIORITY: priority,
  DUE: due,
  ESTIMATE: estimate,
  TITLE: title,
  DETAILS_SET: description,
  LABEL: label,
  LINK: link,
  BLOCK: block,
  SUBTASK: subtask,
  ATTACH: attach,
  EFFORT: effort,
  CLAIM: simple('claim_ticket', (t) =>
    line(
      `${t.title}: aapke naam kar du?`,
      `${t.title}: आपके नाम कर दूँ?`,
      `${t.title}: take it for you?`
    )
  ),
  RESTORE: simple('restore_ticket', (t) =>
    line(`${t.key} wapas le aau?`, `${t.key} वापस ले आऊँ?`, `Restore ${t.key}?`)
  ),
  CHANGE_REQUEST: simple('convert_to_change_request', (t) =>
    line(
      `${t.key} ko change request bana du?`,
      `${t.key} को चेंज रिक्वेस्ट बना दूँ?`,
      `Turn ${t.key} into a change request?`
    )
  ),
  BULK_MOVE: bulkMove,
  TICKET_NEW: create,
  TICKET_SEARCH: search,
  CREATED: created,
  TEAM_TICKETS: team,
  MEMBERS: members,
  MEMBER_ADD: changeMembers(true),
  MEMBER_REMOVE: changeMembers(false),
  SPRINTS: sprints,
  SPRINT_MOVE: sprintMove,
  MERGE_LIST: mergeList,
  MERGE_ACTION: mergeAction,
  MERGE_CREATE: mergeCreate,
  SCAN_TICKETS: scanTickets,
  SCAN_TO_TICKET: scanToTicket,
  SCAN_SCHEDULE: scanSchedule
}
