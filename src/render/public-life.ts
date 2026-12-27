// Local court players, park attendants and seated groups. All motion follows the simulation clock.
import { MathUtils, Vector3, Quaternion, Color } from 'three'
import { scenery, worldgen } from '../core/config.ts'
import { sidewalkTop } from '../core/crosswalks.ts'
import { spaces } from '../core/places.ts'
import { fraction, hash } from '../core/seed.ts'
import { fountainOffset, furnitureAxis } from '../core/public-spaces.ts'
import { Practice, basket } from '../core/streetball.ts'
import type { Batch } from './batch.ts'
import type { Pedestrians } from './pedestrians.ts'
import type { Places } from './places.ts'
import type { Waterways } from './waterways.ts'

const up = new Vector3(0, 1, 0),
  spin = new Vector3(0, 0, 1)
const unit = new Vector3(1, 1, 1),
  zero = new Color(0)
const sides = [-1, 1]

/** Submit residents from the same streamed site lists as their seats and playing surfaces. */
export class PublicLife {
  private point = new Vector3()
  private rotation = new Quaternion()
  private ball = new Practice()

  /** Time in simulation seconds, eye and visibility range in world metres. */
  draw(
    people: Pedestrians,
    balls: Batch,
    shadows: Batch,
    sites: Places,
    seats: Waterways['seats'],
    eye: Vector3,
    end: number,
    time: number,
  ) {
    const chance = scenery.street.pedestrian_chance
    if (!chance) return
    const { point, rotation } = this
    const range = (end + 12) ** 2
    for (const site of sites.squares) {
      const { x, z, seed, size } = site
      if (point.set(x, sidewalkTop, z).distanceToSquared(eye) > range) continue
      const kind = spaces[site.kind]
      if (kind === 'Streetball court') this.play(people, balls, shadows, x, z, seed, time)
      if (kind === 'Winter garden') this.tend(people, x, z, seed, time)
      // The street graph serves the opposite pair of basins and sculptures.
      // Visitors on this diagonal alternate between the artwork and each other.
      if (kind === 'Cascade fountain' || kind === 'Sculpture walk') {
        const side = seed % 2 ? 1 : -1
        const fountain = kind === 'Cascade fountain'
        const phase = time * 0.68 + (seed % 23)
        for (const s of sides) {
          if (s > 0 && fraction(seed, 37) > chance) continue
          const glance = Math.max(0, Math.sin(phase))
          point.set(
            x + side * 3.13,
            sidewalkTop + 0.032,
            z - side * (fountain ? fountainOffset : 3.6) + s * 0.62,
          )
          rotation.setFromAxisAngle(up, (side * Math.PI) / 2 + s * side * 0.54 * glance)
          people.resident(
            point,
            rotation,
            fraction(seed, s * 214),
            s * side * 0.48 * glance,
            time,
            0.2 + (fountain ? 0.56 : 1.28) * Math.max(0, s * Math.cos(phase)),
          )
        }
      }
      if (kind === 'Compass plaza' || kind === 'Quay promenade') {
        for (const side of sides) {
          const id = hash(seed, side)
          if (fraction(id, 17) > chance) continue
          const quay = kind === 'Quay promenade'
          const offset = quay ? furnitureAxis : size * 0.376
          const seatZ = quay ? 3.68 : size * 0.0875
          point.set(x + side * offset, sidewalkTop + 0.032, z + side * seatZ)
          rotation.setFromAxisAngle(up, (-side * Math.PI) / 2)
          people.resident(
            point,
            rotation,
            fraction(id, 67),
            0.39 * Math.sin(time * 0.49 + side),
            time,
            0.82,
            quay ? 0.483 : 0.528,
            quay ? 0.3 : 2 * 0.165 + 0.147 / 2,
          )
        }
      }
    }
    for (const seat of seats) {
      const { x, z, side, slope, height } = seat
      if (point.set(x, sidewalkTop, z).distanceToSquared(eye) > range) continue
      const seed = hash(worldgen.seed, x * 100, z * 100)
      // Face open water. Companions turn towards one another between glances along the bank.
      if (fraction(seed, 12) > chance) continue
      const pair = fraction(seed, 51) < chance
      for (const s of sides) {
        if (!pair && s > 0) continue
        const dx = pair ? s * 0.51 : 0
        point.set(x + dx, sidewalkTop, z + slope * dx)
        const listen = Math.sin(time * 0.71 + (seed % 19))
        rotation.setFromAxisAngle(up, (side > 0 ? Math.PI : 0) + (pair ? s * side * 0.17 : 0))
        people.resident(
          point,
          rotation,
          fraction(seed, s * 37),
          pair ? s * side * (0.29 + 0.27 * listen) : 0.45 * listen,
          time,
          0.74 + 0.31 * Math.max(0, s * listen),
          height,
        )
      }
    }
    for (const garden of sites.gardens) {
      if (garden.distanceToSquared(eye) > range) continue
      const seed = hash(worldgen.seed, garden.x * 100, garden.z * 100)
      const chat = Math.sin(time * 0.86 + (seed % 37))
      for (const side of sides) {
        if (side > 0 && fraction(seed, 514) > chance) continue
        point.set(
          garden.x + (garden.across ? -0.53 : side * 0.58),
          garden.y + 0.087,
          garden.z + (garden.across ? -side * 0.58 : -0.53),
        )
        rotation.setFromAxisAngle(up, (garden.across ? Math.PI / 2 : 0) - side * 0.22)
        people.resident(
          point,
          rotation,
          fraction(seed, side * 97),
          -side * (0.36 + 0.24 * chat),
          time,
          0.76 + 0.42 * Math.max(0, side * chat),
          0.477,
          0.53 - 0.255 + 0.149 / 2,
        )
      }
    }
  }

