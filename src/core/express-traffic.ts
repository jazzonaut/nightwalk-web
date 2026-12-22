// Motorway traffic: cars following motorway edges with overtaking, ramp merges
// and hand-over to and from the surface street network at the slip roads.

import { actions } from './actions.ts'
import { Vector3 as V, MathUtils } from 'three'

import { waysNear } from './skyway-network.ts'
import { signalAspect } from './lanes.ts'
import { roadTraffic, worldgen } from './config.ts'
import { Motor, privateCar, type Controls } from './motor-vehicle.ts'
import type { MotorTraffic } from './motor.ts'
import { networkNear, type Edge } from './motorways.ts'
import { chunkSize } from './roads.ts'
import { hash, Rng } from './seed.ts'
import { outsideCenter, passingCenter } from './street-plan.ts'

const { clamp, lerp } = MathUtils

/** Distance in metres before the end of an exit slip where cars wait until the surface lane is free. */
export const exitHold = roadTraffic.motorway_lane_change_m / 2

/**
 * A car's progress along one motorway edge. `offset` blends from the outside
 * lane (0) to the passing lane (1); `pass` is the lane it is moving towards
 * and `branch` whether it plans to take the next ramp.
 */
export type Journey = { edge: Edge; offset: number; pass: boolean; branch: boolean; turn?: number }

/**
 * Point at arc length `s` metres along `edge`, shifted across mainlines by the
 * lane blend `offset` (0 outside lane, 1 passing lane).
 */
export function sample(edge: Edge, s: number, offset: number, out = new V()) {
  const points = edge.points
  // Binary search for the sample pair that brackets `s`.
  let lo = 0,
    hi = points.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (points[mid].s < s) lo = mid
    else hi = mid
  }
  const a = points[lo],
    b = points[hi],
    t = (s - a.s) / (b.s - a.s)
  out.lerpVectors(a.p, b.p, t)
  if (edge.kind === 'main') {
    const side = lerp(outsideCenter, passingCenter, offset)
    out.addScaledVector(a.normal, side * (1 - t)).addScaledVector(b.normal, side * t)
  }
  return out
}

/** Scratch vectors for {@link pose} and spawn tests. */
const nose = new V(),
  tail = new V()

/** Place a motorway car from its journey, pitching it along the deck between its axles. */
function pose(v: Motor) {
  const { edge, offset } = v.journey!
  sample(edge, v.distanceAlong, offset, v.p)
  const halfWheelbase = (v.length * roadTraffic.wheelbase_fraction) / 2
  sample(edge, v.distanceAlong + halfWheelbase, offset, nose)
  sample(edge, v.distanceAlong - halfWheelbase, offset, tail)
  nose.sub(tail)
  v.yaw = Math.atan2(nose.x, nose.z)
  v.pitch = -Math.atan2(nose.y, Math.hypot(nose.x, nose.z))
}

/** A fresh journey along `edge`. Whether car `id` branches here is seeded per edge. */
function journey(edge: Edge, id: number): Journey {
  return {
    edge,
    offset: 0,
    pass: false,
    branch: new Rng(hash(id, edge.seed)).double() < roadTraffic.motorway_turn_chance,
  }
}

/** All cars on motorway edges near the player, and the slip lanes that connect them to streets. */
export class ExpressTraffic {
  cars: Motor[] = []

  /** Entry slips keyed by the surface lane they leave from. */
  entries = new Map<string, Edge>()

  /** Keys of surface lanes that exit slips merge into. */
  exits = new Set<string>()

  /** Outgoing non-entry edges keyed by their start anchor. */
  private outgoing = new Map<string, Edge[]>()

  private anchor = new V(Infinity, 0, Infinity)

  /** Last ID handed out; motorway cars count down from -1. */
  private serial = 0
  private skySerial = 0

  /** Time in seconds of the next upstream feed. */
  private nextFeed = 0

