import { loadVoice } from './settings'

export type Who = 'OWNER' | 'STRANGER' | 'UNSURE'

export const alike = (a: number[], b: number[]): number =>
  a.reduce((n, x, i) => n + x * (b[i] ?? 0), 0)

/** One vector for all the owner's samples. */
export const average = (prints: number[][]): number[] => {
  const sum = prints[0].map((_, i) => prints.reduce((n, p) => n + p[i], 0))
  const size = Math.hypot(...sum) || 1
  return sum.map((x) => x / size)
}

/** UNSURE = too little speech to tell ("haan"). */
export const whoSpoke = async (print: number[] | null | undefined, min: number): Promise<Who> => {
  const saved = await loadVoice()
  if (!saved.length || !print) return 'UNSURE'
  return alike(average(saved), print) >= min ? 'OWNER' : 'STRANGER'
}
