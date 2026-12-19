// Street traffic: streams vehicles, parking bays and bus terminals around the
// player, reserves junctions, and plans and moves every lane-following car.
// Motorway cars, pedestrians, cyclists and transit are delegated subsystems.

import { actions } from './actions.ts'
import { Vector3 as V, MathUtils } from 'three'

import { activity, drivePlan, neighbourhood } from './city-life.ts'
import { police, blacklist, worldgen, scenery, roadTraffic, physics, cityLife } from './config.ts'
import { crossings, walkAt, type Walk } from './crosswalks.ts'
import { CycleTraffic } from './cycles.ts'
import { FreeDrive, clearanceAhead, nearestLane } from './driving.ts'
import { ExpressTraffic, exitHold } from './express-traffic.ts'
import { FootTraffic } from './foot-traffic.ts'
import { signalAspect, Lane, Network, Turn, roadHeight, type Node } from './lanes.ts'
import {
  Motor,
  laneVehicleKind,
  privateCar,
  pullOver,
  serves,
  serviceLane,
  type Controls,
} from './motor-vehicle.ts'
import { westLine } from './crosstown.ts'
import { Obstacles } from './obstacles.ts'
import { roadsBetween, chunkSize } from './roads.ts'
import { hash, Rng, fraction } from './seed.ts'
import { approachClearance } from './street-plan.ts'
import { Transit, busPlatform, busStop, platform, type StreetStop } from './transit.ts'
import { touchesChannel } from './waterways.ts'
import type { World } from './world.ts'

export {
  garage,
  isGarageVehicle,
  privateCar,
  Motor,
  type Controls,
  type Kind,
} from './motor-vehicle.ts'
// Re-exporting also validates the settings whenever street traffic loads.
export { validateTraffic } from './motor-validation.ts'

const { clamp } = MathUtils

/** A kerbside bay on an avenue: a bus stop, roadworks, parking, breakdown, taxi stand or loading zone. */
type Bay = {
  lane: Lane
  kind: 'stop' | 'works' | 'parking' | 'fault' | 'stand' | 'loading'
  p: V
}

/** Someone a driver must not run over: position now and a short time ahead. */
type Pedestrian = { x: number; y: number; z: number; future: { x: number; z: number } }

/**
 * Speed limits gathered for one car this tick. `target` is the speed in m/s
 * the car aims for, and `room` the free distance in metres it may move.
 * A single instance is reused for every car.
 */
class SpeedPlan {
  target = 0
  room = Infinity
  private vehicle!: Motor
  private dt = 0

  reset(v: Motor, target: number, dt: number) {
    this.vehicle = v
    this.target = target
    this.room = Infinity
    this.dt = dt
  }

  /**
   * Cap the target so the car can slow to `end` m/s within `distance`
   * metres, allowing for this tick's travel. A full stop also bounds `room`.
   */
  limit(distance: number, end = 0) {
    this.target = Math.min(
      this.target,
      Math.sqrt(
        end ** 2 + 2 * roadTraffic.braking * Math.max(0, distance - this.vehicle.speed * this.dt),
      ),
    )
    if (!end) this.room = Math.min(this.room, distance)
  }
}

const plan = new SpeedPlan()

/** Street traffic around the player, rebuilt as the player moves between chunks. */
export class MotorTraffic {
  express = new ExpressTraffic()
  transit = new Transit()
  foot = new FootTraffic()
  cycles = new CycleTraffic()
  obstacles = new Obstacles()
  world?: World

  /** Moving lane and free-driving cars. */
  cars: Motor[] = []

  /** Cars standing in parking bays. */
  parked: Motor[] = []
  /** Strongest chassis contacts per car per step, in world metres and seconds. */
  readonly crashes: { p: V; normal: V; time: number; power: number }[] = []
  /** Detached pedestrian sprays use the traffic clock, including overclock. */
  readonly sprays: { point: V; direction: V; time: number; floor: number; kind: 'blood' }[] = []
  /** Detached blast centres in world metres, with simulation timestamps in seconds. */
  readonly explosions: { p: V; time: number; width: number; id: number; floor: number }[] = []

  bays: Bay[] = []

  /** Signalled junctions in range. */
  signals: Node[] = []

  /** Lanes ending at a stop sign. */
  stops: Lane[] = []

  /** Raised zebra crossings in range. */
  walkers: Walk[] = []

  network = new Network()

  /** Simulation time in seconds. */
  time = 0

  /** Rain intensity from 0 to 1. */
  rain = 0

  /** Offset in seconds from simulation time to the city's time of day. */
  cityOffset = 0

  /** Bus stops, taxi ranks and shuttle platforms used by pedestrians and cyclists. */
  private kerbStops: StreetStop[] = []

  /** Bays the player drove a parked car out of; they stay empty. */
  private vacatedBays = new Set<string>()

  /** Position of the last full stream, or Infinity before the first. */
  private streamCentre = new V(Infinity, 0, Infinity)

  /** Buses spawned by the initial population, fed independently of density. */
  private initialBuses = 0

  /** Ordinary vehicle count at unit density scale. */
  private ordinaryBudget = 0

  /** Counter that varies the seeds of fed vehicles. */
  private feedGeneration = 0

  /** Time in seconds of the next feed. */
  private nextFeed = 0

  /** Lanes at the streaming rim that lead inwards, where fed traffic enters. */
  private entryLanes: Lane[] = []

  /**
   * Junction reservations: node key to the cars holding it and their
   * movement code (see {@link throughMovement}). A through movement
   * reserves its direction and lane. Crossing turns, narrow streets and
   * changes of lane through a junction require it all.
   */
  private junctionOwners = new Map<string, Map<Motor, number>>()

  /** Recycled queue arrays. */
  private spareQueues: Motor[][] = []

  /** Lane-following cars per lane key, sorted front first. */
  private queues = new Map<string, Motor[]>()

  /** Last ID given to a spawned car. */
  private serial = 0

  /** The car chosen to enter each junction next, by node key. */
  private junctionCandidates = new Map<string, Motor>()

  /** Next departure time in seconds per bus terminal key. */
  private busDepartures = new Map<string, number>()

  /** Lane where buses enter for each terminal key: column and direction. */
  private busTerminals = new Map<string, Lane>()

  /** City clock in seconds, including the time-of-day offset. */
  get cityTime() {
    return this.time + this.cityOffset
  }

  /**
   * Feed density changes through entry lanes so a density edit never removes
   * an occupied vehicle or breaks an active junction reservation.
   */
  private get population() {
    return Math.min(
      roadTraffic.capacity,
      this.initialBuses + Math.round(this.ordinaryBudget * roadTraffic.density_scale),
    )
  }

