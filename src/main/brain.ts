import type { Contact, Heard, Reply, Settings } from '../shared/types'
import { closeApp, findApp, findSite, openApp, openInCode, openSite, search } from './actions/apps'
import { findPath } from './actions/files'
import { contactFor, draft, sendDraft, type ChatApp } from './actions/message'
import { battery, lockScreen, media, screenshot, volume } from './actions/system'
import { askAi } from './ai'
import {
  cancelled,
  change,
  clock,
  day,
  done,
  hooks,
  isoDay,
  remember,
  row,
  withTicket,
  learnNames,
  learnProjects,
  type Answer,
  type Question
} from './core'
import { guardAsking, guardOn, setGuard, takeTouches, wrongAnswer } from './guard'
import { commandOnly, saysJarvis, settle } from './hearing'
import type { Notice } from './notifications'
import { calledJarvis, heardText, parseMany, pickText, yesOrNo, type Intent } from './nlu/parse'
import { addReminder } from './reminders'
import { power, setPowerVoice } from './power'
import { runSkill } from './skills'
import { scanned } from './skills/tickets'
import { duration, join, line, reply } from './say'
import { loadSettings, loadVoice } from './settings'
import { callTikora, myTickets, type Data, type Ticket } from './tikora'
import { whoSpoke } from './voiceCheck'
import { dialog, shell } from 'electron'
import { basename, dirname } from 'path'

const QUESTION_MS = 60_000
let pending: { q: Question; until: number } | null = null
/** Asked last and still open after the microphone closed: a later "haan" answers it. */
let standing: Extract<Question, { kind: 'YES_NO' }> | null = null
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

const question = (): Question | null => {
  if (!pending || pending.until <= Date.now()) return null
  return pending.q.kind === 'YES_NO' && pending.q.open?.() === false ? null : pending.q
}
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
  // A "haan" must never reach an older question than the last one.
  if (a.ask) standing = a.ask.kind === 'YES_NO' && a.ask.open ? a.ask : null
  return reply(a.line, s.language, {
    list: a.list,
    listen: !!a.ask,
    yesNo: a.ask?.kind === 'YES_NO'
  })
}

/* ---------------- Things he says by himself ---------------- */

let news: Answer[] = []

/** Said as soon as nobody is talking. */
export const tell = (a: Answer): void => {
  if (!news.includes(a)) news.push(a)
}
setPowerVoice((a) => void loadSettings().then((s) => hooks.say(finish(a, s))))

export const nextNews = async (): Promise<Reply | null> => {
  news = news.filter((a) => a.ask?.kind !== 'YES_NO' || a.ask.open?.() !== false)
  if (!news.length || question()) return null
  // Plain sentences go together; a question ends the turn.
  const first = news.findIndex((a) => a.ask)
  const now = news.splice(0, first < 0 ? news.length : first + 1)
  const list = now.flatMap((a) => a.list ?? [])
  return finish(
    {
      line: join(...now.map((a) => a.line)),
      list: list.length ? list : undefined,
      ask: now[now.length - 1].ask
    },
    await loadSettings()
  )
}

