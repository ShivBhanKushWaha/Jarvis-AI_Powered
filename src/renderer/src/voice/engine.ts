import type { Heard, Reply } from '../../../shared/types'
import { loadModels, startSentence, type Sentence } from './recogniser'
import { PHRASES, phrasesWith } from './phrases'
import { speak, stopSpeaking } from './speak'
import { voicePrint } from './speakerId'

/** READY: listens without a tap, for as long as the page is in front. */
export type Phase = 'LOADING' | 'IDLE' | 'READY' | 'LISTENING' | 'HEARING' | 'THINKING' | 'SPEAKING'

export interface EngineEvents {
  onPhase: (p: Phase) => void
  onPartial: (text: string) => void
  onLevel: (level: number) => void
  onHeard: (text: string) => void
  onReply: (r: Reply) => void
  onError: (message: string) => void
}

export interface Engine {
  listen: () => void
  stop: () => void
  type: (text: string) => Promise<void>
  announce: (r: Reply) => Promise<void>
  /** 'ALL': every sentence is for Jarvis, no tap needed. 'NAME': only "Jarvis ...". */
  setOpen: (open: 'ALL' | 'NAME' | 'NO') => void
  /** The person switched the microphone off until the next tap. */
  pause: () => void
  setLocked: (locked: boolean) => void
  setNeedPrint: (need: boolean) => void
  /** Records one sentence for the voice setup. */
  record: () => Promise<Float32Array | null>
}

const PIECES_PER_SECOND = 20
const BEFORE = 8
/** This long a pause ends the sentence; shorter ones are only for thinking. */
const END_PIECES = 20
const MAX_PIECES = 15 * PIECES_PER_SECOND
const WAIT_PIECES = 9 * PIECES_PER_SECOND