  /** Rebuild the edge graph around `eye` and populate it. `reset` clears existing cars. */
  stream(traffic: MotorTraffic, eye: V, reset: boolean) {
    this.anchor.copy(eye)
    this.entries.clear()
    this.exits.clear()
    this.outgoing.clear()
    if (reset) this.cars = []
    const regions = networkNear(eye.x, eye.z, roadTraffic.radius + chunkSize)
    for (const { edges } of regions)
      for (const edge of edges) {
        if (edge.kind === 'exit') this.exits.add(edge.street!.key)
        if (edge.kind === 'entry') {
          this.entries.set(edge.street!.key, edge)
          continue
        }
        if (!this.outgoing.has(edge.from)) this.outgoing.set(edge.from, [])
        this.outgoing.get(edge.from)!.push(edge)
      }
    for (const block of waysNear(eye.x, eye.z, roadTraffic.radius + chunkSize)) {
      for (const edge of block.edges) {
        if (edge.kind === 'entry') {
          this.entries.set(edge.street!.key, edge)
          continue
        }
        if (edge.kind === 'exit') this.exits.add(edge.street!.key)
        if (!this.outgoing.has(edge.from)) this.outgoing.set(edge.from, [])
        this.outgoing.get(edge.from)!.push(edge)
      }
    }
    this.populate(traffic, reset)
  }

  /**
   * Place seeded cars along every edge. After the initial population, only
   * the invisible upstream rim of the streaming radius is fed.
   */
  private populate(traffic: MotorTraffic, reset: boolean) {
    const eye = this.anchor
    const motorwayGap = roadTraffic.motorway_gap_m / roadTraffic.density_scale
    const p = new V()
    for (const list of this.outgoing.values())
      for (const edge of list) {
        if (edge.sky?.crossing || (edge.sky && edge.kind === 'exit')) continue
        const gap = edge.sky
          ? worldgen.sky_courts.traffic_spacing_m / roadTraffic.density_scale
          : motorwayGap
        const rng = new Rng(edge.seed)
        const density =
          lerp(roadTraffic.major_density, 1, rng.double()) *
          (edge.kind === 'main' || edge.sky ? 1 : roadTraffic.motorway_turn_chance)
        for (let s = gap * (0.5 + rng.double() * 0.5); s < edge.length; s += gap / density) {
          if (edge.sky && edge.length - s < gap * 0.32) continue
          const pass = edge.kind === 'main' && rng.double() < roadTraffic.turn_chance
          sample(edge, s, +pass, p)
          if (edge.kind === 'exit') {
            if (edge.length - s < roadTraffic.motorway_lane_change_m) continue
            // A queued slip has no upstream supply at the streaming boundary.
            // Preserve its seeded spacing instead of adding a car every feed.
            if (
              !reset &&
              this.cars.some(
                (v) =>
                  v.journey!.edge === edge &&
                  (v.speed < roadTraffic.stopped_mps ||
                    Math.abs(v.distanceAlong - s) < gap / density),
              )
            )
              continue
          }
          const distance = Math.hypot(p.x - eye.x, p.z - eye.z)
          // Feed only cars that are heading inwards.
          if (!reset) {
            const ahead = sample(edge, s + 1, +pass, nose)
            if ((ahead.x - p.x) * (p.x - eye.x) + (ahead.z - p.z) * (p.z - eye.z) >= 0) continue
          }
          if (
            distance > roadTraffic.radius ||
            (!reset && distance < roadTraffic.fade_end + chunkSize / 2)
          )
            continue
          if (this.cars.length >= roadTraffic.capacity) return
          if (
            this.cars.some(
              (v) =>
                !!edge.sky === !!v.journey!.edge.sky &&
                v.p.distanceToSquared(p) <
                  (v.journey!.edge === edge
                    ? gap * 0.95
                    : edge.sky && v.journey!.edge.sky
                      ? v.journey!.edge.from === edge.from
                        ? gap * 0.95
                        : 2.9
                      : gap * 0.6) **
                    2,
            )
          )
            continue

          const id = edge.sky ? -0x40000000 - ++this.skySerial : -++this.serial
          const trip = journey(edge, id)
          trip.pass = pass
          trip.offset = +pass
          const kind =
            id % 4 === 0
              ? 'van'
              : edge.sky
                ? hash(edge.seed, id) % 3
                  ? 'coupe'
                  : 'taxi'
                : privateCar(hash(edge.seed, id), true)
          const v = new Motor(id, kind, trip, s, traffic.network)
          v.cargo = false
          v.speed = edge.sky
            ? worldgen.sky_courts.traffic_speed_mps
            : edge.kind === 'main'
              ? roadTraffic.motorway_speed_mps
              : roadTraffic.motorway_ramp_mps
          pose(v)
          v.prev.copy(v.p)
          v.lastYaw = v.yaw
          this.cars.push(v)
        }
      }
  }

