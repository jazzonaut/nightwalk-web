// Rooftop fireworks over refuge terraces. Each display is a seeded event on a
// repeating cycle, drawn as additive spark trails in one instanced batch.

import * as T from 'three'

import { scenery } from '../core/config.ts'
import type { Refuge } from '../core/refuges.ts'
import { hash, fraction } from '../core/seed.ts'
import { Batch } from './batch.ts'

/** HDR colours of the bursts, cycled per burst and site. */
const palette = [
  new T.Color(3.1, 0.85, 0.25),
  new T.Color(0.38, 1.42, 2.5),
  new T.Color(2.6, 0.42, 1.15),
]

/** Spark trails per burst, bursts per display and trail segments per spark. */
const rays = 54,
  bursts = 3,
  segments = 4

/** Seconds between the starts of consecutive bursts in one display. */
const burstInterval = 1.13

/** Seconds a single burst stays visible. */
const burstLifetime = 2.8

/** Displays older than this many seconds are skipped. The last burst ends at 5.06 s. */
const displayLength = 6

/** Time offset in seconds between consecutive segments of a spark trail. */
const trailLag = 0.051

/**
 * Spark launch velocities, evenly spread over the sphere with the golden
 * angle spiral and given a seeded speed of 7 to 13 (scaled by the drag curve).
 */
const directions = Array.from({ length: rays }, (_, i) => {
  const y = (2 * (i + 0.5)) / rays - 1,
    radius = Math.sqrt(1 - y * y),
    angle = i * Math.PI * (3 - Math.sqrt(5))
  return new T.Vector3(Math.sin(angle) * radius, y, Math.cos(angle) * radius).multiplyScalar(
    7 + fraction(hash(i), 711) * 6,
  )
})

/**
 * Seconds since the current display of the rooftop with `seed` began, or
 * Infinity when it has none this cycle. One short display per participating
 * rooftop per cycle. A new draw each cycle means that the same roof doesn't
 * celebrate every cycle.
 */
export function celebrationAge(seed: number, time: number) {
  const { event_cycle_seconds: period, fireworks_chance: chance } = scenery.after_dark
  const shifted = time + period * fraction(seed, 0x46455354)
  const cycle = Math.floor(shifted / period)
  return fraction(hash(seed, cycle), 0x53484f57) < chance ? shifted - cycle * period : Infinity
}

/** Draws the active rooftop displays, fading them out towards the facade range. */
export class Celebrations {
  private sparks: Batch

  // Scratch values reused every frame.
  private origin = new T.Vector3()
  private head = new T.Vector3()
  private tail = new T.Vector3()
  private color = new T.Color()

  constructor(scene: T.Scene) {
    const material = new T.MeshBasicMaterial({
      transparent: true,
      blending: T.AdditiveBlending,
      depthWrite: false,
      fog: false,
    })
    this.sparks = new Batch(scene, new T.BoxGeometry(), 1, rays * bursts * segments * 8, material)
    this.sparks.name = 'Rooftop celebrations'
  }

  /** Rebuilds the spark trails for `roofs` at `time` seconds. */
  update(roofs: Refuge[], eye: T.Vector3, time: number) {
    const batch = this.sparks
    batch.count = 0
    const end = scenery.visibility.facade_end
    for (const site of roofs) {
      const age = celebrationAge(site.seed, time)
      if (age > displayLength) continue
      for (let burst = 0; burst < bursts; burst++) {
        const t = age - burst * burstInterval
        if (t <= 0 || t >= burstLifetime) continue

        // Bursts climb and step sideways across the roof.
        this.origin.copy(site.center)
        this.origin.y += 23 + burst * 4
        this.origin.x += (burst - 1) * 8
        const fade =
          1 -
          T.MathUtils.smoothstep(
            eye.distanceTo(this.origin),
            end * scenery.visibility.fade_start_fraction,
            end,
          )
        if (!fade) continue

        const hue = palette[(burst + site.seed) % palette.length]
        for (const velocity of directions) {
          // Each trail joins the spark's positions at successively earlier times,
          // with exponential drag outwards and gravity downwards.
          this.head.copy(this.origin)
          for (let j = 0; j <= segments; j++) {
            const u = Math.max(0, t - j * trailLag)
            this.tail.copy(this.origin).addScaledVector(velocity, 1.55 * (1 - Math.exp(-u * 0.83)))
            this.tail.y -= 2.85 * u * u
            if (j) {
              this.color
                .copy(hue)
                .multiplyScalar(
                  fade *
                    (1 - T.MathUtils.smoothstep(t, 1, burstLifetime)) *
                    (1 - j / (segments + 1)),
                )
              batch.link(this.head, this.tail, 0.093 - j * 0.012, this.color)
            }
            this.head.copy(this.tail)
            if (!u) break
          }
        }
      }
    }
    batch.flush()
  }
}
