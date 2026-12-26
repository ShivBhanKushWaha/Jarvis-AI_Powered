import { createModel, type Model } from 'vosk-browser'

/** The two offline speech models. Both hear every sentence; the main process picks the better one. */
export type Lang = 'en' | 'hi'

let models: Promise<Record<Lang, Model>> | null = null

export const loadModels = (): Promise<Record<Lang, Model>> => {
  models ??= Promise.all(
    (['en', 'hi'] as Lang[]).map((l) => createModel(`jarvis://app/models/${l}.tar.gz`, -1))
  )
    .then(([en, hi]) => ({ en, hi }))
    .catch((e) => {
      models = null
      throw e
    })
  return models
}

export interface Sentence {
  feed: (piece: Float32Array) => void
  finish: () => Promise<string>
  /** Throws the sentence away. */
  cancel: () => void
}

/** Recognises one sentence while it is spoken, so the text is ready soon after the last word. */
export const startSentence = (model: Model, onPartial: (text: string) => void): Sentence => {
  const r = new model.KaldiRecognizer(16000)
  const parts: string[] = []
  let sent = 0
  let answers = 0
  let finishing = false
  let resolve: (text: string) => void = () => undefined
  const result = new Promise<string>((ok) => (resolve = ok))
  let ended = false
  const end = (): void => {
    if (ended) return
    ended = true
    r.remove()
    resolve(parts.join(' ').trim())
  }
  // The engine answers once per piece, in order: the answer after the last piece is the end.
  const answered = (): void => {
    answers++
    if (finishing && answers > sent) end()
  }
  r.on('partialresult', (m) => {
    if ('result' in m && 'partial' in m.result && m.result.partial)
      onPartial([...parts, m.result.partial].join(' '))
    answered()
  })
  r.on('result', (m) => {
    if ('result' in m && 'text' in m.result && m.result.text) parts.push(m.result.text)
    answered()
  })
  return {
    cancel: end,
    feed: (piece) => {
      sent++
      r.acceptWaveformFloat(piece.slice(), 16000)
    },
    finish: () => {
      finishing = true
      r.retrieveFinalResult()
      const late = setTimeout(end, 15_000)
      return result.finally(() => clearTimeout(late))
    }
  }
}
