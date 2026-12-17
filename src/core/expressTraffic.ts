import { Vector3 as V, MathUtils } from 'three'
import { roadTraffic as c } from './config.ts'
import { hash, Rng } from './seed.ts'
import { Motor, privateCar, type MotorTraffic, type Controls } from './motor.ts'
import { networkNear, type Edge } from './motorways.ts'
import { outsideCenter, passingCenter } from './streetPlan.ts'
import { chunkSize } from './roads.ts'

const { clamp, lerp } = MathUtils
// Wait this far back until the surface lane is free.
export const exitHold = c.motorway_lane_change_m / 2
export type Journey = { edge: Edge; offset: number; pass: boolean; branch: boolean }
export function sample(edge: Edge, s: number, offset: number, out = new V()) {
  const q = edge.points
  let lo = 0,
    hi = q.length - 1
  while (hi - lo > 1) {
    const k = (lo + hi) >> 1
    if (q[k].s < s) lo = k
    else hi = k
  }
  const a = q[lo],
    b = q[hi],
    t = (s - a.s) / (b.s - a.s)
  out.lerpVectors(a.p, b.p, t)
  if (edge.kind === 'main') {
    const side = lerp(outsideCenter, passingCenter, offset)
    out.addScaledVector(a.normal, side * (1 - t)).addScaledVector(b.normal, side * t)
  }
  return out
}
const nose = new V(),
  tail = new V()
