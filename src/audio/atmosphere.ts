import { audio } from '../core/config.ts'
import { Rng } from '../core/seed.ts'
import type { View } from '../render/view.ts'

const env = audio.sfx.environment

// Scattered close drops above the steady wash. Each ear gets a separate
// pattern. A single looping buffer avoids scheduling individual impacts.
export function rainDrops(ctx: AudioContext, filter: AudioNode) {
  const rng = new Rng(1104)
  const rate = 16000
  const buffer = ctx.createBuffer(2, 13 * rate, rate)
  for (let channel = 0; channel < 2; channel++) {
    const samples = buffer.getChannelData(channel)
    // Leave gaps between close impacts. A short, unpitched tap avoids
    // the bubbling sound of overlapping sine bursts.
    for (
      let i = rng.int(rate / 4);
      i < samples.length;
      i += Math.round(rate * rng.range(0.08, 0.42))
    ) {
      const amplitude = rng.range(0.006, 0.016)
      for (let j = 0; j < rate * 0.02 && i + j < samples.length; j++) {
        const t = j / rate
        samples[i + j] = amplitude * Math.exp(-280 * t) * (rng.double() * 2 - 1)
      }
    }
  }
  const source = ctx.createBufferSource()
  source.buffer = buffer
  source.loop = true
  source.connect(filter)
  source.start()
}

// Different offsets in the stereo noise keep the bands decorrelated.
// Wind and thunder have independent sweeps.
function band(
  ctx: AudioContext,
  noise: AudioBuffer,
  out: AudioNode,
  hz: number,
  sweep: number,
  period: number,
  offset: number,
) {
  const source = ctx.createBufferSource()
  source.buffer = noise
  source.loop = true
  const filter = ctx.createBiquadFilter()
  filter.type = 'bandpass'
  filter.frequency.value = hz
  const lfo = ctx.createOscillator()
  lfo.frequency.value = 1 / period
  const depth = ctx.createGain()
  depth.gain.value = sweep
  lfo.connect(depth).connect(filter.frequency)
  lfo.start()
  const gain = ctx.createGain()
  gain.gain.value = 0
  source.connect(filter).connect(gain).connect(out)
  source.start(0, offset)
  return gain.gain
}

export class Atmosphere {
  private city: AudioParam
  private gust: AudioParam
  private thunder: AudioParam
  private previous = -1
  private nextRoll = 0

  constructor(ctx: AudioContext, noise: AudioBuffer, out: AudioNode) {
    // Distant machinery has a low, steady hum. Keep moving filtered
    // noise for exposed rooftops and lightning only.
    const hum = ctx.createGain()
    hum.gain.value = 0
    hum.connect(out)
    for (const hz of [58, 93]) {
      const motor = ctx.createOscillator()
      motor.frequency.value = hz
      motor.connect(hum)
      motor.start()
    }
    this.city = hum.gain
    this.gust = band(ctx, noise, out, 540, 310, 7.3, 1.9)
    this.thunder = band(ctx, noise, out, 95, 40, 3.7, 3.1)
  }

  update(view: View | undefined, now: number) {
    if (!view) {
      if (this.previous >= 0) {
        this.thunder.cancelScheduledValues(now)
        this.thunder.setTargetAtTime(0, now, 0.04)
        this.previous = -1
        this.nextRoll = 0
      }
      return
    }
    // Quantize altitude to avoid scheduling gain changes every frame.
    const height = Math.min(1, Math.max(0, view.camera.position.y / env.full_wind_height_m))
    // Squaring before quantization keeps street-level wind at zero.
    const exposure = view.sheltered ? 0 : Math.round(height ** 2 * 32) / 32
    if (exposure !== this.previous) {
      this.previous = exposure
      this.city.setTargetAtTime(env.city_ambient_volume * (0.005 - 0.003 * exposure), now, 0.4)
      this.gust.setTargetAtTime(env.city_ambient_volume * 6 * exposure * env.wind_gain, now, 0.35)
    }
    // Group follow-up strokes into one delayed crack and rolling tail.
    const flash = view.city.uniforms.flash.value
    if (flash > 0 && now >= this.nextRoll) {
      const start = now + env.thunder_delay_s
      const strength = (view.sheltered ? 6 : 14) * (0.6 + 0.4 * Math.min(1, flash))
      this.thunder.setValueAtTime(0, start)
      this.thunder.linearRampToValueAtTime(strength, start + 0.06)
      this.thunder.exponentialRampToValueAtTime(strength * 0.3, start + 0.45)
      this.thunder.linearRampToValueAtTime(strength * 0.65, start + 0.9)
      this.thunder.exponentialRampToValueAtTime(0.001, start + 4)
      this.thunder.setValueAtTime(0, start + 4)
      this.nextRoll = start + 4
    }
  }
}
