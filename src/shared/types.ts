export type Language = 'HINGLISH' | 'ENGLISH'

export interface Contact {
  name: string
  /** Name to look up in Slack, when it differs from the spoken name. */
  slack?: string
  /** With country code, digits only: needed for WhatsApp. */
  phone?: string
}

export interface Settings {
  ownerName: string
  language: Language
  /** Keep the microphone open and react to the word "Jarvis". */
  wakeWord: boolean
  shortcut: string
  startWithComputer: boolean
  announceNotifications: boolean
  /** Apps whose notifications are never read out. */
  mutedApps: string[]
  /** Only the owner's voice may give commands. Needs a saved voice. */
  voiceLock: boolean
  /** How alike a voice must be (0..1). */
  voiceMatch: number
  /** Lock the screen after this many commands in a strange voice (0 = never). */
  lockAfterStrangers: number
  /** Turn guard mode on by itself after this many idle minutes (0 = never). */
  autoGuardMinutes: number
  /** Folders searched for "X folder kholo". */
  roots: string[]
  contacts: Contact[]
  /** Words the speech engine gets wrong: heard -> meant. */
  corrections: { heard: string; meant: string }[]
  /** Tikora program or its development folder; empty = find it. */
  tikoraPath: string
  /** Ask Claude Code / Codex about things Jarvis has no command for. */
  ai: 'OFF' | 'CLAUDE' | 'CODEX'
}

/** What the microphone heard: both speech models, or typed text. */
export interface Heard {
  en: string
  hi: string
  typed?: boolean
  /** Heard by the always-open microphone: only meant for Jarvis when it says his name. */
  background?: boolean
  /** Voice print, when the speech was long enough. */
  print?: number[] | null
}

export interface Reply {
  /** The sentence Jarvis went by, of the two that the speech models heard. */
  heard?: string
  /** Text for the window. */
  show: string
  /** Text for the voice, in the script the voice reads best. */
  say: string
  lang: 'hi' | 'en'
  /** Extra lines shown under the text (not spoken). */
  list?: string[]
  /** A question: the microphone opens again for the answer. */
  listen?: boolean
  /** Shows Yes / No buttons. */
  yesNo?: boolean
}

export interface Status {
  tikora: 'UNKNOWN' | 'OK' | 'MISSING' | 'ERROR'
  tikoraText: string
  notifications: 'OFF' | 'ON' | 'NO_ACCESS'
  voiceSaved: boolean
  guard: boolean
  shortcutOk: boolean
  platform: string
}

export interface JarvisApi {
  settings: () => Promise<Settings>
  saveSettings: (change: Partial<Settings>) => Promise<Settings>
  status: () => Promise<Status>
  heard: (h: Heard) => Promise<Reply | null>
  /** Nobody answered in time. */
  silence: () => Promise<Reply | null>
  enroll: (prints: number[][]) => Promise<Status>
  forgetVoice: () => Promise<Status>
  checkTikora: () => Promise<Status>
  pickFolder: () => Promise<string | null>
  pickTikora: () => Promise<string | null>
  openNotificationAccess: () => Promise<void>
  /** Linux without a browser voice: speak with the system's speech program. */
  systemSpeak: (text: string, lang: 'hi' | 'en') => Promise<void>
  onReply: (cb: (r: Reply) => void) => () => void
  onListen: (cb: () => void) => () => void
  onStatus: (cb: (s: Status) => void) => () => void
  onSettings: (cb: (s: Settings) => void) => () => void
  /** true: the screen is locked, the microphone must be off. */
  onLocked: (cb: (locked: boolean) => void) => () => void
}