  /**
   * Movement code through the junction ahead: 2 * direction + lane for an
   * avenue car going straight in its lane, or -1 for any other movement.
   */
  private throughMovement(v: Motor) {
    return v.lane.major && v.next.direction === v.lane.direction && v.destinationInner === v.inner
      ? 2 * v.lane.direction + Number(v.inner)
      : -1
  }

  /** Whether another car's reservation of the junction ahead conflicts with `v`'s movement. */
  private junctionConflicts(v: Motor) {
    const owners = this.junctionOwners.get(v.lane.b.key)
    if (!owners) return false
    // Bit zero selects the lane, bit one the road axis, bit two the direction.
    const path = this.throughMovement(v)
    for (const other of owners.values()) {
      if (path < 0 || other < 0 || path === other || ((path ^ other) & 2) !== 0) return true
    }
    return false
  }

  /** Drop `v`'s reservation of junction `key`. */
  private releaseJunction(key: string, v: Motor) {
    const group = this.junctionOwners.get(key)
    if (group?.delete(v) && !group.size) this.junctionOwners.delete(key)
  }

  /** Drop `v`'s reservation of the junction behind it. */
  private releasePreviousJunction(v: Motor) {
    this.releaseJunction(v.lane.a.key, v)
  }

  /** Whether a vacant parking strip fits on `lane`, clear of ramps, transit and scenery bays. */
  private vacantParking(lane: Lane) {
    return (
      lane.major &&
      !!lane.X &&
      lane.length >= roadTraffic.minimum_bay_length &&
      !this.transit.pads.has(lane.key) &&
      !this.express.entries.has(lane.key) &&
      !this.express.exits.has(lane.key) &&
      !this.bays.some((b) => b.lane.key === lane.key) &&
      !this.cars.some((v) => v.bay === lane.key) &&
      !touchesChannel(
        lane.a.x - lane.width,
        lane.a.z - lane.width,
        lane.a.x + lane.width,
        lane.a.z + lane.width,
      )
    )
  }

  /** Whether someone waits for a taxi on `lane` that no other taxi is heading for or serving. */
  private requestedPickup(v: Motor, lane: Lane) {
    return (
      this.foot.waitingForTaxi(lane.key) &&
      !this.cars.some(
        (other) =>
          other !== v &&
          other.kind === 'taxi' &&
          (other.destination === lane.key || (other.dwell && other.lane.key === lane.key)),
      )
    )
  }

  /**
   * The next lane for `v` along its itinerary, planning a new itinerary when
   * needed. With `bypass`, plan around the blocked next lane while keeping
   * the destination if the remaining legal graph still reaches it.
   */
  private nextLane(v: Motor, bypass = false) {
    if (v.kind === 'bus') return v.route(this.network)
    const choices = this.network.exits(v.lane, v.heavy)
    if (v.response) {
      const { goal } = v.response
      // Re-evaluate legal streets at each junction. Account for queues and bypass blocked turns.
      // Look one turn beyond the immediate choice so a short dead-end approach or
      // a queue on the far side of the junction doesn't trap the backup car.
      const distance = (lane: Lane) => Math.hypot(lane.b.x - goal.x, lane.b.z - goal.z)
      const queue = (lane: Lane) =>
        (this.queues.get(lane.key)?.length ?? 0) * (v.length + roadTraffic.gap)
      let best = choices[0],
        bestCost = Infinity
      for (const lane of choices) {
        if (bypass && lane.key === v.next.key) continue
        const approach = distance(lane)
        let beyond = approach
        if (approach > police.deploy_m) {
          beyond = Infinity
          for (const exit of this.network.exits(lane))
            beyond = Math.min(beyond, distance(exit) + queue(exit))
        }
        const cost = (approach + beyond) / 2 + queue(lane)
        if (cost < bestCost) {
          best = lane
          bestCost = cost
        }
      }
      return best
    }
    let step = bypass ? undefined : choices.find((l) => l.key === v.itinerary.at(-1))
    if (!step) {
      const service = v.kind === 'van' || v.kind === 'taxi'
      // Rescue vehicles head for incidents, vans and taxis for service
      // kerbs, coupés for vacant parking.
      const route = drivePlan(
        this.network,
        v.lane,
        v.kind,
        hash(v.id, v.trips),
        this.cityTime,
        this.rain,
        (l) =>
          v.kind === 'rescue'
            ? this.cars.some((other) => other.incident && other.lane.key === l.key)
            : service
              ? serviceLane(l) &&
                (v.kind === 'van' ||
                  this.foot.loads.get(v)?.length === 1 ||
                  this.requestedPickup(v, l))
              : v.kind === 'coupe' && this.vacantParking(l),
        (l) => this.queues.get(l.key)?.length ?? 0,
        bypass ? { blocked: v.next.key, destination: v.destination } : undefined,
      )
      if (bypass) {
        if (!route.length) return v.next
        if (v.bay !== v.lane.key) v.bay = undefined
      }
      v.itinerary = route
      v.destination = v.itinerary[0]
      step = choices.find((l) => l.key === v.itinerary.at(-1))
    }
    if (!step) return v.route(this.network)
    v.itinerary.pop()
    if (step.key === v.destination && v.kind === 'coupe' && this.vacantParking(step))
      v.bay = step.key
    return step
  }

  /** Reserve an inbound free lane for a marked unit. Never evict traffic or spawn beside a rider. */
  dispatch(goal: V, eye: V) {
    const [length] = roadTraffic.fleet.coupe
    if (this.cars.length >= roadTraffic.capacity) {
      // At the hard fleet cap assign a distant, unoccupied lane car instead of exceeding the batch.
      const car = this.cars.find(
        (v) =>
          v.kind === 'coupe' &&
          !v.free &&
          !v.turn &&
          !v.response &&
          !v.dwell &&
          !v.bay &&
          !v.burning &&
          !v.alarm &&
          !this.committed(v) &&
          v.p.distanceToSquared(eye) > roadTraffic.fade_start ** 2 &&
          (goal.x - v.p.x) * v.lane.X + (goal.z - v.p.z) * v.lane.Z > 0,
      )
      if (car) {
        car.response = { goal, holding: false }
        car.itinerary.length = 0
        car.destination = undefined
        car.next = this.nextLane(car)
      }
      return car
    }
    let best: Lane | undefined
    let score = Infinity
    const p = new V()
    for (const lane of this.network.lanes.values()) {
      if (lane.length < length + 2 * roadTraffic.gap || this.junctionOwners.has(lane.a.key))
        continue
      lane.point(lane.length / 2, p)
      const dx = goal.x - p.x,
        dz = goal.z - p.z
      const range = Math.hypot(dx, dz)
      const approach = dx * lane.X + dz * lane.Z
      const distance = Math.hypot(eye.x - p.x, eye.z - p.z)
      if (
        approach <= 0 ||
        range < police.spawn_m ||
        distance < police.spawn_m ||
        distance >= roadTraffic.radius
      )
        continue
      const cost = range + (range - approach)
      if (
        cost >= score ||
        this.cars.some(
          (other) =>
            other.lane.key === lane.key ||
            other.turn?.to.key === lane.key ||
            Math.hypot(p.x - other.p.x, p.z - other.p.z) <
              (length + other.length) / 2 + roadTraffic.gap,
        )
      )
        continue
      score = cost
      best = lane
    }
    if (!best) return
    const car = new Motor(++this.serial, 'coupe', best, best.length / 2, this.network)
    car.response = { goal, holding: false }
    car.next = this.nextLane(car)
    car.speed = roadTraffic.turn_mps
    this.cars.push(car)
    return car
  }

