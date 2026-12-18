// AudioWorklet port of the Godot SynthLoopPlayer: continuous jetpack and
// falling-wind voices synthesised at the device sample rate. Loaded through
// `?url&no-inline` so Vite emits it as a standalone worklet module; it runs in
// AudioWorkletGlobalScope and cannot import project modules.

const tau = 2 * Math.PI
const { sin, tanh } = Math

/** Starting intensity of each voice, restored whenever it falls silent. */
const jetRestAmount = 0.4
const windRestAmount = 0.3

/** Rate, per second, at which the intensity glides towards the posted target. */
const glideRate = 8

/**
 * One continuous motion voice. The main thread posts a target intensity
 * (0 = silent, up to 1) through the node's port whenever it changes.
 */
class Motion extends AudioWorkletProcessor {
  /**
   * @param {{ processorOptions: { jet: boolean, attack: number, release: number } }} options
   *   `jet` selects the jetpack timbre instead of wind. `attack` and `release` are
   *   fade durations in seconds; an attack of 0 starts at full gain.
   */
  constructor({ processorOptions: { jet, attack, release } }) {
    super()
    /** @type {boolean} */
    this.jet = jet
    // Per-sample gain increments.
    /** @type {number} */
    this.attack = attack ? 1 / (attack * sampleRate) : 1
    /** @type {number} */
    this.release = 1 / (release * sampleRate)
    /** Current output gain, 0 to 1. */
    this.gain = 0
    /** Posted target intensity. */
    this.target = 0
    // Oscillator phases in radians and the smoothed noise state.
    this.phase = 0
    this.vibration = 0
    this.hum = 0
    this.noise = 0
    /** Smoothed intensity that drives pitch and loudness. */
    this.amount = jet ? jetRestAmount : windRestAmount
    this.port.onmessage = ({ data }) => {
      this.target = data
    }
  }

  /**
   * @param {Float32Array[][]} _inputs
   * @param {Float32Array[][]} outputs
   * @returns {boolean} Always true so the voice stays alive between uses.
   */
  process(_inputs, outputs) {
    if (!this.target && !this.gain) return true
    const samples = outputs[0][0]
    const radiansPerHz = tau / sampleRate

    for (let i = 0; i < samples.length; i++) {
      if (this.target) {
        this.gain = Math.min(1, this.gain + this.attack)
        this.amount += ((this.target - this.amount) * glideRate) / sampleRate
      } else {
        this.gain = Math.max(0, this.gain - this.release)
        if (!this.gain) {
          this.phase = this.vibration = this.hum = this.noise = 0
          this.amount = this.jet ? jetRestAmount : windRestAmount
          break
        }
      }

      const amount = this.amount
      this.phase += radiansPerHz * (this.jet ? 2 + amount * 3 : 0.6 + amount * 1.8)
      this.vibration += radiansPerHz * (this.jet ? 35 + amount * 15 : 28 + amount * 18)
      if (this.phase > tau) this.phase -= tau
      if (this.vibration > tau) this.vibration -= tau
      const vibration = this.vibration

      if (this.jet) {
        this.hum += radiansPerHz * (90 + amount * 35)
        if (this.hum > tau) this.hum -= tau
        const hum = this.hum
        const rumble = sin(vibration) * 0.4 + sin(2 * vibration) * 0.12 + sin(3 * vibration) * 0.04
        const harmonics = sin(hum) * 0.12 + sin(2 * hum) * 0.04 + sin(3 * hum) * 0.015
        const wobble = 0.94 + 0.06 * sin(this.phase)
        const flutter = 0.96 + 0.04 * sin(this.phase * 7.5)
        samples[i] =
          this.gain * tanh((rumble + harmonics) * 1.1) * (0.12 + amount * 0.28) * wobble * flutter
      } else {
        const pressure = sin(this.phase) * 0.28
        const sub = sin(vibration) * 0.16 + sin(vibration * 0.5) * 0.06
        this.noise += (Math.random() * 2 - 1 - this.noise) * (0.015 + amount * 0.08)
        samples[i] =
          this.gain * tanh((pressure + sub + this.noise * 0.04) * 1.1) * (0.12 + amount * 0.32)
      }
    }
    return true
  }
}

registerProcessor('nightwalk-motion', Motion)
