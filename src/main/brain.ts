import type { Contact, Heard, Reply, Settings } from '../shared/types'
import { closeApp, findApp, findSite, openApp, openInCode, openSite, search } from './actions/apps'
import { findPath } from './actions/files'
import { contactFor, draft, sendDraft, type ChatApp } from './actions/message'
import { battery, lockScreen, media, screenshot, volume } from './actions/system'
import { askAi } from './ai'
import { guardAsking, guardOn, lockNow, setGuard, takeTouches } from './guard'
import type { Notice } from './notifications'
import {
  calledJarvis,
  heardText,
  parseMany,
  pickText,
  yesOrNo,
  type Intent,
  type TicketRef
} from './nlu/parse'
import { addReminder } from './reminders'
import { join, line, reply, type Line } from './say'
import { loadSettings, loadVoice } from './settings'
import {
  callTikora,
  forgetTickets,
  matchTickets,
  myTickets,
  type Data,
  type Ticket
} from './tikora'
import { whoSpoke } from './voiceCheck'
import { shell } from 'electron'

/** What a command answers: a sentence, and maybe a question that waits for its answer. */
interface Answer {
  line: Line
  list?: string[]
  ask?: Question
}

type Question =
  | { kind: 'YES_NO'; yes: () => Promise<Answer>; no?: () => Promise<Answer>; quiet?: boolean }
  | { kind: 'TEXT'; take: (heard: Heard) => Promise<Answer> }

const QUESTION_MS = 60_000
let pending: { q: Question; until: number } | null = null
let lastTicket: Ticket | null = null
let lastNotice: Notice | null = null
let notices: Notice[] = []
let strangers = 0

/** These work without a voice check: they show nothing private and change nothing. */
const HARMLESS = new Set([
  'TIME',
  'DATE',
  'BATTERY',
  'VOLUME',
  'MEDIA',
  'LOCK',
  'HELP',
  'SEARCH',
  'OPEN'
])

const done = line('Ho gaya.', 'हो गया।', 'Done.')
const cancelled = line('Theek hai, nahi kiya.', 'ठीक है, नहीं किया।', 'Okay, I did not do it.')

const question = (): Question | null => (pending && pending.until > Date.now() ? pending.q : null)
export const isBusy = (): boolean => question() !== null

const errorAnswer = (e: unknown): Answer => {
  const text = e instanceof Error ? e.message : String(e)
  if (/tikora is not installed/i.test(text))
    return {
      line: line(
        'Iske liye Tikora chahiye. Settings me uska program ya folder chun lijiye.',
        'इसके लिए टिकोरा चाहिए। सेटिंग्स में उसका प्रोग्राम या फ़ोल्डर चुन लीजिए।',
        'This needs Tikora. Please choose its program or folder in the settings.'
      )
    }
  if (/auto_timesheet/.test(text) && /not found|unknown/i.test(text))
    return {
      line: line(
        'Ye Tikora purana hai, ise update kijiye. Tab tak "CLMA 2 par 2 ghante likho" bol sakte hain.',
        'यह टिकोरा पुराना है, इसे अपडेट कीजिए। तब तक टिकट का नंबर और घंटे बोलकर लिखवा सकते हैं।',
        'This Tikora is too old for that, please update it. Until then say "log 2 hours on CLMA 2".'
      )
    }
  if (/^no (active )?profile|not set up yet/i.test(text))
    return {
      line: line(
        'Iske liye Tikora me apna account chahiye. Menu me "Ticket systems" kholkar jod dijiye.',
        'इसके लिए टिकोरा में अपना अकाउंट चाहिए। मेन्यू में "Ticket systems" खोलकर जोड़ दीजिए।',
        'This needs your account in Tikora. Please add it under "Ticket systems" in the menu.'
      )
    }
  return {
    line: line('Ye nahi ho paya.', 'यह नहीं हो पाया।', 'That did not work.'),
    list: [text.slice(0, 400)]
  }
}

const finish = (a: Answer, s: Settings): Reply => {
  pending = a.ask ? { q: a.ask, until: Date.now() + QUESTION_MS } : null
  return reply(a.line, s.language, {
    list: a.list,
    listen: !!a.ask,
    yesNo: a.ask?.kind === 'YES_NO'
  })
}

/* ---------------- Time ---------------- */

const two = (n: number): string => String(n).padStart(2, '0')
const clock = (d: Date): string => `${two(d.getHours())}:${two(d.getMinutes())}`
const day = (d: Date): string =>
  `${d.getDate()} ${d.toLocaleString('en-GB', { month: 'short' })} ${d.getFullYear()}`
const isoDay = (which: 'today' | 'yesterday'): string => {
  const d = new Date()
  if (which === 'yesterday') d.setDate(d.getDate() - 1)
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}
const duration = (minutes: number): Line => {
  const h = Math.floor(minutes / 60)
  const m = Math.round(minutes % 60)
  const part = (a: string, b: string): string =>
    [h && `${h} ${a}`, m && `${m} ${b}`].filter(Boolean).join(' ') || `0 ${b}`
  return line(part('ghante', 'minute'), part('घंटे', 'मिनट'), part('hours', 'minutes'))
}

