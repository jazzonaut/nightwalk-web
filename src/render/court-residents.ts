// Residents use the existing animated commuter batch. Their routes are intrinsic to each deck.
import { TeaVisitor, teaVisitorCount } from './tea-visitors.ts'
import { Quaternion, Vector3 } from 'three'
import { carProgress, floorX, carY } from '../core/port-transit.ts'
import { scenery, worldgen } from '../core/config.ts'
import { frontage, wayKit } from '../core/skyway.ts'
import { fraction } from '../core/seed.ts'
import { courtKit, type Court } from '../core/sky-courts.ts'
import { laundryBay } from './models/court-detail.ts'
import type { Pedestrians } from './pedestrians.ts'

const point = new Vector3(),
  rotation = new Quaternion(),
  up = new Vector3(0, 1, 0)
const visitor = new TeaVisitor()
const directions = [-1, 1]

function along(
  people: Pedestrians,
  c: Court,
  x: number,
  y: number,
  time: number,
  id: number,
  side: number,
) {
  const distance = 2 * c.reach
  const speed = scenery.street.walking_speed
  const dwell = scenery.street.browsing_seconds
  const leg = distance / speed + dwell
  const variant = fraction(c.seed, id * 1037)
  const phase = (time + leg * 2 * variant) % (leg * 2)
  const outward = phase < leg
  const travel = Math.min(distance, speed * (phase % leg))
  const stride = travel * 4.5
  const resting = travel >= distance
  const z = (outward ? 1 : -1) * (travel - c.reach)
  point.set(c.x + x + side * 0.79, y, c.z + z)
  rotation.setFromAxisAngle(up, resting ? (-side * Math.PI) / 2 : outward ? 0 : Math.PI)
  people.walk(
    point,
    rotation,
    resting ? 0 : 0.31 * Math.sin(stride),
    resting ? 0 : Math.cos(stride),
    variant,
    0.29 * Math.sin(time + id),
    time,
    y === c.market,
  )
}

// Board at the south end, walk through during the ride, alight at the north.
// Take the following return service after waiting on the same platform.
function transfer(people: Pedestrians, c: Court, time: number, t: number) {
  const train = c.lines[0]
  const { ride_s: ride, dwell_s: dwell } = worldgen.moonport
  const leg = ride + dwell,
    clock = time + train.phase
  const phase = clock % (6 * leg)
  const north = phase >= 3 * leg
  const local = phase % (3 * leg),
    side = north ? -1 : 1
  const end = train.length / 2,
    step = Math.min(dwell * scenery.street.walking_speed * 0.38, 2.4)
  const offset = end - step
  const onBoard = local < leg + dwell
  const crossing = local >= dwell && local < leg
  const waiting = local >= leg + dwell
  const travel = crossing
    ? step * 2 + (2 * offset * (local - dwell)) / ride
    : local < dwell
      ? (2 * step * local) / dwell
      : 2 * end + 2 * step * Math.min(1, (local - leg) / dwell)
  const z = onBoard
    ? train.z + train.run * t + side * (end + step - travel)
    : c.z - side * (c.reach - courtKit.half + step)
  point.set(
    (onBoard ? floorX(train, t, side * (end + step - travel)) : c.x) - 0.48,
    onBoard ? carY(train, t) : c.market,
    z,
  )
  rotation.setFromAxisAngle(up, (waiting ? -side : side) > 0 ? Math.PI : 0)
  people.walk(
    point,
    rotation,
    waiting ? 0 : 0.3 * Math.sin(travel * 4.5),
    waiting ? 0 : Math.cos(travel * 4.5),
    fraction(c.seed, 2314),
    0.18 * Math.sin(time),
    time,
    true,
  )
}

