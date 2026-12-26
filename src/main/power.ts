import type { Settings } from '../shared/types'
import { knownFolders, saidFolder } from './actions/place'
import { saveAll, turnOff, type Place } from './actions/save'
import { hooks, type Answer } from './core'
import { fill, readText, spoken, texts } from './forms'
import type { Power } from './nlu/skills'
import { duration, join, line, type Line } from './say'

const COUNT_MS = 5000
/** The sentence before the countdown takes this long to say. */
const SPEECH_MS = 4000

let said: (a: Answer) => void = () => undefined
export const setPowerVoice = (tell: (a: Answer) => void): void => {
  said = tell
}

let planned: NodeJS.Timeout | null = null
let hide: (() => void) | null = null
/** Goes up with every start and stop, so that an old countdown never ends in a shutdown. */
let turn = 0

const stop = (): boolean => {
  const was = planned !== null
  if (planned) clearTimeout(planned)
  planned = null
  hide?.()
  hide = null
  turn++
  return was
}
const stopped = line('Theek hai, rok diya.', 'ठीक है, रोक दिया।', 'Okay, I stopped it.')

const off = (restart: boolean): Promise<Answer> =>
  turnOff(restart).then(
    () => ({
      line: restart
        ? line('Restart kar raha hu.', 'रीस्टार्ट कर रहा हूँ।', 'Restarting.')
        : line('Shut down kar raha hu. Bye.', 'शट डाउन कर रहा हूँ। बाय।', 'Shutting down. Bye.')
    }),
    (e: Error) => ({
      line: line('Ye nahi ho paya.', 'यह नहीं हो पाया।', 'That did not work.'),
      list: [e.message]
    })
  )

