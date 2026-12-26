import { powerMonitor } from 'electron'
import { lockScreen } from './actions/system'

/**
 * Guard mode: the owner is away. The first touch of mouse or keyboard makes Jarvis ask who
 * it is; without the owner's voice the screen locks. The owner hears about it on return.
 */
export interface GuardEvents {
  /** Somebody touched the computer: ask, and listen. */
  onTouch: () => void
  onChange: () => void
  onUnsupported: () => void
}

const ARM_AFTER_IDLE = 5
const ANSWER_MS = 14_000

let on = false
let armed = false
let turnedOnAt = 0
let challenge: NodeJS.Timeout | null = null
let events: GuardEvents | null = null
let touches: number[] = []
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
  touches.push(Date.now())
  challenge = setTimeout(() => void lockNow(), ANSWER_MS)
  events?.onTouch()
}

export const startGuard = (e: GuardEvents): void => {
  events = e
  setInterval(tick, 1000)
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

/** Times at which somebody touched the computer; empties the list. */
export const takeTouches = (): number[] => {
  const t = touches
  touches = []
  return t
}