/** Put staff behind the till, customers at the open counter and local walkers in their own lanes. */
export function courtResidents(
  people: Pedestrians,
  courts: readonly Court[],
  eye: Vector3,
  time: number,
) {
  for (const c of courts) {
    const range = scenery.visibility.facade_end
    if (
      Math.abs(c.x - eye.x) > range + 15 ||
      Math.abs(c.z - eye.z) > range + c.reach + 12 ||
      eye.y > c.upper + range
    )
      continue
    const visitors = teaVisitorCount(c)
    for (let i = 0; i < visitors; i++) {
      visitor.sample(c, i, time)
      point.set(c.x + visitor.x, c.market, c.z + visitor.z)
      rotation.setFromAxisAngle(up, visitor.yaw)
      people.walk(
        point,
        rotation,
        visitor.reach,
        visitor.lift,
        visitor.variant,
        visitor.look,
        time,
        true,
        visitor.gesture,
        'tea',
      )
    }
    // Stand beside the luggage racks, leaving a continuous central boarding aisle.
    const train = c.lines[0]
    const t = carProgress(time + train.phase),
      alongZ = train.z + train.run * t
    transfer(people, c, time, t)
    const cars = Math.round(train.length / worldgen.moonport.car_length_m)
    for (let i = 0; i < cars; i++) {
      const offset = (i - (cars - 1) / 2) * worldgen.moonport.car_length_m
      const side = i % 2 === 0 ? 1 : -1
      point.set(
        floorX(train, t, offset + 0.59) + side * (worldgen.moonport.car_width_m / 2 - 1.42),
        carY(train, t),
        alongZ + offset + 0.59,
      )
      rotation.setFromAxisAngle(up, -side * 1.16)
      people.walk(
        point,
        rotation,
        0,
        0,
        fraction(c.seed, 177 + i * 712),
        0.29 * Math.sin(time + i),
        time,
        true,
      )
    }
    for (const s of directions) {
      const z = c.z + s * c.reach
      const serve = Math.sin(time * 1.41 + (c.seed % 31) + s)
      point.set(c.x + 0.13, c.market, z + s * 4.68)
      rotation.setFromAxisAngle(up, (s > 0 ? Math.PI : 0) + serve * 0.26)
      people.walk(
        point,
        rotation,
        0,
        0.4 * serve,
        fraction(c.seed, 411 * s),
        0.16 * serve,
        time,
        true,
        0.4 + 0.39 * serve,
      )
      point.set(c.x + 0.78, c.market, z + s * 3.08)
      rotation.setFromAxisAngle(up, (s > 0 ? 0 : Math.PI) - s * 0.28)
      people.walk(
        point,
        rotation,
        0,
        0,
        fraction(c.seed, 101 * s),
        0.32 * serve,
        time,
        true,
        0.46 - 0.38 * serve,
      )
      // Follow the curved parapet in two lanes, turning just inside each end.
      const w = c.way,
        span = 2 * (w.extent - 0.91)
      const resident = fraction(c.seed, 719 * s)
      const step = (time * scenery.street.walking_speed + resident * 2 * span) % (2 * span)
      const local = Math.min(step, 2 * span - step) - span / 2
      const heading = Math.atan2(frontage(w, local + 0.1) - frontage(w, local - 0.1), 0.2)
      point.set(c.x + frontage(w, local) - wayKit.walk / 2 + s * 0.24, w.floor, c.z + local)
      rotation.setFromAxisAngle(up, heading + (step < span ? 0 : Math.PI))
      people.walk(
        point,
        rotation,
        0.31 * Math.sin(step * 4.5),
        Math.cos(step * 4.5),
        resident,
        0.24 * serve,
        time,
        true,
      )
      if (!visitors) along(people, c, -courtKit.walk, c.market, time, 1 * s, s)
      along(people, c, courtKit.walk, c.upper, time, 2 * s, s)
      if (c.middle) {
        if (s > 0) {
          const fold = 0.5 + 0.5 * Math.sin(time * 1.41)
          point.set(c.x - 10.51, c.middle, c.z + laundryBay(c) + 1.62)
          rotation.setFromAxisAngle(up, -Math.PI / 2 + 0.18 * serve)
          people.walk(
            point,
            rotation,
            0,
            0,
            fraction(c.seed, 852),
            0.23 * serve,
            time,
            true,
            0.42 + 0.78 * fold,
          )
        }
        along(people, c, -5, c.middle, time, 3 * s, s)
        point.set(c.x - 7.63, c.middle, c.z + s * 7)
        rotation.setFromAxisAngle(up, -Math.PI / 2 + 0.24 * serve)
        people.walk(point, rotation, 0, 0, fraction(c.seed, 227 * s), 0.4 * serve, time, true)
      }
    }
  }
}
