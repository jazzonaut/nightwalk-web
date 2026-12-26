// Live power effects. The well lives in world space, the scanner in the listener's headset.
import { MathUtils, Vector3, type Camera } from 'three'
import { audio, gameplay, physics, tools } from '../core/config.ts'
import type { Game } from '../core/game.ts'

const mix = audio.sfx.powers
const timing = gameplay.powers
const relative = new Vector3()

/** One retriggerable group. Retire the entire old gesture, including delayed reflections. */
class Gesture {
  private output: GainNode
  private sources = new Set<AudioScheduledSourceNode>()

  constructor(bus: AudioNode, gain: number) {
    this.output = bus.context.createGain()
    this.output.gain.value = gain
    this.output.connect(bus)
  }

  stop(now: number) {
    this.output.gain.setTargetAtTime(0, now, 0.008)
    for (const source of this.sources) source.stop(now + 0.04)
  }

  // Frequencies in Hz. A buffer sweeps a resonant band of the shared noise bed.
  sweep(
    start: number,
    duration: number,
    from: number,
    to: number,
    level: number,
    attack: number,
    noise?: AudioBuffer,
    pan = 0,
  ) {
    const ctx = this.output.context
    const end = start + duration
    const envelope = ctx.createGain()
    let source: AudioScheduledSourceNode
    let pitch: AudioParam
    if (noise) {
      const buffer = ctx.createBufferSource()
      buffer.buffer = noise
      buffer.loop = true
      source = buffer
      const filter = ctx.createBiquadFilter()
      filter.type = 'bandpass'
      filter.Q.value = 1.4
      source.connect(filter).connect(envelope)
      pitch = filter.frequency
    } else {
      const oscillator = ctx.createOscillator()
      source = oscillator
      source.connect(envelope)
      pitch = oscillator.frequency
    }
    pitch.setValueAtTime(from, start)
    pitch.exponentialRampToValueAtTime(to, end)
    envelope.gain.setValueAtTime(0, start)
    envelope.gain.linearRampToValueAtTime(level, start + duration * attack)
    envelope.gain.exponentialRampToValueAtTime(level * 0.001, end)
    if (pan) {
      const stereo = ctx.createStereoPanner()
      stereo.pan.setValueAtTime(pan, start)
      stereo.pan.linearRampToValueAtTime(-pan, end)
      envelope.connect(stereo).connect(this.output)
    } else envelope.connect(this.output)
    this.sources.add(source)
    source.onended = () => this.sources.delete(source)
    source.start(start)
    source.stop(end)
  }
}

/** Real-time stereo effects for the current session, mixed before the SFX limiter. */
export class PowerSound {
  private ctx: AudioContext
  private bus: GainNode
  private noise: AudioBuffer
  private well: StereoPannerNode
  private distance: GainNode
  private orbit: GainNode
  private bass?: OscillatorNode
  private shimmer?: OscillatorNode
  private air?: AudioBufferSourceNode
  private vortex: BiquadFilterNode
  private gravity?: Gesture
  private scanner?: Gesture
  private parkour?: Gesture
  private contact = 0
  private kinetic?: Gesture
  private serial = 0
  private game?: Game
  private pulling = false
  private spectral = false
  private audible = false

  constructor(ctx: AudioContext, bus: GainNode, noise: AudioBuffer) {
    this.ctx = ctx
    this.bus = bus
    this.noise = noise
    this.well = ctx.createStereoPanner()
    this.distance = ctx.createGain()
    this.orbit = ctx.createGain()
    this.orbit.gain.value = 0
    this.vortex = ctx.createBiquadFilter()
    this.vortex.type = 'bandpass'
    this.vortex.Q.value = 2
    const turbulence = ctx.createGain()
    // The shared noise bed peaks at 0.0325 before the narrow bandpass.
    turbulence.gain.value = 105
    this.vortex.connect(turbulence).connect(this.orbit)
    this.orbit.connect(this.well).connect(this.distance).connect(bus)
  }

