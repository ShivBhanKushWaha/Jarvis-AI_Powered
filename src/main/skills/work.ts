import { clock, commit, isoDay, withTicket, type Answer } from '../core'
import {
  fill,
  niceDate,
  numbered,
  pickFrom,
  plain,
  projectField,
  projectIn,
  projects,
  readDate,
  readMinutes,
  readText,
  readTime,
  rowsOf,
  same,
  short,
  spoken,
  write,
  writeAll,
  type Field,
  type Project
} from '../forms'
import { normalise } from '../nlu/parse'
import { bestMatch } from '../nlu/similar'
import { isoOf, plusDays, saidDates, saidTimes } from '../nlu/when'
import { duration, join, line, type Line } from '../say'
import { callTikora, myTickets, type Data } from '../tikora'
import { ticketFacts } from './tickets'
import type { Said, Skill } from './types'

const typed = (text: string): { en: string; hi: string; typed: true } => ({
  en: text,
  hi: text,
  typed: true
})
/** The day a sentence is about; today when none is named. */
const dayOf = (s: Said): string => saidDates(s.text, 'past')[0] ?? isoDay('today')
const time = (m: number): Line => duration(Math.round(m))
const day10 = (v: unknown): string => String(v ?? '').slice(0, 10)
const hm = (v: unknown): string => {
  const t = String(v ?? '')
  if (/^\d\d:\d\d/.test(t)) return t.slice(0, 5)
  const d = new Date(t)
  return v && !Number.isNaN(d.getTime()) ? clock(d) : ''
}

/* ---------------- Timesheet ---------------- */

const checkRows = (d: Data): string[] => ((d?.issues ?? []) as Data[]).map((i) => String(i.text))

const sheetCheck: Skill = async (s) => {
  const date = dayOf(s)
  const d = await callTikora('check_timesheet_day', { date })
  const issues = checkRows(d)
  const t = time(Number(d?.logged ?? 0))
  return {
    line: issues.length
      ? line(
          `Timesheet me ${t.hinglish} likha hai. ${issues.length} baat dekhne wali hai.`,
          `टाइमशीट में ${t.hindi} लिखा है। ${issues.length} बात देखने वाली है।`,
          `${t.english} is logged. ${issues.length} thing${issues.length === 1 ? '' : 's'} to look at.`
        )
      : line(
          `Timesheet sahi hai, ${t.hinglish} likha hai. Submit karna ho to boliye.`,
          `टाइमशीट सही है, ${t.hindi} लिखा है। सबमिट करना हो तो बोलिए।`,
          `The timesheet looks right, ${t.english} is logged. Say "submit" to send it.`
        ),
    list: [niceDate(date), ...issues]
  }
}

const sheetSubmit: Skill = async (s) => {
  const date = dayOf(s)
  const check = await callTikora('check_timesheet_day', { date }).catch(() => null)
  const issues = checkRows(check)
  return write(
    'submit_timesheet',
    { date },
    join(
      ...(issues.length
        ? [
            line(
              `Dhyan dijiye, ${issues.length} baat dekhne wali hai.`,
              `ध्यान दीजिए, ${issues.length} बात देखने वाली है।`,
              `Careful, there ${issues.length === 1 ? 'is 1 thing' : `are ${issues.length} things`} to look at.`
            )
          ]
        : []),
      line(
        `${niceDate(date)} ki timesheet submit kar du? Baad me badal nahi payenge.`,
        `${niceDate(date)} की टाइमशीट सबमिट कर दूँ? बाद में बदल नहीं पाएँगे।`,
        `Submit the timesheet of ${niceDate(date)}? It cannot be changed afterwards.`
      )
    ),
    line('Timesheet submit ho gayi.', 'टाइमशीट सबमिट हो गई।', 'The timesheet is submitted.'),
    issues.length ? issues : undefined
  )
}
const sheetSubmitWeek: Skill = (s) =>
  write(
    'timesheet_week',
    { action: 'submit', date: dayOf(s) },
    line(
      'Poore hafte ki timesheet submit kar du?',
      'पूरे हफ़्ते की टाइमशीट सबमिट कर दूँ?',
      'Submit the timesheet of the whole week?'
    )
  )

const sheetWeek: Skill = async (s) => {
  const base = new Date(`${dayOf(s)}T00:00:00`)
  if (/\b(pichle|pichhle|last)\b/.test(s.text)) base.setDate(base.getDate() - 7)
  const monday = plusDays(base, -((base.getDay() + 6) % 7))
  const today = isoDay('today')
  const days = Array.from({ length: 7 }, (_, i) => isoOf(plusDays(monday, i))).filter(
    (d) => d <= today
  )
  const all = await Promise.all(
    days.map(async (date) => {
      const d = await callTikora('my_timesheet', { date })
      const entries = (d?.timesheet?.entries ?? []) as Data[]
      return {
        date,
        minutes: entries.reduce((n, e) => n + Number(e.duration_minutes ?? 0), 0),
        status: String(d?.timesheet?.day?.status ?? '')
      }
    })
  )
  const t = time(all.reduce((n, d) => n + d.minutes, 0))
  return {
    line: line(
      `Is hafte ${t.hinglish} likha hai.`,
      `इस हफ़्ते ${t.hindi} लिखा है।`,
      `${t.english} is logged for the week.`
    ),
    list: all.map(
      (d) => `${niceDate(d.date)}: ${time(d.minutes).english}${d.status ? `  [${d.status}]` : ''}`
    )
  }
}

