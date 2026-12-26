import { tmpdir } from 'os'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { joinSpelled } from '../src/main/nlu/numbers'
import { normalise, parse } from '../src/main/nlu/parse'
import { allProjects, inHindi, knownProject, setProjects } from '../src/main/nlu/projects'
import { settle } from '../src/main/hearing'

/* eslint-disable @typescript-eslint/no-explicit-any */

const asked: string[] = []
vi.mock('electron', () => {
  const nothing: any = new Proxy(() => undefined, {
    get: (_, k) => (k === 'then' ? undefined : nothing),
    apply: () => nothing
  })
  return {
    app: {
      getPath: (n: string) => `${tmpdir()}/tikora-test-number/${n}`,
      getVersion: () => '1',
      isPackaged: false,
      on: () => 0,
      getAppPath: () => '.'
    },
    safeStorage: { isEncryptionAvailable: () => false },
    powerMonitor: { getSystemIdleTime: () => 0 },
    screen: { getCursorScreenPoint: () => ({ x: 0, y: 0 }) },
    BrowserWindow: nothing,
    Notification: nothing,
    ipcMain: nothing,
    dialog: nothing,
    shell: nothing,
    session: nothing,
    net: nothing,
    desktopCapturer: nothing,
    clipboard: nothing
  }
})
const PROJECTS = [
  { key: 'KVR', name: 'Kaveri (North) - Harbour Mobile App', system: 'VELOCITYX' },
  { key: 'CLMA', name: 'Clinic - Harbour Mobile App', system: 'VELOCITYX' },
  { key: 'LOG', name: 'Logora - Harbour Mobile App', system: 'VELOCITYX' },
  { key: 'STM', name: 'STOM - Harbour Mobile App', system: 'VELOCITYX' }
]
/** In the account, but not picked in Tikora and without a ticket of mine. */
const LIVE = [{ key: 'KVW', name: 'Kaveri (North) - Harbour' }]
/** The same customers in a second ticket system. */
const OLD = [
  { key: 'KMA', name: 'Kaveri Mobile App' },
  { key: 'STM', name: 'STOM Mobile App' }
]
const TITLES: Record<string, string> = {
  'KVR-002': 'Login page crash',
  'KVR-014': 'Invoice PDF',
  'KVR-102': 'Meter report',
  'CLMA-002': 'Doctor list',
  'LOG-007': 'Search logs',
  'STM-002': 'Bill print',
  'KMA-002': 'Same number, old system',
  // Closed or of somebody else
  'NVA-003': 'Seat map',
  'NVA-009': 'Refund bug',
  'KVR-055': 'Old export'
}
const ticket = (key: string): any => ({
  key,
  title: TITLES[key],
  status: 'to do',
  priority: 'low',
  type: 'Task',
  project: key.split('-')[0],
  system: key.startsWith('KMA') ? 'JIRA_CLOUD' : 'VELOCITYX',
  due: null,
  updated: ''
})
vi.mock('../src/main/tikora', async (real) => ({
  ...((await real()) as object),
  forgetTickets: () => undefined,
  myTickets: async () =>
    Object.keys(TITLES)
      .filter((k) => !/KVR-055|NVA|KMA/.test(k))
      .map(ticket),
  callTikora: async (tool: string, args: any = {}) => {
    if (tool === 'list_targets')
      return {
        profiles: [
          { name: 'W', system: 'JIRA_CLOUD', my_companies: OLD },
          { name: 'V', system: 'VELOCITYX', my_companies: PROJECTS }
        ],
        mapped_folders: [{ name: 'PowerGrid-Portal', projects: ['KVR'] }]
      }
    if (tool === 'list_metadata') return { projects: [...LIVE, ...PROJECTS] }
    if (tool === 'project_tickets')
      return { tickets: args.project === 'NVA' ? [ticket('NVA-003'), ticket('NVA-009')] : [] }
    if (tool === 'connection_status') return { confirm_level: 'ALWAYS' }
    if (tool === 'get_ticket') {
      asked.push(args.key)
      if (!TITLES[args.key]) throw new Error('not found')
      return { ...ticket(args.key), comments: [] }
    }
    if (tool === 'search_tickets') return { tickets: [] }
    return { preview: true, will_change: args, confirm_token: 'x' }
  }
}))

let say: (t: string, guesses?: any) => Promise<any>
beforeAll(async () => {
  const brain = await import('../src/main/brain')
  say = (t) => brain.onHeard({ en: t, hi: t, typed: true })
}, 60_000)
beforeEach(async () => {
  setProjects(PROJECTS)
  await say('cancel')
  asked.length = 0
})
const last = async (...all: string[]): Promise<string> => {
  let r: any
  for (const t of all) r = await say(t)
  return JSON.stringify(r)
}