  /**
   * The edge to follow after the current one: a ramp when the car (or its
   * driver) wants to branch and is in the outside lane, otherwise the mainline.
   */
  private route(v: Motor, driver: boolean) {
    const trip = v.journey!,
      list = this.outgoing.get(trip.edge.to)
    if (!list) return
    if (trip.edge.sky) {
      const exit = list.find((e) => e.kind === 'exit')
      if (exit && (driver ? v.motorwayRequested : trip.branch)) return exit
      const turn = driver
        ? (trip.turn ?? 0)
        : trip.branch
          ? hash(v.id, trip.edge.seed) % 2
            ? 1
            : -1
          : 0
      return list.find((e) => e.kind !== 'exit' && e.sky?.turn === turn) ?? list[0]
    }
    if (
      trip.edge.kind === 'main' &&
      (driver ? v.motorwayRequested : trip.branch) &&
      trip.offset < 0.1
    ) {
      const branch = list.find((e) => e.kind !== 'main')
      if (branch) return branch
    }
    return list.find((e) => e.kind === 'main')
  }

  /** Advance motorway cars by `dt` seconds and hand exiting cars to the street traffic. */
  tick(traffic: MotorTraffic, dt: number, eye: V, control?: Controls) {
    if (traffic.time >= this.nextFeed) {
      this.nextFeed =
        traffic.time +
        Math.min(roadTraffic.feed_seconds, chunkSize / 2 / roadTraffic.motorway_speed_mps)
      this.cars = this.cars.filter(
        (v) => v === control?.car || Math.hypot(v.p.x - eye.x, v.p.z - eye.z) < roadTraffic.radius,
      )
      this.populate(traffic, false)
    }

    // Plan every car against the start-of-tick positions.
    for (const v of this.cars) this.plan(traffic, v, dt, control)

    // Then move them and follow edge transitions.
    for (const v of this.cars) {
      const trip = v.journey!,
        edge = trip.edge
      v.distanceAlong += v.step
      v.distance += v.step
      if (v.distanceAlong >= edge.length) {
        if (edge.kind === 'exit') {
          this.leave(traffic, v, edge)
          continue
        }
        const next = this.route(v, control?.car === v && control.drive)
        if (!next) {
          v.distanceAlong = edge.length
          continue
        }
        v.distanceAlong -= edge.length
        v.journey = journey(next, v.id)
        if (next.sky && !next.sky.crossing) {
          v.journey.turn = trip.turn
        }
        if (next.kind === 'main') {
          v.journey.offset = trip.offset
          v.journey.pass = trip.pass
        } else if (next.kind === 'exit' || !next.sky) v.motorwayRequested = false
      }
      pose(v)
    }
    this.cars = this.cars.filter((v) => v.journey)
  }

