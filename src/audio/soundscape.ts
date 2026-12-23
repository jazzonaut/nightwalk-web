// Spatial street ambience. Each layer is a generated loop panned towards the
// nearest source of its kind (trains, vents, stalls, traffic, crowds, water).

import { homeGain, homeSlots, routines, type Home } from '../core/window-life.ts'
import { homeLoop } from './window-life.ts'
import { Ray, Vector3 } from 'three'
import { carriageX, trainProgress, trainVelocity } from '../core/rail.ts'
import { lastStop } from '../core/last-stop.ts'
import { dayPhase } from '../core/city-life.ts'
import { shopPower } from '../core/shop-hours.ts'
import { audio, scenery, roadTraffic } from '../core/config.ts'
import { lineAt, linePhase } from '../core/rail.ts'
import { Rng } from '../core/seed.ts'
import { banksAt, pairAt, waterY } from '../core/waterways.ts'
import type { View } from '../render/view.ts'

const env = audio.sfx.environment
const tau = Math.PI * 2

/** Spatial layers in voice order. The index also seeds each layer's noise. */
const layers = [
  'train',
  'vent',
  'kitchen',
  'vinyl',
  'canopy',
  'rotor',
  'water',
  'horn',
  'engine',
  'tyres',
  'beep',
  'shuttle',
  'crowd',
  'compressor',
  ...routines,
] as const

type Layer = (typeof layers)[number]
type Point = { x: number; y: number; z: number }

/** Sample rate of the generated layer loops in Hz. */
const loopRate = 16000

/** Length of each generated layer loop in seconds. */
const loopSeconds = 8

/** Samples faded in and out at the loop ends to avoid clicks. */
const loopFadeSamples = 260

/** Speed of sound in metres per second, for the train's Doppler shift. */
const speedOfSound = 343

/** Spatial updates per second. */
const updateRate = 30

/** The harbour horn sounds for this many seconds at the start of each cycle. */
const hornSeconds = 8

/** Length of the harbour horn cycle in seconds. */
const hornCycleSeconds = 64

/** MIDI notes of the muted electric piano arpeggio behind the vinyl bar. */
const vinylNotes = [55, 62, 69, 74, 53, 60, 65, 69, 50, 57, 62, 65, 48, 55, 62, 67]

/**
 * Configured volume multiplier for a layer. Read on each spatial update so
 * existing loops fade to the new level without replacing their buffers.
 */
export function layerVolume(kind: Layer) {
  switch (kind) {
    case 'engine':
    case 'tyres':
    case 'beep':
    case 'shuttle':
      return env.traffic_volume
    case 'train':
      return env.rail_volume
    case 'water':
    case 'horn':
      return env.waterfront_volume
    case 'canopy':
      return env.street_volume * env.canopy_rain_gain
    default:
      return env.street_volume
  }
}

/**
 * Generate the mono loop for one layer. Short beds feed a bounded number of
 * moving stereo sources. They are generated once, with a deterministic noise
 * stream independent of world generation.
 */
