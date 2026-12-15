// AudioWorklet port of SynthLoopPlayer. One instance per continuous voice.
const tau = 2 * Math.PI
const { sin, tanh } = Math
class Motion extends AudioWorkletProcessor {
  constructor({ processorOptions: { jet, attack, release } }) {
    super()
    this.jet = jet
    this.attack = attack ? 1 / (attack * sampleRate) : 1
    this.release = 1 / (release * sampleRate)
    this.gain = this.target = this.phase = this.vibration = this.hum = this.noise = 0
    this.amount = jet ? 0.4 : 0.3
    this.port.onmessage = ({ data }) => {
      this.target = data
    }
  }
  process(_inputs, outputs) {
    if (!this.target && !this.gain) return true
    const samples = outputs[0][0]
    const dt = tau / sampleRate
    for (let i = 0; i < samples.length; i++) {
      if (this.target) {
        this.gain = Math.min(1, this.gain + this.attack)
        this.amount += ((this.target - this.amount) * 8) / sampleRate
      } else {
        this.gain = Math.max(0, this.gain - this.release)
        if (!this.gain) {
          this.phase = this.vibration = this.hum = this.noise = 0
          this.amount = this.jet ? 0.4 : 0.3
          break
        }
      }
      const a = this.amount
      this.phase += dt * (this.jet ? 2 + a * 3 : 0.6 + a * 1.8)
      this.vibration += dt * (this.jet ? 35 + a * 15 : 28 + a * 18)
      if (this.phase > tau) this.phase -= tau
      if (this.vibration > tau) this.vibration -= tau
      const v = this.vibration
      if (this.jet) {
        this.hum += dt * (90 + a * 35)
        if (this.hum > tau) this.hum -= tau
        const h = this.hum
        const rumble = sin(v) * 0.4 + sin(2 * v) * 0.12 + sin(3 * v) * 0.04
        const hum = sin(h) * 0.12 + sin(2 * h) * 0.04 + sin(3 * h) * 0.015
        const wobble = 0.94 + 0.06 * sin(this.phase)
        const flutter = 0.96 + 0.04 * sin(this.phase * 7.5)
        samples[i] = this.gain * tanh((rumble + hum) * 1.1) * (0.12 + a * 0.28) * wobble * flutter
      } else {
        const pressure = sin(this.phase) * 0.28
        const sub = sin(v) * 0.16 + sin(v * 0.5) * 0.06
        this.noise += (Math.random() * 2 - 1 - this.noise) * (0.015 + a * 0.08)
        samples[i] =
          this.gain * tanh((pressure + sub + this.noise * 0.04) * 1.1) * (0.12 + a * 0.32)
      }
    }
    return true
  }
}
registerProcessor('nightwalk-motion', Motion)