export const createEngine = (ev: EngineEvents): Engine => {
  let context: AudioContext | null = null
  let stream: MediaStream | null = null
  let opening: Promise<void> | null = null
  let phase: Phase = 'IDLE'
  let open: 'ALL' | 'NAME' | 'NO' = 'NO'
  let paused = false
  /** Listening without a tap: no time limit. */
  let ready = false
  let locked = false
  let needPrint = false
  /** Someone is expected to talk now (button, question); else only "Jarvis ..." counts. */
  let expecting = false
  let waited = 0
  let floor = 0.004
  let loud = 0
  let quiet = 0
  let before: Float32Array[] = []
  let current: Float32Array[] | null = null
  let sentences: Sentence[] | null = null
  let recorder: ((audio: Float32Array | null) => void) | null = null
  let turn = 0
  let phrases = PHRASES
  let names = ''

  /** Project names are known a little after the start, and they can change. */
  const learnNames = async (): Promise<void> => {
    const now = await window.jarvis.names()
    if (JSON.stringify(now) === names) return
    names = JSON.stringify(now)
    phrases = phrasesWith(now)
  }

  const setPhase = (p: Phase): void => {
    phase = p
    ev.onPhase(p)
  }

  const closeMic = (): void => {
    stream?.getTracks().forEach((t) => t.stop())
    void context?.close()
    stream = null
    context = null
  }

  const openMic = (): Promise<void> => {
    if (context) return Promise.resolve()
    opening ??= (async () => {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      })
      const c = new AudioContext({ sampleRate: 16000 })
      await c.audioWorklet.addModule('./mic-worklet.js')
      const node = new AudioWorkletNode(c, 'mic', { numberOfOutputs: 0 })
      node.port.onmessage = (e: MessageEvent<Float32Array>) => onPiece(e.data)
      c.createMediaStreamSource(stream).connect(node)
      context = c
    })().finally(() => (opening = null))
    return opening
  }

  /** Forgets a half-heard sentence, so that it never runs into the next one. */
  const drop = (): void => {
    sentences?.forEach((s) => s.cancel())
    sentences = null
    current = null
    before = []
    loud = 0
  }

  /** Back to waiting: the microphone stays open for the next command or for the name. */
  const rest = (): void => {
    drop()
    void learnNames().catch(() => undefined)
    ev.onLevel(0)
    const on = !locked && !paused && open !== 'NO'
    ready = on && open === 'ALL'
    expecting = ready
    setPhase(ready ? 'READY' : 'IDLE')
    if (on) void openMic().catch(micError)
    else closeMic()
  }

  const micError = (e: unknown): void => {
    // Without a microphone it must not try again and again.
    paused = true
    expecting = false
    ready = false
    closeMic()
    setPhase('IDLE')
    ev.onError(
      (e as Error).name === 'NotAllowedError'
        ? 'No microphone permission. Please allow Jarvis in the system settings.'
        : `The microphone did not open: ${(e as Error).message}`
    )
  }

  const answer = async (h: Heard): Promise<void> => {
    const mine = ++turn
    setPhase('THINKING')
    const r = await window.jarvis.heard(h)
    if (mine !== turn) return
    if (!h.typed && (r || !h.open)) ev.onHeard(r?.heard ?? (h.hi || h.en))
    if (r) await say(r)
    else rest()
  }

  const say = async (r: Reply): Promise<void> => {
    const mine = ++turn
    ev.onReply(r)
    drop()
    setPhase('SPEAKING')
    await speak(r).catch(() => undefined)
    if (mine !== turn) return
    if (r.listen && !locked) listen()
    else rest()
  }

  const join = (pieces: Float32Array[]): Float32Array => {
    const out = new Float32Array(pieces.reduce((n, p) => n + p.length, 0))
    let at = 0
    for (const p of pieces) {
      out.set(p, at)
      at += p.length
    }
    return out
  }

  const endSentence = async (): Promise<void> => {
    const audio = join(current ?? [])
    const both = sentences
    const background = !expecting
    current = null
    sentences = null
    if (recorder) {
      const give = recorder
      recorder = null
      rest()
      give(audio)
      return
    }
    if (!both) return
    // In the background the next sentence may start before this one is understood: both count.
    const mine = background ? turn : ++turn
    if (!background) setPhase('THINKING')
    const [freeEn, freeHi, ...command] = await Promise.all(both.map((s) => s.finish()))
    if (mine !== turn) return
    const en = freeEn.text
    const hi = freeHi.text
    const guesses = { free: [freeEn, freeHi], command }
    if (!en && !hi && !command.some((g) => g.text)) {
      if (ready) rest()
      else if (expecting) setPhase('LISTENING')
      return
    }
    const print = needPrint ? await voicePrint(audio).catch(() => null) : undefined
    if (mine !== turn) return
    if (background) {
      // Most speech in the room is not for Jarvis: stay silent unless he answers.
      const r = await window.jarvis.heard({ en, hi, guesses, print, background })
      if (r && mine === turn) {
        ev.onHeard(r.heard ?? (hi || en))
        await say(r)
      }
      return
    }
    await answer({ en, hi, guesses, print, open: ready })
  }

  const startTalking = (): void => {
    current = before
    before = []
    quiet = 0
    if (!recorder)
      void loadModels().then((m) => {
        if (!current || sentences) return
        const partial: Record<string, string> = {}
        const show = (l: 'en' | 'hi') => (t: string) => {
          partial[l] = t
          if (expecting) ev.onPartial(partial.hi || partial.en || '')
        }
        const quiet = (): void => undefined
        sentences = [
          startSentence(m.en, show('en')),
          startSentence(m.hi, show('hi')),
          startSentence(m.en, quiet, phrases.en),
          startSentence(m.hi, quiet, phrases.hi)
        ]
        for (const p of current) feed(p)
      })
    if (expecting) setPhase('HEARING')
  }

  const feed = (p: Float32Array): void => {
    sentences?.forEach((s) => s.feed(p))
  }

  const onPiece = (p: Float32Array): void => {
    if (phase === 'THINKING' || phase === 'SPEAKING' || phase === 'LOADING') return
    let sum = 0
    for (const x of p) sum += x * x
    const level = Math.sqrt(sum / p.length)
    if (expecting) ev.onLevel(Math.min(1, level * 9))
    const talking = level > Math.max(0.009, floor * 3)

    if (!current) {
      // Follows the noise of the room, slowly upwards and fast downwards.
      floor += (level - floor) * (level < floor ? 0.2 : 0.01)
      before.push(p)
      if (before.length > BEFORE) before.shift()
      loud = talking ? loud + 1 : 0
      if (loud >= 3) {
        loud = 0
        startTalking()
        return
      }
      if (!expecting || ready) return
      if (++waited > WAIT_PIECES) {
        const give = recorder
        recorder = null
        rest()
        if (give) give(null)
        else void window.jarvis.silence().then((r) => r && say(r))
      }
      return
    }
    current.push(p)
    feed(p)
    quiet = talking ? 0 : quiet + 1
    if (quiet >= END_PIECES || current.length >= MAX_PIECES) void endWhenLoaded()
  }

  /** On the very first sentence the models may still be loading. */
  const endWhenLoaded = async (): Promise<void> => {
    if (!recorder && !sentences) {
      setPhase('LOADING')
      try {
        await loadModels()
        await Promise.resolve()
      } catch (e) {
        ev.onError(`The speech model did not load: ${(e as Error).message ?? e}`)
        return rest()
      }
      if (expecting) setPhase(ready ? 'READY' : 'LISTENING')
      else phase = 'IDLE'
    }
    await endSentence()
  }

  const listen = (): void => {
    if (locked) return
    turn++
    stopSpeaking()
    drop()
    waited = 0
    expecting = true
    ready = false
    paused = false
    ev.onPartial('')
    setPhase('LISTENING')
    openMic().catch(micError)
  }

  const stop = (): void => {
    turn++
    stopSpeaking()
    const give = recorder
    recorder = null
    give?.(null)
    rest()
  }

  return {
    listen,
    stop,
    type: async (text) => {
      stopSpeaking()
      ev.onHeard(text)
      await answer({ en: text, hi: text, typed: true })
    },
    announce: say,
    setOpen: (o) => {
      if (o === open) return
      open = o
      if (phase === 'IDLE' || phase === 'READY') rest()
    },
    pause: () => {
      paused = true
      stop()
    },
    setLocked: (value) => {
      locked = value
      if (value) {
        turn++
        stopSpeaking()
      }
      rest()
    },
    setNeedPrint: (need) => {
      needPrint = need
    },
    record: () =>
      new Promise((resolve) => {
        listen()
        recorder = resolve
      })
  }
}