function layerLoop(ctx: BaseAudioContext, kind: Layer) {
  const routine = routines.find((r) => r === kind)
  if (routine) return homeLoop(ctx, routine, loopRate)
  const buffer = ctx.createBuffer(1, loopSeconds * loopRate, loopRate)
  const samples = buffer.getChannelData(0)
  const rng = new Rng(755 + layers.indexOf(kind))
  const notes = vinylNotes.map((note) => 440 * 2 ** ((note - 69) / 12))

  // One-pole low-passed noise at two cutoffs, plus a random percussive drop.
  let low = 0,
    mid = 0,
    drop = 0,
    pitch = 0,
    hit = 0

  for (let i = 0; i < samples.length; i++) {
    const t = i / loopRate,
      noise = rng.double() * 2 - 1
    low += (noise - low) * 0.026
    mid += (noise - mid) * 0.28
    const tone = (hz: number) => Math.sin(tau * t * hz)
    if (rng.double() < 0.002) {
      drop = 0.2 + 0.8 * rng.double()
      pitch = 680 + 2600 * rng.double()
      hit = t
    }
    const tap = drop * Math.exp(-(t - hit) * 143)

    let value = 0
    if (kind === 'crowd') {
      // Low-passed noise with syllable-rate amplitude modulation inside slow phrases.
      const phrase = 0.5 + 0.5 * tone(0.375)
      value = (low * 0.62 + mid * 0.12) * (0.5 + 0.3 * tone(3.25) + 0.2 * tone(4.875)) * phrase
    } else if (kind === 'compressor') {
      // Motor hum beating against a loose panel, with a slow thermostat cycle.
      value =
        (0.09 * tone(59) + 0.041 * tone(120) + 0.033 * tone(121) + 0.083 * low) *
        (0.68 + 0.32 * tone(0.125))
    } else if (kind === 'engine')
      value = 0.16 * tone(48) + 0.085 * tone(96) + 0.06 * tone(145) + 0.18 * low
    else if (kind === 'shuttle')
      value = 0.09 * tone(92) + 0.07 * tone(94) + 0.045 * tone(276) + 0.17 * low
    else if (kind === 'tyres') value = 0.24 * mid + 0.08 * noise
    else if (kind === 'beep')
      value = (0.21 * tone(405) + 0.15 * tone(478)) * Math.exp(-(((t % 1) - 0.3) ** 2) * 310)
    else if (kind === 'horn') {
      value =
        (0.12 * tone(92) + 0.065 * tone(138) + 0.055 * tone(93)) * Math.exp(-((t - 3) ** 2) * 1.7)
    } else if (kind === 'water') {
      const surge = 0.5 + 0.28 * tone(0.25) + 0.18 * tone(0.625)
      value = low * 1.31 + surge * surge * (0.5 * mid + tap * 0.28)
    } else if (kind === 'train') {
      const clack = Math.exp(-((t * 3) % 1) * 17) + 0.62 * Math.exp(-((t * 3 + 0.63) % 1) * 21)
      value =
        0.19 * tone(57) +
        0.08 * tone(115) +
        2.1 * low +
        0.45 * mid * clack +
        0.024 * tone(903) * tone(0.5)
    } else if (kind === 'vent') {
      value = (tone(61) + 0.46 * tone(122)) * 0.18 + 0.52 * low + 0.087 * mid
    } else if (kind === 'vinyl') {
      // A muted electric piano arpeggio behind glass.
      for (let j = 0; j < 3; j++) {
        const note = notes[(Math.floor(t * 2) + 16 - j) % 16]
        const age = (t % 0.5) + j * 0.5
        value +=
          0.37 *
          (1 - Math.exp(-age * 42)) *
          Math.exp(-age * 2.4) *
          Math.sin(tau * note * age + 0.23 * Math.sin(tau * note * 2 * age))
      }
      value += 0.12 * tone(98) * (0.56 + 0.42 * tone(0.5))
    } else if (kind === 'rotor') {
      value =
        (0.13 * tone(146) + 0.08 * tone(151) + 0.08 * tone(292) + 0.32 * mid) *
        (0.7 + 0.3 * tone(35))
    } else if (kind === 'canopy') {
      value = 0.135 * mid + 0.034 * noise + tap * (0.16 * tone(pitch) + 0.49 * noise)
    } else {
      // Kitchen clatter.
      value = 0.126 * (noise - mid) * (0.72 + 0.22 * tone(0.375)) + tap * 0.48 * noise + 0.19 * low
    }
    samples[i] =
      value * Math.min(1, i / loopFadeSamples, (samples.length - i - 1) / loopFadeSamples)
  }
  return buffer
}

/** Start a silent, looping, panned voice for one layer. */
function createVoice(ctx: BaseAudioContext, out: AudioNode, kind: Layer) {
  const source = ctx.createBufferSource(),
    gain = ctx.createGain(),
    pan = ctx.createStereoPanner()
  source.buffer = layerLoop(ctx, kind)
  source.loop = true
  gain.gain.value = 0
  const filter = ctx.createBiquadFilter()
  filter.type = 'lowpass'
  filter.Q.value = -3
  filter.frequency.value = ctx.sampleRate / 2
  source.connect(gain).connect(filter).connect(pan).connect(out)
  source.start()
  return { cutoff: filter.frequency, gain: gain.gain, pan: pan.pan, rate: source.playbackRate }
}

