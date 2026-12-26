import { tmpdir } from 'os'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/* eslint-disable @typescript-eslint/no-explicit-any */

const calls: { tool: string; args: any }[] = []
const off = vi.fn(async () => undefined)
const save = vi.fn<
  (place?: {
    folder: string
    name: string
  }) => Promise<{ saved: string[]; open: string[]; unnamed: string[] }>
>(async () => ({
  saved: ['a.ts'],
  open: [] as string[],
  unnamed: [] as string[]
}))
const lock = vi.fn(async () => undefined)

vi.mock('electron', () => {
  const nothing: any = new Proxy(() => undefined, {
    get: (_, k) => (k === 'then' ? undefined : nothing),
    apply: () => nothing
  })
  return {
    app: {
      getPath: (n: string) => `${tmpdir()}/tikora-test/${n}`,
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
vi.mock('../src/main/actions/save', () => ({ saveAll: save, turnOff: off }))
vi.mock('../src/main/actions/system', () => ({
  lockScreen: lock,
  battery: vi.fn(),
  media: vi.fn(),
  screenshot: vi.fn(),
  volume: vi.fn()
}))

const D = (n: number): string => {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const T = [
  {
    key: 'CLMA-002',
    title: 'Login page crash',
    type: 'Bug',
    status: 'in_progress',
    priority: 'high',
    due: D(-3),
    updated: D(-1)
  },
  {
    key: 'CLMA-003',
    title: 'Invoice PDF',
    type: 'Task',
    status: 'todo',
    priority: 'low',
    due: D(0),
    updated: D(-9)
  },
  {
    key: 'CLMA-004',
    title: 'Search filter',
    type: 'Bug',
    status: 'review',
    priority: 'medium',
    due: null,
    updated: D(-9)
  }
]
const items = [
  {
    kind: 'leave',
    id: 'L1',
    person: 'Rahul Verma',
    from: D(1),
    to: D(2),
    name: 'Casual',
    reason: 'ghar jana hai'
  },
  { kind: 'day', id: 'D1', person: 'Priya Shah', from: D(-1), to: D(-1), minutes: 480 }
]
const READ: Record<string, (a: any) => any> = {
  connection_status: () => ({ confirm_level: 'ALWAYS', user: { name: 'Shiv', email: 'a@b.c' } }),
  my_work: () => ({
    systems: [
      { company: 'CLMA', tickets: T },
      { company: 'LOG', tickets: [{ ...T[1], key: 'LOG-001', title: 'Logs' }] }
    ]
  }),
  list_targets: () => ({
    profiles: [
      {
        name: 'VelocityX',
        system: 'VELOCITYX',
        my_companies: [
          { key: 'CLMA', name: 'Clinic Manager' },
          { key: 'LOG', name: 'Logora' }
        ]
      }
    ]
  }),
  list_members: () => ({
    members: [
      { name: 'Rahul Verma', email: 'r@x.y' },
      { name: 'Priya Shah', email: 'p@x.y' }
    ]
  }),
  get_ticket: () => ({
    ...T[0],
    status: 'In Progress',
    assignee: 'Shiv',
    description: '<p>It crashes.</p>',
    comments: [{ author: 'Rahul', body: 'Please <b>check</b>', created: D(-1) }],
    labels: ['ui']
  }),
  search_tickets: () => ({ tickets: T }),
  my_created_tickets: () => ({ tickets: T }),
  my_timesheet: () => ({
    timesheet: { entries: [{ id: 'e1', ticket_key: 'CLMA-002', duration_minutes: 90 }] },
    sent_back: [],
    categories: ['Meeting', 'Training']
  }),
  check_timesheet_day: () => ({
    logged: 90,
    attendance: 480,
    issues: [{ level: 'WARN', text: '6h 30m is not logged yet.' }]
  }),
  my_attendance: () => ({ record: { check_in_at: '2026-12-26T04:00:00Z' } }),
  attendance_history: () => ({
    days: [{ record_id: 'r1', attendance_date: D(-2), check_in_at: `${D(-2)}T04:00:00Z` }]
  }),
  my_leave: () => ({
    balances: [{ type: 'Casual', remaining: 4, taken: 2 }],
    types: ['Casual', 'Sick', 'Work From Home'],
    requests: []
  }),
  pending_approvals: () => ({ items, errors: [], manager: true }),
  my_overtime: () => ({
    mine: [{ work_date: D(-1), status: 'logged', start_time: '19:00:00', end_time: '21:00:00' }]
  }),
  my_notifications: () => ({ unread: 1, items: [{ title: 'New ticket', created_at: D(0) }] }),
  timer_status: () => ({ running: true, key: 'CLMA-002', minutes: 30 }),
  start_timer: () => ({ started: true }),
  my_day: () => ({ my_day: { focus: [{ id: 'f1', title: 'Fix login' }], carry_over: [] } }),
  my_tasks: () => ({
    tasks: [{ id: 't1', title: 'Pay the bill', source_module: 'personal_task' }]
  }),
  list_sprints: () => [{ name: 'Sprint 5', status: 'active', end_date: D(4) }],
  list_merge_requests: () => ({
    merge_requests: { items: [{ mr_key: 'MR-1', title: 'Fix login', status: 'open' }] }
  }),
  project_tickets: () => ({
    tickets: T.map((t) => ({ ...t, assignee: 'Rahul Verma', assigneeId: '1' })),
    people: [{ id: '1', name: 'Rahul Verma' }]
  }),
  ask_velocityx: () => ({ answer: 'All is fine.' }),
  search_velocityx: () => ({ tickets: T }),
  codesentinel_findings: () => ({ scan_id: 'S1' })
}

vi.mock('../src/main/tikora', async (load) => {
  const real = (await load()) as any
  const callTikora = async (tool: string, args: any = {}): Promise<any> => {
    if (READ[tool]) return READ[tool](args)
    if (!args.confirm_token) return { preview: true, will_change: { ...args }, confirm_token: 'x' }
    calls.push({ tool, args })
    if (tool === 'create_ticket') return { done: true, created: [{ ok: true, key: 'CLMA-009' }] }
    return { result: { ok: true } }
  }
  const list = READ.my_work({}).systems.flatMap((s: any) =>
    s.tickets.map((t: any) => ({ ...t, project: s.company, status: t.status.replace(/_/g, ' ') }))
  )
  return { ...real, callTikora, myTickets: async () => list, forgetTickets: () => undefined }
})

let say: (t: string) => Promise<any>
beforeEach(async () => {
  calls.length = 0
  if (!say) {
    const brain = await import('../src/main/brain')
    say = (t) => brain.onHeard({ en: t, hi: t, typed: true })
  }
  await say('cancel')
  // The first test loads the whole program.
}, 60_000)

/** Says one sentence after the other; the answers together. */
const talk = async (...all: string[]): Promise<any[]> => {
  const out: any[] = []
  for (const t of all) {
    const r = await say(t)
    const text = JSON.stringify(r)
    if (/TEST:|nahi ho paya|nahi aata|undefined|NaN/.test(text)) throw new Error(`${t}: ${text}`)
    out.push(r)
  }
  return out
}
const last = async (...all: string[]): Promise<any> => (await talk(...all)).at(-1)

describe('reading by voice', () => {
  it.each([
    ['high priority ticket kaun se hai', /1 ticket.*Login page crash/],
    ['bugs kaun se hai', /2 ticket/],
    ['overdue ticket batao', /1 ticket/],
    ['aaj kya due hai', /3 ticket.*Invoice/],
    ['logora me kitne ticket hai', /Logora me.*1 ticket/],
    ['kis project me kitne ticket hai', /2 project.*4 ticket.*Clinic Manager 3/],
    ['clma 2 ki poori jankari batao', /In Progress.*It crashes/],
    ['clma 2 ke comments padho', /Rahul ne likha: Please check/],
    ['mera pura account review karo', /4 khule ticket.*1 high.*2 request/],
    ['timesheet check karo', /1 baat/],
    ['is hafte ki timesheet dikhao', /likha hai/],
    ['meri kitni chhutti bachi hai', /Casual 4/],
    ['overtime dikhao', /1 overtime/],
    ['attendance history dikhao', /1 din/],
    ['aaj ka plan batao', /Fix login/],
    ['timer kitna hua', /30 minute/],
    ['clinic manager me sprint dikhao', /Sprint 5/],
    ['clinic manager ki merge request dikhao', /1 khuli/],
    ['team ke ticket dikhao clinic manager', /Rahul Verma 3/],
    ['mere personal task dikhao', /1 personal/],
    ['kaun login hai', /Shiv.*approve/],
    ['notification padho', /1 naye/]
  ])('%s', async (text, want) => expect((await last(text)).show).toMatch(want))
})

describe('changing by voice', () => {
  it.each<[string[], string, any]>([
    [
      [
        'naya ticket banao',
        'clinic manager',
        'bug',
        'Login is slow',
        'nahi',
        'high',
        'rahul',
        '4 ghante',
        'haan'
      ],
      'create_ticket',
      {
        type: 'Bug',
        title: 'Login is slow',
        priority: 'high',
        assignee: 'r@x.y',
        estimate_hours: 4,
        targets: [{ profile: 'VelocityX', project: 'CLMA' }]
      }
    ],
    [['clma 2 rahul ko assign karo', 'haan'], 'assign_ticket', { key: 'CLMA-002', user: 'r@x.y' }],
    [
      ['clma 2 ki priority low karo', 'haan'],
      'update_ticket',
      { key: 'CLMA-002', priority: 'low' }
    ],
    [['clma 2 ki due date kal karo', 'haan'], 'update_ticket', { due_date: D(1) }],
    [['clma 2 ka estimate 4 ghante karo', 'haan'], 'update_ticket', { estimate_hours: 4 }],
    [['clma 2 ka subtask banao', 'Write tests', 'haan'], 'add_subtask', { title: 'Write tests' }],
    [
      ['clma 2 ko clma 3 se link karo', 'haan'],
      'link_ticket',
      { key: 'CLMA-002', other: 'CLMA-003' }
    ],
    [['clma 2 accept karo', 'haan'], 'claim_ticket', { key: 'CLMA-002' }],
    [['clma 2 me label lagao', 'backend', 'haan'], 'update_ticket', { labels: ['ui', 'backend'] }],
    [
      ['review wale saare ticket done me daalo', 'haan'],
      'batch_tickets',
      { items: [{ key: 'CLMA-004', status: 'done' }] }
    ],
    [
      ['clma 2 ko sprint me daalo', 'sprint 5', 'haan'],
      'move_to_sprint',
      { sprint: 'Sprint 5', ticket_keys: ['CLMA-002'] }
    ],
    [['timesheet submit karo', 'haan'], 'submit_timesheet', { date: D(0) }],
    [
      ['meeting ke 1 ghanta likho', 'nahi', 'haan'],
      'log_other_time',
      { category: 'Meeting', hours: 1 }
    ],
    [
      ['timesheet ki entry delete karo', 'pehla', 'haan'],
      'edit_time_entry',
      { entry_id: 'e1', delete: true }
    ],
    [
      ['overtime claim karo clinic manager shaam 7 baje se 9 baje', 'release ka kaam', 'haan'],
      'claim_overtime',
      { project: 'CLMA', start: '19:00', end: '21:00' }
    ],
    [
      ['kal ki casual chhutti chahiye', 'nahi', 'haan'],
      'request_leave',
      { type: 'Casual', from: D(1), to: D(1) }
    ],
    [['break shuru karo', 'haan'], 'attendance', { action: 'break_start' }],
    [
      ['attendance galat hai theek karo', 'shaam 6 baje', 'bhool gaya', 'haan'],
      'attendance_correction',
      { record_id: 'r1' }
    ],
    [['timer band karo', 'haan'], 'stop_timer', {}],
    [['kaam maango', 'haan'], 'plan_my_day', { action: 'ask_for_work' }],
    [
      ['personal task banao', 'Call the bank', 'haan'],
      'personal_task',
      { action: 'create', title: 'Call the bank' }
    ],
    [
      ['clinic manager ki merge request reject karo', 'tests missing', 'haan'],
      'merge_request_action',
      { mr_key: 'MR-1', action: 'reject', note: 'tests missing' }
    ]
  ])('%s', async (all, tool, args) => {
    await talk(...all)
    expect(calls.at(-1)).toMatchObject({ tool, args })
  })
  it('changes nothing after a no', async () => {
    await talk('clma 2 ki priority low karo', 'nahi')
    expect(calls).toEqual([])
  })
  it('goes through the approvals one by one', async () => {
    const r = await talk('approval me kya hai', 'haan', 'reject', 'time galat hai')
    expect(r[0].show).toMatch(/Rahul Verma.*Approve karu/)
    expect(calls.map((c) => [c.args.id, c.args.action, c.args.comment])).toEqual([
      ['L1', 'approve', undefined],
      ['D1', 'reject', 'time galat hai']
    ])
  })
  it('approves all, or only the leave', async () => {
    await talk('sab chhutti approve kar do', 'haan')
    expect(calls.map((c) => c.args.id)).toEqual(['L1'])
    calls.length = 0
    await talk('sab approve kar do', 'haan')
    expect(calls.length).toBe(2)
  })
})

describe('lock and shut down', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    off.mockClear()
    save.mockClear()
    lock.mockClear()
  })
  const wait = (ms: number): Promise<unknown> => vi.advanceTimersByTimeAsync(ms)

  it('locks at once', async () => {
    await say('hey jarvis shut off my system')
    expect(lock).toHaveBeenCalledOnce()
    expect(off).not.toHaveBeenCalled()
    vi.useRealTimers()
  })
  it('saves everything, then shuts down', async () => {
    expect((await say('shut down my system')).show).toMatch(/5 second/)
    await wait(8000)
    expect(save).not.toHaveBeenCalled()
    await wait(2000)
    expect(save).toHaveBeenCalledOnce()
    expect(off).toHaveBeenCalledWith(false)
    vi.useRealTimers()
  })
  it('stops when told', async () => {
    await say('shut down my system')
    await wait(3000)
    expect((await say('ruko')).show).toMatch(/rok diya/)
    await wait(60_000)
    expect(save).not.toHaveBeenCalled()
    expect(off).not.toHaveBeenCalled()
    vi.useRealTimers()
  })
  it('asks first when something is not saved', async () => {
    save.mockResolvedValueOnce({ saved: [], open: ['notes.txt'], unnamed: [] })
    await say('laptop shut down karo')
    await wait(10_000)
    expect(off).not.toHaveBeenCalled()
    vi.useRealTimers()
  })
  it('asks where a new file goes, saves it there and shuts down', async () => {
    save.mockResolvedValueOnce({ saved: [], open: [], unnamed: ['Untitled-1'] })
    await say('laptop shut down karo')
    await wait(10_000)
    expect(off).not.toHaveBeenCalled()
    expect((await say('downloads me save karo')).show).toMatch(/naam/)
    expect((await say('Meri list')).show).toMatch(/save kiya/)
    expect(save.mock.calls.at(-1)?.[0]).toMatchObject({ name: 'Meri list' })
    expect(save.mock.calls.at(-1)?.[0]?.folder).toMatch(/downloads$/)
    expect(off).toHaveBeenCalledOnce()
    vi.useRealTimers()
  })
  it('creates nothing when no place is wanted', async () => {
    save.mockResolvedValueOnce({ saved: [], open: [], unnamed: ['Untitled-1'] })
    await say('laptop shut down karo')
    await wait(10_000)
    expect((await say('nahi')).show).toMatch(/Phir bhi band/)
    await say('nahi')
    expect(save).toHaveBeenCalledOnce()
    expect(off).not.toHaveBeenCalled()
    vi.useRealTimers()
  })
  it('saves without a shutdown, also with the place in the sentence', async () => {
    vi.useRealTimers()
    expect((await say('sab kaam save karo')).show).toMatch(/Sab save/)
    expect(save.mock.calls.at(-1)?.[0]).toBeUndefined()
    await say('sab files documents me save karo')
    expect(save.mock.calls.at(-1)?.[0]?.folder).toMatch(/documents$/)
    expect(off).not.toHaveBeenCalled()
  })
  it('waits the minutes that were said', async () => {
    await say('10 minute baad laptop shut down karo')
    await wait(9 * 60_000)
    expect(off).not.toHaveBeenCalled()
    await wait(75_000)
    expect(off).toHaveBeenCalledOnce()
    vi.useRealTimers()
  })
})

describe('listening without a tap', () => {
  it('ignores other talk, but takes a command', async () => {
    const { onHeard } = await import('../src/main/brain')
    const t = 'mausam bahut accha tha us din'
    expect(await onHeard({ en: t, hi: t, open: true })).toBeNull()
    const c = 'bugs kaun se hai'
    expect((await onHeard({ en: c, hi: c, open: true }))?.show).toMatch(/2 ticket/)
  })
})