const sheetDelete: Skill = async (s) => {
  const date = dayOf(s)
  const d = await callTikora('my_timesheet', { date })
  const entries = ((d?.timesheet?.entries ?? []) as Data[]).filter((e) => e.id)
  if (!entries.length)
    return { line: line('Timesheet khaali hai.', 'टाइमशीट ख़ाली है।', 'The timesheet is empty.') }
  const name = (e: Data): string =>
    `${e.ticket_key ?? e.title ?? e.category_name ?? 'Entry'}: ${time(Number(e.duration_minutes ?? 0)).english}`
  return fill(
    [
      {
        name: 'entry',
        ask: line('Kaunsi entry hatau?', 'कौन सी एंट्री हटाऊँ?', 'Which entry shall I delete?'),
        list: () => numbered(entries.map(name)),
        read: (h) => pickFrom(h, entries, name)
      }
    ],
    {},
    (v) =>
      write(
        'edit_time_entry',
        { entry_id: String((v.entry as Data).id), delete: true },
        line('Ye entry hata du?', 'यह एंट्री हटा दूँ?', 'Delete this entry?'),
        undefined,
        [name(v.entry as Data)]
      )
  )
}

const minutesField: Field = {
  name: 'minutes',
  ask: line('Kitna time?', 'कितना टाइम?', 'How much time?'),
  read: readMinutes
}

const otherTime: Skill = async (s) => {
  const d = await callTikora('my_timesheet')
  const cats = ((d?.categories ?? []) as unknown[]).map(String)
  const known =
    s.text
      .split(' ')
      .filter((w) => w.length > 3)
      .map((w) => bestMatch(w, cats, (c) => c, 0.8))
      .find(Boolean) ?? null
  const m = readMinutes(typed(s.text))
  return fill(
    [
      {
        name: 'category',
        ask: line('Kis category me?', 'किस कैटेगरी में?', 'Under which category?'),
        list: () => numbered(cats),
        read: (h) => pickFrom(h, cats, (c) => c)
      },
      minutesField,
      {
        name: 'note',
        optional: true,
        ask: line(
          'Note kya likhu? Ya "nahi".',
          'नोट क्या लिखूँ? या "नहीं"।',
          'What note? Or say "no".'
        ),
        read: readText
      }
    ],
    { ...(known ? { category: known } : {}), ...(m ? { minutes: m } : {}) },
    (v) => {
      const t = time(Number(v.minutes))
      return write(
        'log_other_time',
        {
          category: v.category,
          hours: Math.floor(Number(v.minutes) / 60),
          minutes: Number(v.minutes) % 60,
          date: dayOf(s),
          note: v.note
        },
        line(
          `${v.category} me ${t.hinglish} likh du?`,
          `${v.category} में ${t.hindi} लिख दूँ?`,
          `Log ${t.english} under ${v.category}?`
        )
      )
    }
  )
}

const standup: Skill = (s) =>
  fill([minutesField], { minutes: readMinutes(typed(s.text)) ?? 60 }, (v) => {
    const t = time(Number(v.minutes))
    return write(
      'log_standup',
      { minutes: v.minutes, date: dayOf(s) },
      line(
        `Standup ${t.hinglish} likh du?`,
        `स्टैंडअप ${t.hindi} लिख दूँ?`,
        `Log ${t.english} of standup?`
      )
    )
  })

/* ---------------- Overtime ---------------- */

const overtime: Skill = async () => {
  const d = await callTikora('my_overtime')
  const rows = rowsOf(d?.mine, 'items', 'overtime')
  const waiting = rows.filter((x) => x.status === 'logged').length
  return {
    line: rows.length
      ? line(
          `Aapki ${rows.length} overtime entry hain, ${waiting} approval ke liye baki.`,
          `आपकी ${rows.length} ओवरटाइम एंट्री हैं, ${waiting} अप्रूवल के लिए बाकी।`,
          `You have ${rows.length} overtime claims, ${waiting} waiting for approval.`
        )
      : line('Koi overtime nahi hai.', 'कोई ओवरटाइम नहीं है।', 'There is no overtime.'),
    list: rows
      .slice(0, 20)
      .map(
        (x) =>
          `${niceDate(x.work_date)}  ${hm(x.start_time)}-${hm(x.end_time)}  ${x.project_name ?? ''}  [${x.status}]  ${x.overtime_reason ?? ''}`
      )
  }
}

const overtimeNew: Skill = async (s) => {
  const known = (await projects()).filter((p) => p.system === 'VELOCITYX')
  const project = s.names ? projectIn(s.names.split(' '), known) : null
  const [start, end] = saidTimes(s.text)
  return fill(
    [
      projectField(known),
      {
        name: 'start',
        ask: line('Kitne baje se?', 'कितने बजे से?', 'From what time?'),
        read: readTime
      },
      {
        name: 'end',
        ask: line('Kitne baje tak?', 'कितने बजे तक?', 'Until what time?'),
        read: readTime
      },
      {
        name: 'reason',
        ask: line(
          'Kya kaam kiya? Wajah boliye.',
          'क्या काम किया? वजह बोलिए।',
          'What did you work on?'
        ),
        read: (h) => (readText(h).length >= 5 ? readText(h) : null)
      }
    ],
    { ...(project ? { project } : {}), ...(start ? { start } : {}), ...(end ? { end } : {}) },
    (v) => {
      const p = v.project as Project
      return write(
        'claim_overtime',
        {
          project: p.key,
          date: dayOf(s),
          start: v.start,
          end: v.end,
          reason: v.reason,
          profile: p.profile
        },
        line(
          `${p.name}, ${v.start} se ${v.end}: overtime bhej du?`,
          `${p.name}, ${v.start} से ${v.end}: ओवरटाइम भेज दूँ?`,
          `Send overtime for ${p.name}, ${v.start} to ${v.end}?`
        )
      )
    }
  )
}

