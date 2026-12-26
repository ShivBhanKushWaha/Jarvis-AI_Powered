import { powerMonitor, screen } from 'electron'
import { lockScreen } from './actions/system'

/**
 * Guard mode: the owner is away. The first touch of mouse or keyboard makes Jarvis ask who
 * it is. The screen locks when nobody answers, when the voice is strange too often, and at
 * the first key that is pressed instead of an answer. The owner hears about it on return.
 */
export interface GuardEvents {
  /** Somebody touched the computer: ask, and listen. */
  onTouch: () => void
  onChange: () => void
  onUnsupported: () => void
}

const ARM_AFTER_IDLE = 5
const ANSWER_MS = 25_000
/** Hands are still on the computer when the question starts. */
const HEAR_MS = 2500
/** Idle time is in whole seconds: input this long after the last mouse move was a key or click. */
const MOVE_MS = 1300

export interface Touch {
  at: number
  /** What somebody answered to "who are you". */
  said: string[]
}

let on = false
let armed = false
let turnedOnAt = 0
let challenge: NodeJS.Timeout | null = null
let events: GuardEvents | null = null
let touches: Touch[] = []
let attempts = 3
let lockOnKey = true
let failed = 0
let askedAt = 0
let movedAt = 0
let mouse = { x: 0, y: 0 }
let autoMinutes = 0
let screenLocked = false

export const guardOn = (): boolean => on
export const guardAsking = (): boolean => challenge !== null

const stopChallenge = (): void => {
  if (challenge) clearTimeout(challenge)
  challenge = null
}

export const lockNow = async (): Promise<void> => {
  stopChallenge()
  armed = false
  await lockScreen()
}

/** While the screen is locked the system guards the computer (typing the password is no touch). */
export const guardScreenLocked = (value: boolean): void => {
  screenLocked = value
  armed = false
  if (value) stopChallenge()
}

const tick = (): void => {
  if (screenLocked) return
  const idle = powerMonitor.getSystemIdleTime()
  if (!on) {
    if (autoMinutes > 0 && idle >= autoMinutes * 60) {
      setGuard(true)
      armed = true
    }
    return
  }
  if (challenge) return
  if (!armed) {
    // The owner has to leave the keyboard first.
    if (idle >= ARM_AFTER_IDLE) armed = true
    else if (Date.now() - turnedOnAt > 60_000 && idle === 0) {
      setGuard(false)
      events?.onUnsupported()
    }
    return
  }
  if (idle >= 2) return
  touches.push({ at: Date.now(), said: [] })
  failed = 0
  askedAt = Date.now()
  movedAt = askedAt
  mouse = screen.getCursorScreenPoint()
  waitForAnswer()
  events?.onTouch()
}

const waitForAnswer = (): void => {
  stopChallenge()
  challenge = setTimeout(() => void lockNow(), ANSWER_MS)
}

const watchKeys = (): void => {
  if (!challenge) return
  const now = Date.now()
  const p = screen.getCursorScreenPoint()
  if (p.x !== mouse.x || p.y !== mouse.y) movedAt = now
  mouse = p
  if (!lockOnKey || now - askedAt < HEAR_MS || now - movedAt < MOVE_MS) return
  if (powerMonitor.getSystemIdleTime() === 0) void lockNow()
}

/** Not the owner's voice. Returns how many answers are left; 0 = the screen is locked. */
export const wrongAnswer = async (said: string): Promise<number> => {
  touches[touches.length - 1]?.said.push(said)
  failed++
  if (failed >= attempts) {
    await lockNow()
    return 0
  }
  waitForAnswer()
  return attempts - failed
}

export const setGuardRules = (tries: number, onKey: boolean): void => {
  attempts = Math.max(1, tries)
  lockOnKey = onKey
}

export const startGuard = (e: GuardEvents): void => {
  events = e
  setInterval(tick, 1000)
  setInterval(watchKeys, 250)
}

export const setAutoGuard = (minutes: number): void => {
  autoMinutes = minutes
}

export const setGuard = (value: boolean): void => {
  if (value === on) return
  on = value
  armed = false
  turnedOnAt = Date.now()
  if (value) touches = []
  stopChallenge()
  events?.onChange()
}

/** When somebody touched the computer, and what they said; empties the list. */
export const takeTouches = (): Touch[] => {
  const t = touches
  touches = []
  return t
}
