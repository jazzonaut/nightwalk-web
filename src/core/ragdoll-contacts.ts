// Local box contacts and momentum exchange for a single articulated pedestrian at a time.
import { Box3, Euler, Matrix4, Quaternion, Vector3 as V } from 'three'
import { cityCombat, roadTraffic, worldgen } from './config.ts'
import { sidewalkTop } from './crosswalks.ts'
import type { Game } from './game.ts'
import type { Motor } from './motor.ts'
import { clearance } from './roads.ts'
import { localFloor } from './terrain.ts'

const { driving } = roadTraffic
const [coupeLength, coupeWidth] = roadTraffic.fleet.coupe
const zero = new V(),
  up = new V(0, 1, 0),
  angles = new Euler(),
  basis = new Matrix4()
const local = new V(),
  prior = new V(),
  closest = new V(),
  normal = new V()
const offset = new V(),
  surface = new V(),
  change = new V(),
  tangent = new V()

// Bound the nearest piece of pavement by the road edge on each axis. A joint
// only needs the adjacent edge because its diameter is smaller than a lane.
function inRoad(value: number, pavement?: Box3, axis = 0) {
  const r = worldgen.roads
  const major = Math.round(value / r.major_spacing) * r.major_spacing
  const minor = Math.round(value / r.minor_spacing) * r.minor_spacing
  const hasMinor =
    Math.abs(minor - Math.round(minor / r.major_spacing) * r.major_spacing) >= clearance
  const useMinor =
    hasMinor &&
    Math.abs(value - minor) - r.minor_width / 2 < Math.abs(value - major) - r.major_width / 2
  const centre = useMinor ? minor : major
  const half = (useMinor ? r.minor_width : r.major_width) / 2
  if (pavement) {
    pavement.min.setComponent(axis, value >= centre ? centre + half : -Infinity)
    pavement.max.setComponent(axis, value >= centre ? Infinity : centre - half)
  }
  return Math.abs(value - centre) < half
}

/** Road, pavement or terrain support under a pedestrian in world metres. */
export function streetFloor(x: number, z: number) {
  const floor = localFloor(x, z) + worldgen.roads.road_height
  return floor >= 0 && !inRoad(x) && !inRoad(z) ? Math.max(floor, sidewalkTop) : floor
}

/** One sphere on the skeleton. Positions are metres, velocity is m/s and mass is a fraction. */
export class Joint {
  readonly p = new V()
  readonly old = new V()
  readonly v = new V()
  readonly normal = new V()
  floor = 0
  readonly pavement = new Box3(
    new V(-Infinity, -Infinity, -Infinity),
    new V(Infinity, sidewalkTop, Infinity),
  )
  nearCurb = false
  load = 0
  closing = 0
  hit?: Chassis
  readonly rest: V
  readonly radius: number
  readonly mass: number
  constructor(rest: V, radius: number, mass: number) {
    this.rest = rest
    this.radius = radius
    this.mass = mass
  }
}

class Chassis {
  car?: Motor
  readonly box = new Box3()
  readonly sweep = new Box3()
  readonly start = new Quaternion()
  readonly end = new Quaternion()
  readonly rotation = new Quaternion()
  readonly inverse = new Quaternion()
  readonly centre = new V()
  readonly last = new V()
  readonly velocity = new V()
  readonly spin = new V()

  set(car: Motor, dt: number) {
    this.car = car
    this.box.max.set(car.width, car.height, car.length).multiplyScalar(0.5)
    this.box.min.copy(this.box.max).negate()
    if (car.free) {
      this.start.copy(car.free.previousOrientation)
      this.end.copy(car.free.orientation)
    } else {
      this.start.setFromEuler(angles.set(car.pitch, car.lastYaw, 0, 'YXZ'))
      this.end.setFromEuler(angles.set(car.pitch, car.yaw, 0, 'YXZ'))
    }
    this.velocity.subVectors(car.p, car.prev).divideScalar(dt)
    this.rotation.copy(this.end).multiply(this.inverse.copy(this.start).invert())
    this.spin
      .set(this.rotation.x, this.rotation.y, this.rotation.z)
      .normalize()
      .multiplyScalar(((this.rotation.w < 0 ? -1 : 1) * this.start.angleTo(this.end)) / dt)
  }

  sample(fraction: number, span: number) {
    this.rotation.slerpQuaternions(this.start, this.end, fraction)
    this.inverse.copy(this.rotation).invert()
    const car = this.car!
    this.centre.lerpVectors(car.prev, car.p, fraction)
    this.centre.y += this.box.max.y
    this.last.copy(this.centre).addScaledVector(this.velocity, -span)
    // Enclose the same rotated box at both ends of this substep. This cheap
    // test saves two quaternion transforms per distant joint per solver pass.
    const m = basis.makeRotationFromQuaternion(this.rotation).elements
    const half = this.box.max
    for (let k = 0; k < 3; k++) {
      const extent =
        Math.abs(m[k]) * half.x + Math.abs(m[k + 4]) * half.y + Math.abs(m[k + 8]) * half.z
      const a = this.centre.getComponent(k),
        b = this.last.getComponent(k)
      this.sweep.min.setComponent(k, Math.min(a, b) - extent)
      this.sweep.max.setComponent(k, Math.max(a, b) + extent)
    }
  }