/* ---------------- Leave ---------------- */

const leaveRow = (r: Data): string =>
  `${r.leave_type_name ?? 'Leave'}: ${niceDate(r.start_date)}${day10(r.end_date) !== day10(r.start_date) ? ` - ${niceDate(r.end_date)}` : ''}  [${String(r.status ?? '').replace(/_/g, ' ')}]`

const leave: Skill = async () => {
  const d = await callTikora('my_leave')
  const balances = (d?.balances ?? []) as Data[]
  const left = balances.filter((b) => Number(b.remaining) > 0)
  const said = left
    .slice(0, 4)
    .map((b) => `${b.type} ${Number(b.remaining)}`)
    .join(', ')
  const waiting = rowsOf(d?.requests).filter((r) =>
    /pending|submitted|needs/i.test(String(r.status))
  )
  return {
    line: join(
      said
        ? line(`Bachi hui chhutti: ${said}.`, `बची हुई छुट्टी: ${said}।`, `Leave left: ${said}.`)
        : line('Koi chhutti nahi bachi.', 'कोई छुट्टी नहीं बची।', 'There is no leave left.'),
      ...(waiting.length
        ? [
            line(
              `${waiting.length} request approval me hai.`,
              `${waiting.length} रिक्वेस्ट अप्रूवल में है।`,
              `${waiting.length} request${waiting.length === 1 ? ' is' : 's are'} waiting for approval.`
            )
          ]
        : [])
    ),
    list: [
      ...balances.map(
        (b) => `${b.type}: ${Number(b.remaining ?? 0)} left, ${Number(b.taken ?? 0)} taken`
      ),
      ...rowsOf(d?.requests).slice(0, 10).map(leaveRow)
    ]
  }
}

const HOME = /\b(work from home|vark from hom|wfh|ghar se)\b/
const leaveNew: Skill = async (s) => {
  const d = await callTikora('my_leave')
  const types = ((d?.types ?? []) as unknown[]).map(String)
  const home = HOME.test(s.text)
  const type = home
    ? types.find((t) => /home|wfh/i.test(t))
    : (s.names
        .split(' ')
        .map((w) => (w.length > 3 ? bestMatch(w, types, (t) => t, 0.8) : null))
        .find(Boolean) ?? undefined)
  const dates = saidDates(s.text, 'future')
  const half: string | null = /\b(aadha|aadhe|half|haaf|haf)\b/.test(s.text)
    ? /\b(second|dusra|doosra|baad)\b/.test(s.text)
      ? 'second_half'
      : 'first_half'
    : null
  return fill(
    [
      {
        name: 'type',
        ask: line('Kaunsi chhutti?', 'कौन सी छुट्टी?', 'Which kind of leave?'),
        list: () => numbered(types),
        read: (h) => pickFrom(h, types, (t) => t)
      },
      {
        name: 'dates',
        ask: line(
          'Kis din? Jaise "kal" ya "25 December se 27 December".',
          'किस दिन? जैसे "कल" या "25 दिसंबर से 27 दिसंबर"।',
          'Which day? For example "tomorrow" or "25 December to 27 December".'
        ),
        read: (h) => {
          const all = [normalise(h.en), normalise(h.hi)].map((t) => saidDates(t, 'future'))
          const hit = all.sort((a, b) => b.length - a.length)[0]
          return hit.length ? hit : null
        }
      },
      {
        name: 'reason',
        optional: true,
        ask: line(
          'Wajah kya likhu? Ya "nahi".',
          'वजह क्या लिखूँ? या "नहीं"।',
          'What reason? Or say "no".'
        ),
        read: readText
      }
    ],
    { ...(type ? { type } : {}), ...(dates.length ? { dates } : {}) },
    (v) => {
      const all = [...(v.dates as string[])].sort()
      const [from, to] = [all[0], all[all.length - 1]]
      const when = from === to ? niceDate(from) : `${niceDate(from)} - ${niceDate(to)}`
      return write(
        'request_leave',
        {
          type: v.type,
          from,
          to,
          reason: v.reason,
          ...(half && from === to ? { half_day: half } : {})
        },
        line(
          `${v.type}, ${when}: request bhej du?`,
          `${v.type}, ${when}: रिक्वेस्ट भेज दूँ?`,
          `Send the request: ${v.type}, ${when}?`
        ),
        line('Request bhej di.', 'रिक्वेस्ट भेज दी।', 'The request is sent.')
      )
    }
  )
}

/* ---------------- Attendance ---------------- */

const rest =
  (start: boolean): Skill =>
  () =>
    write(
      'attendance',
      { action: start ? 'break_start' : 'break_end' },
      start
        ? line('Break shuru kar du?', 'ब्रेक शुरू कर दूँ?', 'Start your break?')
        : line('Break khatam kar du?', 'ब्रेक ख़त्म कर दूँ?', 'End your break?')
    )