  /**
   * Try to spawn a seeded car on `lane`. Initial spawns fill the visible
   * area; later ones arrive at the rim. `alongside` places a second car in
   * the other avenue lane beside an existing one. Returns true on success.
   */
  private spawn(
    lane: Lane,
    initial: boolean,
    bus = initial && !lane.coach && busStop(lane),
    alongside?: Motor,
  ) {
    const rng = new Rng(hash(lane.seed, initial ? 0 : this.feedGeneration, alongside ? 289 : 288))
    // Density dips by up to `night_density_reduction` on a cosine over the night cycle, lowest
    // halfway through, on the same city clock as the visible night and neighbourhood activity.
    const density =
      roadTraffic.density_scale *
      (lane.major ? roadTraffic.major_density : roadTraffic.minor_density) *
      (1 -
        (roadTraffic.night_density_reduction *
          (1 - Math.cos((2 * Math.PI * this.cityTime) / scenery.blocks.night_cycle_seconds))) /
          2)
    if (
      !bus &&
      rng.double() >
        density * (initial ? 1 : activity(neighbourhood(lane.a.x, lane.a.z), this.cityTime))
    )
      return

    if (bus && lane.coach === 'C01') {
      const block = worldgen.roads.major_spacing
      const west = Math.floor(lane.b.x / block) * block
      if (
        this.cars.some(
          (v) => v.coach === 'C01' && v.loopWest === west && v.loopNorth === lane.a.z - block,
        )
      )
        return
    }
    const stock = bus ? 'bus' : laneVehicleKind(lane, rng)
    // Derive the build without advancing the lane's position and spacing sequence.
    const kind = stock === 'coupe' ? privateCar(rng.state, lane.major) : stock
    // Reserve the full car slot even for smaller builds so they don't crowd the lane.
    const length = Math.max(roadTraffic.fleet[stock][0], roadTraffic.fleet[kind][0])
    if (lane.length < length + roadTraffic.gap * 2 || this.cars.length >= roadTraffic.capacity)
      return
    const s = bus
      ? lane.length / 2
      : rng.range(length / 2 + roadTraffic.gap, lane.length - length / 2 - roadTraffic.gap)
    const v = new Motor(this.serial + 1, kind, lane, s, this.network)
    v.inner =
      lane.major &&
      !bus &&
      !serves(v, lane) &&
      !this.express.entries.has(lane.key) &&
      (v.indicator === 3 || (!v.indicator && !v.heavy && !!(hash(lane.seed, v.id, 258) & 1)))
    if (alongside) {
      if (serves(v, lane) || v.indicator || this.express.entries.has(lane.key)) return
      v.inner = !alongside.inner
    }
    v.pose()

    // The actual spawn can lie beyond the lane midpoint at the edge
    // of the stream. Apply the same radius as the recycling pass.
    const p = v.p
    const distance = Math.hypot(p.x - this.streamCentre.x, p.z - this.streamCentre.z)
    if (
      distance >= roadTraffic.radius + (bus ? chunkSize : 0) ||
      (!initial && distance < roadTraffic.fade_end + chunkSize / 2)
    )
      return
    if (
      this.junctionOwners.has(lane.a.key) ||
      this.cars.some((other) => {
        if (!other.free && !other.turn && other.lane.key === lane.key)
          return other.occupies(v.inner)
        return (
          other.turn?.to.key === lane.key ||
          other.p.distanceToSquared(p) <
            ((other.length + length) / 2 +
              roadTraffic.gap +
              other.speed * roadTraffic.headway_seconds) **
              2
        )
      })
    )
      return

    this.serial++
    v.prev.copy(v.p)
    if (serves(v, lane) && s > lane.length / 2) v.served = true
    if (bus && serves(v, lane)) {
      v.dwell = roadTraffic.dwell_seconds
      v.pull = 1
      v.served = true
      v.pose()
      v.prev.copy(v.p)
    } else
      v.speed = Math.min(
        roadTraffic.turn_mps,
        Math.sqrt(2 * roadTraffic.braking * (lane.length - s - length / 2)),
      )
    this.cars.push(v)
    return true
  }

  /**
   * Restream around `eye` once it has moved half a chunk: rebuild the lane
   * network, motorway, transit, bays and parked cars, and spawn traffic.
   * Jumping beyond the traffic radius resets the population.
   */
  stream(eye: V) {
    if (this.world) this.obstacles.update(this.world)
    const x = eye.x,
      z = eye.z
    const moved = Math.hypot(this.streamCentre.x - x, this.streamCentre.z - z)
    if (moved < chunkSize / 2) {
      this.streamPeople(eye)
      return
    }
    this.nextFeed = this.time
    const reset = moved > roadTraffic.radius
    this.streamCentre.set(x, 0, z)
    if (reset) {
      this.cars = []
      this.explosions.length = this.crashes.length = this.sprays.length = 0
      this.junctionOwners.clear()
      this.busDepartures.clear()
    }
    this.network = new Network()
    this.express.stream(this, eye, reset)
    this.transit.rebuild(
      this.network,
      eye,
      this.time,
      (l) => this.express.entries.has(l.key) || this.express.exits.has(l.key),
    )
    this.kerbStops = []
    // Keep passengers and roof riders attached to the same car across chunk boundaries.
    const parked = new Map(this.parked.map((v) => [v.lane.key, v]))
    this.parked = []
    this.bays = []
    this.signals = []
    this.stops = []
    this.entryLanes = []
    this.walkers = crossings(eye, roadTraffic.radius).filter((w) => w.raised)
    this.planBusTerminals(x, z, reset)

    // Survey every lane in range for signals, stop signs, entries, spawn
    // candidates and kerbside bays.
    const lanes: Lane[] = []
    const columns = roadsBetween(x - roadTraffic.radius, x + roadTraffic.radius),
      rows = roadsBetween(z - roadTraffic.radius, z + roadTraffic.radius)
    const spawnRim = roadTraffic.fade_end + roadTraffic.spawn_buffer_m
    for (const column of columns)
      for (const row of rows) {
        const node = this.network.node(column.position, row.position)
        if (node.signal) this.signals.push(node)
        for (let d = 0; d < 4; d++) {
          const lane = this.network.lane(node, d)
          if (!lane || lane.length <= 0) continue
          const p = lane.point(lane.length / 2)
          const distance = Math.hypot(p.x - x, p.z - z)
          if (distance > roadTraffic.radius) continue
          if (lane.stopSign) this.stops.push(lane)
          if (distance > spawnRim && (p.x - x) * lane.X + (p.z - z) * lane.Z < 0)
            this.entryLanes.push(lane)
          if (reset || distance > spawnRim) lanes.push(lane)
          this.addKerbside(lane, p, parked)
        }
      }
    this.kerbStops.push(...this.transit.platforms)
    this.streamPeople(eye)

    // Populate nearest lanes first.
    lanes.sort((a, b) => Math.hypot(a.a.x - x, a.a.z - z) - Math.hypot(b.a.x - x, b.a.z - z))
    for (const lane of lanes) {
      if (!reset && this.cars.length >= this.population) break
      this.spawn(lane, true)
    }
    if (reset) {
      // A second seeded pass fills free avenue lanes without displacing
      // the scheduled buses or changing the first population's IDs.
      for (const v of this.cars.slice()) if (v.lane.major) this.spawn(v.lane, true, false, v)
      this.initialBuses = this.cars.filter((v) => v.kind === 'bus').length
      this.ordinaryBudget = (this.cars.length - this.initialBuses) / roadTraffic.density_scale
    }
    // Insert the extra departures after assigning the original fleet IDs.
    for (const lane of lanes) if (lane.coach) this.spawn(lane, true, true)
  }