/* ---------------- Tikora ---------------- */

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
  remember(sorted[0])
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
    const now = remember({ ...t, status: String(d?.status ?? t.status).replace(/_/g, ' ') })
    const comments = (d?.comments ?? []) as { author?: string; body?: string }[]
    const due = d?.dueDate ? new Date(d.dueDate) : null
    const dueOk = due && !Number.isNaN(due.getTime()) ? due : null
    return {
      line: join(
        line(
          `${t.title}: status ${now.status} hai.`,
          `${t.title}: स्टेटस ${now.status} है।`,
          `${t.title}: the status is ${now.status}.`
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
        row(now),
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
      remember({ ...t, status: now })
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

/* ---------------- CodeSentinel ---------------- */

const SCAN_MS = 60 * 60_000
let scanning: string | null = null
let lastScan: Answer | null = null

const scanResult = (name: string, r: Data): Answer => {
  if (r?.error) throw new Error(String(r.error))
  const n = (k: string): number => Number(r?.by_severity?.[k] ?? 0)
  const total = Number(r?.total_open ?? 0)
  const score = r?.risk?.score
  const points = score === undefined ? '' : String(Math.round(Number(score)))
  const fresh = Number(r?.since_last_scan?.new ?? 0)
  const groups = Object.entries(r?.top_groups ?? {}).flatMap(([severity, list]) =>
    (list as Data[]).map(
      (g) => `${severity}: ${g.title ?? g.rule} (${g.where}${g.count > 1 ? `, ${g.count}x` : ''})`
    )
  )
  return {
    line: join(
      total
        ? line(
            `${name} ka scan ho gaya. ${total} kamzori mili, ${n('CRITICAL')} critical aur ${n('HIGH')} high.`,
            `${name} का स्कैन हो गया। ${total} कमज़ोरी मिलीं, ${n('CRITICAL')} क्रिटिकल और ${n('HIGH')} हाई।`,
            `The scan of ${name} is done. ${total} findings, ${n('CRITICAL')} critical and ${n('HIGH')} high.`
          )
        : line(
            `${name} ka scan ho gaya. Koi kamzori nahi mili.`,
            `${name} का स्कैन हो गया। कोई कमज़ोरी नहीं मिली।`,
            `The scan of ${name} is done. Nothing was found.`
          ),
      ...(fresh
        ? [
            line(
              `Pichle scan ke baad ${fresh} nayi.`,
              `पिछले स्कैन के बाद ${fresh} नई।`,
              `${fresh} are new since the last scan.`
            )
          ]
        : []),
      ...(r?.status === 'PARTIAL'
        ? [
            line(
              'Kuchh files scan nahi ho payi.',
              'कुछ फ़ाइलें स्कैन नहीं हो पाईं।',
              'Some files could not be scanned.'
            )
          ]
        : []),
      ...(points
        ? [
            line(
              `Security score 100 me se ${points}.`,
              `सिक्योरिटी स्कोर 100 में से ${points}।`,
              `The security score is ${points} out of 100.`
            )
          ]
        : [])
    ),
    list: groups.slice(0, 12)
  }
}

const startScan = (path: string): Answer => {
  const name = basename(path)
  scanning = name
  scanned.path = path
  void callTikora('codesentinel_scan', { path }, SCAN_MS)
    .then((r) => {
      lastScan = scanResult(name, r)
      tell(lastScan)
    })
    .catch((e) =>
      tell({
        line: line(
          `${name} ka scan nahi ho paya.`,
          `${name} का स्कैन नहीं हो पाया।`,
          `The scan of ${name} did not work.`
        ),
        list: [(e as Error).message.slice(0, 400)]
      })
    )
    .finally(() => (scanning = null))
  return {
    line: line(
      `${name} ka scan shuru kar diya. Ho jane par bataunga.`,
      `${name} का स्कैन शुरू कर दिया। हो जाने पर बताऊँगा।`,
      `Scanning ${name}. I will tell you when it is done.`
    ),
    list: [path]
  }
}

const scan = async (what: string, s: Settings): Promise<Answer> => {
  if (scanning)
    return {
      line: line(
        `Abhi ${scanning} ka scan chal raha hai. Ho jane par bataunga.`,
        `अभी ${scanning} का स्कैन चल रहा है। हो जाने पर बताऊँगा।`,
        `I am still scanning ${scanning}. I will tell you when it is done.`
      )
    }
  if (!(await callTikora('codesentinel_status'))?.installed)
    return {
      line: line(
        'Iske liye CodeSentinel chahiye, wo is computer me install nahi hai.',
        'इसके लिए कोड सेंटिनल चाहिए, वह इस कंप्यूटर में इंस्टॉल नहीं है।',
        'This needs CodeSentinel, which is not installed on this computer.'
      )
    }
  const known = await hooks.folders()
  if (!what)
    return {
      line: line(
        'Kis project ka scan karu? Folder ka naam boliye.',
        'किस प्रोजेक्ट का स्कैन करूँ? फ़ोल्डर का नाम बोलिए।',
        'Which project shall I scan? Please say the name of its folder.'
      ),
      list: known.slice(0, 8).map((f) => basename(f)),
      ask: {
        kind: 'TEXT',
        take: (h) => {
          const i = parseMany({ en: `scan ${h.en}`, hi: `scan ${h.hi}` }, s.corrections)[0].intent
          return scan((i?.name === 'SCAN' && i.what) || pickText(h), s)
        }
      }
    }
  const found = await findPath(what, 'folder', [...new Set([...known, ...s.roots])])
  if (found) return startScan(found.path)
  return {
    line: line(
      `"${what}" folder nahi mila. Screen par khud chunenge?`,
      `"${what}" फ़ोल्डर नहीं मिला। स्क्रीन पर ख़ुद चुनेंगे?`,
      `I could not find the folder "${what}". Do you want to pick it on the screen?`
    ),
    ask: {
      kind: 'YES_NO',
      yes: async () => {
        const path = (await dialog.showOpenDialog({ properties: ['openDirectory'] })).filePaths[0]
        if (!path) return { line: cancelled }
        // Next time its neighbours are found by name too.
        const parent = dirname(path)
        if (dirname(parent) !== parent && !s.roots.includes(parent))
          await hooks.settings({ roots: [...s.roots, parent] })
        return startScan(path)
      }
    }
  }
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
  'Mera pura account review do',
  'Aaj kya kaam karna hai / High priority ticket / Bugs / Overdue / Pending kaun se hai',
  'Kis project me kitne ticket hai / Team ke ticket dikhao',
  'Ticket Kaveri ka hai, phir sirf number: 2 / zero zero two / ek sau do',
  'CLMA 2 ki poori jankari / CLMA 2 ke comments padho / CLMA 2 par comment likho ki ...',
  'Naya ticket banao / CLMA 2 Rahul ko assign karo / CLMA 2 ki priority high karo',
  'CLMA 2 ki due date 25 December karo / CLMA 2 ko in progress me daalo',
  'Attendance laga do / Time out kar do / Break shuru karo',
  'Timesheet bhar do / Timesheet check karo / Timesheet submit karo / CLMA 2 par 2 ghante likho',
  'Kitni chhutti bachi hai / Kal ki chhutti chahiye / Overtime dikhao',
  'Approval me kya hai / Sab approve karo (manager)',
  'Notification padho / Merge request dikhao / Sprint dikhao / Aaj ka plan batao',
  'Logora ka scan karo / Vulnerability check karo / Scan ka result batao',
  'Slack kholo / Logora folder VS Code me kholo / Google par mausam search karo',
  'Rahul ko Slack par message karo ki main aa raha hu / Reply karo',
  '10 minute baad yaad dilana ki call karna hai',
  'Sab kaam save karo / Sab files Documents me save karo',
  'Shut off my system (lock) / Shut down my system / Main ja raha hu (guard mode)',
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
      if (!notices.length) return runSkill('VX_NOTIFICATIONS', '', s)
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
      // At once: nobody should read the screen while Jarvis is still talking.
      await lockScreen()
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
    case 'SKILL':
      return runSkill(i.id, i.text, s)
    case 'POWER':
      return power(i.to, i.minutes, i.text, s)
    case 'SCAN':
      return scan(i.what, s)
    case 'SCAN_RESULT':
      return lastScan ?? scan('', s)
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
  return {
    line: line(
      `Swagat hai. Aapke peeche ${touched.length} baar kisi ne laptop chhua.`,
      `स्वागत है। आपके पीछे ${touched.length} बार किसी ने लैपटॉप छुआ।`,
      `Welcome back. Somebody touched the computer ${touched.length} times while you were away.`
    ),
    list: touched.map((t) => [clock(new Date(t.at)), ...t.said.map((x) => `"${x}"`)].join('  '))
  }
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

/**
 * `known`: the voice is fine for an answer; `owner`: also for a new command, which must not
 * slip in as the answer to a question.
 */
const handle = async (h: Heard, s: Settings, known: boolean, owner = known): Promise<Answer> => {
  const waiting = question()
  // Long after the question only a plain answer counts, never a command with a "nahi" in it.
  const late =
    !waiting &&
    standing?.open?.() &&
    pickText(h).trim().split(/\s+/).length <= 5 &&
    !parseMany(h, s.corrections)[0].intent
  const q = waiting ?? (late ? standing : null)
  pending = null
  if (q?.kind === 'TEXT') {
    const said = pickText(h).trim()
    if (q.none && /^(nahi|no|nah|kuch nahi|koi nahi|skip|khali|none|nothing|rehne do)$/.test(said))
      return q.none()
    if (/^(cancel|kainsal|rehne do|kuch nahi|nahi|no|chhodo)$/.test(said))
      return { line: cancelled }
    const taken = await q.take(h)
    if (taken) return taken
    return handle(settle(h, s.corrections), s, owner)
  }
  if (q?.kind === 'YES_NO') {
    const alone = commandOnly(h)
    const other = (await q.other?.(h)) ?? (alone && (await q.other?.(alone)))
    if (other) return other
    const a = yesOrNo(h) ?? (alone && yesOrNo(alone))
    if (a === 'YES') return q.yes()
    if (a === 'NO') return q.no ? q.no() : { line: cancelled }
    // Not an answer: maybe a new command, else ask again.
  }
  const parsed = parseMany(h, s.corrections)
  const first = parsed[0]
  if (!first.intent) {
    if (q && waiting)
      return {
        line: line('Haan ya nahi boliye.', 'हाँ या नहीं बोलिए।', 'Please say yes or no.'),
        ask: q
      }
    if (calledJarvis(h))
      return {
        line: line('Haan, boliye.', 'हाँ, बोलिए।', 'Yes, tell me.'),
        ask: { kind: 'TEXT', take: (next) => handle(next, s, owner) }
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
  if (!owner && parsed.some((p) => !HARMLESS.has(p.intent?.name ?? '')))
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
  const { corrections } = await loadSettings()
  return { ...r, heard: heardText(settle(h, corrections), corrections) }
}

const respond = async (heard: Heard): Promise<Reply | null> => {
  // The names of the projects are ready by the time they are needed.
  void learnProjects()
  const s = await loadSettings()
  const waiting = question()
  const asked = waiting !== null
  // Talk in the room asks nothing of the ticket system.
  if (!heard.background) await learnNames(heard)
  // Dictated answers stay as they were heard.
  const h = waiting?.kind === 'TEXT' ? heard : settle(heard, s.corrections)
  if (!h.en.trim() && !h.hi.trim() && !(asked && commandOnly(h))) return null

  if (guardOn() && guardAsking()) {
    if ((await whoSpoke(h.print, s.voiceMatch)) === 'OWNER') return greetOwner()
    const left = await wrongAnswer(heardText(h, s.corrections))
    if (!left)
      return reply(
        line(
          'Main aapko nahi pehchaanta. Screen lock kar diya.',
          'मैं आपको नहीं पहचानता। स्क्रीन लॉक कर दी।',
          'I do not know you. The screen is locked.'
        ),
        s.language
      )
    return reply(
      join(
        line(
          `Main aapko nahi pehchaan paya. ${left} mauka baaki.`,
          `मैं आपको नहीं पहचान पाया। ${left} मौक़ा बाकी।`,
          `I did not recognise you. ${left} attempt${left === 1 ? '' : 's'} left.`
        ),
        left % 2
          ? line(
              'Aap kaun hain, aur yahan kyon aaye hain? Poora vaakya boliye.',
              'आप कौन हैं, और यहाँ क्यों आए हैं? पूरा वाक्य बोलिए।',
              'Who are you, and why are you here? Please say a full sentence.'
            )
          : line(
              `Apna poora naam boliye, aur ${s.ownerName} se kya kaam hai?`,
              `अपना पूरा नाम बोलिए, और ${s.ownerName} से क्या काम है?`,
              `Say your full name, and what do you want from ${s.ownerName}?`
            )
      ),
      s.language,
      { listen: true }
    )
  }
  if (h.background && !asked && !saysJarvis(h)) return null
  // Without a tap everything in the room is heard: only what is clearly a command counts.
  if (h.open && !asked && !saysJarvis(h) && !parseMany(h, s.corrections)[0].intent) return null

  let known = true
  let owner = true
  if (s.voiceLock && !h.typed && (await loadVoice()).length) {
    const who = await whoSpoke(h.print, s.voiceMatch)
    if (who === 'STRANGER') return stranger(s)
    if (who === 'OWNER') strangers = 0
    // A short "haan" is fine: the owner's own command asked the question.
    owner = who === 'OWNER'
    known = owner || asked
  }
  try {
    return finish(await handle(h, s, known, owner), s)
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
