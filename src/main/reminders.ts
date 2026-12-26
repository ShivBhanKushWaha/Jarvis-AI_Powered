import { randomUUID } from 'crypto'
import { readJson, saveJson } from './settings'

export interface Reminder {
  id: string
  at: number
  text: string
}

const FILE = 'reminders.json'
let list: Reminder[] = []
let onDue: (r: Reminder) => void = () => undefined

/** Looks every 10 seconds: also right after sleep, where long timers would be late. */
export const startReminders = async (cb: (r: Reminder) => void): Promise<void> => {
  onDue = cb
  list = await readJson<Reminder[]>(FILE, [])
  setInterval(() => {
    const due = list.filter((r) => r.at <= Date.now())
    if (!due.length) return
    list = list.filter((r) => r.at > Date.now())
    void saveJson(FILE, list)
    due.forEach(onDue)
  }, 10_000)
}

export const addReminder = async (at: number, text: string): Promise<void> => {
  list.push({ id: randomUUID(), at, text })
  await saveJson(FILE, list)
}