  private streamPeople(eye: V) {
    this.cycles.stream(eye, this.time, this.obstacles, this.kerbStops)
    this.foot.stream(eye, this.obstacles, this.kerbStops, this.world, this.cityTime, this.rain)
  }

  /**
   * Reserve bus inflow on each north-south avenue at the far edge of the
   * streaming circle for both directions, independently of ordinary traffic.
   * A short block at the streaming edge may not fit a coach.
   */
  private planBusTerminals(x: number, z: number, reset: boolean) {
    this.busTerminals.clear()
    const block = worldgen.roads.major_spacing
    for (
      let column = Math.ceil((x - roadTraffic.radius) / block) * block;
      column <= x + roadTraffic.radius;
      column += block
    ) {
      const reach = Math.sqrt(roadTraffic.radius ** 2 - (column - x) ** 2)
      for (const d of [1, 3]) {
        const sign = d === 1 ? 1 : -1
        const edge = z - sign * reach
        for (const row of roadsBetween(edge - block, edge + block)) {
          const lane = this.network.lane(this.network.node(column, row.position), d)
          if (!lane || lane.length < roadTraffic.fleet.bus[0] + roadTraffic.gap * 2) continue
          const p = lane.point(lane.length / 2),
            distance = Math.hypot(p.x - x, p.z - z)
          if (
            distance < roadTraffic.fade_end + chunkSize / 2 ||
            distance > roadTraffic.radius + chunkSize ||
            (p.z - z) * sign >= 0
          )
            continue
          const key = column + '/' + d
          this.busTerminals.set(key, lane)
          if (!this.busDepartures.has(key))
            this.busDepartures.set(
              key,
              this.time + (reset ? roadTraffic.dwell_seconds : roadTraffic.bus_interval_seconds),
            )
          break
        }
      }
    }
    // Westbound through services enter from the east. Local circuits remain in their own blocks.
    for (
      let row = Math.ceil((z - roadTraffic.radius) / block) * block;
      row <= z + roadTraffic.radius;
      row += block
    ) {
      if (westLine(row) === 'C01') continue
      const edge = x + Math.sqrt(roadTraffic.radius ** 2 - (row - z) ** 2)
      for (const col of roadsBetween(edge - block, edge + block)) {
        const lane = this.network.lane(this.network.node(col.position, row), 2)
        if (!lane || lane.length < roadTraffic.fleet.bus[0] + 2 * roadTraffic.gap) continue
        const p = lane.point(lane.length / 2)
        const distance = Math.hypot(p.x - x, p.z - z)
        if (
          p.x <= x ||
          distance < roadTraffic.fade_end + chunkSize / 2 ||
          distance > roadTraffic.radius + chunkSize
        )
          continue
        const key = 'west/' + row
        this.busTerminals.set(key, lane)
        if (!this.busDepartures.has(key))
          this.busDepartures.set(key, this.time + roadTraffic.bus_interval_seconds)
        break
      }
    }
    for (const key of this.busDepartures.keys())
      if (!this.busTerminals.has(key)) this.busDepartures.delete(key)
  }

  /**
   * Add the kerbside features of an avenue lane: bus and taxi stops and a
   * seeded bay, parking a car in it unless the bay was vacated. `p` is the
   * lane midpoint and is reused for the bay position. `parked` holds the
   * previous stream's parked cars by lane key.
   */
  private addKerbside(lane: Lane, p: V, parked: Map<string, Motor>) {
    if (
      this.express.entries.has(lane.key) ||
      this.express.exits.has(lane.key) ||
      this.transit.pads.has(lane.key) ||
      !lane.major ||
      lane.length < roadTraffic.minimum_parking_length_m ||
      touchesChannel(p.x - lane.width, p.z - lane.width, p.x + lane.width, p.z + lane.width)
    )
      return
    const rng = new Rng(hash(lane.seed, 528))
    const stop = busStop(lane)
    if (stop) this.transit.platforms.push(busPlatform(lane))
    if (serviceLane(lane)) this.kerbStops.push(platform(lane, 'taxi', 'West'))
    // Only east-west avenues have a parking strip outside both lanes.
    if (!stop && (lane.Z || serviceLane(lane) || rng.double() > roadTraffic.parking_chance)) return

    const roll = rng.double(),
      cutoffs = roadTraffic.spawn_cutoffs.bay
    const kind = stop
      ? 'stop'
      : roll < cutoffs.works
        ? 'works'
        : roll < cutoffs.fault
          ? 'fault'
          : roll < cutoffs.stand
            ? 'stand'
            : roll < cutoffs.loading
              ? 'loading'
              : 'parking'
    lane.point(lane.length / 2, p, 1)
    p.y = roadHeight(p)
    this.bays.push({ lane, kind, p })
    if (stop || kind === 'works' || this.vacatedBays.has(lane.key)) return

    const existing = parked.get(lane.key)
    if (existing) {
      existing.lane = lane
      this.parked.push(existing)
      return
    }
    const v = new Motor(
      -lane.seed,
      kind === 'loading'
        ? 'freight'
        : kind === 'stand'
          ? 'taxi'
          : rng.double() < roadTraffic.parked_bike_chance
            ? 'bike'
            : 'coupe',
      lane,
      lane.length / 2,
      this.network,
    )
    v.parked = true
    v.pull = 1
    v.pose()
    v.prev.copy(v.p)
    this.parked.push(v)
  }

