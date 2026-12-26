/**
 * Everything beyond the basic commands. A rule looks at the sentence with its known words
 * replaced by their idea ("clma 2 ka COMMENT READ") and at the plain sentence. First match wins.
 */
export interface Sentence {
  /** Words, known ones as their idea in capitals. */
  ideas: string
  text: string
  /** A ticket is named or pointed at ("CLMA 2", "is ticket"). */
  ticket: boolean
}

type Test = (
  s: Sentence & { has: (...c: string[]) => boolean; any: (...c: string[]) => boolean }
) => boolean

const ASKS = ['WHAT', 'READ', 'COMING', 'HELP']
const DOES = ['MOVE', 'MARK', 'WRITE', 'FILL']
const LEVEL = ['HIGH', 'CRITICAL', 'MEDIUM', 'LOW', 'PRIORITY']
const STAGE = ['PROGRESS', 'REVIEW', 'HOLD', 'BACKLOG', 'TODO', 'DONE', 'APPROVED', 'CLIENT']

const RULES: [string, Test][] = [
  // Approvals of a manager
  [
    'APPROVE_ALL',
    ({ has, any, ticket, text }) =>
      !ticket &&
      any('APPROVED', 'APPROVAL') &&
      !has('MERGE') &&
      /\b(sab|sabhi|saare|sare|all)\b.*\b(approve|apruv|approval)|\bapprove (all|everything)\b/.test(
        text
      ) &&
      !any('WHAT', 'READ')
  ],
  [
    'APPROVALS',
    ({ has, any, ticket }) =>
      !ticket &&
      !has('MERGE') &&
      (has('APPROVAL') ||
        (any('APPROVED', 'REJECT') &&
          any('LEAVE', 'TIMESHEET', 'OVERTIME', 'REQUEST', 'ATTENDANCE')))
  ],
  // CodeSentinel together with tickets
  [
    'SCAN_TO_TICKET',
    ({ any, has, ticket }) =>
      ticket && any('SCAN', 'SCANNER') && any('RESULT', 'COMMENT') && !has('NEW')
  ],
  [
    'SCAN_TICKETS',
    ({ any, has }) => any('SCAN', 'SCANNER', 'VULNERABILITY') && has('TICKET') && any('NEW', 'MAKE')
  ],
  [
    'SCAN_SCHEDULE',
    ({ any, text }) =>
      any('SCAN', 'SCANNER') &&
      /\b(roz|rozana|daily|weekly|hafte|har|schedule|shedyul)\b/.test(text)
  ],
  // Merge requests
  ['MERGE_CREATE', ({ has, any }) => has('MERGE') && any('NEW', 'MAKE')],
  [
    'MERGE_ACTION',
    ({ has, any, text }) =>
      has('MERGE') &&
      (any('APPROVED', 'REJECT', 'SUBMIT', 'CLOSE') ||
        /\b(claim|klem|merge (karo|kar do|kardo)|start review)\b/.test(text))
  ],
  ['MERGE_LIST', ({ has }) => has('MERGE')],
  // Sprints
  ['SPRINT_MOVE', ({ has, any, ticket }) => has('SPRINT') && ticket && any('MOVE', 'MARK', 'NEW')],
  ['SPRINTS', ({ has }) => has('SPRINT')],
  // One ticket
  ['SUBTASK', ({ has }) => has('SUBTASK')],
  [
    'COMMENTS',
    ({ ideas, has, ticket }) =>
      has('COMMENT') &&
      !has('WRITE') &&
      (/COMMENT( \S+){0,2} (READ|WHAT)\b/.test(ideas) ||
        /\b(READ|WHAT)( \S+){0,3} COMMENT/.test(ideas)) &&
      !/COMMENT (kar|karo|kariye|ki)\b/.test(ideas) &&
      (ticket || has('TICKET'))
  ],
  [
    'DETAILS_SET',
    ({ has, any, ticket }) => ticket && has('DETAIL') && any('MOVE', 'WRITE', 'FILL')
  ],
  [
    'DETAILS',
    ({ has, any, ticket, text }) =>
      (ticket || has('TICKET')) &&
      !any(...DOES, 'NEW', 'MAKE') &&
      (has('DETAIL') ||
        /\b(poori|puri|pura|poora|full|ke bare|ke baare|about|kholkar)\b/.test(text)) &&
      !/\b(poori|puri|pura|poora) (list|account)\b/.test(text)
  ],
  ['ESTIMATE', ({ has, ticket }) => ticket && has('ESTIMATE')],
  ['ASSIGN', ({ has, any, ticket }) => ticket && has('ASSIGN') && !any('WHAT')],
  [
    'CLAIM',
    ({ ticket, text }) =>
      ticket && /\b(claim|klem|pick up|accept|aksept|eksept|svikar|swikar)\b/.test(text)
  ],
  ['ATTACH', ({ has, ticket }) => ticket && has('ATTACH')],
  [
    'BLOCK',
    ({ ticket, text }) => ticket && /\b(block|blok|blocked|blocks|depend|depends)\b/.test(text)
  ],
  ['LINK', ({ has, ticket }) => ticket && has('LINK')],
  ['LABEL', ({ ticket, text }) => ticket && /\b(label|labels|lebal|tag|taig)\b/.test(text)],
  ['RESTORE', ({ ticket, text }) => ticket && /\b(restore|ristor)\b/.test(text)],
  [
    'CHANGE_REQUEST',
    ({ ticket, text }) => ticket && /\b(change request|chenj rikvest)\b/.test(text)
  ],
  ['EFFORT', ({ has, ticket }) => ticket && has('EFFORT')],
  [
    'TITLE',
    ({ ticket, any, text }) =>
      ticket && any('MOVE', 'WRITE') && /\b(title|taital|naam)\b/.test(text)
  ],
  ['PRIORITY', ({ has, any, ticket }) => ticket && has('PRIORITY') && !any('WHAT', 'READ')],
  ['DUE', ({ has, any, ticket }) => ticket && has('DUE') && !any('WHAT', 'READ')],
  ['DETAILS', ({ any, ticket }) => ticket && any('PRIORITY', 'DUE') && any('WHAT', 'READ')],
  // Many tickets
  [
    'BULK_MOVE',
    ({ has, any, text, ideas }) =>
      (has('TICKET') || has('BUG')) &&
      any('MOVE', 'MARK', 'DONE', 'CLOSE') &&
      /\b(sab|sabhi|saare|sare|all)\b/.test(text) &&
      STAGE.filter((s) => ideas.includes(s)).length > 0 &&
      !any('WHAT', 'READ')
  ],
  [
    'TICKET_NEW',
    ({ has, any, ticket, text }) =>
      !ticket &&
      any('TICKET', 'BUG') &&
      (has('MAKE') ||
        (has('NEW') && !any('WHAT', 'READ') && !/\b(aaye|aaya|aaj)\b/.test(text)) ||
        /\b(raise|report karo|rej karo)\b/.test(text))
  ],
  [
    'CREATED',
    ({ has, text }) => has('TICKET') && /\b(banaye|banaya|banae|created|raised|kholey)\b/.test(text)
  ],
  ['TICKET_SEARCH', ({ has }) => has('TICKET') && has('SEARCH')],
  ['TEAM_TICKETS', ({ any }) => any('MEMBER') && any('TICKET', 'BUG', 'WORK')],
  [
    'COUNT',
    ({ has, any, ticket, text }) =>
      !ticket &&
      any('TICKET', 'BUG') &&
      has('FOLDER') &&
      /\b(kis|kin|har|sabhi|sab|each|every|per|which|kaun|kaunse|kaunsi|projects)\b/.test(text)
  ],
  [
    'REVIEW',
    ({ has, any, ticket, text }) =>
      !ticket &&
      !any('TICKET', 'TIMESHEET', 'BUG', ...DOES) &&
      ((has('REVIEW') &&
        /\b(account|akaunt|mera|meri|my|pura|poora|puri|poori|full|do|batao|complete)\b/.test(
          text
        )) ||
        /\b(overview|summary|samari|saaransh)\b/.test(text) ||
        (has('RESULT') && /\b(mera|meri|my|account|akaunt)\b/.test(text)))
  ],
  [
    'TICKETS',
    ({ has, ticket, text }) =>
      !ticket && has('TICKET') && /\b(kitne|kitna|kitni|how many)\b/.test(text)
  ],
  [
    'TICKETS',
    ({ has, any, ticket, text }) =>
      !ticket &&
      !any('MOVE', 'MARK', 'WRITE', 'TIMESHEET', 'LEAVE', 'OPEN', 'VOLUME') &&
      ((any('TICKET', 'BUG', 'WORK') &&
        any(...LEVEL, 'BUG', 'DUE', 'LATE', 'PENDING', 'NEW', ...STAGE)) ||
        (any('TICKET') && has('FOLDER') && any(...ASKS)) ||
        (has('PRIORITY') && any(...ASKS, 'HIGH', 'CRITICAL', 'LOW', 'MEDIUM')) ||
        has('LATE') ||
        (has('DUE') && (any(...ASKS) || /\b(nikal|nikli|date|det)\b/.test(text))) ||
        (has('PENDING') && any(...ASKS)))
  ],
  // Timesheet
  [
    'SHEET_SUBMIT_WEEK',
    ({ has, text }) => has('SUBMIT', 'TIMESHEET') && /\b(week|hafte|hafta|weekly|vik)\b/.test(text)
  ],
  ['SHEET_SUBMIT', ({ has }) => has('SUBMIT', 'TIMESHEET')],
  [
    'SHEET_DELETE',
    ({ has, text }) =>
      has('TIMESHEET') && /\b(delete|dilit|hatao|hata|mitao|mita|remove)\b/.test(text)
  ],
  [
    'SHEET_CHECK',
    ({ has, text }) =>
      has('TIMESHEET') && /\b(check|chek|sahi|galat|jaanch|janch|mistake)\b/.test(text)
  ],
  [
    'SHEET_WEEK',
    ({ has, any, text }) =>
      has('TIMESHEET') && !any('FILL', 'WRITE') && /\b(week|hafte|hafta|weekly|vik)\b/.test(text)
  ],
  [
    'STANDUP',
    ({ any, text }) =>
      /\b(stand ?up|staindap|standap|staind ap)\b/.test(text) &&
      any('WRITE', 'FILL', 'MARK', 'MOVE', 'HOUR', 'MINUTE')
  ],
  [
    'OVERTIME_NEW',
    ({ has, any, text }) =>
      has('OVERTIME') &&
      (any('WRITE', 'FILL', 'MARK', 'NEW', 'MOVE', 'REQUEST') ||
        /\b(claim|klem|apply|aplai)\b/.test(text))
  ],
  ['OVERTIME', ({ has }) => has('OVERTIME')],
  [
    'OTHER_TIME',
    ({ any, has, ticket, text }) =>
      !ticket &&
      any('HOUR', 'MINUTE') &&
      any('WRITE', 'FILL', 'MARK', 'MOVE') &&
      !has('AFTER') &&
      /\b(meeting|miting|training|trening|admin|call|kol|interview|support|saport|learning)\b/.test(
        text
      )
  ],
  // Leave
  [
    'LEAVE_NEW',
    ({ has, any, text }) =>
      (has('LEAVE') || /\bwork from home\b|\bvark from hom\b|\bghar se kaam\b/.test(text)) &&
      !has('ATTENDANCE') &&
      (any('MARK', 'SEND', 'NEW', 'REQUEST', 'WRITE', 'MOVE') ||
        /\b(apply|aplai|chahiye|chahie|chahiyen|leni|lena|le lo|lunga|want|need|take)\b/.test(
          text
        )) &&
      !any('WHAT')
  ],
  ['LEAVE', ({ has }) => has('LEAVE')],
  // Attendance
  [
    'BREAK_END',
    ({ has, any, text }) =>
      has('BREAK') && (any('DONE', 'CLOSE', 'OFF') || /\b(end|over|ho gaya|khatm)\b/.test(text))
  ],
  [
    'BREAK_START',
    ({ has, any, text }) =>
      has('BREAK') &&
      (any('PROGRESS', 'OPEN', 'MARK', 'ON') || /\b(start|le raha|lena|lunch|par)\b/.test(text))
  ],
  [
    'ATTENDANCE_FIX',
    ({ has, text }) =>
      (has('ATTENDANCE') || /\btime out\b/.test(text)) &&
      /\b(correction|karekshan|sudhar|sudharo|galat|bhool|bhul|forgot|correct|theek karo|thik karo)\b/.test(
        text
      )
  ],
  [
    'ATTENDANCE_DAYS',
    ({ has, text }) =>
      has('ATTENDANCE') &&
      /\b(history|histri|week|hafte|hafta|month|mahine|mahina|pichle|pichhle|report|record)\b/.test(
        text
      )
  ],
  // Timer
  [
    'TIMER_STOP',
    ({ has, any, text }) => has('TIMER') && (any('PAUSE', 'CLOSE', 'OFF') || /\bstop\b/.test(text))
  ],
  [
    'TIMER_START',
    ({ has, any, ticket, text }) =>
      has('TIMER') && (ticket || any('OPEN', 'PROGRESS', 'ON', 'MARK') || /\bstart\b/.test(text))
  ],
  ['TIMER', ({ has }) => has('TIMER')],
  // My Day and own tasks
  [
    'ASK_WORK',
    ({ has, text }) => has('WORK') && /\b(maango|mango|mangna|ask for|chahiye|chahie)\b/.test(text)
  ],
  [
    'CARRY_OVER',
    ({ text }) =>
      /\b(carry over|kairi ovar|kal ka (kaam|bacha))\b.*\b(aaj|today|carry|le aao|move)\b|\bcarry over\b/.test(
        text
      )
  ],
  [
    'DAY_ADD',
    ({ any, text }) =>
      /\b(my day|mai de|mai day|mere din)\b/.test(text) && any('WRITE', 'MOVE', 'NEW', 'MARK')
  ],
  [
    'DAY_REMOVE',
    ({ any, text }) =>
      /\b(my day|mai de|mai day|mere din)\b/.test(text) &&
      (any('CLOSE') || /\b(remove|hata)\b/.test(text))
  ],
  [
    'DAY',
    ({ text }) =>
      /\b(my day|mai de|mai day|mere din|aaj ka plan|aaj ka plain|day plan)\b/.test(text)
  ],
  [
    'TASK_NEW',
    ({ has, any, text }) =>
      has('WORK') && any('NEW', 'MAKE') && /\b(task|personal|parsanal|niji)\b/.test(text)
  ],
  [
    'TASK_DONE',
    ({ has, any, text }) =>
      has('WORK') && has('DONE') && /\b(task|personal|parsanal|niji)\b/.test(text) && !any('TICKET')
  ],
  [
    'TASKS',
    ({ has, text }) => /\b(personal|parsanal|niji|my tasks|mere task)\b/.test(text) && has('WORK')
  ],
  // People, account, the rest
  ['MEMBER_ADD', ({ has, any }) => has('MEMBER') && any('WRITE', 'MOVE', 'NEW')],
  [
    'MEMBER_REMOVE',
    ({ has, any, text }) =>
      has('MEMBER') && (any('CLOSE') || /\b(remove|hata|nikalo|nikal)\b/.test(text))
  ],
  ['MEMBERS', ({ has }) => has('MEMBER')],
  [
    'ACCOUNT',
    ({ text }) =>
      /\b(kaun login|kaun sa account|kis account|which account|who am i|connection|kanekshan|kiska account)\b/.test(
        text
      )
  ],
  [
    'ASK_VELOCITY',
    ({ text }) =>
      /\b(friday|fraide)\b.*\b(puchho|puchh|pucho|ask)\b|\bask friday\b|\bvelocity\w* (se|ai).*\b(puchho|puchh|pucho|ask)\b/.test(
        text
      )
  ],
  [
    'SEARCH_VELOCITY',
    ({ has, text }) => has('SEARCH') && /\b(velocity|velocityx|velositi)\b/.test(text)
  ]
]