describe('numbers as they are said', () => {
  it.each([
    ['zero zero two', '002'],
    ['जीरो जीरो दो', '002'],
    ['शून्य शून्य दो', '002'],
    ['double zero two', '002'],
    ['one hundred two', '102'],
    ['one hundred and two', '102'],
    ['one zero two', '102'],
    ['one oh two', '102'],
    ['ek sau do', '102'],
    ['एक सौ दो', '102'],
    ['सौ दो', '102'],
    ['एक जीरो दो', '102'],
    ['वन जीरो टू', '102'],
    ['do sau pandrah', '215'],
    ['दो सौ पचपन', '255'],
    ['one twenty five', '125'],
    ['twenty five', '25'],
    ['पचहत्तर', '75'],
    ['two thousand five', '2005'],
    ['१०२', '102'],
    ['kaveri do', 'kaveri 2'],
    ['kaveri ka number do ticket', 'kaveri ka number 2 ticket'],
    ['कावेरी दो', 'कावेरी 2'],
    ['kaveri one zero two', 'kaveri 102'],
    ['c l m a two', 'clma 2'],
    // Not everything next to a number is part of it.
    ['kaveri 2 par do ghante likho', 'kaveri 2 par 2 ghante likho'],
    ['clma two thirty minutes', 'clma 2 30 minutes'],
    ['clma 2 2 ghante', 'clma 2 2 ghante'],
    ['do teen ghante', 'do 3 ghante'],
    ['kaveri 2 done kar do', 'kaveri 2 done kar do'],
    ['move kaveri 2 to done', 'move kaveri 2 to done'],
    ['move kaveri two to done', 'move kaveri 2 to done'],
    ['from 7 to 9 baje', 'from 7 to 9 baje'],
    ['kaveri ko review me daal do', 'kaveri ko review me daal do'],
    ['kaveri ka ek naya ticket', 'kaveri ka ek naya ticket'],
    ['kar do number 2', 'kar do number 2'],
    ['time out kar do', 'time out kar do']
  ])('%s', (said, want) => expect(joinSpelled(said)).toBe(want))
})

describe('which ticket is meant', () => {
  it.each([
    'kaveri 2 ka status',
    'kaveri do',
    'kaveri two',
    'sirf kaveri 2',
    'kaveri zero zero two',
    'kaveri ka number 2 ticket',
    'kaveri ka do number ticket',
    'kaveri ka ticket number do',
    'kaveri ka 2 number wala ticket',
    'ticket number 2 kaveri ka',
    '2 number kaveri ka ticket',
    'कावेरी का दो नंबर टिकट',
    'कावेरी जीरो जीरो दो का स्टेटस बताओ'
  ])('%s', async (t) => expect(await last(t)).toMatch(/Login page crash/))

  it.each([
    'kaveri 102',
    'kaveri ek sau do',
    'kaveri one hundred two',
    'कावेरी एक सौ दो',
    'kaveri one zero two'
  ])('%s', async (t) => expect(await last(t)).toMatch(/Meter report/))

  it('changes and questions with a project name', async () => {
    expect(parse('kaveri ek sau do ko review me daalo').intent).toMatchObject({
      name: 'TICKET_MOVE',
      ticket: { number: 102, project: ['KVR'] }
    })
    expect(parse('kaveri 2 par 2 ghante likho').intent).toMatchObject({
      name: 'LOG_TIME',
      minutes: 120,
      ticket: { number: 2 }
    })
    expect(await last('kaveri 55 ka status batao')).toMatch(/Old export/)
    expect(await last('kaveri 77 ka status batao')).toMatch(
      /Kaveri me 77 number ka ticket nahi mila/
    )
  })
})

describe('names as they are in the ticket system', () => {
  it('a word that all projects share means none of them', () => {
    expect(knownProject('harbour')).toEqual([])
    expect(knownProject('kaveri').map((p) => p.key)).toContain('KVR')
  })
  it.each(['stom 2', 'स्टॉम दो', 's t m two', 'stom ka ticket number do'])('%s', async (t) =>
    expect(await last(t)).toMatch(/Bill print/)
  )
  it('says the short name', async () => {
    const r = await say('kaveri me kitne ticket hai')
    expect(r.show).toMatch(/^Kaveri me/)
    expect(allProjects().map((p) => p.key)).toEqual(expect.arrayContaining(['KVR']))
  })
})

