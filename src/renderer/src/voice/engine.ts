import type { Heard, Reply } from '../../../shared/types'
import { loadModels, startSentence, type Sentence } from './recogniser'
import { speak, stopSpeaking } from './speak'
import { voicePrint } from './speakerId'

export type Phase = 'LOADING' | 'IDLE' | 'LISTENING' | 'HEARING' | 'THINKING' | 'SPEAKING'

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
  setWakeWord: (on: boolean) => void
  setLocked: (locked: boolean) => void
  setNeedPrint: (need: boolean) => void
  /** Records one sentence for the voice setup. */
  record: () => Promise<Float32Array | null>
}

const PIECES_PER_SECOND = 20
const BEFORE = 8
const END_PIECES = 16
const MAX_PIECES = 15 * PIECES_PER_SECOND
const WAIT_PIECES = 9 * PIECES_PER_SECOND

export const createEngine = (ev: EngineEvents): Engine => {
  let context: AudioContext | null = null
  let stream: MediaStream | null = null
  let opening: Promise<void> | null = null
  let phase: Phase = 'IDLE'
  let wake = false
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
  let sentences: { en: Sentence; hi: Sentence } | null = null
  let recorder: ((audio: Float32Array | null) => void) | null = null
  let turn = 0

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
    sentences?.en.cancel()
    sentences?.hi.cancel()
    sentences = null
    current = null
    before = []
    loud = 0
  }

  /** Back to waiting: the microphone stays open only for the wake word. */
  const rest = (): void => {
    expecting = false
    drop()
    ev.onLevel(0)
    setPhase('IDLE')
    if (!wake || locked) closeMic()
    else void openMic().catch(micError)
  }

  const micError = (e: unknown): void => {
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
    if (!h.typed) ev.onHeard(r?.heard ?? (h.hi || h.en))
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
    const [en, hi] = await Promise.all([both.en.finish(), both.hi.finish()])
    if (mine !== turn) return
    if (!en && !hi) {
      if (expecting) setPhase('LISTENING')
      return
    }
    const print = needPrint ? await voicePrint(audio).catch(() => null) : undefined
    if (mine !== turn) return
    if (background) {
      // Most speech in the room is not for Jarvis: stay silent unless he answers.
      const r = await window.jarvis.heard({ en, hi, print, background })
      if (r && mine === turn) {
        ev.onHeard(r.heard ?? (hi || en))
        await say(r)
      }
      return
    }
    await answer({ en, hi, print })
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
        sentences = { en: startSentence(m.en, show('en')), hi: startSentence(m.hi, show('hi')) }
        for (const p of current) feed(p)
      })
    if (expecting) setPhase('HEARING')
  }

  const feed = (p: Float32Array): void => {
    sentences?.en.feed(p)
    sentences?.hi.feed(p)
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
      if (!expecting) return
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
      if (expecting) setPhase('LISTENING')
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
    ev.onPartial('')
    setPhase('LISTENING')
    openMic().catch(micError)
  }

  return {
    listen,
    stop: () => {
      turn++
      stopSpeaking()
      const give = recorder
      recorder = null
      give?.(null)
      rest()
    },
    type: async (text) => {
      stopSpeaking()
      ev.onHeard(text)
      await answer({ en: text, hi: text, typed: true })
    },
    announce: say,
    setWakeWord: (on) => {
      wake = on
      if (phase === 'IDLE') rest()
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