  /** Choose speed, lane blend and this tick's step `v.step` in metres for one car. */
  private plan(traffic: MotorTraffic, v: Motor, dt: number, control?: Controls) {
    const driver = control?.car === v && control.drive
    const trip = v.journey!,
      edge = trip.edge,
      remaining = edge.length - v.distanceAlong
    v.prev.copy(v.p)
    v.lastYaw = v.yaw
    const main = edge.kind === 'main'
    const fork = this.outgoing.get(edge.to)?.some((next) => next.kind !== 'main')
    const wantsTurn = driver ? v.motorwayRequested : trip.branch && fork

    // Target speed for the road type, slowing to take a ramp.
    let speed = main ? roadTraffic.motorway_speed_mps : roadTraffic.motorway_ramp_mps
    if (edge.sky) {
      speed = worldgen.sky_courts.traffic_speed_mps
      if (edge.sky.turn) speed = worldgen.sky_courts.turn_speed_mps
      else if (edge.sky.node && this.route(v, !!driver)?.sky?.turn)
        speed = Math.min(
          speed,
          Math.sqrt(worldgen.sky_courts.turn_speed_mps ** 2 + 2 * roadTraffic.braking * remaining),
        )
    }
    if (main && (v.kind === 'van' || v.kind === 'monster'))
      speed *= roadTraffic.heavy_speed_fraction
    if (edge.kind === 'loop') speed *= roadTraffic.heavy_speed_fraction
    if (edge.kind === 'entry' && v.distanceAlong < edge.flatLength)
      speed = Math.min(speed, roadTraffic.turn_mps)
    if (main && fork && wantsTurn)
      speed = Math.min(
        speed,
        Math.sqrt(roadTraffic.motorway_ramp_mps ** 2 + 2 * roadTraffic.braking * remaining),
      )
    speed *= 1 - clamp(traffic.rain, 0, 1) * (1 - roadTraffic.wet_speed_fraction)
    if (driver) {
      if (control.keys.has(actions.back)) speed = 0
      else if (!control.keys.has(actions.forward))
        speed = Math.min(speed, Math.max(0, v.speed - dt))
    }

    // Follow the car ahead, note blocked passing lanes and yield at merges.
    let room = Infinity,
      passing = false,
      blocked = false
    if (edge.sky) room = this.skyRoom(traffic, v, edge, remaining, !!driver)
    const sin = Math.sin(v.yaw),
      cos = Math.cos(v.yaw)
    for (const other of this.cars) {
      if (other === v || Math.abs(other.p.y - v.p.y) > 4) continue
      if (edge.sky && other.journey?.edge.sky) continue
      const dx = other.p.x - v.p.x,
        dz = other.p.z - v.p.z
      if (Math.abs(dx) + Math.abs(dz) > 2 * roadTraffic.motorway_lane_change_m) continue
      const along = dx * sin + dz * cos,
        side = dx * cos - dz * sin
      const otherTrip = other.journey!
      const gap = (v.length + other.length) / 2 + roadTraffic.gap
      // A car alongside in the other lane blocks a lane change.
      if (
        main &&
        Math.abs(along) < gap + roadTraffic.headway_seconds * Math.max(v.speed, other.speed) &&
        Math.abs(side) < 5 &&
        Math.abs(side) > 1
      )
        blocked = true
      if (
        along > 0 &&
        Math.abs(side) < (other.width + v.width) / 2 + 0.4 &&
        Math.cos(other.yaw - v.yaw) > 0.5
      ) {
        room = Math.min(room, along - gap)
        if (main && other.speed < speed && along < roadTraffic.motorway_lane_change_m)
          passing = true
        speed = Math.min(
          speed,
          Math.sqrt(
            other.speed ** 2 +
              2 *
                roadTraffic.braking *
                Math.max(0, along - gap - v.speed * roadTraffic.headway_seconds),
          ),
        )
      }
      // Give the through lane priority when a ramp converges on it.
      if (
        !main &&
        edge.to === otherTrip.edge.to &&
        otherTrip.edge.kind === 'main' &&
        otherTrip.offset < 0.65
      ) {
        const hold =
          edge.kind === 'loop'
            ? roadTraffic.motorway_lane_change_m * 0.5
            : roadTraffic.motorway_lane_change_m
        const delta = otherTrip.edge.length - other.distanceAlong - remaining
        if (
          remaining >= hold &&
          delta > -gap &&
          delta < gap + roadTraffic.headway_seconds * other.speed
        )
          room = Math.min(room, remaining - hold)
      }
    }

    // Overtake slower traffic, return to the outside lane before a ramp.
    if (main) {
      if (!driver && passing && !wantsTurn && !blocked) trip.pass = true
      if (wantsTurn) trip.pass = false
      if (!blocked || Math.abs(trip.offset - 0.5) < 0.45)
        trip.offset = clamp(
          trip.offset + ((trip.pass ? 1 : -1) * v.speed * dt) / roadTraffic.motorway_lane_change_m,
          0,
          1,
        )
    }

    if (edge.kind === 'exit') {
      // Slow to turning speed by the end of the ramp.
      speed = Math.min(
        speed,
        Math.sqrt(
          roadTraffic.turn_mps ** 2 +
            2 * roadTraffic.braking * Math.max(0, remaining - edge.flatLength),
        ),
      )
      room = this.exitRoom(traffic, v, edge, remaining, room)
    }

    speed = Math.min(speed, Math.sqrt(2 * roadTraffic.braking * Math.max(0, room)))
    speed = v.safeSpeed(speed)
    v.brake = speed < v.speed || v.alarm > 0
    v.speed += clamp(speed - v.speed, -dt * roadTraffic.braking, dt * roadTraffic.acceleration)
    v.step = Math.max(0, Math.min(room, dt * v.speed))
    if (v.step === 0) v.speed = 0
    v.waiting = v.speed < roadTraffic.stopped_mps ? v.waiting + dt : 0
  }

