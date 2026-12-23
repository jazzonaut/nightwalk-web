// The slow-time mix layers a paired heartbeat and filtered air under the rifle.
import { audio, cityCombat } from '../core/config.ts'
import type { CityRifle } from '../core/city-rifle.ts'
import { Rng } from '../core/seed.ts'

const settings = audio.sfx.thread

/** A single looping pulse and wind bed. Gain and pitch follow real time, even in slow motion. */
export class ThreadSound {
  private pulse: GainNode
  private wind: GainNode
  private filter: BiquadFilterNode
  private pan: StereoPannerNode
  private audible = false

  constructor(ctx: AudioContext, bus: GainNode) {
    this.pulse = ctx.createGain()
    this.wind = ctx.createGain()
    this.pulse.gain.value = this.wind.gain.value = 0
    this.filter = ctx.createBiquadFilter()
    this.filter.type = 'bandpass'
    this.filter.Q.value = 0.9
    this.pan = ctx.createStereoPanner()
    this.wind.connect(this.filter).connect(this.pan).connect(bus)
    this.pulse.connect(bus)

    const rng = new Rng(57)
    const length = Math.round(settings.beat_s * ctx.sampleRate)
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate)
    const beat = buffer.getChannelData(0),
      noise = buffer.getChannelData(1)
    // Two short, descending sine bursts per beat. The second is a quieter octave above.
    for (let i = 0; i < length; i++) {
      const t = i / ctx.sampleRate
      beat[i] = thump(t, 51) + 0.48 * thump(t - settings.beat_s * 0.21, 102)
      noise[i] = rng.double() * 2 - 1
    }
    const loop = ctx.createBufferSource()
    loop.buffer = buffer
    loop.loop = true
    const split = ctx.createChannelSplitter(2)
    loop.connect(split)
    split.connect(this.pulse, 0)
    split.connect(this.wind, 1)
    loop.start()
  }

  /** Fade to silence when paused, released or disabled. All times are AudioContext seconds. */
  update(range: CityRifle | undefined, now: number) {
    const following = range?.tracking
    const focus = range?.tension ?? 0
    const active = !!following || focus > 0.001
    if (!active && !this.audible) return
    this.audible = active

    const progress = following
      ? Math.min(1, (range.flight * cityCombat.speed_mps) / range.distance)
      : 0
    const launch = following ? Math.max(0, 1 - range.rideTime / cityCombat.thread_entry_s) : 0
    const turn = following ? range.bank.x / cityCombat.thread_turn_rad : 0
    this.pan.pan.setTargetAtTime(turn, now, 0.045)
    this.filter.frequency.setTargetAtTime(240 + launch * 1700 + progress ** 3 * 2500, now, 0.06)
    this.pulse.gain.setTargetAtTime(settings.pulse_gain * (following ? 0.55 : focus), now, 0.07)
    this.wind.gain.setTargetAtTime(
      settings.air_gain * (following ? 0.38 + 0.55 * launch + 0.4 * progress : 0),
      now,
      0.04,
    )
  }
}

function thump(t: number, hz: number) {
  if (t < 0) return 0
  return Math.sin(2 * Math.PI * hz * (t + 0.009 * (1 - Math.exp(-120 * t)))) * Math.exp(-24 * t)
}