const fileName = (): string => {
  const d = new Date()
  const two = (n: number): string => String(n).padStart(2, '0')
  return `File ${d.getDate()} ${d.toLocaleString('en-GB', { month: 'short' })} ${d.getFullYear()} ${two(d.getHours())}.${two(d.getMinutes())}`
}
/** Characters that no system allows in a file name. */
const cleanName = (t: string): string =>
  t
    .replace(/[\\/:*?"<>|\p{Cc}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[. ]+$/, '')
    .trim()
    .slice(0, 80)

/** New files have no place yet: asks where they go and how they are called, then goes on. */
const askPlace = (
  names: string[],
  s: Settings,
  then: (place: Place) => Promise<Answer>,
  skip: () => Promise<Answer>
): Promise<Answer> => {
  const places = knownFolders()
  const n = names.length
  return fill(
    [
      {
        name: 'folder',
        optional: true,
        ask: line(
          `${n} nayi file kahin save nahi hai. Kahan save karu? Documents, Downloads ya folder ka naam boliye, ya "nahi".`,
          `${n} नई फ़ाइल कहीं सेव नहीं है। कहाँ सेव करूँ? डॉक्यूमेंट, डाउनलोड या फ़ोल्डर का नाम बोलिए, या "नहीं"।`,
          `${n} new file${n === 1 ? ' has' : 's have'} no place yet. Where shall I save? Say Documents, Downloads or a folder, or "no".`
        ),
        list: () => [
          ...names.map((x) => `Not saved: ${x}`),
          ...places.map((p) => `${p.name}: ${p.path}`),
          'Or: D drive, projects folder'
        ],
        read: async (h) => {
          for (const t of texts(h)) {
            const f = await saidFolder(t, s.roots)
            if (f) return f
          }
          return null
        }
      },
      {
        name: 'name',
        optional: true,
        ask: line(
          'File ka naam kya rakhu? "Nahi" boliye to main khud rakh dunga.',
          'फ़ाइल का नाम क्या रखूँ? "नहीं" बोलिए तो मैं ख़ुद रख दूँगा।',
          'What name? Say "no" and I will choose one.'
        ),
        read: (h) => cleanName(readText(h))
      }
    ],
    {},
    (v) =>
      v.folder ? then({ folder: String(v.folder), name: String(v.name ?? fileName()) }) : skip(),
    (v) => !('folder' in v) || v.folder !== undefined
  )
}

const savedIn = (place: Place): Line =>
  line(`${place.folder} me save kiya.`, `${place.folder} में सेव किया।`, `Saved in ${place.folder}.`)

const saveAndGo = async (restart: boolean, s: Settings): Promise<void> => {
  stop()
  const mine = turn
  said({
    line: line(
      'Aapka sara kaam save kar raha hu.',
      'आपका सारा काम सेव कर रहा हूँ।',
      'Saving all your work.'
    )
  })
  const next = async (place?: Place): Promise<Answer> => {
    const { saved, open, unnamed } = await saveAll(place)
    if (mine !== turn) return { line: stopped }
    const left = [...open, ...unnamed]
    if (!left.length) {
      const a = await off(restart)
      return {
        line: place ? join(savedIn(place), a.line) : a.line,
        list: a.list ?? saved.map((x) => `Saved: ${x}`)
      }
    }
    const anyway = async (): Promise<Answer> => ({
      line: line(
        `${left.length} jagah kaam save nahi hua. Phir bhi band kar du?`,
        `${left.length} जगह काम सेव नहीं हुआ। फिर भी बंद कर दूँ?`,
        `${left.length} could not be saved. Turn it off anyway?`
      ),
      list: left.map((o) => `Not saved: ${o}`),
      ask: { kind: 'YES_NO', yes: () => off(restart) }
    })
    return unnamed.length && !place ? askPlace(unnamed, s, next, anyway) : anyway()
  }
  const a = await next()
  if (mine === turn) said(a)
}

/** "Sab save karo", also with the place for new files in the same sentence. */
const saveOnly = async (text: string, s: Settings): Promise<Answer> => {
  const folder = await saidFolder(text, s.roots)
  const next = async (place?: Place): Promise<Answer> => {
    const { saved, open, unnamed } = await saveAll(place)
    const left = [...open, ...unnamed]
    const some = async (): Promise<Answer> => ({
      line: left.length
        ? line(
            `${left.length} file save nahi hui.`,
            `${left.length} फ़ाइल सेव नहीं हुई।`,
            `${left.length} could not be saved.`
          )
        : place
          ? savedIn(place)
          : line('Sab save kar diya.', 'सब सेव कर दिया।', 'Everything is saved.'),
      list: [...left.map((x) => `Not saved: ${x}`), ...saved.map((x) => `Saved: ${x}`)]
    })
    return unnamed.length && !place ? askPlace(unnamed, s, next, some) : some()
  }
  return next(folder ? { folder, name: fileName() } : undefined)
}

const countdown = (restart: boolean, s: Settings, before?: Line): Answer => {
  stop()
  const mine = turn
  const until = Date.now() + SPEECH_MS + COUNT_MS
  const go = (): void => {
    if (mine === turn) void saveAndGo(restart, s)
  }
  planned = setTimeout(go, until - Date.now())
  hide = hooks.countdown({
    title: restart ? 'Restart' : 'Shut down',
    message: restart ? 'Restarting this computer' : 'Shutting down this computer',
    until,
    cancel: () => {
      if (mine === turn) stop()
    },
    now: go
  })
  const l = restart
    ? line(
        '5 second me restart kar raha hu. Pehle sab save karunga. Rokna ho to "ruko" boliye.',
        '5 सेकंड में रीस्टार्ट कर रहा हूँ। पहले सब सेव करूँगा। रोकना हो तो "रुको" बोलिए।',
        'Restarting in 5 seconds, after saving your work. Say "stop" to cancel.'
      )
    : line(
        '5 second me laptop shut down kar raha hu. Pehle sab save karunga. Rokna ho to "ruko" boliye.',
        '5 सेकंड में लैपटॉप शट डाउन कर रहा हूँ। पहले सब सेव करूँगा। रोकना हो तो "रुको" बोलिए।',
        'Shutting down in 5 seconds, after saving your work. Say "stop" to cancel.'
      )
  const no = async (): Promise<Answer> => {
    if (mine === turn) stop()
    return { line: stopped }
  }
  return {
    line: before ? join(before, l) : l,
    ask: {
      kind: 'YES_NO',
      quiet: true,
      open: () => mine === turn,
      yes: async () => {
        go()
        return { line: line('Theek hai.', 'ठीक है।', 'Okay.') }
      },
      no,
      other: (h) =>
        /\b(ruko|roko|ruk|rok|stop|cancel|kainsal|mat|nahi|wait|vet)\b/.test(spoken(h))
          ? no()
          : null
    }
  }
}

export const power = async (
  to: Power['to'],
  minutes: number | undefined,
  text: string,
  s: Settings
): Promise<Answer> => {
  if (to === 'save') return saveOnly(text, s)
  if (to === 'cancel')
    return stop()
      ? { line: stopped }
      : {
          line: line(
            'Koi shut down set nahi hai.',
            'कोई शट डाउन सेट नहीं है।',
            'No shutdown is planned.'
          )
        }
  const restart = to === 'restart'
  if (!minutes) return countdown(restart, s)
  stop()
  planned = setTimeout(() => said(countdown(restart, s)), minutes * 60_000)
  const d = duration(minutes)
  return {
    line: line(
      `Theek hai, ${d.hinglish} baad sab save karke band kar dunga.`,
      `ठीक है, ${d.hindi} बाद सब सेव करके बंद कर दूँगा।`,
      `Okay, in ${d.english} I will save everything and turn it off.`
    )
  }
}
