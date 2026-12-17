import * as T from 'three'
import { hash, fraction } from '../core/seed.ts'
import { scenery } from '../core/config.ts'
import { Batch } from './batch.ts'
import type { Refuge } from '../core/refuges.ts'

// One short display per participating rooftop per cycle. A new draw each
// cycle means that the same roof doesn't celebrate every three minutes.
export function celebration(seed: number, time: number) {
  const { event_cycle_seconds: period, fireworks_chance: chance } = scenery.after_dark
  const shifted = time + period * fraction(seed, 0x46455354)
  const cycle = Math.floor(shifted / period)
  return fraction(hash(seed, cycle), 0x53484f57) < chance ? shifted - cycle * period : Infinity
}
const palette = [
  new T.Color(3.1, 0.85, 0.25),
  new T.Color(0.38, 1.42, 2.5),
  new T.Color(2.6, 0.42, 1.15),
]
const rays = 54,
  bursts = 3,
  segments = 4
const directions = Array.from({ length: rays }, (_, i) => {
  const y = (2 * (i + 0.5)) / rays - 1,
    r = Math.sqrt(1 - y * y),
    a = i * Math.PI * (3 - Math.sqrt(5))
  return new T.Vector3(Math.sin(a) * r, y, Math.cos(a) * r).multiplyScalar(
    7 + fraction(hash(i), 711) * 6,
  )
})
export class Celebrations {
  private sparks: Batch
  private origin = new T.Vector3()
  private head = new T.Vector3()
  private tail = new T.Vector3()
  private color = new T.Color()
  constructor(scene: T.Scene) {
    const mat = new T.MeshBasicMaterial({
      transparent: true,
      blending: T.AdditiveBlending,
      depthWrite: false,
      fog: false,
    })
    this.sparks = new Batch(scene, new T.BoxGeometry(), 1, rays * bursts * segments * 8, mat)
    this.sparks.name = 'Rooftop celebrations'
  }
  update(roofs: Refuge[], eye: T.Vector3, time: number) {
    const batch = this.sparks
    batch.count = 0
    const end = scenery.visibility.facade_end
    for (const site of roofs) {
      const age = celebration(site.seed, time)
      if (age > 6) continue
      for (let i = 0; i < bursts; i++) {
        const t = age - i * 1.13
        if (t <= 0 || t >= 2.8) continue
        this.origin.copy(site.center)
        this.origin.y += 23 + i * 4
        this.origin.x += (i - 1) * 8
        const fade =
          1 -
          T.MathUtils.smoothstep(
            eye.distanceTo(this.origin),
            end * scenery.visibility.fade_start_fraction,
            end,
          )
        if (!fade) continue
        const hue = palette[(i + site.seed) % palette.length]
        for (const velocity of directions) {
          this.head.copy(this.origin)
          for (let j = 0; j <= segments; j++) {
            const u = Math.max(0, t - j * 0.051)
            this.tail.copy(this.origin).addScaledVector(velocity, 1.55 * (1 - Math.exp(-u * 0.83)))
            this.tail.y -= 2.85 * u * u
            if (j) {
              this.color
                .copy(hue)
                .multiplyScalar(
                  fade * (1 - T.MathUtils.smoothstep(t, 1, 2.8)) * (1 - j / (segments + 1)),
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
