// Game sound mixer. Drains Game.cues into one-shot effects, drives the
// continuous jetpack and wind voices, footsteps, rain and ambience, and
// forwards music settings to the Music player.

import { audio, gameplay, presets } from '../core/config.ts'
import type { Game } from '../core/game.ts'
import { Rng } from '../core/seed.ts'
import type { View } from '../render/view.ts'
import { Atmosphere, rainDrops } from './atmosphere.ts'
import { sfxGain, protectPeaks } from './levels.ts'
import motionUrl from './motion.js?url&no-inline'
import { Siren } from './siren.ts'
import { ThreadSound } from './thread.ts'
import { Music } from './music.ts'
import { Soundscape } from './soundscape.ts'
import type { Cue } from './synth.ts'

const { sfx } = audio
const { player } = sfx

/** Sample rate of cue buffers and the generated noise bed in Hz. */
const bufferRate = 44100

/** Length of the looping stereo noise bed in seconds. */
const noiseSeconds = 4

/** Time constant in seconds for master level changes. */
const levelSmoothing = 0.015

/** Rain gain is quantised to steps of 1 / rainSteps to limit automation events. */
const rainSteps = 32

/** Footstep surface pitch in Hz under cover, at street level and on raised ground. */
const shelteredStepHz = 89
const streetStepHz = 72
const raisedStepHz = 122

/** Player height in metres below which footsteps use the street surface. */
const streetLevelHeight = 1

/** Player speed in metres per second above which footsteps use the run pitch. */
const runSpeed = 8

/** A recorded step older than this many seconds is not played. */
const stepWindow = 0.1

/** The subset of player preferences that the mixer reads. Volumes are 0 to 1. */
type Mix = {
  musicEnabled?: boolean
  sfxEnabled?: boolean
  music: number
  sfx: number
  loop: boolean
  ambienceVolume: number
  ambience: boolean
  spatial?: boolean
  rain: boolean
  preset?: number
}

/**
 * Owns the AudioContext and every effects node. Nodes are created lazily on
 * the first gesture and on first use, and parameters change only when their
 * quantised targets change so per-frame updates schedule few events.
 *
 * Graph: `effectsBus` and `ambienceBus` sum into a limiter (protectPeaks)
 * before the destination. Rain, city hum, gusts and thunder share the
 * `extras` gain under `ambienceBus`. Spatial street layers feed
 * `ambienceBus` directly.
 */
export class Sound {
  private music = new Music()
  private siren?: Siren
  private thread?: ThreadSound
  private ctx?: AudioContext
  /** Effects bus: cues, footsteps, tones and motion voices. */
  private effectsBus?: GainNode
  /** Ambience bus: extras and spatial street layers. */
  private ambienceBus?: GainNode
  private ambientLevel = -1
  /** Worker that synthesises cue variations. */
  private bank?: Worker
  /** The next buffer to play for each cue. */
  private buffers = new Map<Cue, AudioBuffer>()
  /** Cues requested before their buffer arrived. */
  private pending = new Set<Cue>()
  /** Cue sources still playing, stopped when the game changes. */
  private active = new Set<AudioBufferSourceNode>()
  private jet?: AudioWorkletNode
  private wind?: AudioWorkletNode
  /** Last applied effects gain, or -1 before the first update. */
  private level = -1
  /** Whether the extras layer is currently faded in. */
  private extraEnabled = false
  private stepNoise?: AudioBuffer
  private rainFilter?: BiquadFilterNode
  private rainNoise?: GainNode
  private noiseLevel = -1
  private underCover = false
  /** Last applied quantised rain strength, or -1 to force an update. */
  private raining = 0
  private streets?: Soundscape
  private lastJet = 0
  private lastWind = 0
  /** Gain for rain and atmosphere, faded with the ambience setting. */
  private extras?: GainNode
  private atmosphere?: Atmosphere
  private rain?: GainNode
  private liftArrivals = 0
  /** Game time of the last footstep played. */
  private lastStep = 0
  /** Whether the player was on the ground in the previous update. */
  private grounded = false
  /** The game whose cues and counters this mixer is tracking. */
  private session?: Game