/* ---------------- Tikora ---------------- */

/**
 * A change in Tikora: always asks first. Normally Tikora checks the change and gives a
 * preview; when its own confirmation is switched off, Jarvis still asks before the call.
 */
const change = async (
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
    return after(r?.result)
  }
  const level = (await callTikora('connection_status'))?.confirm_level
  if (level !== 'ALWAYS') return { ...ask({}), ask: { kind: 'YES_NO', yes: () => commit() } }
  const p = await callTikora(tool, args)
  if (!p?.preview) return after(p?.result)
  return {
    ...ask(p.will_change ?? {}),
    ask: { kind: 'YES_NO', yes: () => commit(p.confirm_token) }
  }
}

const row = (t: Ticket): string => `${t.key}  [${t.status}]  ${t.title}`

const withTicket = async (
  ref: TicketRef,
  then: (t: Ticket) => Promise<Answer>
): Promise<Answer> => {
  if (ref.last && lastTicket) return then(lastTicket)
  if (ref.last)
    return {
      line: line(
        'Kaunsa ticket? Uska number boliye.',
        'कौन सा टिकट? उसका नंबर बोलिए।',
        'Which ticket? Please say its number.'
      ),
      ask: { kind: 'TEXT', take: (h) => pickTicket(h, then) }
    }
  const list = await myTickets()
  let found = matchTickets(ref, list)
  if (!found.length) found = matchTickets(ref, await myTickets(true))
  if (found.length === 1) {
    lastTicket = found[0]
    return then(found[0])
  }
  if (found.length > 1)
    return {
      line: line(
        `${found.length} ticket milte hain. Kaunsa?`,
        `${found.length} टिकट मिलते हैं। कौन सा?`,
        `${found.length} tickets match. Which one?`
      ),
      list: found.slice(0, 8).map(row),
      ask: { kind: 'TEXT', take: (h) => pickTicket(h, then) }
    }
  return {
    line: line(
      'Ye ticket aapke khule tickets me nahi mila.',
      'यह टिकट आपके खुले टिकटों में नहीं मिला।',
      'I could not find this ticket among your open tickets.'
    ),
    list: list.slice(0, 8).map(row)
  }
}

const pickTicket = async (h: Heard, then: (t: Ticket) => Promise<Answer>): Promise<Answer> => {
  const i = parseMany({ en: `ticket ${h.en}`, hi: `ticket ${h.hi}` })[0].intent
  const ref = i && 'ticket' in i ? i.ticket : { words: pickText(h) }
  return withTicket(ref.last ? {} : ref, then)
}

const myWork = async (): Promise<Answer> => {
  const list = await myTickets(true)
  // Without a ticket system this says what is missing, instead of "no tickets".
  if (!list.length) await callTikora('connection_status')
  if (!list.length)
    return {
      line: line(
        'Aaj aapke paas koi khula ticket nahi hai.',
        'आज आपके पास कोई खुला टिकट नहीं है।',
        'You have no open tickets.'
      )
    }
  const moving = list.filter((t) => /progress/i.test(t.status))
  const rank = (t: Ticket): number =>
    (/progress/i.test(t.status) ? 0 : 10) +
    (['critical', 'urgent', 'highest', 'high', 'medium'].findIndex((p) =>
      t.priority.toLowerCase().includes(p)
    ) %
      9)
  const sorted = [...list].sort((a, b) => rank(a) - rank(b))
  // The same work can have a ticket in several projects: say it once.
  const top = [...new Set(sorted.map((t) => t.title))].slice(0, 3).join('. ')
  lastTicket = sorted[0]
  return {
    line: line(
      `Aapke ${list.length} khule ticket hain, ${moving.length} in progress me. Pehle ye: ${top}.`,
      `आपके ${list.length} खुले टिकट हैं, ${moving.length} इन प्रोग्रेस में। पहले ये: ${top}।`,
      `You have ${list.length} open tickets, ${moving.length} in progress. First: ${top}.`
    ),
    list: sorted.slice(0, 15).map(row)
  }
}