  // Reserve the receiving lane before entering and resolve approaching traffic in tick order.
  private skyRoom(traffic: MotorTraffic, v: Motor, edge: Edge, remaining: number, driver: boolean) {
    const sky = edge.sky!
    const stop = remaining - v.length / 2 - 0.65
    const node = sky.node
    let room = Infinity
    const next = this.route(v, driver)
    const approach = node && stop >= -1e-6 && stop < 32
    if (approach && signalAspect(node, sky.direction, traffic.time) !== 'green')
      room = Math.max(0, stop)
    for (const other of this.cars) {
      if (v === other || !other.journey?.edge.sky) continue
      const path = other.journey.edge
      const gap = (v.length + other.length) / 2 + roadTraffic.gap
      // A diverging slip shares the through lane's start anchor but leaves
      // its queue once the two swept car bodies are on separate decks.
      if (
        path.from === edge.from &&
        path.to !== edge.to &&
        (Math.abs(other.p.y - v.p.y) > 4 || Math.abs(other.p.z - v.p.z) > 2.7) &&
        !sky.crossing
      )
        continue
      if (path.from === edge.from && other.distanceAlong > v.distanceAlong)
        room = Math.min(room, other.distanceAlong - v.distanceAlong - gap)
      if (path.to === edge.to && path.from !== edge.from && !sky.crossing && edge.kind !== 'exit') {
        // Hold outside the taper. After commitment either lane can lead.
        const ahead = path.length - other.distanceAlong
        const hold = 32
        if (ahead < hold + gap && remaining >= hold && (ahead < hold || edge.kind === 'entry'))
          room = Math.min(room, remaining - hold)
        else if (remaining < hold && ahead < remaining)
          room = Math.min(room, remaining - ahead - gap)
      }
      if (path.from === edge.to) room = Math.min(room, remaining + other.distanceAlong - gap)
      if (!approach || !next) continue
      if (path.from === next.to && other.distanceAlong < gap) room = Math.min(room, stop)
      const otherSky = path.sky!
      // A car entering from the far side may already be committed before
      // its centre passes the stop bar. Break simultaneous arrivals by ID.
      if (
        otherSky.node?.x === node.x &&
        otherSky.node.z === node.z &&
        otherSky.direction !== sky.direction &&
        otherSky.direction % 2 === sky.direction % 2
      ) {
        const left = path.length - other.distanceAlong - other.length / 2 - 0.65
        if (left <= 4 && (left < stop || (left === stop && other.id < v.id)))
          room = Math.min(room, stop)
      }
      if (
        !otherSky.crossing ||
        Math.abs(other.p.x - node.x) > 9 ||
        Math.abs(other.p.z - node.z) > 9
      )
        continue
      if (otherSky.direction === sky.direction) continue
      room = Math.min(room, stop)
    }
    for (const car of traffic.cars) {
      if (!car.free || Math.abs(car.p.y - v.p.y) > 4) continue
      const x = car.p.x - v.p.x,
        z = car.p.z - v.p.z,
        s = Math.sin(v.yaw),
        c = Math.cos(v.yaw)
      const along = x * s + z * c
      if (along > 0 && Math.abs(x * c - z * s) < (car.width + v.width) / 2 + 0.36)
        room = Math.min(room, along - (v.length + car.length) / 2 - roadTraffic.gap)
    }
    return room
  }

