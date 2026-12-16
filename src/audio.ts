import { audio, gameplay, presets } from './core/config.ts'
import type { Game } from './core/game.ts'
import { Music } from './audio/music.ts'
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
  ambience: boolean
  spatial?: boolean
  rain: boolean
  preset?: number
}

export class Sound {
  private music = new Music()
  private ctx?: AudioContext
  private bus?: GainNode
  private bank?: Worker
  private buffers = new Map<Cue, AudioBuffer>()
  private pending = new Set<Cue>()
  private active = new Set<AudioBufferSourceNode>()
  private jet?: AudioWorkletNode
  private wind?: AudioWorkletNode
  private level = -1
  private extraEnabled = false
  private raining = 0
  private streets?: Soundscape
  private lastJet = 0
  private lastWind = 0
  private extras?: GainNode
  private rain?: GainNode
  private lastStep = 0
  private grounded = false
  private session?: Game

  start(mix: Mix) {
    this.music.start(mix.musicEnabled === false ? 0 : mix.music, mix.loop)
    if (!sfx.enabled) return
    if (!this.ctx) {
      const ctx = (this.ctx = new AudioContext())
      const bus = (this.bus = ctx.createGain())
      bus.gain.value = mix.sfxEnabled === false ? 0 : mix.sfx
      bus.connect(ctx.destination)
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
              node.connect(bus)
              return node
            }
            this.jet = voice(true, player.jetpack_fade_in, player.jetpack_fade_out)
            this.wind = voice(false, 0, player.wind_fade_out)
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
  // Optional layers from the first browser version. The native sample bank is empty.
  private ambience(ctx: AudioContext) {
    const extras = (this.extras = ctx.createGain())
    extras.gain.value = 0
    extras.connect(this.bus!)
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate)
    const samples = buffer.getChannelData(0)
    for (let i = 0; i < samples.length; i++) samples[i] = (Math.random() - 0.5) * 0.065
    const noise = ctx.createBufferSource(),
      filter = ctx.createBiquadFilter()
    noise.buffer = buffer
    noise.loop = true
    this.rain = ctx.createGain()
    this.rain.gain.value = 0
    filter.frequency.value = 2600
    noise.connect(filter).connect(this.rain).connect(extras)
    noise.start()
    for (const frequency of [55, 82.4]) {
      const osc = ctx.createOscillator(),
        hum = ctx.createGain()
      osc.frequency.value = frequency
      hum.gain.value = 0.014 * sfx.environment.city_ambient_volume
      osc.connect(hum).connect(extras)
      osc.start()
    }
  }
  private tone(freq: number, duration: number, volume: number) {
    const ctx = this.ctx!,
      osc = ctx.createOscillator(),
      amp = ctx.createGain()
    osc.frequency.value = freq
    amp.gain.value = volume
    amp.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration)
    osc.connect(amp).connect(this.extras!)
    osc.start()
    osc.stop(ctx.currentTime + duration)
  }
  update(g: Game, playing: boolean, mix: Mix, view?: View) {
    this.music.update(mix.musicEnabled === false ? 0 : mix.music, mix.loop)
    const level = mix.sfxEnabled === false ? 0 : mix.sfx
    const ctx = this.ctx
    if (!ctx) {
      g.cues.length = 0
      return
    }
    if (this.session !== g) {
      for (const source of this.active) source.stop()
      this.session = g
      this.pending.clear()
      this.lastStep = 0
      this.grounded = false
    }
    if (!playing) this.pending.clear()
    if (playing && level) for (const cue of g.cues) this.play(cue)
    g.cues.length = 0
    const now = ctx.currentTime
    if (mix.spatial && view && level && !this.streets) this.streets = new Soundscape(ctx, this.bus!)
    this.streets?.update(mix.spatial && level ? view : undefined)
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
    if (mix.ambience && !this.extras) this.ambience(ctx)
    if (!this.extras) return
    if (this.extraEnabled !== mix.ambience) {
      this.extraEnabled = mix.ambience
      this.extras.gain.setTargetAtTime(Number(mix.ambience), now, 0.08)
    }
    const raining =
      mix.rain && presets[mix.preset ?? 0].rain_intensity > 0
        ? Math.round((view?.weather.rain ?? 1) * 32) / 32
        : 0
    if (this.raining !== raining) {
      this.raining = raining
      this.rain!.gain.setTargetAtTime(
        Number(raining),
        now,
        sfx.environment.rain_crossfade_duration / 4,
      )
    }
    if (mix.ambience && moving) {
      if (this.grounded && !g.ground && g.velocity.y > 0) this.tone(210, 0.16, 0.07)
      const speed = g.velocity.length()
      const pitch = speed > 8 ? player.run_pitch_multiplier : 1
      if (g.ground && speed > 1 && g.time - this.lastStep > player.footstep_interval / pitch) {
        this.tone(82 * pitch, 0.13, 0.12)
        this.lastStep = g.time
      }
    }
    this.grounded = g.ground
  }
}