  /**
   * Start or resume audio. Browsers require a user gesture, so call this
   * from input handlers. Creates the effects graph on the first call.
   */
  start(mix: Mix) {
    this.music.start(mix.musicEnabled === false ? 0 : mix.music, mix.loop)
    if (!sfx.enabled) return
    if (!this.ctx) this.createGraph(mix)
    if (this.ctx!.state === 'suspended') void this.ctx!.resume()
  }

  /** Build the master buses, the cue worker and the motion voices. */
  private createGraph(mix: Mix) {
    const ctx = (this.ctx = new AudioContext())
    const bus = (this.effectsBus = ctx.createGain())
    bus.gain.value = mix.sfxEnabled === false ? 0 : sfxGain(mix.sfx)
    this.ambienceBus = ctx.createGain()
    this.ambienceBus.gain.value = sfxGain(mix.ambienceVolume)
    const output = ctx.createGain()
    bus.connect(output)
    this.ambienceBus.connect(output)
    protectPeaks(ctx, output).connect(ctx.destination)

    this.bank = new Worker(new URL('./bank.worker.ts', import.meta.url), { type: 'module' })
    this.bank.onmessage = ({ data }: { data: { cue: Cue; pcm: Float32Array<ArrayBuffer> } }) => {
      const buffer = ctx.createBuffer(1, data.pcm.length, bufferRate)
      buffer.copyToChannel(data.pcm, 0)
      this.buffers.set(data.cue, buffer)
      if (this.pending.delete(data.cue)) this.play(data.cue)
    }

    if (ctx.audioWorklet)
      void ctx.audioWorklet
        .addModule(motionUrl)
        .then(() => this.createMotionVoices(ctx, bus))
        .catch((error) => console.warn('Motion audio unavailable', error))
  }

  /** Create the jetpack and falling-wind worklet voices once the module loads. */
  private createMotionVoices(ctx: AudioContext, bus: GainNode) {
    const voice = (jet: boolean, attack: number, release: number) =>
      new AudioWorkletNode(ctx, 'nightwalk-motion', {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        processorOptions: { jet, attack, release },
      })
    this.jet = voice(true, player.jetpack_fade_in, player.jetpack_fade_out)
    this.jet.connect(bus)
    this.wind = voice(false, 0, player.wind_fade_out)
    const windGain = ctx.createGain()
    windGain.gain.value = sfx.environment.wind_gain
    this.wind.connect(windGain).connect(bus)
  }

  /**
   * Play the prepared buffer for `cue` and ask the worker for a fresh
   * variation. A cue without a buffer yet plays when it arrives.
   */
  private play(cue: Cue) {
    const buffer = this.buffers.get(cue)
    if (!buffer) {
      this.pending.add(cue)
      return
    }
    const source = this.ctx!.createBufferSource()
    source.buffer = buffer
    source.connect(this.effectsBus!)
    source.onended = () => this.active.delete(source)
    this.active.add(source)
    source.start()
    this.bank!.postMessage(cue)
  }

  /** Build the rain wash, rain drops and atmosphere under a silent `extras` gain. */
  private ambience(ctx: AudioContext) {
    const extras = (this.extras = ctx.createGain())
    extras.gain.value = 0
    extras.connect(this.ambienceBus!)

    // A deterministic stereo noise bed shared by rain, footsteps and atmosphere.
    const buffer = ctx.createBuffer(2, bufferRate * noiseSeconds, bufferRate)
    const rng = new Rng(1103)
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
      const samples = buffer.getChannelData(channel)
      for (let i = 0; i < samples.length; i++) samples[i] = (rng.double() - 0.5) * 0.065
    }
    this.stepNoise = buffer

    const noise = ctx.createBufferSource(),
      filter = ctx.createBiquadFilter()
    noise.buffer = buffer
    noise.loop = true
    this.rain = ctx.createGain()
    this.rain.gain.value = 0
    this.rainFilter = filter
    filter.frequency.value = player.open_cutoff_hz
    // Keep the continuous wash independent of the individual drops.
    this.rainNoise = ctx.createGain()
    this.noiseLevel = sfx.environment.rain_noise_volume
    this.rainNoise.gain.value = this.noiseLevel
    noise.connect(this.rainNoise).connect(filter).connect(this.rain).connect(extras)
    rainDrops(ctx, filter)
    noise.start()

