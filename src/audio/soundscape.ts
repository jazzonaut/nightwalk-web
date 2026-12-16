import { audio, scenery } from '../core/config.ts'
import { lineAt, linePhase } from '../render/districts.ts'
import type { View } from '../render/view.ts'
import { banksAt, pairAt } from '../core/waterways.ts'
import { Rng } from '../core/seed.ts'

const env = audio.sfx.environment
const tau = Math.PI * 2
const layers = ['train', 'vent', 'kitchen', 'vinyl', 'canopy', 'rotor', 'water', 'horn'] as const
type Layer = (typeof layers)[number]
type Point = { x: number; y: number; z: number }

// Short mono beds feed a bounded number of moving stereo sources. Generate
// once, with a deterministic noise stream independent of world generation.
function loop(ctx: BaseAudioContext, kind: Layer) {
  const rate = 16000
  const buffer = ctx.createBuffer(1, 8 * rate, rate)
  const samples = buffer.getChannelData(0)
  const rng = new Rng(755 + layers.indexOf(kind))
  let low = 0,
    mid = 0,
    drop = 0,
    pitch = 0,
    hit = 0
  const notes = [55, 62, 69, 74, 53, 60, 65, 69, 50, 57, 62, 65, 48, 55, 62, 67].map(
    (n) => 440 * 2 ** ((n - 69) / 12),
  )
  for (let i = 0; i < samples.length; i++) {
    const t = i / rate,
      n = rng.double() * 2 - 1
    low += (n - low) * 0.026
    mid += (n - mid) * 0.28
    const tone = (hz: number) => Math.sin(tau * t * hz)
    if (rng.double() < 0.002) {
      drop = 0.2 + 0.8 * rng.double()
      pitch = 680 + 2600 * rng.double()
      hit = t
    }
    const tap = drop * Math.exp(-(t - hit) * 143)
    let v = 0
    if (kind === 'horn') {
      v = (0.12 * tone(92) + 0.065 * tone(138) + 0.055 * tone(93)) * Math.exp(-((t - 3) ** 2) * 1.7)
    } else if (kind === 'water') {
      const surge = 0.5 + 0.28 * tone(0.25) + 0.18 * tone(0.625)
      v = low * 1.31 + surge * surge * (0.5 * mid + tap * 0.28)
    } else if (kind === 'train') {
      const clack = Math.exp(-((t * 3) % 1) * 17) + 0.62 * Math.exp(-((t * 3 + 0.63) % 1) * 21)
      v =
        0.19 * tone(57) +
        0.08 * tone(115) +
        2.1 * low +
        0.45 * mid * clack +
        0.024 * tone(903) * tone(0.5)
    } else if (kind === 'vent') {
      v = (tone(61) + 0.46 * tone(122)) * 0.18 + 0.52 * low + 0.087 * mid
    } else if (kind === 'vinyl') {
      // A muted electric piano arpeggio behind glass.
      for (let j = 0; j < 3; j++) {
        const note = notes[(Math.floor(t * 2) + 16 - j) % 16]
        const age = (t % 0.5) + j * 0.5
        v +=
          0.37 *
          (1 - Math.exp(-age * 42)) *
          Math.exp(-age * 2.4) *
          Math.sin(tau * note * age + 0.23 * Math.sin(tau * note * 2 * age))
      }
      v += 0.12 * tone(98) * (0.56 + 0.42 * tone(0.5))
    } else if (kind === 'rotor') {
      v =
        (0.13 * tone(146) + 0.08 * tone(151) + 0.08 * tone(292) + 0.32 * mid) *
        (0.7 + 0.3 * tone(35))
    } else if (kind === 'canopy') {
      v = 0.135 * mid + 0.034 * n + tap * (0.16 * tone(pitch) + 0.49 * n)
    } else {
      v = 0.126 * (n - mid) * (0.72 + 0.22 * tone(0.375)) + tap * 0.48 * n + 0.19 * low
    }
    samples[i] = v * Math.min(1, i / 260, (samples.length - i - 1) / 260)
  }
  return buffer
}

function voice(ctx: BaseAudioContext, out: AudioNode, kind: Layer) {
  const source = ctx.createBufferSource(),
    gain = ctx.createGain(),
    pan = ctx.createStereoPanner()
  source.buffer = loop(ctx, kind)
  source.loop = true
  gain.gain.value = 0
  source.connect(gain).connect(pan).connect(out)
  source.start()
  return { gain: gain.gain, pan: pan.pan, rate: source.playbackRate }
}

export class Soundscape {
  private voices
  private next = 0
  constructor(
    private ctx: BaseAudioContext,
    out: AudioNode,
  ) {
    this.voices = layers.map((k) => voice(ctx, out, k))
  }
  update(view?: View, when = this.ctx.currentTime) {
    if (when < this.next) return
    this.next = when + 1 / 30
    if (!view) {
      for (const v of this.voices) v.gain.setTargetAtTime(0, when, 0.06)
      return
    }
    const { camera, city, weather } = view
    const { x, y, z } = camera.position
    const right = camera.matrixWorld.elements
    const t = city.uniforms.time.value
    const { train_speed: speed, train_interval: interval, rail_height } = scenery.blocks
    const track = lineAt(x)
    const period = speed * interval
    const phase = speed * t + track * linePhase
    const train = {
      x: track,
      y: rail_height + 1.5,
      z: phase + Math.round((z - phase) / period) * period,
    }
    const banks = [pairAt(z), pairAt(z) + 1].flatMap((id) => {
      const b = banksAt(id, x)
      return [
        { x, y: 0, z: b.low },
        { x, y: 0, z: b.high },
      ]
    })
    const sources: Point[][] = [
      [train],
      view.mist.outlets,
      city.stalls,
      city.records,
      city.nightlife.shelters,
      city.nightlife.drones,
      banks,
      city.life?.boats ?? [],
    ]
    for (const [i, list] of sources.entries()) {
      const kind = layers[i]
      const radius =
        kind === 'train' ? env.train_range : kind === 'horn' ? env.harbour_range : env.audible_range
      let dx = 0,
        dy = 0,
        dz = 0,
        d2 = radius * radius
      for (const p of list) {
        const a = p.x - x,
          b = p.y - y,
          c = p.z - z
        const dist = a * a + b * b + c * c
        if (dist < d2) {
          dx = a
          dy = b
          dz = c
          d2 = dist
        }
      }
      const v = this.voices[i]
      const d = Math.sqrt(d2)
      const pan = (dx * right[0] + dy * right[1] + dz * right[2]) / Math.max(d, 1)
      let level = env.spatial_volume * (1 - d / radius) ** 2
      if (kind === 'horn' && when % 64 >= 8) level = 0
      if (kind === 'canopy')
        level *=
          view.effects.rain.visible && view.effects.rain.geometry.instanceCount > 0
            ? weather.rain
            : 0
      if (kind === 'train')
        v.rate.setTargetAtTime(1 - (speed * dz) / (343 * Math.max(1, d)), when, 0.08)
      v.pan.setTargetAtTime(pan, when, 0.085)
      v.gain.setTargetAtTime(level, when, 0.1)
    }
  }
}
