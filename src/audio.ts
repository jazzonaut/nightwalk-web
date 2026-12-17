import { audio, gameplay, presets } from './core/config.ts'
import type { Game } from './core/game.ts'
import { Rng } from './core/seed.ts'
import { Music } from './audio/music.ts'
import { sfxGain, protectPeaks } from './audio/levels.ts'
import { Atmosphere, rainDrops } from './audio/atmosphere.ts'
import { Soundscape } from './audio/soundscape.ts'
import type { View } from './render/view.ts'
import type { Cue } from './audio/synth.ts'
import motionUrl from './audio/motion.js?url&no-inline'

const { sfx } = audio
const { player } = sfx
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

export class Sound {
  private music = new Music()
  private ctx?: AudioContext
  private bus?: GainNode
  private environment?: GainNode
  private ambientLevel = -1
  private bank?: Worker
  private buffers = new Map<Cue, AudioBuffer>()
  private pending = new Set<Cue>()
  private active = new Set<AudioBufferSourceNode>()
  private jet?: AudioWorkletNode
  private wind?: AudioWorkletNode
  private level = -1
  private extraEnabled = false
  private stepNoise?: AudioBuffer
  private rainFilter?: BiquadFilterNode
  private rainNoise?: GainNode
  private noiseLevel = -1
  private underCover = false
  private raining = 0
  private streets?: Soundscape
  private lastJet = 0
  private lastWind = 0
  private extras?: GainNode
  private atmosphere?: Atmosphere
  private rain?: GainNode
  private liftArrivals = 0
  private lastStep = 0
  private grounded = false
  private session?: Game