    this.atmosphere = new Atmosphere(ctx, buffer, extras)
  }

  /**
   * One footstep: a short heel impact, then a longer filtered noise tail on
   * wet ground. `frequency` is the surface pitch in Hz, `wet` 0 to 1.
   */
  private step(frequency: number, wet: number) {
    const ctx = this.ctx!,
      now = ctx.currentTime
    if (!player.footstep_volume) return
    // Vary the sole contact slightly on each stride without a pitched oscillator.
    const contact = frequency * (0.92 + 0.16 * Math.random())
    const source = ctx.createBufferSource(),
      filter = ctx.createBiquadFilter(),
      gain = ctx.createGain()
    source.buffer = this.stepNoise!

    filter.type = 'bandpass'
    filter.frequency.setValueAtTime(contact * 4, now)
    const length = 0.1 + 0.045 * wet
    filter.frequency.exponentialRampToValueAtTime(contact * 2, now + 0.028)
    filter.frequency.exponentialRampToValueAtTime(contact * 6 + wet * 650, now + length)

    const impact = player.footstep_volume * (3.6 + Math.random())
    gain.gain.setValueAtTime(0, now)
    gain.gain.linearRampToValueAtTime(impact, now + 0.006)
    gain.gain.exponentialRampToValueAtTime(impact * 0.3, now + 0.035)
    gain.gain.linearRampToValueAtTime(impact * (0.38 + wet * 0.16), now + 0.05)
    gain.gain.exponentialRampToValueAtTime(impact * 0.001, now + length)

    source.connect(filter).connect(gain).connect(this.effectsBus!)
    // Start at a random point in the noise bed so consecutive steps differ.
    source.start(now, Math.random() * (source.buffer.duration - length), length)
  }

  /** A decaying sine blip: `freq` in Hz, `duration` in seconds, linear `volume`. */
  private tone(freq: number, duration: number, volume: number) {
    const ctx = this.ctx!,
      osc = ctx.createOscillator(),
      amp = ctx.createGain()
    osc.frequency.value = freq
    amp.gain.value = volume
    amp.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration)
    osc.connect(amp).connect(this.effectsBus!)
    osc.start()
    osc.stop(ctx.currentTime + duration)
  }

  /**
   * Per-frame update after the simulation step. Always drains `game.cues`.
   * `playing` is true only during active gameplay. Pass `view` when the
   * camera's surroundings should be audible (gameplay, tour or editor).
   */
  update(game: Game, playing: boolean, mix: Mix, view?: View) {
    const range = playing && sfx.thread.enabled ? game.range : undefined
    const wet = Math.max(range?.tension ?? 0, range?.deployment?.pressure ?? 0)
    const duck = 1 - wet * sfx.thread.duck
    this.music.update(mix.musicEnabled === false ? 0 : mix.music * duck, mix.loop)
    const level = mix.sfxEnabled === false ? 0 : sfxGain(mix.sfx)
    const ctx = this.ctx
    if (!ctx) {
      game.cues.length = 0
      return
    }

    if (this.session !== game) this.followGame(game)
    if (!playing) this.pending.clear()
    if (playing && level) for (const cue of game.cues) this.play(cue)
    game.cues.length = 0

    const now = ctx.currentTime
    if (wet > 0.001 && level) this.thread ??= new ThreadSound(ctx, this.effectsBus!)
    this.thread?.update(range, now)
    const ambientLevel = (sfxGain(mix.ambienceVolume) * Math.round(duck * rainSteps)) / rainSteps
    if (this.ambientLevel !== ambientLevel) {
      this.ambientLevel = ambientLevel
      this.ambienceBus!.gain.setTargetAtTime(ambientLevel, now, levelSmoothing)
    }
    if (mix.spatial && view && ambientLevel && !this.streets)
      this.streets = new Soundscape(ctx, this.ambienceBus!)
    const response = game.range?.deployment?.police
    if (playing && level && response?.level) this.siren ??= new Siren(ctx, this.effectsBus!)
    this.siren?.update(game, now, playing && !!level)
    const air = response?.level && !response.helicopter?.retiring ? response.helicopter : undefined
    const drone = game.range?.deployment?.drone
    this.streets?.update(
      mix.spatial && ambientLevel ? view : undefined,
      now,
      air?.position ?? (drone?.down ? undefined : drone?.origin),
    )
    if (this.level !== level) {
      this.level = level
      this.effectsBus!.gain.setTargetAtTime(level, now, levelSmoothing)
    }

    const moving =
      playing &&
      !game.overheadView &&
      !game.viewPrism &&
      !game.flyby &&
      !game.flight &&
      !game.riddenCable
    this.updateMotionVoices(game, moving)

    const enabled = mix.ambience && !!ambientLevel && (playing || !!view)
    if ((enabled || (playing && level)) && !this.extras) this.ambience(ctx)
    if (!this.extras) return
    this.atmosphere!.update(enabled ? view : undefined, now)
    if (this.extraEnabled !== enabled) {
      this.extraEnabled = enabled
      this.extras.gain.setTargetAtTime(Number(enabled), now, 0.08)
    }
    if (!enabled && !playing) return

    const raining = this.updateRain(mix, view, now)
    const audible = playing && !!level
    this.updateLiftChime(game, audible)
    if (moving && level) this.updatePlayerSounds(game, raining)
    this.grounded = game.ground
  }

  /** Reset per-game state and stop the previous game's cues. */
  private followGame(game: Game) {
    for (const source of this.active) source.stop()
    this.session = game
    this.pending.clear()
    this.liftArrivals = game.vertical.arrivals
    this.lastStep = 0
    this.grounded = false
  }

  /** Post jetpack thrust and falling-wind strength (0 to 1) when they change. */
  private updateMotionVoices(game: Game, moving: boolean) {
    const thrust =
      moving && game.thrustTime >= player.jetpack_delay
        ? 0.3 + (0.7 * game.energy) / gameplay.energy.max_energy
        : 0
    const wind =
      moving && -game.velocity.y > player.wind_threshold
        ? Math.min(1, -game.velocity.y / player.wind_full_speed)
        : 0
    if (this.jet && this.lastJet !== thrust) this.jet.port.postMessage((this.lastJet = thrust))
    if (this.wind && this.lastWind !== wind) this.wind.port.postMessage((this.lastWind = wind))
  }

  /**
   * Follow the rain noise setting, shelter muffling and weather strength.
   * Returns the quantised rain strength from 0 to 1.
   */
  private updateRain(mix: Mix, view: View | undefined, now: number) {
    if (this.noiseLevel !== sfx.environment.rain_noise_volume) {
      this.noiseLevel = sfx.environment.rain_noise_volume
      this.rainNoise!.gain.setTargetAtTime(this.noiseLevel, now, 0.04)
    }
    if (this.underCover !== !!view?.sheltered) {
      this.underCover = !!view?.sheltered
      this.rainFilter!.frequency.setTargetAtTime(
        this.underCover ? player.sheltered_cutoff_hz : player.open_cutoff_hz,
        now,
        0.09,
      )
      // Force the rain gain to be rescheduled with the new shelter gain.
      this.raining = -1
    }
    const raining =
      mix.rain && presets[mix.preset ?? 0].rain_intensity > 0
        ? Math.round((view?.weather.rain ?? 1) * rainSteps) / rainSteps
        : 0
    if (this.raining !== raining) {
      this.raining = raining
      this.rain!.gain.setTargetAtTime(
        raining * (this.underCover ? player.sheltered_rain_gain : 1),
        now,
        sfx.environment.rain_crossfade_duration / 4,
      )
    }
    return raining
  }

  /** Chime when the lift arrival count changes while effects are audible. */
  private updateLiftChime(game: Game, audible: boolean) {
    if (this.liftArrivals === game.vertical.arrivals) return
    this.liftArrivals = game.vertical.arrivals
    if (audible) {
      this.tone(659, 0.56, 0.055)
      this.tone(988, 0.72, 0.027)
    }
  }

  /** Jump blip and footsteps while walking. `raining` wets the steps outdoors. */
  private updatePlayerSounds(game: Game, raining: number) {
    if (this.grounded && !game.ground && game.velocity.y > 0) this.tone(210, 0.16, 0.07)
    const speed = game.velocity.length()
    const pitch = speed > runSpeed ? player.run_pitch_multiplier : 1
    if (
      !game.street.aboard &&
      game.lastStep > this.lastStep &&
      game.time - game.lastStep < stepWindow
    ) {
      const surface = this.underCover
        ? shelteredStepHz
        : game.position.y < streetLevelHeight
          ? streetStepHz
          : raisedStepHz
      this.step(surface * pitch, this.underCover ? 0 : raining)
      this.lastStep = game.lastStep
    }
  }
}
