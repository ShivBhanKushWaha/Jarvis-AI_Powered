import { describe, expect, it } from 'vitest'
import {
  calledJarvis,
  parse,
  parseBoth,
  saidMinutes,
  wantsLater,
  yesOrNo
} from '../src/main/nlu/parse'
import { roman } from '../src/main/nlu/roman'
import { bestMatch } from '../src/main/nlu/similar'

const hears = (en: string, hi: string): unknown => parseBoth({ en, hi }).intent

/** Real output of the two speech models for the same recording. */
describe('what the speech models really heard', () => {
  it.each([
    ['mary attendants lugar door', 'मेरी अटेंडेंस लगा दो', { name: 'ATTENDANCE', action: 'time_in' }],
    ['calm corner hair', 'आज क्या काम करना है', { name: 'MY_WORK' }],
    ['time sheet hair', 'टाइम शीट में क्या है', { name: 'TIMESHEET_SHOW', day: 'today' }],
    [
      'google poem or some such crew',
      'गूगल पर मौसम सर्च करो',
      { name: 'SEARCH', where: 'google', what: 'mausam' }
    ],
    ['screen locked the door', 'स्क्रीन लॉक कर दो', { name: 'LOCK' }],
    [
      'c n n door car status but now',
      'सी एल एम ए दो का स्टेटस बताओ',
      { name: 'TICKET_STATUS', ticket: { prefix: 'clma', number: 2 } }
    ],
    ['open flak', 'ओपेन सोर्स', { name: 'OPEN', what: 'flak', kind: 'any', inCode: false }],
    ['what is my work today', 'इस वक्त जाए', { name: 'MY_WORK' }],
    ['my attendance', 'मोहतरमा पेंट्स', { name: 'ATTENDANCE', action: 'time_in' }],
    [
      'open water a folder in we as code',
      'ओपेन एन एस करोड़',
      { name: 'OPEN', what: 'water', kind: 'folder', inCode: true }
    ],
    [
      'search google for weather in delhi',
      'स्विच ऑफ इंडिया वहीं',
      { name: 'SEARCH', where: 'google', what: 'weather in delhi' }
    ],
    ["jarvis show my time she's", 'शोमा शीर्ष', { name: 'TIMESHEET_SHOW', day: 'today' }],
    [
      'remind me after ten minutes to call the client',
      'विमान में मिनट शिखा रिक्वायर्ड',
      { name: 'REMIND', minutes: 10, text: 'call the client' }
    ]
  ])('%s | %s', (en, hi, want) => expect(hears(en, hi)).toEqual(want))

  it('message with free text', () => {
    expect(
      hears('course core per message', 'राहुल को स्लैक पर मैसेज का की में दस मिनट में आ रहा हूं')
    ).toMatchObject({
      name: 'MESSAGE',
      app: 'slack',
      to: 'rahul',
      text: 'mein 10 minute mein a raha hoon'
    })
  })
})

describe('typed Hinglish and English', () => {
  it.each([
    [
      'clma-002 ko in progress me daalo',
      { name: 'TICKET_MOVE', ticket: { prefix: 'clma', number: 2 }, to: 'in progress' }
    ],
    ['isko done kar do', { name: 'TICKET_MOVE', ticket: { last: true }, to: 'done' }],
    [
      'move clma 2 to client review',
      { name: 'TICKET_MOVE', ticket: { prefix: 'clma', number: 2 }, to: 'client review' }
    ],
    ['iska status batao', { name: 'TICKET_STATUS', ticket: { last: true } }],
    ['meri timesheet bhar do', { name: 'TIMESHEET_FILL', day: 'today' }],
    ['kal ki timesheet dikhao', { name: 'TIMESHEET_SHOW', day: 'yesterday' }],
    [
      'clma 2 par 2 ghante likho',
      { name: 'LOG_TIME', ticket: { prefix: 'clma', number: 2 }, minutes: 120 }
    ],
    [
      'clma 2 me 1 ghanta 30 minute dalo',
      { name: 'LOG_TIME', ticket: { prefix: 'clma', number: 2 }, minutes: 90 }
    ],
    ['time out kar do', { name: 'ATTENDANCE', action: 'time_out' }],
    ['meri attendance lagi hai kya', { name: 'ATTENDANCE', action: 'status' }],
    [
      'logora folder vs code me kholo',
      { name: 'OPEN', what: 'logora', kind: 'folder', inCode: true }
    ],
    ['vs code kholo', { name: 'OPEN', what: 'visual studio code', kind: 'any', inCode: false }],
    ['chrome band karo', { name: 'CLOSE', what: 'chrome' }],
    ['youtube par arijit singh chalao', { name: 'SEARCH', where: 'youtube', what: 'arijit singh' }],
    ['youtube kholo', { name: 'OPEN', what: 'youtube', kind: 'any', inCode: false }],
    [
      'send a message to rahul on slack that i am coming',
      { name: 'MESSAGE', app: 'slack', to: 'rahul', text: 'i am coming' }
    ],
    [
      'priya ko whatsapp par message bhejo',
      { name: 'MESSAGE', app: 'whatsapp', to: 'priya', text: '' }
    ],
    ['reply karo ki aa raha hu', { name: 'REPLY', text: 'aa raha hu' }],
    ['kya message aaya hai', { name: 'READ_NOTIFICATIONS' }],
    ['notification band karo', { name: 'NOTIFICATIONS', on: false }],
    ['main ja raha hu', { name: 'GUARD', on: true }],
    ['laptop par nazar rakho', { name: 'GUARD', on: true }],
    ['guard mode off karo', { name: 'GUARD', on: false }],
    ['awaaz badhao', { name: 'VOLUME', to: 'up' }],
    ['volume kam karo', { name: 'VOLUME', to: 'down' }],
    ['kitna time hua hai', { name: 'TIME' }],
    ['aaj ki date kya hai', { name: 'DATE' }],
    ['battery kitni hai', { name: 'BATTERY' }],
    ['screenshot lo', { name: 'SCREENSHOT' }],
    [
      'shaam 5 baje yaad dilana ki report bhejni hai',
      { name: 'REMIND', hour: 17, minute: 0, text: 'report bhejni hai' }
    ],
    [
      'clma 2 par comment likho kaam ho gaya',
      { name: 'TICKET_COMMENT', ticket: { prefix: 'clma', number: 2 }, text: 'kaam ho gaya' }
    ]
  ])('%s', (said, want) => expect(parse(said).intent).toEqual(want))

  it('does nothing with small talk', () => {
    expect(parse('kal ghar chalenge na bhai').intent).toBeNull()
    expect(parse('').intent).toBeNull()
  })
})