const ticketStatus = (t: Ticket): Promise<Answer> =>
  callTikora('get_ticket', { key: t.key }).then((d) => {
    lastTicket = { ...t, status: String(d?.status ?? t.status).replace(/_/g, ' ') }
    const comments = (d?.comments ?? []) as { author?: string; body?: string }[]
    const due = d?.dueDate ? new Date(d.dueDate) : null
    const dueOk = due && !Number.isNaN(due.getTime()) ? due : null
    return {
      line: join(
        line(
          `${t.title}: status ${lastTicket.status} hai.`,
          `${t.title}: स्टेटस ${lastTicket.status} है।`,
          `${t.title}: the status is ${lastTicket.status}.`
        ),
        ...(dueOk
          ? [line(`Due date ${day(dueOk)}.`, `ड्यू डेट ${day(dueOk)}।`, `Due on ${day(dueOk)}.`)]
          : []),
        ...(comments.length
          ? [
              line(
                `${comments.length} comment hain.`,
                `${comments.length} कमेंट हैं।`,
                `${comments.length} comments.`
              )
            ]
          : [])
      ),
      list: [
        row(lastTicket),
        ...comments.slice(-2).map(
          (c) =>
            `${c.author ?? ''}: ${String(c.body ?? '')
              .replace(/<[^>]+>/g, ' ')
              .slice(0, 200)}`
        )
      ]
    }
  })

const moveTicket = (t: Ticket, to: string): Promise<Answer> =>
  change(
    'change_status',
    { key: t.key, status: to },
    () => ({
      line: line(
        `${t.title}: ise ${to} me daal du?`,
        `${t.title}: इसे ${to} में डाल दूँ?`,
        `${t.title}: move it to ${to}?`
      ),
      list: [`${t.key}  ${t.status}  →  ${to}`]
    }),
    (r) => {
      const now = typeof r?.status === 'string' ? r.status : to
      lastTicket = { ...t, status: now }
      return {
        line: line(
          `Ho gaya, ab ${now} me hai.`,
          `हो गया, अब ${now} में है।`,
          `Done, it is in ${now} now.`
        )
      }
    }
  )

const commentOn = (t: Ticket, text: string): Promise<Answer> =>
  text
    ? change(
        'add_comment',
        { key: t.key, text },
        () => ({
          line: line('Ye comment daal du?', 'यह कमेंट डाल दूँ?', 'Add this comment?'),
          list: [t.key, text]
        }),
        () => ({ line: done })
      )
    : Promise.resolve({
        line: line('Comment me kya likhu?', 'कमेंट में क्या लिखूँ?', 'What should the comment say?'),
        ask: { kind: 'TEXT', take: (h) => commentOn(t, pickText(h)) }
      })

const attendance = async (action: 'time_in' | 'time_out' | 'status'): Promise<Answer> => {
  const me = await callTikora('my_attendance')
  const at = (v: unknown): string | null => (v ? clock(new Date(String(v))) : null)
  const inAt = at(me?.record?.check_in_at)
  const outAt = at(me?.record?.check_out_at)
  if (outAt && action !== 'time_in')
    return {
      line: line(
        `Aaj Time In ${inAt} aur Time Out ${outAt} par hua.`,
        `आज टाइम इन ${inAt} और टाइम आउट ${outAt} पर हुआ।`,
        `Today: Time In ${inAt}, Time Out ${outAt}.`
      )
    }
  if (inAt && action !== 'time_out')
    return {
      line: line(
        `Attendance lagi hui hai, ${inAt} baje Time In hua.`,
        `अटेंडेंस लगी हुई है, ${inAt} बजे टाइम इन हुआ।`,
        `Your attendance is marked, Time In was at ${inAt}.`
      )
    }
  if (!inAt && action === 'time_out')
    return {
      line: line(
        'Aaj Time In hi nahi hua hai.',
        'आज टाइम इन ही नहीं हुआ है।',
        'There is no Time In today.'
      )
    }

  const doIt = (home: boolean): Promise<Answer> =>
    change(
      'attendance',
      {
        action: action === 'time_out' ? 'time_out' : 'time_in',
        ...(home ? { work_from_home: true } : {})
      },
      (p) => ({
        line:
          action === 'time_out'
            ? line('Time Out kar du?', 'टाइम आउट कर दूँ?', 'Shall I do your Time Out?')
            : home
              ? line(
                  'Ghar se kaam ke saath Time In kar du?',
                  'घर से काम के साथ टाइम इन कर दूँ?',
                  'Time In as work from home?'
                )
              : line('Attendance laga du?', 'अटेंडेंस लगा दूँ?', 'Shall I mark your attendance?'),
        list: p?.location ? [`Location: ${p.location}`] : undefined
      }),
      (r) =>
        r?.recorded === false
          ? doIt(true)
          : {
              line: line(
                `Ho gaya, ${clock(new Date())} baje.`,
                `हो गया, ${clock(new Date())} बजे।`,
                `Done, at ${clock(new Date())}.`
              )
            }
    )
  if (action !== 'status') return doIt(false)
  const next = await doIt(false)
  return {
    ...next,
    line: join(line('Abhi nahi lagi hai.', 'अभी नहीं लगी है।', 'It is not marked yet.'), next.line)
  }
}