  /** Release route reservations before manual driving or an external impulse. */
  takeWheel(v: Motor) {
    if (v.journey) {
      // Motorway spawns have no surface lane yet. Retain the nearest one for
      // routing metadata only, without snapping the chassis off the deck.
      const match = nearestLane(v, this)
      if (!match) return
      v.lane = match.lane
      v.journey = undefined
      this.express.cars = this.express.cars.filter((car) => car !== v)
      this.cars.push(v)
    }
    if (v.parked) {
      this.vacatedBays.add(v.lane.key)
      this.parked = this.parked.filter((car) => car !== v)
      v.parked = false
      this.cars.push(v)
    }
    this.releasePreviousJunction(v)
    this.releaseJunction(v.lane.b.key, v)
    v.turn = undefined
    v.changingAt = undefined
    v.bay = undefined
    v.itinerary = []
    v.destination = undefined
    v.incident = false
    v.dwell = 0
    v.motorwayRequested = false
    v.pull = v.reverse = 0
    v.free ??= new FreeDrive(v)
  }

  /** Whether `v` holds a reservation for the junction ahead. */
  committed(v: Motor) {
    return this.junctionOwners.get(v.lane.b.key)?.has(v) ?? false
  }

  /** The nearest car ahead of `v` in queue `q` that shares its lane. */
  private leader(q: Motor[], v: Motor) {
    for (let i = q.indexOf(v) - 1; i >= 0; i--)
      if (v.changingAt !== undefined || q[i].occupies(v.inner)) return q[i]
  }

  /** The last car in the lane `v` will enter after the junction. */
  private receiving(v: Motor) {
    const inner = v.destinationInner
    return this.queues.get(v.next.key)?.findLast((other) => other.occupies(inner))
  }

  /** Whether `v` may start a lane change on its current avenue link. */
  canChangeLane(v: Motor) {
    const lane = v.lane
    return (
      lane.major &&
      !v.turn &&
      v.changingAt === undefined &&
      v.kind !== 'bus' &&
      !v.pull &&
      !v.dwell &&
      !v.reverse &&
      !this.committed(v) &&
      !this.express.entries.has(lane.key) &&
      !this.express.exits.has(lane.key) &&
      v.distanceAlong + roadTraffic.street_lane_change_m + v.length / 2 < lane.length
    )
  }

  /**
   * Start a lane change if `v` wants one and the swept path is clear.
   * `driver` means the player drives and only their request counts.
   */
  private changeLane(v: Motor, q: Motor[], driver: boolean) {
    if (v.speed < roadTraffic.stopped_mps || !this.canChangeLane(v)) return
    const lane = v.lane,
      run = roadTraffic.street_lane_change_m

    // Decide the desired lane: player request, clear the way for rescue,
    // prepare for a turn or stop, or overtake a slow leader.
    let desired = v.inner
    if (driver && v.requestedInner !== undefined) desired = v.requestedInner
    else if (
      !driver &&
      q.some(
        (other) =>
          other.emergency &&
          other.distanceAlong < v.distanceAlong &&
          other.inner === v.inner &&
          v.distanceAlong - other.distanceAlong < roadTraffic.pedestrian_lookahead_m,
      )
    )
      desired = !v.inner
    else if (v.indicator === 3) desired = true
    else if (
      v.indicator === 1 ||
      v.motorwayRequested ||
      this.express.entries.has(v.next.key) ||
      serves(v, v.next)
    )
      desired = false
    else if (!driver) {
      const ahead = this.leader(q, v) ?? this.receiving(v)
      if (ahead && (ahead.speed < v.speed || ahead.dwell > 0 || ahead.heavy)) desired = !v.inner
      else if (v.heavy) desired = false
    }
    if (desired === v.inner) return

    // Reserve the complete swept path, checking both the leader and the
    // vehicle approaching from behind at their respective closing speeds.
    for (const other of q) {
      if (other === v) continue
      const delta = other.distanceAlong - v.distanceAlong,
        gap = (other.length + v.length) / 2 + roadTraffic.gap
      if (!other.occupies(desired)) {
        if (delta > 0 && delta < gap + run && other.speed < roadTraffic.stopped_mps) return
        continue
      }
      const closing = delta > 0 ? v.speed - other.speed : other.speed - v.speed
      if (
        Math.abs(delta) <
        gap +
          Math.max(0, closing) *
            (roadTraffic.headway_seconds + (v.speed + other.speed) / (2 * roadTraffic.braking))
      )
        return
    }
    // Keep clear of cars turning into the target lane behind us.
    const group = this.junctionOwners.get(lane.a.key)
    if (group)
      for (const entering of group.keys())
        if (
          entering.turn?.to.key === lane.key &&
          !!entering.turn.toInner === desired &&
          v.distanceAlong <
            (v.length + entering.length) / 2 +
              roadTraffic.gap +
              entering.speed * roadTraffic.headway_seconds
        )
          return
    v.changingAt = v.distanceAlong
  }

  /** Whether `v` holds or is granted the junction ahead. Granting records the reservation. */
  private canEnter(v: Motor) {
    const node = v.lane.b
    if (this.committed(v)) return true
    if (this.junctionCandidates.get(node.key) !== v) return false
    let group = this.junctionOwners.get(node.key)
    if (!group) this.junctionOwners.set(node.key, (group = new Map()))
    group.set(v, this.throughMovement(v))
    return true
  }

  /**
   * Advance all street traffic by `dt` seconds around `eye`. `control` is
   * the car the player sits on, and `player` their position on foot.
   */
  tick(dt: number, eye: V, control?: Controls, player?: V) {
    this.time += dt
    this.stream(eye)
    this.advanceDamage(dt)
    this.express.tick(this, dt, eye, control)
    for (const shuttle of this.transit.shuttles) shuttle.update(this.time)
    if (this.time >= this.nextFeed) this.feed(eye, control)

    // Rebuild the lane queues. Free-driving cars are handled separately.
    for (const q of this.queues.values()) {
      q.length = 0
      this.spareQueues.push(q)
    }
    this.queues.clear()
    this.junctionCandidates.clear()
    const independent: Motor[] = []
    for (const v of this.cars) {
      if (v.free) {
        independent.push(v)
        continue
      }
      if (v.turn) continue
      let q = this.queues.get(v.lane.key)
      if (!q) this.queues.set(v.lane.key, (q = this.spareQueues.pop() ?? []))
      q.push(v)
    }

    // A driver looks a block ahead. Sort every receiving queue before
    // planning, then reserve both lanes before granting any junction.
    for (const q of this.queues.values())
      if (q.length > 1) q.sort((a, b) => b.distanceAlong - a.distanceAlong)
    for (const q of this.queues.values())
      for (const v of q) this.changeLane(v, q, control?.car === v && control.drive)
    for (const q of this.queues.values()) for (const v of q) this.requestJunction(v, q, control)

    this.foot.tick(
      dt,
      this.time,
      this.cars,
      player,
      this.cycles.riders,
      this.rain,
      this.transit.shuttles,
      this.cityTime,
    )
    this.cycles.tick(dt, this.foot.walkers, player)
    const people = this.pedestrians(player)

    for (const v of this.cars) if (!v.free) this.planSpeed(v, dt, people, independent, control)
    // Keep all lane coordinates at the start of the tick while evaluating
    // followers. A leader starting a turn resets its longitudinal coordinate.
    for (const v of this.cars) if (!v.free) this.move(v, dt, control)
    this.cars = this.cars.filter((v) => !v.journey)
  }

