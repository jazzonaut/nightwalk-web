// Sample the same local route for each animated pedestrian and their contact shadow.
import { MathUtils } from 'three'
import { scenery } from '../core/config.ts'
import { courtKit, teaBays, type Court } from '../core/sky-courts.ts'
import { fraction } from '../core/seed.ts'

/** One browser per shop plus pedestrians circulating in two lanes, all in court-local metres. */
export function teaVisitorCount(c: Court) {
  const bays = teaBays(c)
  return bays
    ? bays + Math.ceil((2 * bays * courtKit.teaBay) / scenery.street.tea_walker_spacing_m)
    : 0
}

/** Reusable pose in local metres and radians. Seed and time in seconds fully determine it. */
export class TeaVisitor {
  x = 0
  z = 0
  yaw = 0
  reach = 0
  lift = 0
  gesture = 0
  look = 0
  variant = 0

  sample(c: Court, id: number, time: number) {
    const count = teaBays(c),
      { teaBay, walk } = courtKit
    const speed = scenery.street.walking_speed
    this.variant = fraction(c.seed, 4391 + id * 1109)
    const beat = time + this.variant * 37
    this.look = 0.32 * Math.sin(beat * 1.12)
    this.gesture = 0
    if (id < count) {
      // Walk between two displays. Slow to a stop before turning to face the porcelain.
      const dwell = scenery.street.browsing_seconds * (1 + this.variant)
      const travel = 2.6 / speed,
        leg = dwell + travel
      const phase = beat % (2 * leg),
        side = phase < leg ? 1 : -1
      const u = Math.min(1, (phase % leg) / travel)
      const moving = Math.sin(Math.PI * u)
      const shift = side * (MathUtils.smoothstep(u, 0, 1) - 0.5)
      this.z = (id + 0.5 - count / 2) * teaBay + shift * 2.52
      this.x = -10.46 + 0.47 * moving
      this.yaw = -Math.PI / 2 + side * moving * 1.44
      this.reach = 0.29 * moving * Math.sin(shift * 11.34)
      this.lift = moving * Math.cos(shift * 11.34)
      this.gesture = 0.88 * Math.max(0, Math.sin(beat * 1.91)) * (1 - moving) ** 3
    } else {
      // Straight runs joined by semicircles past the end columns. Equal path spacing
      // prevents bunching even after a long pause or a district cache eviction.
      const radius = 0.82,
        turn = Math.PI * radius
      const run = count * teaBay + 2,
        leg = run + turn
      const step =
        (speed * time +
          2 * leg * ((id - count + fraction(c.seed, 397)) / (teaVisitorCount(c) - count))) %
        (2 * leg)
      const side = step < leg ? 1 : -1,
        local = step % leg,
        angle = Math.max(0, local - run) / radius
      this.x = -walk - side * radius * Math.cos(angle)
      this.z = side * (Math.min(local, run) - run / 2 + radius * Math.sin(angle))
      this.yaw = angle + (side < 0 ? Math.PI : 0)
      this.reach = 0.31 * Math.sin(4.5 * speed * beat)
      this.lift = Math.cos(4.5 * speed * beat)
      this.look += 0.22 * Math.sin(beat * 0.41)
    }
    return this
  }
}
