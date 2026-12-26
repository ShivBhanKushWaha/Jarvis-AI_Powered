import * as ort from 'onnxruntime-web/wasm'
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import { fbank, MEL_BINS } from './fbank'

/** Turns a piece of speech into a "voice print" (a unit vector). Same person = similar vectors. */
let session: Promise<ort.InferenceSession> | null = null

const load = (): Promise<ort.InferenceSession> => {
  ort.env.wasm.numThreads = 1
  ort.env.wasm.wasmPaths = { wasm: new URL(wasmUrl, location.href).href }
  return ort.InferenceSession.create('jarvis://app/models/speaker.onnx')
}

/** Speech shorter than this says too little about who is talking. */
export const MIN_VOICE_SECONDS = 0.7

/** Cuts silence off, so that only speech is compared. */
export const speechOnly = (audio: Float32Array): Float32Array => {
  const size = 480
  const levels: number[] = []
  for (let i = 0; i + size <= audio.length; i += size) {
    let sum = 0
    for (let k = 0; k < size; k++) sum += audio[i + k] ** 2
    levels.push(Math.sqrt(sum / size))
  }
  const loud = [...levels].sort((a, b) => b - a)[Math.floor(levels.length * 0.1)] ?? 0
  const keep = levels.flatMap((l, i) => (l > Math.max(loud * 0.08, 0.002) ? [i] : []))
  const out = new Float32Array(keep.length * size)
  keep.forEach((b, i) => out.set(audio.subarray(b * size, (b + 1) * size), i * size))
  return out
}

/** Null when there is too little speech to tell. */
export const voicePrint = async (audio: Float32Array): Promise<number[] | null> => {
  const speech = speechOnly(audio)
  if (speech.length < MIN_VOICE_SECONDS * 16000) return null
  session ??= load()
  const s = await session.catch((e) => {
    session = null
    throw e
  })
  const { data, frames } = fbank(speech)
  const out = await s.run({
    [s.inputNames[0]]: new ort.Tensor('float32', data, [1, frames, MEL_BINS])
  })
  const v = out[s.outputNames[0]].data as Float32Array
  const norm = Math.hypot(...v) || 1
  return Array.from(v, (x) => x / norm)
}