it('a project that is new is looked up while he talks', async () => {
  const now = Date.now()
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 60_000)
  expect(await last('ticket navya ka hai')).toMatch(/navya.*nahi mila/)
  LIVE.push({ key: 'NVA', name: 'Navya Air - Harbour Mobile App' })
  clock.mockReturnValue(now + 120_000)
  const r = await say('ticket navya ka hai')
  expect(r.show).toMatch(/Navya Air me aapka khula ticket nahi hai.*2 khule ticket/)
  expect(await last('zero zero three')).toMatch(/Seat map/)
  expect(await last('navya nine ka status batao')).toMatch(/Refund bug/)
  clock.mockRestore()
})

describe('names of folders', () => {
  it.each(['ticket powergrid ka hai', 'powergrid ke kitne ticket hai'])('%s', async (t) => {
    setProjects([{ ...PROJECTS[0], folders: ['PowerGrid-Portal'] }, PROJECTS[1]], ['Meter-App'])
    expect(await last(t, 'zero zero two')).toMatch(/Login page/)
  })
  it('a folder without a project is looked for in the titles', async () => {
    setProjects(PROJECTS, ['Meter-App', 'node'])
    expect(await last('ticket meter ka hai')).toMatch(/Meter report/)
  })
  it('the name of a project counts more than a folder', () => {
    setProjects([PROJECTS[0], { ...PROJECTS[2], folders: ['kaveri-old'] }])
    expect(parse('kaveri 2').intent).toMatchObject({ ticket: { project: ['KVR'] } })
  })
})

describe('first the project, then only the number', () => {
  const FIRST = [
    'ticket kaveri ka hai',
    'kaveri ke ticket dikhao',
    'kaveri me kitne ticket hai',
    'कावेरी के कितने टिकट हैं'
  ]
  it.each(FIRST)('%s', async (t) => {
    const r = await say(t)
    expect(r.show).toMatch(/Kaveri me.*3 ticket/)
    expect(r.show).toMatch(/2, 14, 102|2, 102|Kaunsa/)
    expect(r.listen).toBe(true)
  })
  it.each([
    ['zero zero two', /Login page/],
    ['kaveri ka number 2 ticket', /Login page/],
    ['kaveri 2', /Login page/],
    ['do', /Login page/],
    ['दो', /Login page/],
    ['two', /Login page/],
    ['to', /Login page/],
    ['number 2', /Login page/],
    ['do number wala', /Login page/],
    ['102', /Meter report/],
    ['ek sau do', /Meter report/],
    ['one hundred two', /Meter report/],
    ['एक सौ दो', /Meter report/],
    ['chaudah', /Invoice PDF/],
    ['meter report wala', /Meter report/],
    ['55', /Old export/]
  ])('then "%s"', async (t, want) => {
    for (const f of FIRST) expect(await last(f, t)).toMatch(want)
  })

  it('asks again, and lets a new command through', async () => {
    const again = await last('ticket kaveri ka hai', '88')
    expect(again).toMatch(/88 number nahi mila/)
    expect(await last('14')).toMatch(/Invoice PDF/)
    expect(await last('ticket kaveri ka hai', 'kitne baje hain')).toMatch(/baje hain/)
    expect(await last('ticket kaveri ka hai', 'nahi')).toMatch(/nahi kiya/)
  })

  it('the project stays in mind; without one it asks which', async () => {
    expect(await last('ticket kaveri ka hai', '14', 'ticket number 2 ka status batao')).toMatch(
      /Login page/
    )
    expect(await last('clma ka ticket', 'ticket number 2 ka status batao')).toMatch(/Doctor list/)
  })
})

it('takes the reading that has both the project and the number', () => {
  const g = (text: string, sure: number): any => ({ text, sure, seconds: 1.5 })
  const h = settle(
    {
      en: 'a cavalry two',
      hi: 'कावेरी टू का स्टेटस',
      guesses: {
        free: [g('a cavalry to car status', 0.8), g('कावेरी दो का स्टेटस', 0.72)],
        command: [g('two status', 0.9), g('दो का स्टेटस', 0.92)]
      }
    },
    []
  )
  expect(normalise(h.hi)).toMatch(/^kaveri 2 /)
})

it('spells project names in Hindi for the speech engine', () => {
  expect(inHindi('kaveri')).toEqual(expect.arrayContaining(['कावेरी', 'कवेरी']))
  expect(inHindi('tikora')).toContain('टिकोरा')
})