const showTimesheet = async (which: 'today' | 'yesterday'): Promise<Answer> => {
  const d = await callTikora('my_timesheet', { date: isoDay(which) })
  const entries = (d?.timesheet?.entries ?? []) as Data[]
  const total = entries.reduce((n, e) => n + Number(e.duration_minutes ?? 0), 0)
  if (!entries.length)
    return {
      line: line(
        'Timesheet khaali hai. "Timesheet bhar do" boliye to main bhar du.',
        'टाइमशीट खाली है। "टाइमशीट भर दो" बोलिए तो मैं भर दूँ।',
        'The timesheet is empty. Say "fill my timesheet" and I will fill it.'
      )
    }
  const name = (e: Data): string => String(e.ticket_key ?? e.title ?? e.category_name ?? '')
  const time = duration(total)
  return {
    line: line(
      `Timesheet me ${entries.length} entry hain, kul ${time.hinglish}.`,
      `टाइमशीट में ${entries.length} एंट्री हैं, कुल ${time.hindi}।`,
      `The timesheet has ${entries.length} entries, ${time.english} in total.`
    ),
    list: entries.map((e) => {
      const note = String(e.note ?? '')
        .replace(/<[^>]+>/g, ' ')
        .trim()
      return `${name(e)}: ${duration(Number(e.duration_minutes ?? 0)).english}${note ? `, ${note.slice(0, 120)}` : ''}`
    })
  }
}

const fillTimesheet = (which: 'today' | 'yesterday'): Promise<Answer> =>
  change(
    'auto_timesheet',
    { date: isoDay(which) },
    (p) => {
      const add = (p?.add ?? []) as { ticket: string; title: string; minutes: number }[]
      const total =
        add.reduce((n, r) => n + r.minutes, 0) +
        Number(p?.standup_minutes ?? 0) +
        Number(p?.lunch_minutes ?? 0)
      const t = duration(total)
      return {
        line: line(
          `Timesheet me ${t.hinglish} jod du?`,
          `टाइमशीट में ${t.hindi} जोड़ दूँ?`,
          `Add ${t.english} to the timesheet?`
        ),
        list: [
          ...add.map((r) => `${r.ticket}: ${duration(r.minutes).english}, ${r.title}`),
          ...(p?.standup_minutes ? [`Standup: ${duration(p.standup_minutes).english}`] : []),
          ...(p?.lunch_minutes ? [`Lunch: ${duration(p.lunch_minutes).english}`] : [])
        ]
      }
    },
    (r) => ({ line: done, list: typeof r === 'string' ? [r] : undefined })
  )

const logTime = (t: Ticket, minutes: number): Promise<Answer> => {
  const time = duration(minutes)
  return change(
    'log_time',
    { key: t.key, hours: Math.floor(minutes / 60), minutes: Math.round(minutes % 60) },
    () => ({
      line: line(
        `${t.title}: ${time.hinglish} likh du?`,
        `${t.title}: ${time.hindi} लिख दूँ?`,
        `${t.title}: log ${time.english}?`
      ),
      list: [row(t)]
    }),
    () => ({ line: done })
  )
}

/* ---------------- Messages ---------------- */

const CHAT_NAMES: Record<ChatApp, string> = { slack: 'Slack', whatsapp: 'WhatsApp' }

const message = async (
  wanted: ChatApp | null,
  to: string,
  text: string,
  s: Settings
): Promise<Answer> => {
  if (!to)
    return {
      line: line('Kisko message karu?', 'किसको मैसेज करूँ?', 'Who should I message?'),
      ask: {
        kind: 'TEXT',
        take: (h) => message(wanted, pickText(h).replace(/\s+ko$/, ''), text, s)
      }
    }
  if (!text)
    return {
      line: line(`${to} ko kya likhu?`, `${to} को क्या लिखूँ?`, `What should I write to ${to}?`),
      ask: { kind: 'TEXT', take: (h) => message(wanted, to, pickText(h), s) }
    }
  const contact: Contact = contactFor(to, s.contacts) ?? { name: to }
  const chat: ChatApp = wanted ?? (contact.phone && !contact.slack ? 'whatsapp' : 'slack')
  try {
    await draft(chat, contact, text)
  } catch (e) {
    if ((e as Error).message !== 'NO_PHONE') throw e
    return {
      line: line(
        `${contact.name} ka phone number Settings ke Contacts me nahi hai.`,
        `${contact.name} का फ़ोन नंबर सेटिंग्स के कॉन्टैक्ट्स में नहीं है।`,
        `There is no phone number for ${contact.name} in the contacts in Settings.`
      )
    }
  }
  return {
    line: line(
      `Message likh diya hai. Screen par naam dekh lijiye. ${contact.name} ko bhej du?`,
      `मैसेज लिख दिया है। स्क्रीन पर नाम देख लीजिए। ${contact.name} को भेज दूँ?`,
      `The message is written. Please check the name on the screen. Send it to ${contact.name}?`
    ),
    list: [`${CHAT_NAMES[chat]}: ${contact.name}`, text],
    ask: {
      kind: 'YES_NO',
      yes: async () => {
        await sendDraft(chat)
        return { line: line('Bhej diya.', 'भेज दिया।', 'Sent.') }
      },
      no: async () => ({
        line: line(
          'Nahi bheja. Likha hua message chat me hai, chahe to mita dijiye.',
          'नहीं भेजा। लिखा हुआ मैसेज चैट में है, चाहें तो मिटा दीजिए।',
          'Not sent. The text is still in the chat box, delete it if you like.'
        )
      })
    }
  }
}