  private play(
    people: Pedestrians,
    balls: Batch,
    shadows: Batch,
    x: number,
    z: number,
    seed: number,
    time: number,
  ) {
    const side = seed % 2 ? 1 : -1
    const { point, rotation } = this
    const t = time + fraction(seed, 177) * Practice.period
    const ball = this.ball.sample(t)
    for (const hand of sides) {
      const shooter = hand < 0
      const face = -side * hand
      point.set(x + side * (shooter ? 1.67 : 6.59), sidewalkTop + basket.surface, z + face * 0.24)
      point.y += 0.012
      shadows.put(point, unit, zero, rotation.identity())
      point.y += (shooter ? ball.jump : 0) - 0.012
      rotation.setFromAxisAngle(up, (face * Math.PI) / 2)
      people.resident(
        point,
        rotation,
        fraction(seed, hand * 71),
        0,
        time,
        shooter ? ball.shoot : ball.catch,
      )
    }
    point.set(x + side * ball.x, sidewalkTop + ball.y, z)
    balls.put(point, unit, zero, rotation.setFromAxisAngle(spin, side * t * 7))
  }

  private tend(people: Pedestrians, x: number, z: number, seed: number, time: number) {
    const { point, rotation } = this
    const walk = 3.24 / scenery.street.walking_speed
    const pause = scenery.street.browsing_seconds
    const leg = walk + pause
    for (const side of sides) {
      if (side > 0 && fraction(seed, 129) > scenery.street.pedestrian_chance) continue
      const variant = fraction(seed, side * 66)
      const t = (time + variant * leg * 2) % (2 * leg)
      const dir = t < leg ? 1 : -1
      const local = t % leg
      const travel = Math.min(1, local / walk)
      const halt =
        MathUtils.smoothstep(local, walk - 0.33, walk + 0.33) *
        (1 - MathUtils.smoothstep(local, leg - 0.52, leg))
      const phase = travel * 3.24 * 4.5
      const stride = Math.min(1, travel * 8, (1 - travel) * 8)
      point.set(x + side * 3.73, sidewalkTop + 0.032, z + dir * (travel - 0.5) * 3.24)
      const yaw = side * (dir > 0 ? 0 : Math.PI)
      const turn =
        MathUtils.smoothstep(local, walk - 0.33, walk + 0.33) +
        MathUtils.smoothstep(local, leg - 0.52, leg)
      rotation.setFromAxisAngle(up, yaw + (side * dir * turn * Math.PI) / 2)
      people.walk(
        point,
        rotation,
        0.31 * stride * Math.sin(phase),
        stride * Math.cos(phase),
        variant,
        0.18 * halt * Math.sin(time),
        time,
        true,
        halt * (1.12 + 0.32 * Math.sin(time * 3)),
        undefined,
        'street',
      )
    }
  }
}