  speed(point: V) {
    offset.subVectors(point, this.centre)
    return surface.crossVectors(this.spin, offset).add(this.velocity)
  }
}

// A separating axis for the whole segment rules out contact even at throw speed.
function outside(box: Box3, a: V, b: V, r: number) {
  const { min, max } = box
  return (
    (a.y < min.y - r && b.y < min.y - r) ||
    (a.y > max.y + r && b.y > max.y + r) ||
    (a.x < min.x - r && b.x < min.x - r) ||
    (a.x > max.x + r && b.x > max.x + r) ||
    (a.z < min.z - r && b.z < min.z - r) ||
    (a.z > max.z + r && b.z > max.z + r)
  )
}

// The entry face wins if a fast joint traversed the entire thickness in one step.
function project(j: Joint, box: Box3, chassis?: Chassis) {
  const { min, max } = box,
    r = j.radius
  // The expanded local slab has corners at sqrt(3) radii from the chassis.
  if (chassis && outside(chassis.sweep, j.old, j.p, r * Math.sqrt(3))) return
  const point = chassis
    ? local.subVectors(j.p, chassis.centre).applyQuaternion(chassis.inverse)
    : j.p
  const before = chassis
    ? prior.subVectors(j.old, chassis.last).applyQuaternion(chassis.inverse)
    : j.old
  if (outside(box, before, point, r)) return
  let depth = 0
  let axis = -1,
    sign = 1
  let entry = -Infinity,
    exit = Infinity
  let inside = true
  // Slab times for a swept sphere against the box expanded by the joint radius.
  for (let k = 0; k < 3; k++) {
    const lo = min.getComponent(k) - r,
      hi = max.getComponent(k) + r
    const a = before.getComponent(k),
      b = point.getComponent(k)
    if (a < lo || a > hi) inside = false
    const d = b - a
    if (!d) continue
    const near = ((d > 0 ? lo : hi) - a) / d
    if (near > entry) {
      entry = near
      axis = k
      sign = d > 0 ? -1 : 1
    }
    exit = Math.min(exit, ((d > 0 ? hi : lo) - a) / d)
  }
  if (!inside && entry <= exit && entry >= 0 && entry <= 1) {
    depth = (before.getComponent(axis) - point.getComponent(axis)) * (1 - entry) * sign
    normal.setScalar(0).setComponent(axis, sign)
  } else {
    closest.copy(point).clamp(min, max)
    normal.subVectors(point, closest)
    const length = normal.length()
    if (length >= r) return
    if (length > 1e-8) {
      normal.divideScalar(length)
      depth = r - length
    } else {
      // An existing overlap (e.g. at the instant of release) exits by the shortest face.
      depth = Infinity
      for (let k = 0; k < 3; k++) {
        const a = point.getComponent(k) - min.getComponent(k),
          b = max.getComponent(k) - point.getComponent(k)
        if (r + Math.min(a, b) < depth) {
          depth = r + Math.min(a, b)
          axis = k
          sign = a < b ? -1 : 1
        }
      }
      normal.setScalar(0).setComponent(axis, sign)
    }
  }
  if (chassis) normal.applyQuaternion(chassis.rotation)
  j.load += depth
  j.p.addScaledVector(normal, depth)
  if (normal.y > 0.5) j.floor = Math.max(j.floor, j.p.y - r)
  contact(j, normal, chassis)
}

function contact(j: Joint, n: V, chassis?: Chassis) {
  const closing = (chassis ? chassis.speed(j.p).dot(n) : 0) - j.v.dot(n)
  if (j.normal.lengthSq() && closing < j.closing) return
  j.normal.copy(n)
  j.closing = Math.max(0, closing)
  j.hit = chassis
}

/** Reused broad phase for one throw. A step sweeps against traffic's previous and current poses. */
export class RagdollContacts {
  private solids: Box3[] = []
  private vehicles: Chassis[] = []
  private count = 0
  private peak = 0
  private point = new V()
  private direction = new V()
  supported = false
  movingSupport = false
  speed = 0