  private advanceDamage(dt: number) {
    while (this.crashes.length && this.time - this.crashes[0].time >= blacklist.impact_s * 3)
      this.crashes.shift()
    while (this.sprays.length && this.time - this.sprays[0].time >= blacklist.splatter_s)
      this.sprays.shift()
    while (
      this.explosions.length &&
      this.time - this.explosions[0].time >= roadTraffic.driving.explosion_s
    )
      this.explosions.shift()
    for (const fleet of [this.cars, this.express.cars, this.parked]) {
      for (let i = fleet.length - 1; i >= 0; i--) {
        const car = fleet[i]
        if (car.alarm > 0) car.alarm = Math.max(0, car.alarm - dt)
        if (!car.burning) continue
        car.burn += dt
        if (!car.destroyed) continue
        fleet.splice(i, 1)
        if (car.parked) this.vacatedBays.add(car.lane.key)
        if (!car.journey) {
          this.releasePreviousJunction(car)
          this.releaseJunction(car.lane.b.key, car)
        }
        const p = car.p.clone()
        p.y += car.height / 2
        this.explosions.push({
          p,
          time: this.time,
          width: car.width,
          id: car.id,
          floor: car.free?.surface ?? car.p.y,
        })
        this.foot.startle(p, this.cityTime, this.rain)
      }
    }
  }

  /** Recycle cars beyond the radius, depart scheduled buses and feed entry lanes. */
  private feed(eye: V, control?: Controls) {
    this.nextFeed = this.time + roadTraffic.feed_seconds
    this.feedGeneration++
    this.cars = this.cars.filter((v) => {
      if (
        v === control?.car ||
        Math.hypot(v.p.x - eye.x, v.p.z - eye.z) <
          roadTraffic.radius + (v.kind === 'bus' ? chunkSize : 0)
      )
        return true
      this.releasePreviousJunction(v)
      this.releaseJunction(v.lane.b.key, v)
      return false
    })
    for (const [key, lane] of this.busTerminals) {
      if (this.time >= this.busDepartures.get(key)! && this.spawn(lane, false, true))
        this.busDepartures.set(key, this.time + roadTraffic.bus_interval_seconds)
    }
    for (let i = 0; i < this.entryLanes.length && this.cars.length < this.population; i++)
      this.spawn(this.entryLanes[(i + this.feedGeneration) % this.entryLanes.length], false)
  }

  /**
   * Nominate the front car of a lane as candidate for the junction ahead
   * when it is close, the light allows it and the receiving lane has room.
   * Among candidates the longest wait wins; rescue vehicles go first.
   */
  private requestJunction(v: Motor, q: Motor[], control?: Controls) {
    if (this.leader(q, v) || v.changingAt !== undefined) return
    const lane = v.lane,
      node = lane.b
    if (v.dwell > 0 || v.response?.holding) return

    // A stopped player car that is not accelerating gives up its slot.
    if (
      control?.car === v &&
      control.drive &&
      v.speed === 0 &&
      !control.keys.has(actions.forward) &&
      lane.length - v.distanceAlong >= v.length / 2 - 0.001
    ) {
      this.releaseJunction(node.key, v)
      return
    }
    // Give up a reservation when the light changes and the car can still stop.
    if (
      this.committed(v) &&
      lane.length - v.distanceAlong >= v.length / 2 + v.speed ** 2 / (2 * roadTraffic.braking) &&
      !v.emergency &&
      signalAspect(node, lane.direction, this.time) !== 'green'
    )
      this.releaseJunction(node.key, v)
    if (this.committed(v) || this.junctionConflicts(v)) return

    // Only cars about to reach the stop line ask, and only on a usable light.
    const room = lane.length - v.distanceAlong - v.length / 2
    const stop = v.speed ** 2 / (2 * roadTraffic.braking)
    if (room > stop + Math.max(3, v.speed * roadTraffic.headway_seconds)) return
    const light = signalAspect(node, lane.direction, this.time)
    const emergency = v.emergency
    if (
      !emergency &&
      light === 'amber' &&
      signalAspect(node, lane.direction, this.time + room / Math.max(0.01, v.speed)) === 'red'
    )
      return
    if (!emergency && (light === 'red' || (light === 'amber' && room >= stop))) return
    if (
      lane.stopSign &&
      (v.speed > roadTraffic.stopped_mps || room > roadTraffic.stop_line_tolerance_m)
    )
      return

    const tail = this.receiving(v)
    if (tail && tail.distanceAlong - tail.length / 2 < v.length + roadTraffic.gap) {
      if (
        v.waiting > roadTraffic.green_seconds * v.style &&
        v !== control?.car &&
        v.kind !== 'bus'
      ) {
        // Keep the original destination if the remaining legal graph
        // reaches it. Avoid running the search on every blocked tick.
        if (this.time >= v.nextRetry) {
          v.nextRetry = this.time + roadTraffic.headway_seconds
          v.next = this.nextLane(v, true)
        }
      }
      return
    }

    // Once a car commits to the flat part of an exit, keep its merge
    // clear. At the hold point serve the longer wait first, leaving
    // unrelated junction movements eligible for this same tick.
    if (
      !v.destinationInner &&
      this.express.exits.has(v.next.key) &&
      this.express.cars.some((other) => {
        const edge = other.journey!.edge
        if (edge.kind !== 'exit' || edge.street?.key !== v.next.key) return false
        const left = edge.length - other.distanceAlong
        return (
          left < exitHold ||
          (left <= exitHold + roadTraffic.stop_line_tolerance_m && other.waiting > v.waiting)
        )
      })
    )
      return

    const other = this.junctionCandidates.get(node.key)
    if (
      !other ||
      (emergency && !other.emergency) ||
      (emergency === other.emergency &&
        v.waiting + Number(lane.major) * roadTraffic.headway_seconds >
          other.waiting + Number(other.lane.major) * roadTraffic.headway_seconds)
    )
      this.junctionCandidates.set(node.key, v)
  }