/** Positional street ambience, one voice per layer, following the camera. */
export class Soundscape {
  private homes = routines.map((): Home[] => [])
  private apartmentGain = 0
  private radio = new Vector3()
  private ray = new Ray()
  private contact = new Vector3()
  private voices
  /** Audio time in seconds of the next allowed update. */
  private next = 0
  private ctx: BaseAudioContext

  constructor(ctx: BaseAudioContext, out: AudioNode) {
    this.ctx = ctx
    this.voices = layers.map((kind) => createVoice(ctx, out, kind))
  }

  /**
   * Pan and level each layer towards its nearest source around the camera,
   * at most `updateRate` times per second. Without a view, fade every layer out.
   * `when` is the audio time in seconds.
   */
  update(view?: View, when = this.ctx.currentTime) {
    if (when < this.next) return
    this.next = when + 1 / updateRate
    if (!view) {
      for (const voice of this.voices) voice.gain.setTargetAtTime(0, when, 0.06)
      return
    }

    const { camera, weather } = view
    const rain =
      view.effects.rain.visible && view.effects.rain.geometry.instanceCount > 0 ? weather.rain : 0
    const { x, y, z } = camera.position
    // The first matrix column is the camera's right vector.
    const right = camera.matrixWorld.elements
    const trainSpeed = trainVelocity(view.city.uniforms.time.value)
    this.listen(view)
    const sources = this.sources(view, x, z)

    for (const [i, list] of sources.entries()) {
      const kind = layers[i]
      const apartment = i >= layers.length - routines.length
      const radius = apartment
        ? env.apartment_range_m
        : kind === 'train'
          ? env.train_range
          : kind === 'horn'
            ? env.harbour_range
            : env.audible_range

      // Offset to the nearest source within range.
      let dx = 0,
        dy = 0,
        dz = 0,
        nearestSq = radius * radius
      let speedRatio = 0
      for (const p of list) {
        const ox = p.x - x,
          oy = p.y - y,
          oz = p.z - z
        const distanceSq = ox * ox + oy * oy + oz * oz
        if (distanceSq < nearestSq) {
          dx = ox
          dy = oy
          dz = oz
          nearestSq = distanceSq
          if (kind === 'shuttle') {
            const shuttle = view.traffic.transit.shuttles.find((s) => s.p === p)!
            speedRatio =
              shuttle.phase === 'rest'
                ? 0
                : shuttle.phase === 'cruise'
                  ? shuttle.speed / roadTraffic.speed_mps
                  : 1
          }
          if (kind === 'engine' || kind === 'tyres')
            speedRatio =
              (view.traffic.cars.find((car) => car.p === p)?.speed ?? 0) / roadTraffic.speed_mps
        }
      }

      const voice = this.voices[i]
      const distance = Math.sqrt(nearestSq)
      const pan = (dx * right[0] + dy * right[1] + dz * right[2]) / Math.max(distance, 1)
      let level = env.spatial_volume * layerVolume(kind) * (1 - distance / radius) ** 2
      if (apartment) level *= this.apartmentGain
      // Stop short of the source so a grille on a wall can still be heard from outside.
      let muffled = false
      const world = view.traffic?.world
      if (world && distance > 1 && level > 0) {
        const ray = this.ray
        ray.origin.copy(camera.position)
        ray.direction.set(dx, dy, dz).normalize()
        for (const block of world.near) {
          if (
            ray.intersectBox(block.box, this.contact) &&
            this.contact.distanceToSquared(ray.origin) < (distance - 0.5) ** 2
          ) {
            muffled = true
            break
          }
        }
      }
      voice.cutoff.setTargetAtTime(
        muffled
          ? env.behind_wall_cutoff_hz
          : apartment
            ? env.apartment_cutoff_hz
            : this.ctx.sampleRate / 2,
        when,
        0.14,
      )
      if (muffled) level *= env.behind_wall_gain
      if (kind === 'train')
        level *= 0.13 + 0.87 * Math.min(1, trainSpeed / scenery.blocks.train_speed)
      if (kind === 'engine') voice.rate.setTargetAtTime(0.76 + speedRatio * 1.5, when, 0.13)
      if (kind === 'shuttle') {
        level *= 0.32 + speedRatio
        voice.rate.setTargetAtTime(0.85 + 0.55 * speedRatio, when, 0.18)
      }
      if (kind === 'tyres') level *= speedRatio * (1 + rain * env.rain_noise_volume)
      if (kind === 'horn' && when % hornCycleSeconds >= hornSeconds) level = 0
      if (kind === 'canopy') level *= rain
      if (kind === 'train') {
        const doppler = 1 - (trainSpeed * dz) / (speedOfSound * Math.max(1, distance))
        voice.rate.setTargetAtTime(doppler, when, 0.08)
      }
      voice.pan.setTargetAtTime(pan, when, 0.085)
      voice.gain.setTargetAtTime(level, when, 0.1)
    }
  }