export const findSkill = (s: Sentence): string | null => {
  const set = new Set(s.ideas.split(' '))
  const x = {
    ...s,
    has: (...c: string[]) => c.every((i) => set.has(i)),
    any: (...c: string[]) => c.some((i) => set.has(i))
  }
  return RULES.find(([, test]) => test(x))?.[0] ?? null
}

export type Power = { to: 'shutdown' | 'restart' | 'cancel' | 'lock' | 'save' }

const DOWN = /\b(shut|shat|sut|shatt|shatdaun|shutdown) ?(down|daun|dawn|davn|doun)?\b/
const COMPUTER =
  /\b(laptop|laiptop|leptop|computer|kampyutar|kamputar|system|sistam|sistem|pc|screen|skrin)\b/

/** "Shut off" locks, "shut down" ends the computer after a countdown. */
export const findPower = (text: string): Power | null => {
  const words = text
    .split(' ')
    .filter((w) => !/^(hey|he|jarvis|jarves|please|my|mera|meri)$/.test(w))
  const down =
    /\b(shut|shat|sut|shatt) ?(down|daun|dawn|davn|doun)\b|\b(shutdown|shatdaun)\b|\bpower off\b/.test(
      text
    ) ||
    (COMPUTER.test(text) &&
      !/\b(screen|skrin)\b/.test(text) &&
      /\b(band|bandh) (kar|karo|kardo|kr|krdo)\b/.test(text))
  if (down && (DOWN.test(text) || COMPUTER.test(text) || /power/.test(text))) {
    if (/\b(cancel|kainsal|mat|ruko|roko|rok|nahi|dont|stop)\b/.test(text)) return { to: 'cancel' }
    return { to: 'shutdown' }
  }
  if (/\b(restart|ristart|reboot|ribut)\b/.test(text) && (COMPUTER.test(text) || words.length <= 3))
    return { to: 'restart' }
  if (
    /\b(save|sev|seiv) (karo|kar|kardo|kr|krdo|all|sab|everything|my work)\b/.test(text) &&
    /\b(sab|sabhi|saara|sara|saari|sari|saare|all|everything|kaam|work|file|files|fail|phail|document)\b/.test(
      text
    )
  )
    return { to: 'save' }
  const off = /\b(shut|shat|sut) ?(off|of|oph|auf|ophph|aaf|af)\b/.test(text)
  if (off && (COMPUTER.test(text) || words.length <= 4)) return { to: 'lock' }
  if (COMPUTER.test(text) && words.length <= 6 && /\b(off|oph|auf)\b/.test(text))
    return { to: 'lock' }
  return null
}
