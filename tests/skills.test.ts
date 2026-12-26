import { describe, expect, it } from 'vitest'
import { normalise, parse } from '../src/main/nlu/parse'
import { saidDates, saidPlace, saidTimes } from '../src/main/nlu/when'

const skill = (text: string): string => {
  const i = parse(text).intent
  return i?.name === 'SKILL' ? i.id : i?.name === 'POWER' ? i.to : (i?.name ?? 'nothing')
}

const SAID: [string, string][] = [
  ['clma 2 ki poori jankari batao', 'DETAILS'],
  ['सी एल एम ए दो की पूरी जानकारी बताओ', 'DETAILS'],
  ['login page wale ticket ki details', 'DETAILS'],
  ['clma 2 ke comments padho', 'COMMENTS'],
  ['clma 2 ka comment padhkar sunao', 'COMMENTS'],
  ['read the comments of clma 2', 'COMMENTS'],
  ['clma 2 par comment karo ki login check karo', 'TICKET_COMMENT'],
  ['clma 2 par comment likho kaam ho gaya', 'TICKET_COMMENT'],
  ['high priority ticket kaun se hai', 'TICKETS'],
  ['हाई प्रायोरिटी में कौन से टिकट हैं', 'TICKETS'],
  ['priority me kaun se hai', 'TICKETS'],
  ['high bugs kaun se hai', 'TICKETS'],
  ['कौन कौन से बग्स हैं', 'TICKETS'],
  ['ड्यू डेट निकल चुकी है', 'TICKETS'],
  ['task pending hai kya', 'TICKETS'],
  ['aaj kya due hai', 'TICKETS'],
  ['show overdue tickets', 'TICKETS'],
  ['logora me kitne ticket hai', 'TICKETS'],
  ['kis project me kitne ticket hai', 'COUNT'],
  ['किस प्रोजेक्ट में कितने टिकट हैं', 'COUNT'],
  ['mera pura account review karo', 'REVIEW'],
  ['मेरे अकाउंट का पूरा रिव्यू दो', 'REVIEW'],
  ['naya ticket banao', 'TICKET_NEW'],
  ['नया टिकट बनाओ', 'TICKET_NEW'],
  ['create a new ticket', 'TICKET_NEW'],
  ['सी एल एम ए दो राहुल को असाइन करो', 'ASSIGN'],
  ['clma 2 ki priority high karo', 'PRIORITY'],
  ['clma 2 ki due date 25 december karo', 'DUE'],
  ['clma 2 ka estimate 4 ghante karo', 'ESTIMATE'],
  ['clma 2 ka status kya hai', 'TICKET_STATUS'],
  ['clma 2 ko review me daalo', 'TICKET_MOVE'],
  ['is ticket ko done karo', 'TICKET_MOVE'],
  ['review wale saare ticket done me daalo', 'BULK_MOVE'],
  ['leave approve karo', 'APPROVALS'],
  ['pending approvals dikhao', 'APPROVALS'],
  ['timesheet approve karo', 'APPROVALS'],
  ['sab approve kar do', 'APPROVE_ALL'],
  ['approve all requests', 'APPROVE_ALL'],
  ['kal ki chhutti chahiye', 'LEAVE_NEW'],
  ['meri kitni chhutti bachi hai', 'LEAVE'],
  ['timesheet submit karo', 'SHEET_SUBMIT'],
  ['timesheet check karo', 'SHEET_CHECK'],
  ['timesheet bhar do', 'TIMESHEET_FILL'],
  ['timesheet me kya hai', 'TIMESHEET_SHOW'],
  ['clma 2 par 2 ghante likho', 'LOG_TIME'],
  ['meeting ke 1 ghanta likho', 'OTHER_TIME'],
  ['merge request approve karo', 'MERGE_ACTION'],
  ['team ke ticket dikhao', 'TEAM_TICKETS'],
  ['break khatam karo', 'BREAK_END'],
  ['timer start karo clma 2 par', 'TIMER_START'],
  ['aaj ka plan batao', 'DAY'],
  ['aaj kya kaam karna hai', 'MY_WORK'],
  ['attendance laga do', 'ATTENDANCE'],
  ['rahul ko message karo ki naya ticket banao', 'MESSAGE'],
  ['google par leave policy search karo', 'SEARCH'],
  ['main ja raha hu', 'GUARD'],
  ['hey jarvis shut off my system', 'LOCK'],
  ['hey jarvis sut off my system to lock kr de', 'LOCK'],
  ['screen lock karo', 'LOCK'],
  ['shut down my system', 'shutdown'],
  ['sut down my system', 'shutdown'],
  ['लैपटॉप बंद कर दो', 'shutdown'],
  ['शट डाउन माय सिस्टम', 'shutdown'],
  ['shutdown cancel karo', 'cancel'],
  ['restart my laptop', 'restart'],
  ['chrome band karo', 'CLOSE']
]

describe('skills', () => {
  it.each(SAID)('%s -> %s', (text, id) => expect(skill(text)).toBe(id))
  it('takes a time for the shutdown', () =>
    expect(parse('10 minute baad laptop shut down karo').intent).toMatchObject({
      to: 'shutdown',
      minutes: 10
    }))
})

describe('days and times', () => {
  const now = new Date(2026, 11, 26) // a Saturday
  it.each([
    ['kal', ['2026-12-27']],
    ['25 december se 27 december', ['2026-12-25', '2026-12-27']],
    ['पच्चीस दिसंबर', ['2026-12-25']],
    ['5 january', ['2027-01-05']],
    ['सोमवार से बुधवार', ['2026-12-28', '2026-12-30']],
    ['3 din baad', ['2026-12-29']]
  ])('%s', (t, days) => expect(saidDates(normalise(t), 'future', now)).toEqual(days))
  it('looks back for the past', () => {
    expect(saidDates('kal', 'past', now)).toEqual(['2026-12-25'])
    expect(saidDates('friday', 'past', now)).toEqual(['2026-12-25'])
  })
  it('reads clock times', () => {
    expect(saidTimes('shaam 7 baje se 9 baje')).toEqual(['19:00', '21:00'])
    expect(saidTimes('subah 9 baje')).toEqual(['09:00'])
    expect(saidPlace('doosra wala')).toBe(1)
  })
})