  gather(game: Game, centre: V, reach: number, dt: number) {
    this.count = this.peak = this.speed = 0
    this.supported = this.movingSupport = false
    this.solids.length = 0
    const { world, street } = game
    for (const group of [world.near, world.obstacles, world.ledges]) {
      for (const { box } of group) {
        const { min, max } = box
        if (
          centre.x < min.x - reach ||
          centre.x > max.x + reach ||
          centre.y < min.y - reach ||
          centre.y > max.y + reach ||
          centre.z < min.z - reach ||
          centre.z > max.z + reach
        )
          continue
        this.solids.push(box)
      }
    }
    const traffic = street.traffic
    for (const fleet of [traffic.cars, traffic.parked, traffic.express.cars]) {
      for (const car of fleet) {
        const range = reach + car.length + car.p.distanceTo(car.prev)
        if (centre.distanceToSquared(car.p) > range * range) continue
        const proxy = (this.vehicles[this.count] ??= new Chassis())
        proxy.set(car, dt)
        this.speed = Math.max(
          this.speed,
          proxy.velocity.length() + proxy.spin.length() * proxy.box.max.length(),
        )
        this.count++
      }
    }
  }

  sample(t: number, dt: number) {
    for (let i = 0; i < this.count; i++) this.vehicles[i].sample(t, dt)
  }

  // A low joint can strike the vertical curb. Snapping it to the sidewalk top
  // would turn a quarter-metre correction into a huge upwards velocity.
  prepareFloor(j: Joint) {
    j.floor = localFloor(j.p.x, j.p.z, false, false, j.p.y) + worldgen.roads.road_height
    j.nearCurb = j.floor >= 0 && j.floor < sidewalkTop && j.p.y <= sidewalkTop + j.radius
    if (j.nearCurb) {
      inRoad(j.p.x, j.pavement, 0)
      inRoad(j.p.z, j.pavement, 2)
    }
  }

  project(j: Joint) {
    if (j.nearCurb) project(j, j.pavement)
    for (const box of this.solids) project(j, box)
    for (let i = 0; i < this.count; i++) project(j, this.vehicles[i].box, this.vehicles[i])
    if (j.p.y < j.floor + j.radius) {
      j.load += j.floor + j.radius - j.p.y
      j.p.y = j.floor + j.radius
      contact(j, up)
    }
  }

  // Solve the relative velocity once after all constraint passes, never once per iteration.
  respond(game: Game, j: Joint, dt: number) {
    const n = j.normal
    if (!n.lengthSq()) return
    const proxy = j.hit
    const other = proxy ? proxy.speed(j.p) : zero
    if (n.y > 0.5) {
      this.supported = true
      if (proxy) this.movingSupport = true
    }
    tangent.subVectors(j.v, other)
    const outward = tangent.dot(n)
    tangent.addScaledVector(n, -outward)
    const bounce = j.closing > roadTraffic.stopped_mps ? driving.restitution * j.closing : 0
    // The projected displacement also carries weight transferred from adjoining bones.
    const normalImpulse = Math.max(0, j.load / dt - outward + bounce)
    // Sliding dissipates the incoming load even if another limb already absorbed the bounce.
    tangent.clampLength(0, driving.body_friction * Math.max(normalImpulse, j.closing + bounce))
    // Position projection can add a spurious outward speed on deep overlap.
    j.v.addScaledVector(n, bounce - outward).sub(tangent)
    if (proxy && normalImpulse > 0) {
      const car = proxy.car!
      if (
        !car.free &&
        car.kind !== 'bus' &&
        !car.destroyed &&
        !car.burning &&
        car !== game.street.seat?.car &&
        j.closing >= driving.damage_start_mps
      )
        game.street.traffic.takeWheel(car)
      if (car.free) {
        const ratio =
          ((driving.pedestrian_mass_ratio * coupeWidth * coupeLength) / (car.width * car.length)) *
          j.mass
        change.copy(n).multiplyScalar(normalImpulse).sub(tangent)
        car.free.recoil(car, offset, change, ratio)
      }
    }
    if (j.closing > this.peak) {
      this.peak = j.closing
      this.direction.copy(n)
      this.point.copy(j.p).addScaledVector(n, -j.radius)
    }
  }

  emit(game: Game, last: number) {
    // Reuse the collision proxies without retaining a vehicle's streamed route between ticks.
    for (let i = 0; i < this.count; i++) this.vehicles[i].car = undefined
    this.solids.length = 0
    const t = game.street.traffic
    if (this.peak < driving.damage_start_mps || t.time - last < cityCombat.impact_s) return last
    t.crashes.push({
      p: this.point.clone(),
      normal: this.direction.clone(),
      time: t.time,
      // Match the spark spread and camera kick of a coupe with the same impact energy.
      power: Math.min(
        1,
        (this.peak * Math.sqrt(driving.pedestrian_mass_ratio)) / driving.wreck_mps,
      ),
    })
    if (
      this.point.distanceToSquared(game.position) < (driving.blast_radius_m * 2) ** 2 &&
      !game.cues.includes('Crash')
    )
      game.cues.push('Crash')
    return t.time
  }
}