  /**
   * Everyone drivers must yield to: zebra crossers, pedestrians crossing a
   * road (with their projected position) and the player on foot.
   */
  private pedestrians(player?: V) {
    const lookahead = roadTraffic.speed_mps / roadTraffic.braking
    const people = (
      this.foot.fallen.length
        ? this.walkers.filter((w) => !this.foot.crossingDown(w))
        : this.walkers
    ).map((w) => ({
      ...walkAt(w, this.time),
      future: walkAt(w, this.time + lookahead),
    }))
    for (const w of this.foot.walkers) {
      const edge = w.edge
      if (!edge?.cross || !w.progress) continue
      const t = Math.min(
        1,
        (w.progress + (w.speed * roadTraffic.speed_mps) / roadTraffic.braking) / edge.length,
      )
      const pose = { x: w.p.x, y: w.p.y, z: w.p.z, yaw: w.yaw, stride: 0 }
      people.push({
        ...pose,
        future: {
          ...pose,
          x: MathUtils.lerp(w.from.x, edge.to.x, t),
          z: MathUtils.lerp(w.from.z, edge.to.z, t),
        },
      })
    }
    if (player)
      people.push({ ...player, yaw: 0, stride: 0, future: { ...player, yaw: 0, stride: 0 } })
    return people
  }

  /** Plan `v`'s speed for this tick and set its step `v.step` in metres. */
  private planSpeed(
    v: Motor,
    dt: number,
    people: Pedestrian[],
    independent: Motor[],
    control?: Controls,
  ) {
    v.prev.copy(v.p)
    v.lastYaw = v.yaw
    const lane = v.lane,
      driver = control?.car === v && control.drive

    // Cruise speed for the road, the weather, the build and the driver's style.
    const cruise =
      (lane.major ? roadTraffic.speed_mps : roadTraffic.local_mps) *
      (1 - clamp(this.rain, 0, 1) * (1 - roadTraffic.wet_speed_fraction))
    let target =
      cruise *
      (driver || v.kind === 'bus' || v.kind === 'rescue' ? 1 : v.style) *
      (v.kind === 'sweeper'
        ? roadTraffic.sweeper_speed_fraction
        : v.heavy
          ? roadTraffic.heavy_speed_fraction
          : 1)
    if (driver)
      target = control.keys.has(actions.back)
        ? 0
        : control.keys.has(actions.forward)
          ? target
          : Math.max(0, v.speed - dt)
    if (v.response && !driver) target = v.response.holding ? 0 : roadTraffic.speed_mps
    plan.reset(v, target, dt)

    if (!v.turn) this.planOnLane(v, driver, dt)
    else this.planInTurn(v, driver)
    if (!driver) this.yieldToPeople(v, people)

    v.waiting = v.speed < roadTraffic.stopped_mps ? v.waiting + dt : 0
    if (v.waiting && !v.turn && !v.dwell) {
      const queue = this.queues.get(lane.key)!
      if (this.leader(queue, v)) v.delay = 'queued behind traffic'
      else if (signalAspect(lane.b, lane.direction, this.time) !== 'green')
        v.delay = 'waiting at lights'
      else if (this.junctionConflicts(v)) v.delay = 'waiting for junction'
      else if (this.receiving(v)) v.delay = 'waiting for space'
      else v.delay = 'yielding'
    }
    for (const car of independent) {
      const gap = clearanceAhead(v, car)
      if (gap < Infinity) plan.limit(Math.max(0, gap - roadTraffic.gap))
    }
    plan.target = v.safeSpeed(plan.target)
    v.brake = plan.target < v.speed - 0.05 || v.speed < 0.15
    if (lane.span && !v.turn) plan.target = Math.min(plan.target, roadTraffic.turn_mps)

    // Accelerate towards the target and step with the trapezoidal average speed.
    const backing =
      !v.burning &&
      !v.alarm &&
      driver &&
      control.keys.has(actions.back) &&
      !v.turn &&
      !this.committed(v) &&
      v.changingAt === undefined &&
      !v.pull &&
      v.distanceAlong > v.length / 2 + roadTraffic.gap &&
      v.speed === 0
    const old = v.speed
    v.speed += clamp(
      plan.target - v.speed,
      -roadTraffic.braking * dt,
      roadTraffic.acceleration * dt * (driver || v.kind === 'bus' ? 1 : v.style),
    )
    const step = Math.max(0, Math.min(plan.room, ((old + v.speed) * dt) / 2))
    if (step === 0 && plan.room <= 0) v.speed = 0
    v.reverse = backing
      ? Math.min(roadTraffic.reverse_mps, v.reverse + roadTraffic.acceleration * dt)
      : 0
    v.step = step

    // A driven car reverses only while the lane behind is clear.
    if (v.reverse > 0) {
      const behind = this.queues
        .get(lane.key)!
        .find((other) => other.distanceAlong < v.distanceAlong && other.occupies(v.inner))
      const clearance = v.distanceAlong - v.length / 2 - roadTraffic.gap
      const speed = v.reverse
      if (
        !behind ||
        behind.distanceAlong +
          behind.length / 2 +
          behind.speed * roadTraffic.headway_seconds +
          speed * dt <
          clearance
      ) {
        v.step = -Math.min(clearance, speed * dt)
      }
    }
  }