describe('yes / no', () => {
  it.each([
    ['ha', 'हाँ', 'YES'],
    ['nah', 'नहीं', 'NO'],
    ['yes', 'किया', 'YES'],
    ['no', '', 'NO'],
    ['yes', 'नहीं', null],
    ['', '', null]
  ])('%s | %s', (en, hi, want) => expect(yesOrNo({ en, hi })).toBe(want))
})

it('hears its name', () => {
  expect(calledJarvis({ en: '', hi: 'जार्विस क्रोम खोलो' })).toBe(true)
  expect(calledJarvis({ en: 'the service is down', hi: 'सर्विस' })).toBe(false)
})

it('writes Hindi in Roman letters', () => {
  expect(roman('स्क्रीन लॉक करना')).toBe('skrin lok karna')
  expect(roman('राहुल समझ')).toBe('rahul samajh')
})

it('finds names that sound alike', () => {
  const apps = ['Google Chrome', 'Slack', 'Visual Studio Code', 'Calculator', 'Calendar', 'Notepad']
  const find = (s: string): string | null => bestMatch(s, apps, (x) => x)
  expect(find('krom')).toBe('Google Chrome')
  expect(find('slaik')).toBe('Slack')
  expect(find('kailkuletar')).toBe('Calculator')
  expect(find('notpaid')).toBe('Notepad')
  expect(find('zebra')).toBeNull()
})

describe('CodeSentinel', () => {
  it.each([
    ['can do', 'कोर्ट सेंटिनल से स्कैन कर दो', ''],
    ['cus can do', 'लोगोरा फ़ोल्डर का स्कैन कर दो', 'logora'],
    ['vulnerability chick care law', 'वल्नरेबल नीति चेक कर लो', ''],
    ['security chick crew', 'सिक्योरिटी चेक करो', ''],
    ['check vulnerabilities in logora', '', 'logora'],
    ['code sentonal se scan kr du', 'code sentonal se scan kr du', ''],
    ['scan my project with code sentinel', '', '']
  ])('%s | %s', (en, hi, what) => expect(hears(en, hi)).toEqual({ name: 'SCAN', what }))

  it('tells the result and opens the program', () => {
    expect(parse('scan ka result batao').intent).toEqual({ name: 'SCAN_RESULT' })
    expect(parse('code sentinel kholo').intent).toMatchObject({ name: 'OPEN' })
  })
})

describe('answers to a reminder', () => {
  it.each([
    ['panda minute but pooch now', 'पंद्रह मिनट बाद पूछना', true],
    ['bug me', 'बाद में', true],
    ['nah', 'अभी नहीं', true],
    ['nah', 'आज नहीं', false],
    ['en lugar do', 'हां लगा दो', false],
    ['later', '', true]
  ])('%s | %s: later %s', (en, hi, want) => expect(wantsLater({ en, hi })).toBe(want))

  it.each([
    ['hunter', 'एक घंटा', 60],
    ['ah ha hunter', 'आधा घंटा', 30],
    ['hunter', 'डेढ़ घंटा', 90],
    ['', 'साढ़े तीन घंटे', 210],
    ['hunger door', 'हां कर दो', null]
  ])('%s | %s: %s minutes', (en, hi, want) => expect(saidMinutes({ en, hi })).toBe(want))

  it('knows a yes with more words', () =>
    expect(yesOrNo({ en: 'en lugar do', hi: 'हां लगा दो' })).toBe('YES'))
})