  // Give the nearest awake household the room to be heard. Leave pauses in
  // its score intact, even when other apartments are within earshot.
  private listen({ city, camera }: View) {
    for (const list of this.homes) list.length = 0
    if (!city.homes?.length) return
    const u = city.uniforms
    if (u.interiorStrength.value <= 0 || scenery.interiors.room_depth <= 0) return
    const time = u.time.value * scenery.interiors.activity_speed
    let best = 0,
      source: Home | undefined
    for (const home of city.homes) {
      if ((home.key & 255) >= homeSlots * scenery.interiors.resident_chance) continue
      const { x, y, z } = camera.position
      const d2 = (home.x - x) ** 2 + (home.y - y) ** 2 + (home.z - z) ** 2
      if (d2 >= env.apartment_range_m ** 2) continue
      const gain = homeGain(home.key, time, u.nightCycle.value)
      const score = gain * (1 - Math.sqrt(d2) / env.apartment_range_m) ** 2
      if (score > best) {
        best = score
        source = home
        this.apartmentGain = gain * Math.min(1, u.interiorStrength.value)
      }
    }
    if (source) this.homes[(source.key >>> 8) & 3].push(source)
  }

  /** Candidate source positions for each layer, in `layers` order. */
  private sources(view: View, x: number, z: number): Point[][] {
    const { city, traffic } = view
    const { train_speed: speed, train_interval: interval, rail_height } = scenery.blocks

    // The nearest train on the closest line, repeating every `interval` seconds.
    const track = lineAt(x)
    const period = speed * interval
    const phase = trainProgress(city.uniforms.time.value) + track * linePhase
    const trainZ = phase + Math.round((z - phase) / period) * period
    const train = {
      x: carriageX(track, trainZ),
      y: rail_height + 1.5,
      z: trainZ,
    }

    // Both banks of the current and following waterway.
    const banks = [pairAt(z), pairAt(z) + 1].flatMap((id) => {
      const bank = banksAt(id, x)
      return [
        { x, y: waterY, z: bank.low },
        { x, y: waterY, z: bank.high },
      ]
    })

    const site = traffic?.world && lastStop(traffic.world)
    const records = [...city.records]
    if (site) {
      // As the shop shutters descend the same tune continues on the upstairs radio.
      const power = shopPower(site.closure, dayPhase(city.uniforms.time.value))
      for (let i = 0; i < records.length; i++) {
        const p = records[i]
        if (p.x === site.origin.x && Math.abs(p.z - site.radio.z) < 1) {
          records[i] = this.radio.copy(site.radio).lerp(p, power)
          break
        }
      }
    }
    if (traffic)
      for (const w of traffic.foot.walkers) if (w.status === 'performing') records.push(w.p)
    return [
      [train],
      view.mist.outlets,
      city.stalls,
      records,
      city.nightlife.shelters,
      city.nightlife.drones,
      banks,
      city.life?.boats ?? [],
      traffic?.cars.map((car) => car.p) ?? [],
      traffic?.cars.filter((car) => car.speed > 2).map((car) => car.p) ?? [],
      traffic?.cars.filter((car) => car.honking).map((car) => car.p) ?? [],
      traffic?.transit.shuttles.map((s) => s.p) ?? [],
      traffic?.foot.walkers
        .filter(
          (w) =>
            !w.indoors && (w.conversation || w.companion !== undefined || w.status === 'queuing'),
        )
        .map((w) => w.p) ?? [],
      site ? [site.vending] : [],
      ...this.homes,
    ]
  }
}