const history = async (from: string, to: string): Promise<Data[]> =>
  ((await callTikora('attendance_history', { from, to }))?.days ?? []) as Data[]
const inOf = (d: Data): unknown => d.check_in_at ?? d.record?.check_in_at
const outOf = (d: Data): unknown => d.check_out_at ?? d.record?.check_out_at
const dateOf = (d: Data): string => day10(d.attendance_date ?? d.date ?? d.work_date)

const attendanceDays: Skill = async (s) => {
  const now = new Date()
  const month = /\b(month|mahine|mahina)\b/.test(s.text)
  const from = month
    ? isoOf(new Date(now.getFullYear(), now.getMonth(), 1))
    : isoOf(plusDays(now, -6))
  const days = await history(from, isoDay('today'))
  const there = days.filter((d) => inOf(d))
  const open = there.filter((d) => !outOf(d) && dateOf(d) !== isoDay('today'))
  return {
    line: join(
      line(
        `${niceDate(from)} se ab tak ${there.length} din attendance lagi hai.`,
        `${niceDate(from)} से अब तक ${there.length} दिन अटेंडेंस लगी है।`,
        `Attendance is marked on ${there.length} days since ${niceDate(from)}.`
      ),
      ...(open.length
        ? [
            line(
              `${open.length} din Time Out nahi hua.`,
              `${open.length} दिन टाइम आउट नहीं हुआ।`,
              `Time Out is missing on ${open.length} day${open.length === 1 ? '' : 's'}.`
            )
          ]
        : [])
    ),
    list: days.map(
      (d) =>
        `${niceDate(dateOf(d))}: ${inOf(d) ? `${hm(inOf(d))} - ${hm(outOf(d)) || '?'}` : String(d.status ?? d.day_type ?? 'no attendance').replace(/_/g, ' ')}`
    )
  }
}

const attendanceFix: Skill = async (s) => {
  const days = (await history(isoOf(plusDays(new Date(), -30)), isoDay('today'))).filter((d) =>
    inOf(d)
  )
  const said = saidDates(s.text, 'past')[0]
  const missing = days.filter((d) => !outOf(d) && dateOf(d) !== isoDay('today'))
  const guess = said ?? (missing.length === 1 ? dateOf(missing[0]) : undefined)
  const at = saidTimes(s.text)[0]
  return fill(
    [
      {
        name: 'date',
        ask: line('Kis din ka?', 'किस दिन का?', 'For which day?'),
        read: readDate('past')
      },
      {
        name: 'at',
        ask: line('Sahi Time Out kya tha?', 'सही टाइम आउट क्या था?', 'What was the right Time Out?'),
        read: readTime
      },
      {
        name: 'reason',
        ask: line('Wajah boliye.', 'वजह बोलिए।', 'Say the reason.'),
        read: (h) => (readText(h).length >= 3 ? readText(h) : null)
      }
    ],
    { ...(guess ? { date: guess } : {}), ...(at ? { at } : {}) },
    async (v) => {
      const d = days.find((x) => dateOf(x) === v.date)
      const id = d?.record_id ?? d?.record?.id ?? d?.id
      if (!id)
        return {
          line: line(
            'Us din ki attendance nahi mili.',
            'उस दिन की अटेंडेंस नहीं मिली।',
            'I found no attendance for that day.'
          )
        }
      return write(
        'attendance_correction',
        {
          record_id: String(id),
          time_out_at: new Date(`${v.date}T${v.at}:00`).toISOString(),
          reason: v.reason
        },
        line(
          `${niceDate(v.date)} ka Time Out ${v.at} karne ki request bhej du?`,
          `${niceDate(v.date)} का टाइम आउट ${v.at} करने की रिक्वेस्ट भेज दूँ?`,
          `Ask to set the Time Out of ${niceDate(v.date)} to ${v.at}?`
        ),
        undefined,
        [String(v.reason)]
      )
    }
  )
}

/* ---------------- Approvals (leads and managers) ---------------- */

const KIND: Record<string, Line> = {
  day: line('timesheet', 'टाइमशीट', 'timesheet'),
  correction: line('Time Out correction', 'टाइम आउट करेक्शन', 'Time Out correction'),
  leave: line('chhutti', 'छुट्टी', 'leave'),
  unplanned: line('achanak chhutti', 'अचानक छुट्टी', 'unplanned leave'),
  overtime: line('overtime', 'ओवरटाइम', 'overtime')
}
const range = (x: Data): string =>
  x.from === x.to || !x.to ? niceDate(x.from) : `${niceDate(x.from)} - ${niceDate(x.to)}`
const approvalRow = (x: Data): string =>
  [
    `${x.person}: ${KIND[x.kind]?.english ?? x.kind}`,
    x.kind === 'leave' || x.kind === 'overtime' ? x.name : '',
    range(x),
    x.minutes ? time(Number(x.minutes)).english : '',
    x.kind === 'day' && x.attendance ? `(attendance ${time(Number(x.attendance)).english})` : '',
    x.clock ?? '',
    x.timeOut ? `Time Out ${hm(x.timeOut)}` : '',
    x.reason ? `"${short(plain(x.reason), 140)}"` : ''
  ]
    .filter(Boolean)
    .join('  ')