  /** Follow the physical camera and simulation clock. Pause and mute consume transitions silently. */
  update(game: Game, enabled: boolean, camera?: Camera) {
    const now = this.ctx.currentTime
    const powers = game.powers
    const pulling = powers.remaining > timing.collapse_s
    const audible = enabled && !game.range?.health.dead
    if (this.game !== game || (!audible && this.audible)) {
      this.gravity?.stop(now)
      this.scanner?.stop(now)
      this.parkour?.stop(now)
      this.contact = 0
      this.kinetic?.stop(now)
      this.serial = 0
      this.stopOrbit(now)
      this.game = game
      this.pulling = this.spectral = false
    }

    if (audible) {
      if (game.wallRun.serial !== this.contact && game.wallRun.pulse) this.wallStep(game, now)
      if (game.kinesis.serial !== this.serial && game.kinesis.pulse) this.shift(game, now)
      if (powers.active) this.position(game, camera, now)
      if (pulling && !this.pulling) this.open(now)
      if (!pulling && this.pulling && powers.active) this.burst(now)
      if (pulling) this.sustain(game, now)
      else if (this.bass) this.stopOrbit(now)
      if (powers.spectral !== this.spectral) this.scan(now, powers.spectral)
    }
    this.contact = game.wallRun.serial
    this.serial = game.kinesis.serial
    this.pulling = pulling
    this.spectral = powers.spectral
    this.audible = audible
  }

  private wallStep(game: Game, now: number) {
    this.parkour?.stop(now)
    const voice = (this.parkour = new Gesture(this.bus, mix.wall_run_gain))
    const { kick, side } = game.wallRun
    const duration = physics.wall_run.pulse_s
    voice.sweep(now, duration * 0.54, 155, 39, 0.91, 0.025, undefined, side * 0.54)
    voice.sweep(
      now,
      duration,
      kick ? 4400 : 450,
      kick ? 240 : 2900,
      42,
      kick ? 0.08 : 0.36,
      this.noise,
      side * 0.81,
    )
    voice.sweep(
      now + 0.035,
      duration,
      kick ? 811 : 133,
      kick ? 213 : 550,
      0.23,
      0.09,
      undefined,
      side * 0.45,
    )
  }

  private shift(game: Game, now: number) {
    this.kinetic?.stop(now)
    const voice = (this.kinetic = new Gesture(this.bus, mix.kinesis_gain))
    const action = game.kinesis.gesture
    const duration = tools.kinesis.pulse_s
    const inward = action === 'grab' || action === 'rewind'
    const pan = action === 'blink' ? 0.88 : 0
    voice.sweep(
      now,
      duration,
      inward ? 240 : 3200,
      inward ? 3400 : 150,
      42,
      inward ? 0.54 : 0.06,
      this.noise,
      pan,
    )
    voice.sweep(
      now,
      duration * 0.75,
      inward ? 72 : 213,
      inward ? 380 : 39,
      action === 'drop' ? 0.22 : 0.78,
      0.06,
    )
    if (action === 'ledge' || action === 'throw')
      voice.sweep(now + 0.075, duration, 88, 31, 1, 0.04)
    if (action === 'rewind' || action === 'blink')
      voice.sweep(now, duration, 1640, 395, 0.25, 0.16, undefined, -0.78)
  }

  private position(game: Game, camera: Camera | undefined, now: number) {
    relative.subVectors(game.powers.centre, camera?.position ?? game.position)
    const metres = relative.length()
    const right = camera?.matrixWorld.elements
    const side = right
      ? relative.x * right[0] + relative.y * right[1] + relative.z * right[2]
      : relative.x * Math.cos(game.yaw) - relative.z * Math.sin(game.yaw)
    this.well.pan.setTargetAtTime((0.84 * side) / Math.max(1, metres), now, 0.04)
    this.distance.gain.setTargetAtTime(1 / (1 + (metres / timing.well_radius_m) ** 2), now, 0.04)
  }

