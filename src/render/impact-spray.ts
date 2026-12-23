// Ballistic droplets, metal fragments and fading surface stains from rounds and vehicle hits.
import { Color, IcosahedronGeometry, MathUtils, Scene, Vector3 } from 'three'
import type { MotorTraffic } from '../core/motor.ts'
import type { CityRifle } from '../core/city-rifle.ts'
import { cityCombat as cfg } from '../core/config.ts'
import { Batch } from './batch.ts'

type Contact = NonNullable<CityRifle['contactEffect']>
// A fixed instance budget per contact. Each droplet becomes one ground spot on landing.
const drops = 48
const blood = new Color('#bb071b'),
  crimson = new Color('#710411'),
  dried = new Color('#530715')
const oil = new Color('#1c1721'),
  steel = new Color('#a0b3bd'),
  hot = new Color('#ffad43').multiplyScalar(5)
const point = new Vector3(),
  scale = new Vector3(),
  velocity = new Vector3(),
  tail = new Vector3(),
  tint = new Color()
const fract = (n: number) => n - Math.floor(n)

/** A bounded history in simulation seconds. Layout is deterministic across render passes. */
export class ImpactSpray {
  private readonly batch: Batch
  private readonly contacts: Contact[] = []
  private last?: Contact
  private owner?: CityRifle
  private readonly capacity = Math.min(32, Math.ceil(cfg.splatter_s / cfg.cycle_s) + 1)

  constructor(scene: Scene) {
    this.batch = new Batch(scene, new IcosahedronGeometry(), 1, this.capacity * drops * 2)
  }

  /** Sample the latest impact once, including when several frames share a paused clock. */
  draw(range: CityRifle | undefined, time: number, traffic?: MotorTraffic) {
    const hit = range?.contactEffect
    if (this.owner !== range || !hit || time < (this.last?.time ?? 0)) {
      this.contacts.length = 0
      this.last = undefined
      this.owner = range
    }
    if (hit && hit !== this.last) {
      if (this.contacts.length === this.capacity) this.contacts.shift()
      this.contacts.push(hit)
      this.last = hit
    }
    while (this.contacts.length && time - this.contacts[0].time >= cfg.splatter_s)
      this.contacts.shift()
    this.batch.count = 0
    for (const contact of this.contacts) this.burst(contact, time - contact.time)
    if (traffic) {
      // Keep new impacts visible when the street is already covered in stains.
      const first = Math.max(0, traffic.sprays.length - this.capacity)
      for (let i = traffic.sprays.length - 1; i >= first; i--) {
        const spray = traffic.sprays[i]
        this.burst(spray, traffic.time - spray.time)
      }
    }
    this.batch.flush()
  }

  private burst(hit: Contact, age: number) {
    const metal = hit.kind !== 'blood'
    const fade = 1 - MathUtils.smoothstep(age / cfg.splatter_s, 0.75, 1)
    const gravity = cfg.gravity_mps2
    const height = hit.floor === undefined ? Infinity : Math.max(0, hit.point.y - hit.floor)
    const speed = metal ? cfg.vehicle_spark_speed_mps : cfg.blood_spray_speed_mps
    // Skip expired airborne fragments when there is no surface to stain.
    if (!Number.isFinite(height) && age >= cfg.impact_s * 2) return
    for (let i = 0; i < drops; i++) {
      const spark = metal && i % 3 !== 0
      const airborneOnly = spark || !Number.isFinite(height)
      const life = spark ? cfg.impact_s : 2 * cfg.impact_s
      if (airborneOnly && age >= life) continue
      // Golden-angle distribution, with independent speeds and sizes. Fine spray
      // travels farther than the heavier drops clustered near the body.
      const angle = i * Math.PI * (3 - Math.sqrt(5)) + hit.time
      const size = fract((i + 1) * Math.sqrt(2))
      const spread = speed * (1 - size * 0.8)
      const rise = fract((i + 1) * Math.sqrt(3))
      velocity
        .set(Math.cos(angle), rise * 1.5 - 0.45, Math.sin(angle))
        .addScaledVector(hit.direction, metal ? -0.7 : i % 4 === 0 ? -0.65 : 0.75)
        .multiplyScalar(spread)
      const landing = (velocity.y + Math.sqrt(velocity.y ** 2 + 2 * gravity * height)) / gravity
      const t = Math.min(age, landing)
      point.copy(hit.point).addScaledVector(velocity, t)
      point.y -= (gravity * t * t) / 2
      const radius = cfg.impact_radius_m * (0.1 + size * size * 0.42)
      if (age >= landing) {
        if (spark) continue
        // Spread into an irregular wet patch, slightly above the deck to avoid z fighting.
        const wet = MathUtils.smoothstep(age - landing, 0, cfg.impact_s)
        const width = radius * (1 + wet * size * 2) * fade
        point.y += 0.006
        scale.set(width, 0.005 * fade, width * (0.55 + rise))
        tint.copy(metal ? oil : crimson).lerp(metal ? oil : dried, wet)
        this.batch.put(point, scale, tint)
      } else {
        const thickness = radius * (airborneOnly ? 1 - age / life : fade)
        const color = metal ? (spark ? (i % 5 === 0 ? steel : hot) : oil) : i % 3 ? blood : crimson
        const trail = Math.min(age, cfg.impact_s / (spark ? 10 : 20))
        if (trail === 0 || (size > 0.7 && !spark))
          this.batch.put(point, scale.setScalar(thickness), color)
        else {
          tail.copy(point).addScaledVector(velocity, -trail)
          tail.y += gravity * trail * (age - trail / 2)
          this.batch.link(tail, point, thickness * (spark ? 0.45 : 1), color)
        }
      }
    }
  }
}
