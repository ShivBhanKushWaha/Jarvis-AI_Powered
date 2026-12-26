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
  /** Jarvis listens without a tap and without his name while his window is in front. */
  handsFree: boolean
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
  /** Guard mode: a key pressed instead of an answer locks the screen at once. */
  guardLockOnKey: boolean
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

/** One reading of a sentence: how sure the engine is (0..1) and how much of it is words. */
export interface Guess {
  text: string
  sure: number
  seconds: number
}

/** What the microphone heard: both speech models, or typed text. */
export interface Heard {
  en: string
  hi: string
  typed?: boolean
  /** Read freely, and read with the words of Jarvis' commands in mind. */
  guesses?: { free: Guess[]; command: Guess[] }
  /** Heard by the always-open microphone: only meant for Jarvis when it says his name. */
  background?: boolean
  /** Heard without a tap while the window is in front: other talk in the room is ignored. */
  open?: boolean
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
  /** The computer is about to be switched off. */
  countdown?: { title: string; message: string; until: number } | null
  platform: string
}

/** Where Jarvis' window is: in front, somewhere on the screen, or not shown. */
export type Place = 'FRONT' | 'SHOWN' | 'HIDDEN'

export interface JarvisApi {
  settings: () => Promise<Settings>
  saveSettings: (change: Partial<Settings>) => Promise<Settings>
  status: () => Promise<Status>
  heard: (h: Heard) => Promise<Reply | null>
  /** Names of the projects, for the speech engine. */
  names: () => Promise<{ hi: string[]; en: string[] }>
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
  /** true while somebody talks or Jarvis answers: nothing else is announced then. */
  busy: (value: boolean) => void
  onReply: (cb: (r: Reply) => void) => () => void
  onListen: (cb: () => void) => () => void
  onStatus: (cb: (s: Status) => void) => () => void
  onSettings: (cb: (s: Settings) => void) => () => void
  onPlace: (cb: (place: Place) => void) => () => void
  place: () => Promise<Place>
  /** Answers the countdown: true = now, false = cancel. */
  countdown: (now: boolean) => void
  /** true: the screen is locked, the microphone must be off. */
  onLocked: (cb: (locked: boolean) => void) => () => void
}