const waitingFor = async (s?: Said): Promise<Data[]> => {
  const d = await callTikora('pending_approvals')
  const items = (d?.items ?? []) as Data[]
  if (!s) return items
  const kinds = [
    s.has('TIMESHEET') && 'day',
    s.has('LEAVE') && 'leave',
    s.has('LEAVE') && 'unplanned',
    s.has('OVERTIME') && 'overtime',
    s.has('ATTENDANCE') && 'correction'
  ].filter(Boolean)
  const picked = kinds.length ? items.filter((x) => kinds.includes(x.kind)) : items
  const names = [...new Set(picked.map((x) => String(x.person)))]
  const who = s.names
    .split(' ')
    .map((w) => (w.length > 2 ? bestMatch(w, names, (n) => n, 0.8) : null))
    .find(Boolean)
  return who ? picked.filter((x) => x.person === who) : picked
}
const nothingWaits: Answer = {
  line: line(
    'Approval ke liye kuchh baki nahi hai.',
    'अप्रूवल के लिए कुछ बाकी नहीं है।',
    'Nothing is waiting for your approval.'
  )
}

/** One request after the other: "haan" approves, "reject" sends back, "agla" leaves it. */
const oneByOne = (items: Data[], done: number): Answer => {
  const [x, ...others] = items
  if (!x)
    return {
      line: line(
        `Bas, itne hi the. ${done} approve ya reject kiye.`,
        `बस, इतने ही थे। ${done} पर फ़ैसला किया।`,
        `That was all. ${done} decided.`
      )
    }
  const decide = async (action: 'approve' | 'reject', comment?: string): Promise<Answer> => {
    await commit('review_request', {
      kind: x.kind,
      id: x.id,
      action,
      ...(comment ? { comment } : {})
    })
    const next = oneByOne(others, done + 1)
    return {
      ...next,
      line: join(
        action === 'approve'
          ? line('Approve kar diya.', 'अप्रूव कर दिया।', 'Approved.')
          : line('Wapas bhej diya.', 'वापस भेज दिया।', 'Sent back.'),
        next.line
      )
    }
  }
  const k = KIND[x.kind] ?? same(String(x.kind))
  const t = x.minutes ? time(Number(x.minutes)) : null
  const reason = x.reason ? ` ${short(plain(x.reason), 120)}.` : ''
  return {
    line: line(
      `${x.person}, ${k.hinglish}, ${range(x)}${t ? `, ${t.hinglish}` : ''}.${reason} Approve karu? Haan, reject ya agla boliye.`,
      `${x.person}, ${k.hindi}, ${range(x)}${t ? `, ${t.hindi}` : ''}।${reason} अप्रूव करूँ? हाँ, रिजेक्ट या अगला बोलिए।`,
      `${x.person}, ${k.english}, ${range(x)}${t ? `, ${t.english}` : ''}.${reason} Approve it? Say yes, reject or next.`
    ),
    list: [approvalRow(x), ...(others.length ? [`${others.length} more`] : [])],
    ask: {
      kind: 'YES_NO',
      yes: () => decide('approve'),
      no: async () => oneByOne(others, done),
      other: (h) => {
        const said = spoken(h)
        if (/\b(agla|aglaa|next|nekst|skip|chhodo)\b/.test(said)) return oneByOne(others, done)
        if (/\b(bas|stop|ruko|cancel|band)\b/.test(said)) return oneByOne([], done)
        if (/\b(approve|apruv|approved)\b/.test(said)) return decide('approve')
        if (!/\b(reject|rijekt|rejekt|wapas|vapas)\b/.test(said)) return null
        if (x.kind === 'overtime') return decide('reject')
        return {
          line: line('Wajah boliye.', 'वजह बोलिए।', 'Say the reason.'),
          ask: { kind: 'TEXT', take: (r) => decide('reject', readText(r)) }
        }
      }
    }
  }
}

const approvals: Skill = async (s) => {
  const items = await waitingFor(s)
  if (!items.length) return nothingWaits
  const by = new Map<string, number>()
  for (const x of items) by.set(x.kind, (by.get(x.kind) ?? 0) + 1)
  const say = (k: keyof Line): string =>
    [...by].map(([kind, n]) => `${n} ${KIND[kind]?.[k] ?? kind}`).join(', ')
  const first = oneByOne(items, 0)
  return {
    ...first,
    line: join(
      line(
        `${say('hinglish')} approval ke liye.`,
        `${say('hindi')} अप्रूवल के लिए।`,
        `Waiting for you: ${say('english')}.`
      ),
      first.line
    ),
    list: items.slice(0, 30).map(approvalRow)
  }
}

const approveAll: Skill = async (s) => {
  const items = await waitingFor(s)
  if (!items.length) return nothingWaits
  return writeAll(
    items.map((x) => ({
      tool: 'review_request',
      args: { kind: x.kind, id: x.id, action: 'approve' },
      name: approvalRow(x)
    })),
    line(
      `In ${items.length} ko approve kar du?`,
      `इन ${items.length} को अप्रूव कर दूँ?`,
      `Approve these ${items.length}?`
    )
  )
}

/* ---------------- Timer, My Day, own tasks ---------------- */