function pose(v: Motor) {
  const { edge, offset } = v.journey!
  sample(edge, v.s, offset, v.p)
  const w = (v.length * c.wheelbase_fraction) / 2
  sample(edge, v.s + w, offset, nose)
  sample(edge, v.s - w, offset, tail)
  nose.sub(tail)
  v.yaw = Math.atan2(nose.x, nose.z)
  v.pitch = -Math.atan2(nose.y, Math.hypot(nose.x, nose.z))
}
function journey(edge: Edge, id: number): Journey {
  return {
    edge,
    offset: 0,
    pass: false,
    branch: new Rng(hash(id, edge.seed)).double() < c.motorway_turn_chance,
  }
}
export class ExpressTraffic {
  cars: Motor[] = []
  entries = new Map<string, Edge>()
  exits = new Set<string>()
  private next = new Map<string, Edge[]>()
  private anchor = new V(Infinity, 0, Infinity)
  private serial = 0
  private feed = 0
  stream(t: MotorTraffic, eye: V, reset: boolean) {
    this.anchor.copy(eye)
    this.entries.clear()
    this.exits.clear()
    this.next.clear()
    if (reset) this.cars = []
    const regions = networkNear(eye.x, eye.z, c.radius + chunkSize)
    for (const { edges } of regions)
      for (const e of edges) {
        if (e.kind === 'exit') this.exits.add(e.street!.key)
        if (e.kind === 'entry') {
          this.entries.set(e.street!.key, e)
          continue
        }
        if (!this.next.has(e.from)) this.next.set(e.from, [])
        this.next.get(e.from)!.push(e)
      }
    this.populate(t, reset)
  }
  private populate(t: MotorTraffic, reset: boolean) {
    const eye = this.anchor
    // Only feed the invisible upstream rim after initial population.
    const gap = c.motorway_gap_m / c.density_scale
    const p = new V()
    for (const list of this.next.values())
      for (const e of list) {
        const rng = new Rng(e.seed)
        const density =
          lerp(c.major_density, 1, rng.double()) * (e.kind === 'main' ? 1 : c.motorway_turn_chance)
        for (let s = gap * (0.5 + rng.double() * 0.5); s < e.length; s += gap / density) {
          const pass = e.kind === 'main' && rng.double() < c.turn_chance
          sample(e, s, +pass, p)
          if (e.kind === 'exit') {
            if (e.length - s < c.motorway_lane_change_m) continue
            // A queued slip has no upstream supply at the streaming boundary.
            // Preserve its seeded spacing instead of adding a car every feed.
            if (
              !reset &&
              this.cars.some(
                (v) =>
                  v.journey!.edge === e &&
                  (v.speed < c.stopped_mps || Math.abs(v.s - s) < gap / density),
              )
            )
              continue
          }
          const distance = Math.hypot(p.x - eye.x, p.z - eye.z)
          if (!reset) {
            const ahead = sample(e, s + 1, +pass, nose)
            if ((ahead.x - p.x) * (p.x - eye.x) + (ahead.z - p.z) * (p.z - eye.z) >= 0) continue
          }
          if (distance > c.radius || (!reset && distance < c.fade_end + chunkSize / 2)) continue
          if (this.cars.length >= c.capacity) return
          if (
            this.cars.some(
              (v) =>
                v.p.distanceToSquared(p) < (v.journey!.edge === e ? gap * 0.95 : gap * 0.6) ** 2,
            )
          )
            continue
          const id = -++this.serial
          const trip = journey(e, id)
          trip.pass = pass
          trip.offset = +pass
          const kind = id % 4 ? privateCar(hash(e.seed, id), true) : 'van'
          const v = new Motor(id, kind, trip, s, t.network)
          v.cargo = false
          v.speed = e.kind === 'main' ? c.motorway_speed_mps : c.motorway_ramp_mps
          pose(v)
          v.prev.copy(v.p)
          v.lastYaw = v.yaw
          this.cars.push(v)
        }
      }
  }
  private route(v: Motor, driver: boolean) {
    const j = v.journey!,
      list = this.next.get(j.edge.to)
    if (!list) return
    if (j.edge.kind === 'main' && (driver ? v.motorwayRequested : j.branch) && j.offset < 0.1) {
      const branch = list.find((e) => e.kind !== 'main')
      if (branch) return branch
    }
    return list.find((e) => e.kind === 'main')
  }
  tick(t: MotorTraffic, dt: number, eye: V, control?: Controls) {
    if (t.time >= this.feed) {
      this.feed = t.time + Math.min(c.feed_seconds, chunkSize / 2 / c.motorway_speed_mps)
      this.cars = this.cars.filter(
        (v) => v === control?.car || Math.hypot(v.p.x - eye.x, v.p.z - eye.z) < c.radius,
      )
      this.populate(t, false)
    }
    for (const v of this.cars) {
      const driver = control?.car === v && control.drive
      const j = v.journey!,
        e = j.edge,
        remaining = e.length - v.s
      v.prev.copy(v.p)
      v.lastYaw = v.yaw
      const main = e.kind === 'main'
      const fork = this.next.get(e.to)?.some((next) => next.kind !== 'main')
      const wantsTurn = driver ? v.motorwayRequested : j.branch && fork
      let speed = main ? c.motorway_speed_mps : c.motorway_ramp_mps
      if (main && (v.kind === 'van' || v.kind === 'monster')) speed *= c.heavy_speed_fraction
      if (e.kind === 'loop') speed *= c.heavy_speed_fraction
      if (e.kind === 'entry' && v.s < e.flatLength) speed = Math.min(speed, c.turn_mps)
      if (main && fork && wantsTurn)
        speed = Math.min(speed, Math.sqrt(c.motorway_ramp_mps ** 2 + 2 * c.braking * remaining))
      speed *= 1 - clamp(t.rain, 0, 1) * (1 - c.wet_speed_fraction)
      if (driver) {
        if (control.keys.has('KeyS')) speed = 0
        else if (!control.keys.has('KeyW')) speed = Math.min(speed, Math.max(0, v.speed - dt))
      }
      let room = Infinity,
        passing = false,
        blocked = false
      const sx = Math.sin(v.yaw),
        sz = Math.cos(v.yaw)
      for (const u of this.cars) {
        if (u === v || Math.abs(u.p.y - v.p.y) > 4) continue
        const dx = u.p.x - v.p.x,
          dz = u.p.z - v.p.z
        if (Math.abs(dx) + Math.abs(dz) > 2 * c.motorway_lane_change_m) continue
        const along = dx * sx + dz * sz,
          side = dx * sz - dz * sx
        const other = u.journey!
        const gap = (v.length + u.length) / 2 + c.gap
        if (
          main &&
          Math.abs(along) < gap + c.headway_seconds * Math.max(v.speed, u.speed) &&
          Math.abs(side) < 5 &&
          Math.abs(side) > 1
        )
          blocked = true
        if (
          along > 0 &&
          Math.abs(side) < (u.width + v.width) / 2 + 0.4 &&
          Math.cos(u.yaw - v.yaw) > 0.5
        ) {
          room = Math.min(room, along - gap)
          if (main && u.speed < speed && along < c.motorway_lane_change_m) passing = true
          speed = Math.min(
            speed,
            Math.sqrt(
              u.speed ** 2 + 2 * c.braking * Math.max(0, along - gap - v.speed * c.headway_seconds),
            ),
          )
        }
        // Give the through lane priority when a ramp converges on it.
        if (!main && e.to === other.edge.to && other.edge.kind === 'main' && other.offset < 0.65) {
          const hold = e.kind === 'loop' ? c.motorway_lane_change_m * 0.5 : c.motorway_lane_change_m
          const delta = other.edge.length - u.s - remaining
          if (remaining >= hold && delta > -gap && delta < gap + c.headway_seconds * u.speed)
            room = Math.min(room, remaining - hold)
        }
      }
      if (main) {
        if (!driver && passing && !wantsTurn && !blocked) j.pass = true
        if (wantsTurn) j.pass = false
        if (!blocked || Math.abs(j.offset - 0.5) < 0.45)
          j.offset = clamp(
            j.offset + ((j.pass ? 1 : -1) * v.speed * dt) / c.motorway_lane_change_m,
            0,
            1,
          )
      }
      if (e.kind === 'exit') {
        const lane = e.street!
        speed = Math.min(
          speed,
          Math.sqrt(c.turn_mps ** 2 + 2 * c.braking * Math.max(0, remaining - e.flatLength)),
        )
        const hold = exitHold
        for (const u of t.cars) {
          if (!u.free && u.lane.key === lane.key && u.occupies(false)) {
            const gap = u.s - e.streetS - (u.length + v.length) / 2 - c.gap
            room = Math.min(room, remaining + gap)
            if (remaining >= hold && gap < 0) room = Math.min(room, remaining - hold)
          }
          if (u.turn?.to.key === lane.key && !u.turn.toInner && remaining >= hold)
            room = Math.min(room, remaining - hold)
        }
        for (const u of this.cars)
          if (u !== v && u.journey!.edge === e && u.s > v.s && e.length - u.s < hold)
            room = Math.min(room, remaining - hold)
      }
      speed = Math.min(speed, Math.sqrt(2 * c.braking * Math.max(0, room)))
      v.brake = speed < v.speed
      v.speed += clamp(speed - v.speed, -dt * c.braking, dt * c.acceleration)
      v.step = Math.max(0, Math.min(room, dt * v.speed))
      if (v.step === 0) v.speed = 0
      v.waiting = v.speed < c.stopped_mps ? v.waiting + dt : 0
    }
    for (const v of this.cars) {
      const j = v.journey!,
        e = j.edge
      v.s += v.step
      v.distance += v.step
      if (v.s >= e.length) {
        if (e.kind === 'exit') {
          v.inner = false
          v.requestedInner = undefined
          v.lane = e.street!
          v.s = e.streetS + v.s - e.length
          v.journey = undefined
          v.motorwayRequested = false
          v.next = v.route(t.network)
          v.pose()
          t.cars.push(v)
          continue
        }
        const next = this.route(v, control?.car === v && control.drive)
        if (!next) {
          v.s = e.length
          continue
        }
        v.s -= e.length
        v.journey = journey(next, v.id)
        if (next.kind === 'main') {
          v.journey.offset = j.offset
          v.journey.pass = j.pass
        } else v.motorwayRequested = false
      }
      pose(v)
    }
    this.cars = this.cars.filter((v) => v.journey)
  }
  enter(v: Motor, driver: boolean) {
    if (v.turn || v.inner || v.changingAt !== undefined || v.kind === 'bus') return false
    const e = this.entries.get(v.lane.key)
    if (
      !e ||
      v.s < e.streetS ||
      v.s - v.step > e.streetS ||
      !(driver
        ? v.motorwayRequested
        : new Rng(hash(v.id, e.seed)).double() < c.motorway_turn_chance)
    )
      return false
    if (this.cars.some((car) => car.p.distanceToSquared(v.p) < (v.length + c.gap) ** 2))
      return false
    v.s -= e.streetS
    v.journey = journey(e, v.id)
    v.motorwayRequested = false
    v.dwell = v.pull = v.waiting = v.reverse = 0
    v.exit = undefined
    pose(v)
    this.cars.push(v)
    return true
  }
}
