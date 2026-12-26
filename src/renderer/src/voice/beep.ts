/** A short tone: "I am listening", for the shortcut while the window is not in view. */
export const beep = (): void => {
  const c = new AudioContext()
  const tone = c.createOscillator()
  const volume = c.createGain()
  tone.frequency.value = 880
  volume.gain.setValueAtTime(0.08, c.currentTime)
  volume.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.12)
  tone.connect(volume).connect(c.destination)
  tone.onended = () => void c.close()
  tone.start()
  tone.stop(c.currentTime + 0.12)
}
