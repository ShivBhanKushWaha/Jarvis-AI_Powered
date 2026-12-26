import type { Reply } from '../../../shared/types'

/** Voices load a moment after the start on some systems. */
const voices = (): Promise<SpeechSynthesisVoice[]> => {
  const now = speechSynthesis.getVoices()
  if (now.length) return Promise.resolve(now)
  return new Promise((resolve) => {
    const done = (): void => resolve(speechSynthesis.getVoices())
    speechSynthesis.addEventListener('voiceschanged', done, { once: true })
    setTimeout(done, 1500)
  })
}

const pick = (list: SpeechSynthesisVoice[], ...langs: string[]): SpeechSynthesisVoice | null => {
  for (const l of langs) {
    const v = list.filter((x) => x.lang.replace('_', '-').toLowerCase().startsWith(l))
    // A male voice suits the name; any voice of the language is fine.
    const best =
      v.find((x) => /hemant|rishi|madhur|prabhat|david|mark|daniel/i.test(x.name)) ?? v[0]
    if (best) return best
  }
  return null
}

let stopNow: (() => void) | null = null

export const stopSpeaking = (): void => stopNow?.()

export const speak = async (r: Reply): Promise<void> => {
  stopSpeaking()
  const list = await voices()
  if (!list.length) return window.jarvis.systemSpeak(r.say, r.lang)
  const hindi = r.lang === 'hi' ? pick(list, 'hi') : null
  // Without a Hindi voice, an English voice reads the Hinglish text.
  const voice = hindi ?? pick(list, 'en-in', 'en-gb', 'en')
  const u = new SpeechSynthesisUtterance(r.lang === 'hi' && !hindi ? r.show : r.say)
  if (voice) {
    u.voice = voice
    u.lang = voice.lang
  }
  u.rate = 1.05
  await new Promise<void>((resolve) => {
    const done = (): void => {
      clearTimeout(late)
      stopNow = null
      resolve()
    }
    // Some systems never report the end of a text.
    const late = setTimeout(done, 5000 + u.text.length * 130)
    stopNow = () => {
      speechSynthesis.cancel()
      done()
    }
    u.onend = done
    u.onerror = done
    speechSynthesis.speak(u)
  })
}