  start(mix: Mix) {
    this.music.start(mix.musicEnabled === false ? 0 : mix.music, mix.loop)
    if (!sfx.enabled) return
    if (!this.ctx) {
      const ctx = (this.ctx = new AudioContext())
      const bus = (this.bus = ctx.createGain())
      bus.gain.value = mix.sfxEnabled === false ? 0 : sfxGain(mix.sfx)
      this.environment = ctx.createGain()
      this.environment.gain.value = sfxGain(mix.ambienceVolume)
      const output = ctx.createGain()
      bus.connect(output)
      this.environment.connect(output)
      protectPeaks(ctx, output).connect(ctx.destination)
      this.bank = new Worker(new URL('./audio/bank.worker.ts', import.meta.url), { type: 'module' })
      this.bank.onmessage = ({ data }: { data: { cue: Cue; pcm: Float32Array<ArrayBuffer> } }) => {
        const buffer = ctx.createBuffer(1, data.pcm.length, 44100)
        buffer.copyToChannel(data.pcm, 0)
        this.buffers.set(data.cue, buffer)
        if (this.pending.delete(data.cue)) this.play(data.cue)
      }
      if (ctx.audioWorklet)
        void ctx.audioWorklet
          .addModule(motionUrl)
          .then(() => {
            const voice = (jet: boolean, attack: number, release: number) => {
              const node = new AudioWorkletNode(ctx, 'nightwalk-motion', {
                numberOfInputs: 0,
                numberOfOutputs: 1,
                outputChannelCount: [1],
                processorOptions: { jet, attack, release },
              })
              return node
            }
            this.jet = voice(true, player.jetpack_fade_in, player.jetpack_fade_out)
            this.jet.connect(bus)
            this.wind = voice(false, 0, player.wind_fade_out)
            const windGain = ctx.createGain()
            windGain.gain.value = sfx.environment.wind_gain
            this.wind.connect(windGain).connect(bus)
          })
          .catch((error) => console.warn('Motion audio unavailable', error))
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume()
  }
  private play(cue: Cue) {
    const buffer = this.buffers.get(cue)
    if (!buffer) {
      this.pending.add(cue)
      return
    }
    const source = this.ctx!.createBufferSource()
    source.buffer = buffer
    source.connect(this.bus!)
    source.onended = () => this.active.delete(source)
    this.active.add(source)
    source.start()
    this.bank!.postMessage(cue)
  }
  private ambience(ctx: AudioContext) {
    const extras = (this.extras = ctx.createGain())
    extras.gain.value = 0
    extras.connect(this.environment!)
    const buffer = ctx.createBuffer(2, 44100 * 4, 44100)
    const rng = new Rng(1103)
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
      const samples = buffer.getChannelData(channel)
      for (let i = 0; i < samples.length; i++) samples[i] = (rng.double() - 0.5) * 0.065
    }
    const noise = ctx.createBufferSource(),
      filter = ctx.createBiquadFilter()
    this.stepNoise = buffer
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
  // A short heel impact, then a longer filtered noise tail on wet ground.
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
    source.connect(filter).connect(gain).connect(this.bus!)
    source.start(now, Math.random() * (source.buffer.duration - length), length)
  }
  private tone(freq: number, duration: number, volume: number) {
    const ctx = this.ctx!,
      osc = ctx.createOscillator(),
      amp = ctx.createGain()
    osc.frequency.value = freq
    amp.gain.value = volume
    amp.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration)
    osc.connect(amp).connect(this.bus!)
    osc.start()
    osc.stop(ctx.currentTime + duration)
  }
  update(g: Game, playing: boolean, mix: Mix, view?: View) {
    this.music.update(mix.musicEnabled === false ? 0 : mix.music, mix.loop)
    const level = mix.sfxEnabled === false ? 0 : sfxGain(mix.sfx)
    const ctx = this.ctx
    if (!ctx) {
      g.cues.length = 0
      return
    }
    if (this.session !== g) {
      for (const source of this.active) source.stop()
      this.session = g
      this.pending.clear()
      this.liftArrivals = g.vertical.arrivals
      this.lastStep = 0
      this.grounded = false
    }
    if (!playing) this.pending.clear()
    if (playing && level) for (const cue of g.cues) this.play(cue)
    g.cues.length = 0
    const now = ctx.currentTime
    const ambientLevel = sfxGain(mix.ambienceVolume)
    if (this.ambientLevel !== ambientLevel) {
      this.ambientLevel = ambientLevel
      this.environment!.gain.setTargetAtTime(ambientLevel, now, 0.015)
    }
    if (mix.spatial && view && ambientLevel && !this.streets)
      this.streets = new Soundscape(ctx, this.environment!)
    this.streets?.update(mix.spatial && ambientLevel ? view : undefined)
    if (this.level !== level) {
      this.level = level
      this.bus!.gain.setTargetAtTime(level, now, 0.015)
    }
    const moving = playing && !g.bird && !g.pov && !g.flyby && !g.flight && !g.ride
    const thrust =
      moving && g.thrustTime >= player.jetpack_delay
        ? 0.3 + (0.7 * g.energy) / gameplay.energy.max_energy
        : 0
    const wind =
      moving && -g.velocity.y > player.wind_threshold
        ? Math.min(1, -g.velocity.y / player.wind_full_speed)
        : 0
    if (this.jet && this.lastJet !== thrust) this.jet.port.postMessage((this.lastJet = thrust))
    if (this.wind && this.lastWind !== wind) this.wind.port.postMessage((this.lastWind = wind))
    const enabled = mix.ambience && !!ambientLevel && (playing || !!view)
    if ((enabled || (playing && level)) && !this.extras) this.ambience(ctx)
    if (!this.extras) return
    this.atmosphere!.update(enabled ? view : undefined, now)
    if (this.extraEnabled !== enabled) {
      this.extraEnabled = enabled
      this.extras.gain.setTargetAtTime(Number(enabled), now, 0.08)
    }
    if (!enabled && !playing) return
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
      this.raining = -1
    }
    const raining =
      mix.rain && presets[mix.preset ?? 0].rain_intensity > 0
        ? Math.round((view?.weather.rain ?? 1) * 32) / 32
        : 0
    if (this.raining !== raining) {
      this.raining = raining
      this.rain!.gain.setTargetAtTime(
        raining * (this.underCover ? player.sheltered_rain_gain : 1),
        now,
        sfx.environment.rain_crossfade_duration / 4,
      )
    }
    if (this.liftArrivals !== g.vertical.arrivals) {
      this.liftArrivals = g.vertical.arrivals
      if (playing && level) {
        this.tone(659, 0.56, 0.055)
        this.tone(988, 0.72, 0.027)
      }
    }
    if (moving && level) {
      if (this.grounded && !g.ground && g.velocity.y > 0) this.tone(210, 0.16, 0.07)
      const speed = g.velocity.length()
      const pitch = speed > 8 ? player.run_pitch_multiplier : 1
      if (!g.street.aboard && g.lastStep > this.lastStep && g.time - g.lastStep < 0.1) {
        const surface = this.underCover ? 89 : g.p.y < 1 ? 72 : 122
        this.step(surface * pitch, this.underCover ? 0 : raining)
        this.lastStep = g.lastStep
      }
    }
    this.grounded = g.ground
  }
}