const timerStart: Skill = async (s) => {
  return withTicket(s.ticket, async (t) => {
    await callTikora('start_timer', { key: t.key })
    return {
      line: line(
        `${t.title} ka timer shuru.`,
        `${t.title} का टाइमर शुरू।`,
        `The timer runs on ${t.title}.`
      )
    }
  })
}
const timer: Skill = async () => {
  const d = await callTikora('timer_status')
  if (!d?.running)
    return {
      line: line('Koi timer nahi chal raha.', 'कोई टाइमर नहीं चल रहा।', 'No timer is running.')
    }
  const t = time(Number(d.minutes ?? 0))
  return {
    line: line(
      `${d.key} par ${t.hinglish} se timer chal raha hai.`,
      `${d.key} पर ${t.hindi} से टाइमर चल रहा है।`,
      `The timer has been running on ${d.key} for ${t.english}.`
    )
  }
}
const timerStop: Skill = async () => {
  const d = await callTikora('timer_status')
  if (!d?.running) return timer({} as Said)
  const t = time(Number(d.minutes ?? 0))
  return write(
    'stop_timer',
    {},
    line(
      `Timer band karke ${d.key} par ${t.hinglish} likh du?`,
      `टाइमर बंद करके ${d.key} पर ${t.hindi} लिख दूँ?`,
      `Stop the timer and log ${t.english} on ${d.key}?`
    )
  )
}

const myDay: Skill = async () => {
  const d = (await callTikora('my_day'))?.my_day
  const focus = (d?.focus ?? []) as Data[]
  const old = (d?.carry_over ?? []) as Data[]
  const top = focus
    .slice(0, 4)
    .map((x) => x.title)
    .join('. ')
  return {
    line: join(
      focus.length
        ? line(
            `Aaj ke plan me ${focus.length} kaam hain: ${top}.`,
            `आज के प्लान में ${focus.length} काम हैं: ${top}।`,
            `Your plan for today has ${focus.length} items: ${top}.`
          )
        : line('Aaj ka plan khaali hai.', 'आज का प्लान ख़ाली है।', 'Your plan for today is empty.'),
      ...(old.length
        ? [
            line(
              `Kal ke ${old.length} kaam bache hain. Aaj me le aau?`,
              `कल के ${old.length} काम बचे हैं। आज में ले आऊँ?`,
              `${old.length} are left from yesterday. Move them to today?`
            )
          ]
        : [])
    ),
    list: [
      ...focus.map((x) => [x.key, x.title].filter(Boolean).join('  ')),
      ...old.map((x) => `Yesterday: ${x.title ?? ''}`)
    ],
    ask: old.length
      ? {
          kind: 'YES_NO',
          quiet: true,
          yes: async () => {
            await commit('plan_my_day', { action: 'carry_over' })
            return { line: line('Le aaya.', 'ले आया।', 'Moved to today.') }
          }
        }
      : undefined
  }
}
const carryOver: Skill = () =>
  write(
    'plan_my_day',
    { action: 'carry_over' },
    line(
      'Kal ka bacha kaam aaj me le aau?',
      'कल का बचा काम आज में ले आऊँ?',
      'Move what is left from yesterday to today?'
    )
  )
const askWork: Skill = () =>
  write(
    'plan_my_day',
    { action: 'ask_for_work' },
    line('Lead se naya kaam maang lu?', 'लीड से नया काम माँग लूँ?', 'Ask your lead for work?')
  )

const taskRow = (t: Data): string => [t.key, t.title].filter(Boolean).join('  ')
const openTasks = async (): Promise<Data[]> =>
  rowsOf(await callTikora('my_tasks'), 'tasks', 'items')
const isPersonal = (t: Data): boolean => /personal/i.test(String(t.source_module ?? ''))

const pickTask = (
  s: Said,
  list: Data[],
  ask: Line,
  then: (t: Data) => Promise<Answer>
): Promise<Answer> | Answer => {
  if (!list.length)
    return { line: line('Koi task nahi hai.', 'कोई टास्क नहीं है।', 'There are no tasks.') }
  const known = s.names ? bestMatch(s.names, list, (t) => String(t.title), 0.75) : null
  return fill(
    [
      {
        name: 'task',
        ask,
        list: () => numbered(list.slice(0, 15).map(taskRow)),
        read: (h) => pickFrom(h, list.slice(0, 15), (t) => String(t.title))
      }
    ],
    known ? { task: known } : {},
    (v) => then(v.task as Data)
  )
}

const tasks: Skill = async () => {
  const list = (await openTasks()).filter(isPersonal)
  return {
    line: line(
      `${list.length} personal task khule hain. ${list
        .slice(0, 3)
        .map((t) => t.title)
        .join('. ')}`,
      `${list.length} पर्सनल टास्क खुले हैं। ${list
        .slice(0, 3)
        .map((t) => t.title)
        .join('. ')}`,
      `${list.length} open personal tasks. ${list
        .slice(0, 3)
        .map((t) => t.title)
        .join('. ')}`
    ),
    list: list.map(taskRow)
  }
}
const taskNew: Skill = (s) =>
  fill(
    [
      {
        name: 'title',
        ask: line('Task ka naam boliye.', 'टास्क का नाम बोलिए।', 'Say the name of the task.'),
        read: readText
      }
    ],
    {},
    (v) =>
      write(
        'personal_task',
        { action: 'create', title: v.title, due_date: saidDates(s.text, 'future')[0] },
        line(
          `Task "${v.title}" bana du?`,
          `टास्क "${v.title}" बना दूँ?`,
          `Create the task "${v.title}"?`
        )
      )
  )
