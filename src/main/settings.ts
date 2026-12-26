import { app, safeStorage } from 'electron'
import { existsSync } from 'fs'
import { readFile, rename, rm, writeFile } from 'fs/promises'
import { homedir, userInfo } from 'os'
import { join } from 'path'
import type { Settings } from '../shared/types'

const file = (name: string): string => join(app.getPath('userData'), name)

const defaults = (): Settings => ({
  ownerName: userInfo().username,
  language: 'HINGLISH',
  wakeWord: false,
  handsFree: true,
  shortcut: 'CommandOrControl+Shift+Space',
  startWithComputer: false,
  announceNotifications: true,
  mutedApps: ['Windows Security', 'Settings', 'Security and Maintenance', 'Lenovo Vantage'],
  voiceLock: false,
  voiceMatch: 0.5,
  lockAfterStrangers: 3,
  autoGuardMinutes: 0,
  guardLockOnKey: true,
  roots: ['Desktop', 'Documents', 'Downloads', 'Projects']
    .map((d) => join(homedir(), d))
    .filter((d) => existsSync(d)),
  contacts: [],
  corrections: [],
  tikoraPath: '',
  ai: 'OFF'
})

/** Writes next to the file first, so a crash never leaves half a file. */
export const saveJson = async (name: string, data: unknown): Promise<void> => {
  await writeFile(file(`${name}.tmp`), JSON.stringify(data, null, 2))
  await rename(file(`${name}.tmp`), file(name))
}

export const readJson = async <T>(name: string, fallback: T): Promise<T> => {
  try {
    return JSON.parse(await readFile(file(name), 'utf8')) as T
  } catch {
    return fallback
  }
}

let current: Settings | null = null

export const loadSettings = async (): Promise<Settings> => {
  current ??= { ...defaults(), ...(await readJson<Partial<Settings>>('settings.json', {})) }
  return current
}

export const changeSettings = async (change: Partial<Settings>): Promise<Settings> => {
  current = { ...(await loadSettings()), ...change }
  await saveJson('settings.json', current)
  return current
}

/* The owner's voice print is personal: it is saved encrypted when the system can do that. */
const VOICE = 'voice.bin'
let voice: number[][] | null = null

export const loadVoice = async (): Promise<number[][]> => {
  if (voice) return voice
  try {
    const raw = await readFile(file(VOICE))
    const text = raw[0] === 0x5b ? raw.toString('utf8') : safeStorage.decryptString(raw)
    voice = JSON.parse(text) as number[][]
  } catch {
    voice = []
  }
  return voice
}

export const saveVoice = async (prints: number[][]): Promise<void> => {
  voice = prints
  const text = JSON.stringify(prints)
  await writeFile(
    file(VOICE),
    safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(text) : text,
    { mode: 0o600 }
  )
}

export const deleteVoice = async (): Promise<void> => {
  voice = []
  await rm(file(VOICE), { force: true })
}