  /** Speed limits on a lane: stops, dwell, the leader, crossing turns, the junction and its light. */
  private planOnLane(v: Motor, driver: boolean, dt: number) {
    const lane = v.lane
    const q = this.queues.get(lane.key)!
    const leader = this.leader(q, v)
    if (v.changingAt !== undefined)
      plan.target = Math.min(
        plan.target,
        Math.sqrt(roadTraffic.braking * roadTraffic.street_lane_change_m),
      )
    const line = lane.length - v.distanceAlong - v.length / 2

    // Pull in at a stop the car serves and start dwelling on arrival.
    const service =
      serves(v, lane) &&
      (v.kind !== 'taxi' || this.foot.loads.get(v)?.length || this.foot.waitingForTaxi(lane.key))
    if (service && !v.served && !driver) {
      const gap = lane.length / 2 - v.distanceAlong
      if (gap < roadTraffic.stop_arrival_tolerance_m) {
        v.stops++
        v.incident =
          v.kind === 'coupe' && fraction(hash(v.id, v.stops), 919) < cityLife.incident_fraction
        v.stopDuration =
          v.kind === 'bus'
            ? this.foot.busDwellSeconds(v)
            : v.incident
              ? cityLife.incident_seconds
              : v.kind === 'coupe'
                ? cityLife.parking_seconds
                : roadTraffic.dwell_seconds
        v.dwell = v.stopDuration
        v.served = true
      } else plan.limit(gap)
    }
    if (v.dwell > 0) {
      // A rescue vehicle nearby shortens an incident.
      if (
        v.incident &&
        q.some(
          (other) =>
            other.kind === 'rescue' &&
            Math.abs(other.distanceAlong - v.distanceAlong) < roadTraffic.minimum_bay_length,
        )
      )
        v.dwell = Math.min(v.dwell, roadTraffic.dwell_seconds)
      if (!this.foot.driverAway(v)) v.dwell = Math.max(0, v.dwell - dt)
      if (!v.dwell) v.incident = false
      plan.target = 0
    }

    if (leader) {
      const gap =
        leader.distanceAlong - v.distanceAlong - (v.length + leader.length) / 2 - roadTraffic.gap
      plan.limit(gap, leader.speed)
      plan.room = Math.min(plan.room, gap)
      // Cautious drivers leave more space. Keep the hard braking limit
      // independent of style, including for vehicles under player control.
      const caution =
        driver || v.kind === 'bus' || v.kind === 'rescue'
          ? 1
          : v.style * MathUtils.lerp(1, roadTraffic.wet_speed_fraction, clamp(this.rain, 0, 1))
      plan.target = Math.min(
        plan.target,
        Math.max(0, (gap * caution) / roadTraffic.headway_seconds),
      )
    }

    // Stop behind cars that are turning out of this lane through the junction.
    const group = this.junctionOwners.get(lane.b.key)
    if (group)
      for (const crossing of group.keys())
        if (crossing.turn && crossing.lane.key === lane.key && crossing.occupies(v.inner))
          plan.limit(
            lane.length -
              v.distanceAlong +
              crossing.distanceAlong -
              (v.length + crossing.length) / 2 -
              roadTraffic.gap,
          )

    if (v.indicator || v.next.span) plan.limit(line, roadTraffic.turn_mps)
    if (
      leader ||
      !this.canEnter(v) ||
      (line >= 0 && !v.emergency && signalAspect(lane.b, lane.direction, this.time) === 'red')
    )
      plan.limit(line)

    // Release the junction behind once the tail has cleared it.
    if (
      v.exit &&
      v.distanceAlong >= Math.min(v.length / 2, Math.max(0, lane.length - approachClearance))
    ) {
      this.releasePreviousJunction(v)
      v.exit = undefined
    }
  }

  /** Speed limits through a junction turn: turning speed and room in the receiving lane. */
  private planInTurn(v: Motor, driver: boolean) {
    const turn = v.turn!
    if (v.indicator || this.express.entries.has(v.next.key))
      plan.target = Math.min(plan.target, roadTraffic.turn_mps)
    const remaining = turn.length - v.distanceAlong
    const tail = this.receiving(v)
    if (tail)
      plan.limit(
        remaining + tail.distanceAlong - (tail.length + v.length) / 2 - roadTraffic.gap,
        tail.speed,
      )
    if (v.next.span) plan.limit(remaining, roadTraffic.turn_mps)
    plan.limit(
      remaining + (serves(v, v.next) && !driver ? v.next.length / 2 : v.next.length - v.length / 2),
    )
  }

  /** Stop short of anyone in or about to step into the car's path. */
  private yieldToPeople(v: Motor, people: Pedestrian[]) {
    const lane = v.lane
    for (const person of people) {
      const x = person.x - v.p.x,
        z = person.z - v.p.z
      if (
        Math.abs(x) > roadTraffic.pedestrian_lookahead_m ||
        Math.abs(z) > roadTraffic.pedestrian_lookahead_m ||
        person.y >= v.roof - 0.1 ||
        person.y < v.p.y - 1
      )
        continue
      const ahead = x * Math.sin(v.yaw) + z * Math.cos(v.yaw)
      if (ahead <= 0) continue
      const side = x * Math.cos(v.yaw) - z * Math.sin(v.yaw)
      const nextSide =
        (person.future.x - v.p.x) * Math.cos(v.yaw) - (person.future.z - v.p.z) * Math.sin(v.yaw)
      const clearance = v.width / 2 + physics.body.radius
      // While pulling in, the instantaneous heading points through the
      // shelter. The path straightens at the bay. Only exclude people
      // who stay wholly beyond that path, including the projected step.
      if (v.pull && !v.turn) {
        const edge = lane.width - roadTraffic.parking_clearance + clearance
        const outside = (pos: { x: number; z: number }) =>
          (pos.z - lane.a.z) * lane.X - (pos.x - lane.a.x) * lane.Z >= edge
        if (outside(person) && outside(person.future)) continue
      }
      // Where will they be when the car arrives?
      const timeToCross = Math.max(0, (ahead - v.length / 2) / Math.max(1, v.speed))
      const projected = MathUtils.lerp(
        side,
        nextSide,
        clamp((timeToCross * roadTraffic.braking) / roadTraffic.speed_mps, 0, 1),
      )
      if (
        Math.abs(side) < clearance ||
        Math.abs(projected) < clearance + roadTraffic.pedestrian_margin_m ||
        side * projected < 0
      )
        plan.limit(ahead - v.length / 2 - roadTraffic.gap)
    }
  }

  /** Apply `v.step`: finish lane changes, enter turns and the next lane, and pull in at stops. */
  private move(v: Motor, dt: number, control?: Controls) {
    const lane = v.lane,
      driver = control?.car === v && control.drive
    v.distanceAlong += v.step
    v.distance += v.step
    if (
      v.changingAt !== undefined &&
      v.distanceAlong >= v.changingAt + roadTraffic.street_lane_change_m
    ) {
      v.inner = !v.inner
      v.changingAt = undefined
      v.requestedInner = undefined
    }
    if (!v.response && this.express.enter(v, !!driver)) {
      this.releasePreviousJunction(v)
      this.releaseJunction(v.lane.b.key, v)
      return
    }
    if (!v.turn && v.distanceAlong >= lane.length) {
      this.releasePreviousJunction(v)
      v.requestedInner = undefined
      v.turn = new Turn(lane, v.next, +v.inner, +v.destinationInner)
      v.distanceAlong -= lane.length
    }
    if (v.turn && v.distanceAlong >= v.turn.length) {
      v.distanceAlong -= v.turn.length
      v.inner = !!v.turn.toInner
      v.turn = undefined
      v.exit = lane.b.key
      if (v.bay === lane.key) v.bay = undefined
      v.lane = v.next
      v.trips++
      v.next = this.nextLane(v)
      v.served = false
    }
    if (!v.turn && serves(v, v.lane) && (!driver || v.pull > 0)) {
      v.pull = pullOver(v.distanceAlong / v.lane.length)
    } else v.pull = Math.max(0, v.pull - dt)
    v.pose()

    // Limit the yaw rate so lane geometry kinks don't snap the body round.
    const delta = Math.atan2(Math.sin(v.yaw - v.lastYaw), Math.cos(v.yaw - v.lastYaw))
    v.yaw =
      v.lastYaw +
      clamp(
        delta,
        -dt * roadTraffic.steer_radians_per_second,
        dt * roadTraffic.steer_radians_per_second,
      )
  }
}