/** "New message from Rahul Sharma" / "Rahul Sharma (#general)" -> "Rahul Sharma" */
export const senderOf = (title: string): string =>
  title
    .replace(/^(new )?(direct )?message(s)? (from|in) /i, '')
    .replace(/^\[.*?\]\s*/, '')
    .replace(/\s*[(#:|].*$/, '')
    .trim()

const chatOf = (n: Notice): ChatApp | null =>
  /slack/i.test(n.app) ? 'slack' : /whatsapp/i.test(n.app) ? 'whatsapp' : null

const answerNotice = (n: Notice, text: string, s: Settings): Promise<Answer> =>
  message(chatOf(n), senderOf(n.title), text, s)

const readNotices = async (list: Notice[], s: Settings): Promise<Answer> => {
  const last = list[list.length - 1]
  lastNotice = last
  const text = list
    .slice(-5)
    .map((n) => `${n.app}, ${n.title}: ${n.body || ''}`)
    .join('. ')
    .slice(0, 600)
  const read = line(text, text, text)
  if (!chatOf(last)) return { line: read, list: list.map((n) => `${n.app}: ${n.title}`) }
  return {
    line: join(read, line('Jawab dena hai?', 'जवाब देना है?', 'Do you want to reply?')),
    ask: { kind: 'YES_NO', quiet: true, yes: () => answerNotice(last, '', s) }
  }
}

export const addNotice = (n: Notice): void => {
  notices = [...notices, n].slice(-20)
}

/** Says that something new came in; the text itself is read only after a yes. */
export const announceNotices = async (fresh: Notice[]): Promise<Reply | null> => {
  if (!fresh.length || question()) return null
  const s = await loadSettings()
  const last = fresh[fresh.length - 1]
  const from = senderOf(last.title) || last.app
  const l =
    fresh.length > 1
      ? line(
          `${fresh.length} naye notification aaye hain, aakhri ${last.app} se. Padhu?`,
          `${fresh.length} नए नोटिफ़िकेशन आए हैं, आख़िरी ${last.app} से। पढ़ूँ?`,
          `${fresh.length} new notifications, the last one from ${last.app}. Shall I read them?`
        )
      : chatOf(last)
        ? line(
            `${last.app} par ${from} ka message aaya hai. Padhu?`,
            `${last.app} पर ${from} का मैसेज आया है। पढ़ूँ?`,
            `${from} sent you a message on ${last.app}. Shall I read it?`
          )
        : line(
            `${last.app} ka notification aaya hai. Padhu?`,
            `${last.app} का नोटिफ़िकेशन आया है। पढ़ूँ?`,
            `A notification from ${last.app}. Shall I read it?`
          )
  return finish(
    {
      line: l,
      ask: {
        kind: 'YES_NO',
        quiet: true,
        yes: () => {
          notices = notices.filter((n) => !fresh.includes(n))
          return readNotices(fresh, s)
        }
      }
    },
    s
  )
}

/* ---------------- Opening things ---------------- */

const opening = (name: string): Answer => ({
  line: line(`${name} khol raha hu.`, `${name} खोल रहा हूँ।`, `Opening ${name}.`)
})

const open = async (i: Extract<Intent, { name: 'OPEN' }>, s: Settings): Promise<Answer> => {
  if (i.kind === 'any') {
    const found = await findApp(i.what)
    if (found) {
      await openApp(found)
      return opening(found.name)
    }
    const site = findSite(i.what)
    if (site) {
      await openSite(site.url)
      return opening(site.name)
    }
  }
  const path = await findPath(i.what, i.kind, s.roots)
  if (path) {
    if (i.inCode) {
      await openInCode(path.path)
      return { ...opening(path.name), list: [path.path] }
    }
    // A file is shown in its folder, never started: a misheard name must not run a program.
    if (path.folder) await shell.openPath(path.path)
    else shell.showItemInFolder(path.path)
    return { ...opening(path.name), list: [path.path] }
  }
  return {
    line: line(
      `"${i.what}" nahi mila. Naam galat suna ho to Settings me "My words" me jod dijiye.`,
      `"${i.what}" नहीं मिला। नाम ग़लत सुना हो तो सेटिंग्स में जोड़ दीजिए।`,
      `I could not find "${i.what}". If I misheard the name, add it under "My words" in Settings.`
    )
  }
}

const close = async (what: string): Promise<Answer> => {
  const found = what ? await findApp(what) : null
  if (!found)
    return {
      line: line(
        'Kaunsa app band karu, samajh nahi aaya.',
        'कौन सा ऐप बंद करूँ, समझ नहीं आया।',
        'I did not understand which app to close.'
      )
    }
  return {
    line: line(`${found.name} band kar du?`, `${found.name} बंद कर दूँ?`, `Close ${found.name}?`),
    ask: {
      kind: 'YES_NO',
      yes: async () =>
        (await closeApp(found))
          ? { line: done }
          : {
              line: line(
                `${found.name} khula nahi hai.`,
                `${found.name} खुला नहीं है।`,
                `${found.name} is not open.`
              )
            }
    }
  }
}

const EXAMPLES = [
  'Aaj kya kaam karna hai',
  'CLMA 2 ka status batao / CLMA 2 ko in progress me daalo',
  'Meri attendance laga do / Time out kar do',
  'Timesheet me kya hai / Timesheet bhar do / CLMA 2 par 2 ghante likho',
  'Slack kholo / Logora folder VS Code me kholo / Chrome band karo',
  'Google par mausam search karo / YouTube par gaana chalao',
  'Rahul ko Slack par message karo ki main aa raha hu',
  'Kya message aaya hai / Reply karo',
  '10 minute baad yaad dilana ki call karna hai',
  'Main ja raha hu (guard mode) / Screen lock karo',
  'Volume badhao / Screenshot lo / Battery kitni hai'
]

/* ---------------- Commands ---------------- */

const runIntent = async (i: Intent, s: Settings): Promise<Answer> => {
  switch (i.name) {
    case 'MY_WORK':
      return myWork()
    case 'TICKET_STATUS':
      return withTicket(i.ticket, ticketStatus)
    case 'TICKET_MOVE':
      return withTicket(i.ticket, (t) => moveTicket(t, i.to))
    case 'TICKET_COMMENT':
      return withTicket(i.ticket, (t) => commentOn(t, i.text))
    case 'LOG_TIME':
      return withTicket(i.ticket, (t) => logTime(t, i.minutes))
    case 'ATTENDANCE':
      return attendance(i.action)
    case 'TIMESHEET_SHOW':
      return showTimesheet(i.day)
    case 'TIMESHEET_FILL':
      return fillTimesheet(i.day)
    case 'OPEN':
      return open(i, s)
    case 'CLOSE':
      return close(i.what)
    case 'SEARCH':
      if (!i.what)
        return {
          line: line('Kya search karu?', 'क्या सर्च करूँ?', 'What should I search for?'),
          ask: { kind: 'TEXT', take: (h) => runIntent({ ...i, what: pickText(h) }, s) }
        }
      await search(i.where, i.what)
      return {
        line: line(
          `"${i.what}" search kar raha hu.`,
          `"${i.what}" सर्च कर रहा हूँ।`,
          `Searching for "${i.what}".`
        )
      }
    case 'MESSAGE':
      return message(i.app, i.to, i.text, s)
    case 'REPLY':
      if (!lastNotice)
        return {
          line: line(
            'Abhi koi message nahi hai jiska jawab du.',
            'अभी कोई मैसेज नहीं है जिसका जवाब दूँ।',
            'There is no message to reply to.'
          )
        }
      return answerNotice(lastNotice, i.text, s)
    case 'READ_NOTIFICATIONS': {
      if (!notices.length)
        return {
          line: line(
            'Koi naya notification nahi hai.',
            'कोई नया नोटिफ़िकेशन नहीं है।',
            'There are no new notifications.'
          )
        }
      const list = notices
      notices = []
      return readNotices(list, s)
    }
    case 'NOTIFICATIONS':
      await hooks.settings({ announceNotifications: i.on })
      return {
        line: i.on
          ? line(
              'Ab notification bataunga.',
              'अब नोटिफ़िकेशन बताऊँगा।',
              'I will tell you about notifications.'
            )
          : line(
              'Ab notification nahi bataunga.',
              'अब नोटिफ़िकेशन नहीं बताऊँगा।',
              'I will keep quiet about notifications.'
            )
      }
    case 'GUARD': {
      if (!i.on) return welcomeBack()
      if (!(await loadVoice()).length)
        return {
          line: line(
            'Pehle Settings me apni awaaz save kijiye, tabhi main aapko pehchaan paunga. Screen lock kar du?',
            'पहले सेटिंग्स में अपनी आवाज़ सेव कीजिए, तभी मैं आपको पहचान पाऊँगा। स्क्रीन लॉक कर दूँ?',
            'Please save your voice in Settings first, so that I can recognise you. Shall I lock the screen instead?'
          ),
          ask: {
            kind: 'YES_NO',
            yes: async () => {
              await lockScreen()
              return { line: done }
            }
          }
        }
      setGuard(true)
      return {
        line: line(
          'Theek hai, main nazar rakhunga. Kisi ne chhua to puchhunga, aur screen lock kar dunga.',
          'ठीक है, मैं नज़र रखूँगा। किसी ने छुआ तो पूछूँगा, और स्क्रीन लॉक कर दूँगा।',
          'Okay, I am watching. If somebody touches the computer I will ask, and lock the screen.'
        )
      }
    }
    case 'LOCK':
      setTimeout(() => void lockScreen(), 1500)
      return {
        line: line('Screen lock kar raha hu.', 'स्क्रीन लॉक कर रहा हूँ।', 'Locking the screen.')
      }
    case 'TIME': {
      const t = clock(new Date())
      return { line: line(`${t} baje hain.`, `${t} बजे हैं।`, `It is ${t}.`) }
    }
    case 'DATE': {
      const d = new Date()
      const name = (l: string): string => d.toLocaleDateString(l, { weekday: 'long' })
      return {
        line: line(
          `Aaj ${name('en-GB')}, ${day(d)} hai.`,
          `आज ${name('hi-IN')}, ${day(d)} है।`,
          `Today is ${name('en-GB')}, ${day(d)}.`
        )
      }
    }
    case 'BATTERY': {
      const b = await battery()
      if (!b)
        return {
          line: line(
            'Is computer me battery nahi hai.',
            'इस कंप्यूटर में बैटरी नहीं है।',
            'This computer has no battery.'
          )
        }
      return {
        line: line(
          `Battery ${b.percent} percent hai${b.charging ? ', charge ho rahi hai' : ''}.`,
          `बैटरी ${b.percent} प्रतिशत है${b.charging ? ', चार्ज हो रही है' : ''}।`,
          `The battery is at ${b.percent} percent${b.charging ? ' and charging' : ''}.`
        )
      }
    }
    case 'VOLUME':
      await volume(i.to)
      return { line: done }
    case 'MEDIA':
      await media(i.key)
      return { line: done }
    case 'SCREENSHOT':
      return {
        line: line('Screenshot save ho gaya.', 'स्क्रीनशॉट सेव हो गया।', 'The screenshot is saved.'),
        list: [await screenshot()]
      }
    case 'REMIND': {
      const at = new Date()
      if (i.hour !== undefined) {
        at.setHours(i.hour, i.minute ?? 0, 0, 0)
        if (at.getTime() <= Date.now()) at.setDate(at.getDate() + 1)
      } else if (i.minutes) at.setTime(Date.now() + i.minutes * 60_000)
      else
        return {
          line: line(
            'Kitne minute baad yaad dilau?',
            'कितने मिनट बाद याद दिलाऊँ?',
            'In how many minutes?'
          ),
          ask: {
            kind: 'TEXT',
            take: async (h) => {
              const next = parseMany({ en: `remind ${h.en}`, hi: `remind ${h.hi}` })[0].intent
              if (next?.name !== 'REMIND' || (!next.minutes && next.hour === undefined))
                return { line: cancelled }
              return runIntent({ ...next, text: i.text }, s)
            }
          }
        }
      const text =
        i.text || (s.language === 'ENGLISH' ? 'your reminder' : 'aapne yaad dilane ko kaha tha')
      await addReminder(at.getTime(), text)
      const t = clock(at)
      return {
        line: line(
          `Theek hai, ${t} baje yaad dila dunga.`,
          `ठीक है, ${t} बजे याद दिला दूँगा।`,
          `Okay, I will remind you at ${t}.`
        ),
        list: [text]
      }
    }
    case 'HELP':
      return {
        line: line(
          'Aap ye sab bol sakte hain.',
          'आप यह सब बोल सकते हैं।',
          'You can say things like these.'
        ),
        list: EXAMPLES
      }
  }
}

export const welcomeBack = (): Answer => {
  setGuard(false)
  const touched = takeTouches()
  if (!touched.length)
    return {
      line: line(
        'Swagat hai. Kisi ne laptop nahi chhua.',
        'स्वागत है। किसी ने लैपटॉप नहीं छुआ।',
        'Welcome back. Nobody touched the computer.'
      )
    }
  const times = touched.map((t) => clock(new Date(t))).join(', ')
  return {
    line: line(
      `Swagat hai. Aapke peeche ${touched.length} baar kisi ne laptop chhua.`,
      `स्वागत है। आपके पीछे ${touched.length} बार किसी ने लैपटॉप छुआ।`,
      `Welcome back. Somebody touched the computer ${touched.length} times while you were away.`
    ),
    list: [times]
  }
}

/** Set by index.ts. */
export const hooks = {
  settings: async (change: Partial<Settings>): Promise<unknown> => change
}

export const greetOwner = async (): Promise<Reply> => finish(welcomeBack(), await loadSettings())

export const guardQuestion = async (): Promise<Reply> => {
  const s = await loadSettings()
  pending = null
  return reply(
    line(
      `Ye ${s.ownerName} ka laptop hai. Aap kaun hain? Apni awaaz me poora vaakya boliye.`,
      `यह ${s.ownerName} का लैपटॉप है। आप कौन हैं? अपनी आवाज़ में पूरा वाक्य बोलिए।`,
      `This is ${s.ownerName}'s computer. Who are you? Please say a full sentence.`
    ),
    s.language,
    { listen: true }
  )
}

const stranger = async (s: Settings): Promise<Reply> => {
  strangers++
  if (s.lockAfterStrangers > 0 && strangers >= s.lockAfterStrangers) {
    strangers = 0
    setTimeout(() => void lockScreen(), 2500)
    return reply(
      line(
        'Main is awaaz ko nahi pehchaanta. Screen lock kar raha hu.',
        'मैं इस आवाज़ को नहीं पहचानता। स्क्रीन लॉक कर रहा हूँ।',
        'I do not know this voice. Locking the screen.'
      ),
      s.language
    )
  }
  return reply(
    line(
      `Main sirf ${s.ownerName} ki awaaz par kaam karta hu.`,
      `मैं सिर्फ़ ${s.ownerName} की आवाज़ पर काम करता हूँ।`,
      `I only work for ${s.ownerName}'s voice.`
    ),
    s.language
  )
}

const handle = async (h: Heard, s: Settings, known: boolean): Promise<Answer> => {
  const q = question()
  pending = null
  if (q?.kind === 'TEXT') {
    if (/^(cancel|rehne do|kuch nahi|nahi|no|chhodo)$/.test(pickText(h).trim()))
      return { line: cancelled }
    return q.take(h)
  }
  if (q?.kind === 'YES_NO') {
    const a = yesOrNo(h)
    if (a === 'YES') return q.yes()
    if (a === 'NO') return q.no ? q.no() : { line: cancelled }
    // Not an answer: maybe a new command, else ask again.
  }
  const parsed = parseMany(h, s.corrections)
  const first = parsed[0]
  if (!first.intent) {
    if (q)
      return {
        line: line('Haan ya nahi boliye.', 'हाँ या नहीं बोलिए।', 'Please say yes or no.'),
        ask: q
      }
    if (calledJarvis(h))
      return {
        line: line('Haan, boliye.', 'हाँ, बोलिए।', 'Yes, tell me.'),
        ask: { kind: 'TEXT', take: (next) => handle(next, s, known) }
      }
    if (s.ai !== 'OFF' && first.text.split(' ').length > 2) {
      const text = await askAi(s.ai, `${h.hi}\n(or in English: ${h.en})`, s.language === 'ENGLISH')
      return { line: line(text, text, text) }
    }
    return {
      line: line(
        'Samajh nahi aaya. "Help" boliye to bataunga ki main kya kar sakta hu.',
        'समझ नहीं आया। "हेल्प" बोलिए तो बताऊँगा कि मैं क्या कर सकता हूँ।',
        'I did not understand. Say "help" to hear what I can do.'
      ),
      list: [h.hi, h.en].filter(Boolean)
    }
  }
  if (!known && parsed.some((p) => !HARMLESS.has(p.intent?.name ?? '')))
    return {
      line: line(
        'Awaaz pehchaanne ke liye thoda lamba vaakya boliye.',
        'आवाज़ पहचानने के लिए थोड़ा लंबा वाक्य बोलिए।',
        'Please say a longer sentence, so that I can recognise your voice.'
      )
    }
  let answer: Answer = { line: done }
  for (const p of parsed) {
    if (!p.intent) continue
    answer = await runIntent(p.intent, s)
    if (answer.ask) break
  }
  return answer
}

export const onHeard = async (h: Heard): Promise<Reply | null> => {
  const r = await respond(h)
  if (!r || h.typed) return r
  return { ...r, heard: heardText(h, (await loadSettings()).corrections) }
}

const respond = async (h: Heard): Promise<Reply | null> => {
  const s = await loadSettings()
  if (!h.en.trim() && !h.hi.trim()) return null
  const asked = question() !== null

  if (guardOn() && guardAsking()) {
    if ((await whoSpoke(h.print, s.voiceMatch)) === 'OWNER') return greetOwner()
    await lockNow()
    return reply(
      line('Screen lock kar raha hu.', 'स्क्रीन लॉक कर रहा हूँ।', 'Locking the screen.'),
      s.language
    )
  }
  if (h.background && !asked && !calledJarvis(h)) return null

  let known = true
  if (s.voiceLock && !h.typed && (await loadVoice()).length) {
    const who = await whoSpoke(h.print, s.voiceMatch)
    if (who === 'STRANGER') return stranger(s)
    if (who === 'OWNER') strangers = 0
    // A short "haan" is fine: the owner's own command asked the question.
    known = who === 'OWNER' || asked
  }
  try {
    return finish(await handle(h, s, known), s)
  } catch (e) {
    return finish(errorAnswer(e), s)
  }
}

export const onSilence = async (): Promise<Reply | null> => {
  const q = question()
  pending = null
  if (!q || (q.kind === 'YES_NO' && q.quiet)) return null
  return reply(cancelled, (await loadSettings()).language)
}
