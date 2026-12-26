/** Kaldi style 80-bin log mel filter bank (25 ms window, 10 ms step, 16 kHz), mean normalised. */
export const MEL_BINS = 80
const RATE = 16000
const FRAME = 400
const STEP = 160
const FFT = 512

const mel = (hz: number): number => 1127 * Math.log(1 + hz / 700)

const window = Float64Array.from({ length: FRAME }, (_, i) =>
  Math.pow(0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FRAME - 1)), 0.85)
)

const filters = ((): { from: number; weights: number[] }[] => {
  const low = mel(20)
  const width = (mel(RATE / 2) - low) / (MEL_BINS + 1)
  return Array.from({ length: MEL_BINS }, (_, b) => {
    const left = low + b * width
    const centre = left + width
    const right = centre + width
    let from = -1
    const weights: number[] = []
    for (let i = 0; i < FFT / 2; i++) {
      const m = mel((i * RATE) / FFT)
      if (m <= left || m >= right) continue
      if (from < 0) from = i
      weights.push(m <= centre ? (m - left) / width : (right - m) / width)
    }
    return { from: Math.max(from, 0), weights }
  })
})()

/** In-place radix-2 FFT. */
const fft = (re: Float64Array, im: Float64Array): void => {
  for (let i = 1, j = 0; i < FFT; i++) {
    let bit = FFT >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) [re[i], re[j]] = [re[j], re[i]]
  }
  for (let len = 2; len <= FFT; len <<= 1) {
    const half = len >> 1
    const step = (-2 * Math.PI) / len
    for (let k = 0; k < half; k++) {
      const c = Math.cos(step * k)
      const s = Math.sin(step * k)
      for (let i = k; i < FFT; i += len) {
        const r = re[i + half] * c - im[i + half] * s
        const m = re[i + half] * s + im[i + half] * c
        re[i + half] = re[i] - r
        im[i + half] = im[i] - m
        re[i] += r
        im[i] += m
      }
    }
  }
}

export const fbank = (audio: Float32Array): { data: Float32Array; frames: number } => {
  const frames = audio.length < FRAME ? 0 : 1 + Math.floor((audio.length - FRAME) / STEP)
  const data = new Float32Array(frames * MEL_BINS)
  const re = new Float64Array(FFT)
  const im = new Float64Array(FFT)
  for (let f = 0; f < frames; f++) {
    re.fill(0)
    im.fill(0)
    let mean = 0
    for (let i = 0; i < FRAME; i++) mean += audio[f * STEP + i]
    mean /= FRAME
    for (let i = 0; i < FRAME; i++) {
      const now = audio[f * STEP + i] - mean
      const before = audio[f * STEP + Math.max(i - 1, 0)] - mean
      re[i] = (now - 0.97 * before) * window[i]
    }
    fft(re, im)
    for (let b = 0; b < MEL_BINS; b++) {
      const { from, weights } = filters[b]
      let sum = 0
      for (let i = 0; i < weights.length; i++) {
        const k = from + i
        sum += weights[i] * (re[k] * re[k] + im[k] * im[k])
      }
      data[f * MEL_BINS + b] = Math.log(Math.max(sum, 1.1920929e-7))
    }
  }
  for (let b = 0; b < MEL_BINS; b++) {
    let mean = 0
    for (let f = 0; f < frames; f++) mean += data[f * MEL_BINS + b]
    mean /= frames || 1
    for (let f = 0; f < frames; f++) data[f * MEL_BINS + b] -= mean
  }
  return { data, frames }
}