  private open(now: number) {
    this.gravity?.stop(now)
    const voice = (this.gravity = new Gesture(this.well, mix.well_gain))
    const ramp = timing.collapse_s
    // Low pressure drop followed by an intake that narrows towards the core.
    voice.sweep(now, ramp, 174, 38, 1, 0.035)
    voice.sweep(now, ramp, 370, 2300, 34, 0.65, this.noise)
    voice.sweep(now, ramp, 82, 315, 0.32, 0.64)
  }

  private sustain(game: Game, now: number) {
    // A slightly detuned upper partial beats against the core. Slow time stretches the orbit.
    const phase = (game.powers.age * timing.orbit_mps) / timing.core_radius_m
    const pitch = MathUtils.lerp(39, 59, game.range?.scale ?? 1) + 4 * Math.sin(phase)
    if (!this.bass || !this.shimmer) {
      this.bass = this.ctx.createOscillator()
      this.shimmer = this.ctx.createOscillator()
      this.shimmer.type = 'triangle'
      this.bass.frequency.value = pitch
      this.shimmer.frequency.value = pitch * 2.03
      this.bass.connect(this.orbit)
      this.shimmer.connect(this.orbit)
      this.bass.start()
      this.shimmer.start()
      this.air = this.ctx.createBufferSource()
      this.air.buffer = this.noise
      this.air.loop = true
      this.air.connect(this.vortex)
      this.air.start()
    }
    this.vortex.frequency.setTargetAtTime(pitch * (10 + 7 * Math.sin(phase * 2)), now, 0.07)
    this.bass.frequency.setTargetAtTime(pitch, now, 0.045)
    this.shimmer.frequency.setTargetAtTime(pitch * 2.03, now, 0.045)
    this.orbit.gain.setTargetAtTime(
      mix.orbit_gain * game.powers.strength * (0.78 + 0.22 * Math.cos(phase)),
      now,
      0.035,
    )
  }

  private stopOrbit(now: number) {
    this.orbit.gain.setTargetAtTime(0, now, 0.012)
    this.bass?.stop(now + 0.07)
    this.shimmer?.stop(now + 0.07)
    this.air?.stop(now + 0.07)
    this.air = undefined
    this.bass = this.shimmer = undefined
  }

  private burst(now: number) {
    this.gravity?.stop(now)
    const voice = (this.gravity = new Gesture(this.well, mix.collapse_gain))
    const tail = timing.collapse_s
    voice.sweep(now, tail, 3200, 120, 54, 0.012, this.noise)
    voice.sweep(now, tail * 0.42, 210, 40, 0.72, 0.03)
    voice.sweep(now + 0.036, tail * 1.6, 88, 31, 1, 0.055)
    voice.sweep(now + 0.09, tail, 1180, 180, 13, 0.04, this.noise)
    voice.sweep(now + 0.14, tail * 1.65, 530, 78, 42, 0.11, this.noise)
    voice.sweep(now + 0.21, tail, 137, 51, 0.19, 0.08)
  }

  private scan(now: number, on: boolean) {
    this.scanner?.stop(now)
    const voice = (this.scanner = new Gesture(this.bus, mix.scan_gain))
    const duration = timing.scan_duration_s * (on ? 1 : 0.48)
    // A glassy ping opens into a moving band of air. The return folds down in pitch.
    voice.sweep(
      now,
      duration,
      on ? 410 : 3600,
      on ? 4700 : 260,
      32,
      0.26,
      this.noise,
      on ? -0.85 : 0.85,
    )
    voice.sweep(now, duration * 0.45, on ? 480 : 1650, on ? 2100 : 310, 0.48, 0.045)
    if (on) {
      voice.sweep(now + 0.085, duration * 0.78, 1540, 1520, 0.28, 0.012, undefined, 0.64)
      voice.sweep(now + 0.19, duration * 0.75, 1551, 1520, 0.14, 0.012, undefined, -0.64)
    }
  }
}
