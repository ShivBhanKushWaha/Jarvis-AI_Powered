/* Collects the microphone signal in pieces of 50 ms (800 samples at 16 kHz). */
class Mic extends AudioWorkletProcessor {
  constructor() {
    super()
    this.piece = new Float32Array(800)
    this.used = 0
  }

  process(inputs) {
    const input = inputs[0][0]
    if (!input) return true
    for (let i = 0; i < input.length; i++) {
      this.piece[this.used++] = input[i]
      if (this.used < this.piece.length) continue
      this.port.postMessage(this.piece)
      this.piece = new Float32Array(800)
      this.used = 0
    }
    return true
  }
}

registerProcessor('mic', Mic)