const taskDone: Skill = async (s) =>
  pickTask(
    s,
    (await openTasks()).filter(isPersonal),
    line('Kaunsa task?', 'कौन सा टास्क?', 'Which task?'),
    (t) =>
      write(
        'personal_task',
        { action: 'complete', id: String(t.id) },
        line(`"${t.title}" poora kar du?`, `"${t.title}" पूरा कर दूँ?`, `Complete "${t.title}"?`),
        undefined,
        [taskRow(t)]
      )
  )
const dayAdd: Skill = async (s) =>
  pickTask(
    s,
    (await openTasks()).filter((t) => !t.in_my_day),
    line(
      'Kaunsa kaam My Day me dalu?',
      'कौन सा काम माय डे में डालूँ?',
      'Which one shall I add to My Day?'
    ),
    (t) =>
      write(
        'plan_my_day',
        { action: 'add', task_id: String(t.id), source: t.source_module },
        line(
          `"${t.title}" My Day me daal du?`,
          `"${t.title}" माय डे में डाल दूँ?`,
          `Add "${t.title}" to My Day?`
        ),
        undefined,
        [taskRow(t)]
      )
  )
const dayRemove: Skill = async (s) =>
  pickTask(
    s,
    ((await callTikora('my_day'))?.my_day?.focus ?? []) as Data[],
    line('Kaunsa kaam hatau?', 'कौन सा काम हटाऊँ?', 'Which one shall I remove?'),
    (t) =>
      write(
        'plan_my_day',
        { action: 'remove', item_id: String(t.item_id ?? t.id) },
        line(
          `"${t.title}" My Day se hata du?`,
          `"${t.title}" माय डे से हटा दूँ?`,
          `Remove "${t.title}" from My Day?`
        ),
        undefined,
        [taskRow(t)]
      )
  )

/* ---------------- Notifications, account, search, review ---------------- */

const notices = async (): Promise<{ unread: number; rows: Data[] }> => {
  const d = await callTikora('my_notifications')
  return { unread: Number(d?.unread ?? 0), rows: rowsOf(d?.items, 'items', 'notifications') }
}
const notifications: Skill = async () => {
  const { unread, rows } = await notices()
  const fresh = rows.slice(0, unread || 5)
  const top = fresh
    .slice(0, 5)
    .map((n) => plain(n.title))
    .join('. ')
  return {
    line: unread
      ? line(
          `VelocityX par ${unread} naye notification hain. ${top}`,
          `वेलोसिटी एक्स पर ${unread} नए नोटिफ़िकेशन हैं। ${top}`,
          `${unread} new notifications in VelocityX. ${top}`
        )
      : line(
          'Koi naya notification nahi hai.',
          'कोई नया नोटिफ़िकेशन नहीं है।',
          'There are no new notifications.'
        ),
    list: rows
      .slice(0, 15)
      .map((n) =>
        [niceDate(n.created_at), plain(n.title), plain(n.body ?? n.message)]
          .filter(Boolean)
          .join('  ')
      )
  }
}

const account: Skill = async () => {
  const [d, waiting] = await Promise.all([
    callTikora('connection_status'),
    callTikora('pending_approvals').catch(() => null)
  ])
  const name = String(d?.user?.name ?? '')
  const boss = !!waiting?.manager
  return {
    line: line(
      `Abhi ${name} ka account hai.${boss ? ' Ye account approve bhi kar sakta hai.' : ''}`,
      `अभी ${name} का अकाउंट है।${boss ? ' यह अकाउंट अप्रूव भी कर सकता है।' : ''}`,
      `This is the account of ${name}.${boss ? ' It may also approve requests.' : ''}`
    ),
    list: [d?.user?.email, d?.profile, d?.system].filter(Boolean).map(String)
  }
}

const askVelocity: Skill = () =>
  fill(
    [
      {
        name: 'q',
        ask: line('Kya puchhu?', 'क्या पूछूँ?', 'What shall I ask?'),
        read: (h) => (readText(h).length > 2 ? readText(h) : null)
      }
    ],
    {},
    async (v) => {
      const d = await callTikora('ask_velocityx', { question: v.q })
      const text = plain(d?.answer ?? d?.message ?? d?.content ?? d?.reply ?? JSON.stringify(d))
      return { line: same(short(text, 500)), list: [text] }
    }
  )
const searchVelocity: Skill = (s) =>
  fill(
    [{ name: 'q', ask: line('Kya dhundhu?', 'क्या ढूँढूँ?', 'What shall I look for?'), read: readText }],
    s.names.replace(/\b(velocity\w*|velositi)\b/g, '').trim().length > 1
      ? { q: s.names.replace(/\b(velocity\w*|velositi)\b/g, '').trim() }
      : {},
    async (v) => {
      const d = await callTikora('search_velocityx', { q: v.q })
      const rows = Array.isArray(d)
        ? d
        : (Object.values(d ?? {}).filter((x) => Array.isArray(x)) as Data[][]).flat()
      const names = rows.map((x: Data) =>
        [x.type, x.key ?? x.ticket_key ?? x.code, x.title ?? x.name ?? x.full_name]
          .filter(Boolean)
          .join('  ')
      )
      return {
        line: line(
          `${rows.length} cheez mili.`,
          `${rows.length} चीज़ मिलीं।`,
          `${rows.length} results.`
        ),
        list: names.slice(0, 25)
      }
    }
  )