  /** Reattach a settled vehicle only to a nearby aligned elevated lane. */
  rejoinSky(v: Motor, traffic: MotorTraffic) {
    let best = roadTraffic.driving.rejoin_distance_m ** 2,
      match: Edge | undefined,
      distance = 0
    for (const routes of this.outgoing.values())
      for (const edge of routes) {
        if (!edge.sky || edge.sky.crossing) continue
        for (let i = 1; i < edge.points.length; i++) {
          const a = edge.points[i - 1],
            b = edge.points[i]
          nose.subVectors(b.p, a.p)
          if (
            nose.x * Math.sin(v.yaw) + nose.z * Math.cos(v.yaw) <
            (b.s - a.s) * Math.cos(roadTraffic.driving.steer_angle_rad)
          )
            continue
          const t = clamp(tail.subVectors(v.p, a.p).dot(nose) / nose.lengthSq(), 0, 1)
          const d = tail.copy(a.p).addScaledVector(nose, t).distanceToSquared(v.p)
          if (d < best) {
            best = d
            match = edge
            distance = lerp(a.s, b.s, t)
          }
        }
      }
    if (
      !match ||
      this.cars.some(
        (car) =>
          car.p.distanceToSquared(v.p) < ((car.length + v.length) / 2 + roadTraffic.gap) ** 2,
      )
    )
      return false
    v.free = undefined
    v.journey = journey(match, v.id)
    v.distanceAlong = distance
    v.speed = Math.min(v.speed, worldgen.sky_courts.traffic_speed_mps)
    pose(v)
    traffic.cars = traffic.cars.filter((car) => car !== v)
    this.cars.push(v)
    return true
  }

  /**
   * Shrink `room` so a car on an exit slip waits at {@link exitHold} until the
   * outside surface lane past the merge is clear.
   */
  private exitRoom(traffic: MotorTraffic, v: Motor, edge: Edge, remaining: number, room: number) {
    const lane = edge.street!
    const hold = exitHold
    for (const other of traffic.cars) {
      if (
        !other.free &&
        (!edge.sky || !other.turn) &&
        other.lane.key === lane.key &&
        other.occupies(false)
      ) {
        const gap =
          other.distanceAlong - edge.streetS - (other.length + v.length) / 2 - roadTraffic.gap
        room = Math.min(room, remaining + gap)
        if (remaining >= hold && gap < 0) room = Math.min(room, remaining - hold)
      }
      if (other.turn?.to.key === lane.key && !other.turn.toInner && remaining >= hold)
        room = Math.min(room, remaining - hold)
    }
    for (const other of this.cars)
      if (
        other !== v &&
        other.journey!.edge === edge &&
        other.distanceAlong > v.distanceAlong &&
        edge.length - other.distanceAlong < hold
      )
        room = Math.min(room, remaining - hold)
    return room
  }

  /** Hand a car at the end of its exit slip over to the street lane it merges into. */
  private leave(traffic: MotorTraffic, v: Motor, edge: Edge) {
    v.inner = false
    v.requestedInner = undefined
    v.lane = edge.street!
    v.distanceAlong = edge.streetS + v.distanceAlong - edge.length
    v.journey = undefined
    v.motorwayRequested = false
    v.next = v.route(traffic.network)
    v.pose()
    traffic.cars.push(v)
  }

  /**
   * Divert a street car onto the entry slip it is crossing, if it (or its
   * driver) wants the motorway and the slip is clear. Returns whether it entered.
   */
  enter(v: Motor, driver: boolean) {
    if (v.turn || v.inner || v.changingAt !== undefined || v.kind === 'bus') return false
    const edge = this.entries.get(v.lane.key)
    if (
      !edge ||
      v.distanceAlong < edge.streetS ||
      v.distanceAlong - v.step > edge.streetS ||
      !(driver
        ? v.motorwayRequested
        : new Rng(hash(v.id, edge.seed)).double() < roadTraffic.motorway_turn_chance)
    )
      return false
    if (this.cars.some((car) => car.p.distanceToSquared(v.p) < (v.length + roadTraffic.gap) ** 2))
      return false
    v.distanceAlong -= edge.streetS
    v.journey = journey(edge, v.id)
    v.motorwayRequested = false
    v.dwell = v.pull = v.waiting = v.reverse = 0
    v.exit = undefined
    pose(v)
    this.cars.push(v)
    return true
  }
}