/** Everything about the account that is signed in, in one answer. */
const review: Skill = async () => {
  const today = isoDay('today')
  const none = (): null => null
  const [list, sheet, me, off, waiting, news] = await Promise.all([
    myTickets(true),
    callTikora('my_timesheet', { date: today }).catch(none),
    callTikora('my_attendance').catch(none),
    callTikora('my_leave').catch(none),
    callTikora('pending_approvals').catch(none),
    notices().catch(none)
  ])
  const f = ticketFacts
  const late = list.filter(f.isLate)
  const high = list.filter(f.isHigh)
  const bugs = list.filter(f.isBug)
  const doing = list.filter((t) => /progress/i.test(t.status))
  const logged = ((sheet?.timesheet?.entries ?? []) as Data[]).reduce(
    (n, e) => n + Number(e.duration_minutes ?? 0),
    0
  )
  const back = rowsOf(sheet?.sent_back)
  const inAt = hm(me?.record?.check_in_at)
  const outAt = hm(me?.record?.check_out_at)
  const items = (waiting?.items ?? []) as Data[]
  const t = time(logged)
  const lines: Line[] = [
    line(
      `Aapke ${list.length} khule ticket hain, ${doing.length} in progress, ${high.length} high priority aur ${bugs.length} bug.`,
      `आपके ${list.length} खुले टिकट हैं, ${doing.length} इन प्रोग्रेस, ${high.length} हाई प्रायोरिटी और ${bugs.length} बग।`,
      `You have ${list.length} open tickets: ${doing.length} in progress, ${high.length} high priority and ${bugs.length} bugs.`
    )
  ]
  if (late.length)
    lines.push(
      line(
        `${late.length} ki due date nikal chuki hai.`,
        `${late.length} की ड्यू डेट निकल चुकी है।`,
        `${late.length} are overdue.`
      )
    )
  if (me)
    lines.push(
      inAt
        ? line(
            `Time In ${inAt}${outAt ? `, Time Out ${outAt}` : ''}.`,
            `टाइम इन ${inAt}${outAt ? `, टाइम आउट ${outAt}` : ''}।`,
            `Time In ${inAt}${outAt ? `, Time Out ${outAt}` : ''}.`
          )
        : line('Attendance nahi lagi hai.', 'अटेंडेंस नहीं लगी है।', 'Your attendance is not marked.')
    )
  if (sheet)
    lines.push(
      line(
        `Timesheet me aaj ${t.hinglish}.`,
        `टाइमशीट में आज ${t.hindi}।`,
        `${t.english} in today's timesheet.`
      )
    )
  if (back.length)
    lines.push(
      line(
        `${back.length} din ki timesheet wapas aayi hai.`,
        `${back.length} दिन की टाइमशीट वापस आई है।`,
        `${back.length} timesheet days were sent back.`
      )
    )
  if (items.length)
    lines.push(
      line(
        `${items.length} request aapke approval me hain.`,
        `${items.length} रिक्वेस्ट आपके अप्रूवल में हैं।`,
        `${items.length} requests wait for your approval.`
      )
    )
  if (news?.unread)
    lines.push(
      line(
        `${news.unread} naye notification.`,
        `${news.unread} नए नोटिफ़िकेशन।`,
        `${news.unread} new notifications.`
      )
    )
  const important = [...list].sort(f.byImportance).filter((x) => f.isLate(x) || f.isHigh(x))
  return {
    line: join(...lines),
    list: [
      ...f.groups(list).map((g) => `Project ${f.groupRow(g)}`),
      ...important.slice(0, 12).map(f.fullRow),
      ...back.map((x) => `Sent back: ${niceDate(x.work_date ?? x.date)}`),
      ...((off?.balances ?? []) as Data[])
        .filter((b) => Number(b.remaining) > 0)
        .map((b) => `Leave: ${b.type} ${Number(b.remaining)}`),
      ...items.slice(0, 10).map((x) => `To approve: ${approvalRow(x)}`)
    ]
  }
}

export const workSkills: Record<string, Skill> = {
  SHEET_CHECK: sheetCheck,
  SHEET_SUBMIT: sheetSubmit,
  SHEET_SUBMIT_WEEK: sheetSubmitWeek,
  SHEET_WEEK: sheetWeek,
  SHEET_DELETE: sheetDelete,
  OTHER_TIME: otherTime,
  STANDUP: standup,
  OVERTIME: overtime,
  OVERTIME_NEW: overtimeNew,
  LEAVE: leave,
  LEAVE_NEW: leaveNew,
  BREAK_START: rest(true),
  BREAK_END: rest(false),
  ATTENDANCE_DAYS: attendanceDays,
  ATTENDANCE_FIX: attendanceFix,
  APPROVALS: approvals,
  APPROVE_ALL: approveAll,
  TIMER_START: timerStart,
  TIMER_STOP: timerStop,
  TIMER: timer,
  DAY: myDay,
  DAY_ADD: dayAdd,
  DAY_REMOVE: dayRemove,
  CARRY_OVER: carryOver,
  ASK_WORK: askWork,
  TASKS: tasks,
  TASK_NEW: taskNew,
  TASK_DONE: taskDone,
  VX_NOTIFICATIONS: notifications,
  ACCOUNT: account,
  ASK_VELOCITY: askVelocity,
  SEARCH_VELOCITY: searchVelocity,
  REVIEW: review
}
