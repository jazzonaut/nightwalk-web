// Pedestrian population around the eye: streams walkers onto the pavement
// graph, pairs companions, sends drivers on errands from parked cars and
// moves passengers between transit queues and dwelling vehicles.

import type { FallenPedestrian } from './pedestrian-motion.ts'
import { Vector3 } from 'three'

import { dayPhase } from './city-life.ts'
import { cityCombat, scenery, worldgen, roadTraffic, physics, cityLife } from './config.ts'
import { sidewalkTop, walkAt, type Walk } from './crosswalks.ts'
import type { Rider } from './cycles.ts'
import { distance, footways, type WalkEdge, type Waypoint } from './foot-traffic-graph.ts'
import { Nearby } from './foot-traffic-nearby.ts'
import { Walker, type Routine } from './foot-traffic-walker.ts'
import type { Motor } from './motor.ts'
import type { Obstacles } from './obstacles.ts'
import { chunkSize } from './roads.ts'
import { fraction, hash } from './seed.ts'
import { shopPower } from './shop-hours.ts'
import type { Shuttle, StreetStop } from './transit.ts'
import type { World } from './world.ts'

export { footways } from './foot-traffic-graph.ts'
export { Nearby } from './foot-traffic-nearby.ts'
export { safeToCross, Walker } from './foot-traffic-walker.ts'

const { street } = scenery

/** Seat bits that fit exactly in one float instance attribute. */
const seatMaskBits = 24

/** Bus door position along the lane from the vehicle centre, in metres. */
const busDoorAlong = 3.55

/** Taxi rear door position along the lane from the vehicle centre, in metres. */
const taxiDoorAlong = -0.6

/** Clearance radius for a driver's line of sight to a door, in metres. */
const spotClearance = 0.36

/** Throw a RangeError unless the street crowd settings are usable. */
export function validateCrowd(s = street) {
  if (!(
    s.walking_speed > 0 &&
    Number.isFinite(s.browsing_seconds) &&
    s.browsing_seconds > 0 &&
    s.pace_variation >= 0 &&
    s.pace_variation < 1 &&
    s.umbrella_fraction >= 0 &&
    s.phone_fraction >= 0 &&
    s.regular_fraction >= 0 &&
    s.regular_fraction <= 1 &&
    s.phone_fraction + s.umbrella_fraction <= 1 &&
    s.height_variation >= 0 &&
    s.height_variation < 1 &&
    s.build_variation >= 0 &&
    s.build_variation < 1 &&
    s.pedestrian_coats.length > 0 &&
    s.pedestrian_coats.every((c) => /^#[0-9a-f]{6}$/i.test(c)) &&
    s.curb_wait_seconds >= 0 &&
    Number.isFinite(s.walking_speed + s.curb_wait_seconds) &&
    s.pavement_spacing_m >= 2 &&
    s.cycle_spacing_m >= 4 &&
    s.cyclist_density >= 0 &&
    s.cyclist_density <= 2 &&
    Number.isFinite(s.pavement_spacing_m + s.cycle_spacing_m)
  ))
    throw RangeError('Invalid street crowd settings')
}

validateCrowd()

/** A transit rider. Only the lightweight routine is kept while aboard. */
type Passenger = Routine & {
  id: number
  /** Platform ID where the passenger boarded. */
  origin: string
  seat: number
  // Through riders remember the intermediate stop across all ticks of its dwell.
  intermediate?: string | null
}

type Vehicle = Motor | Shuttle

/** One passenger walking between a queue slot and a vehicle door. */
type Exchange = {
  passenger: Passenger
  start: Vector3
  slot: Waypoint
  /** Seconds since the exchange began. */
  elapsed: number
  boarding: boolean
  p: Vector3
  yaw: number
  variant: number
}

/** A driver who left a parked car to visit a door. */
type DriverTrip = {
  walker: Walker
  /** The shared graph entrance, booked while the trip lasts. */
  goal: Waypoint
  /** Private copy of `goal` at the end of the driver's spur. */
  door: Waypoint
}

/** Whether `p` leaves the vehicle at the platform `key`. */
const getsOffAt = (p: Passenger, key: string) => p.origin !== key && p.intermediate !== key

/** The streamed pedestrian population and its interactions with traffic and transit. */
export class FootTraffic {
  /** Fallen people keep a pose, never a reference to the pedestrian graph. */
  readonly fallen: FallenPedestrian[] = []

  /** Remove an incapacitated pedestrian from navigation, queues and driver errands. */
  knockDown(w: Walker) {
    const index = this.walkers.indexOf(w)
    if (index < 0) return
    this.walkers.splice(index, 1)
    const goal = w.path[0] ?? w.from
    if (goal.visit || goal.platform) goal.booked = false
    if (w.from.door) w.from.opening = 0
    if (w.car) {
      const trip = this.drivers.get(w.car)
      if (trip) {
        trip.goal.booked = false
        trip.goal.opening = 0
        this.drivers.delete(w.car)
        w.car.dwell = 0
      }
    }
    this.fallen.push({
      id: w.id,
      p: (w.threshold ?? w.p).clone(),
      yaw: w.yaw,
      variant: w.variant,
      elapsed: 0,
    })
    return this.fallen.at(-1)!
  }

  /** Freeze a crossing at its current pose, in world metres and simulation seconds. */
  knockDownCrossing(crossing: Walk, time: number) {
    if (this.crossingDown(crossing)) return
    const pose = walkAt(crossing, time)
    this.fallen.push({
      crossing,
      p: new Vector3().copy(pose),
      yaw: pose.yaw,
      variant: crossing.offset,
      elapsed: 0,
    })
    return this.fallen.at(-1)!
  }

  /** Crossings are regenerated during streaming, so compare their fixed centres. */
  crossingDown(w: Walk) {
    return (
      this.fallen.length > 0 &&
      this.fallen.some((f) => f.crossing?.x === w.x && f.crossing.z === w.z)
    )
  }

  /** Nearby pedestrians break off conversations and run along walkable routes. */
  startle(point: Vector3, time: number, rain: number) {
    for (const w of this.walkers)
      if (!w.indoors && w.p.distanceToSquared(point) < cityCombat.crowd_alarm_radius_m ** 2)
        w.flee(point, time, rain)
  }

  walkers: Walker[] = []
  /** Waypoints with a door that a parked driver may visit. */
  entrances: Waypoint[] = []
  /** Queue slots per platform ID. Slot 0 is reserved for alighting. */
  queues = new Map<string, Waypoint[]>()
  /** Passengers aboard each vehicle. */
  loads = new Map<Vehicle, Passenger[]>()
  /** The passenger currently boarding or alighting each vehicle. */
  exchanges = new Map<Vehicle, Exchange>()
  /** Running totals, for tests and statistics. */
  boarded = 0
  alighted = 0

  private drivers = new Map<Motor, DriverTrip>()
  /** Most recently seen routines, keyed by walker ID, oldest first. */
  private memory = new Map<number, Routine & { lastRide: number }>()
  // Retain only identities outside the walking graph. A later inbound
  // service on the same line can bring a resident back after a round trip.
  private away = new Map<number, { passenger: Passenger; due: number }>()
  private door = new Vector3()
  private neighbours = new Nearby<Walker>()
  private bikes = new Nearby<Rider>()
  private alerts: Motor[] = []
  /** Eye position at the last graph rebuild. Infinite until the first stream. */
  private anchor = new Vector3(Infinity, 0, Infinity)
  /** Settings used for the current graph, to detect live changes. */
  private chance = -1
  private spacing = 0
  private obstacles?: Obstacles

  /** Whether the driver of `v` is currently out of the car. */
  driverAway(v: Motor) {
    return this.drivers.has(v)
  }

  /** Whether `p` lies inside the detailed pedestrian area. */
  covers(p: { x: number; z: number }) {
    return distance(this.anchor, p) < scenery.visibility.model_end + chunkSize
  }

  /**
   * Bit mask of occupied seats in `v`, for rendering. One float instance
   * attribute carries 24 exact bits. Larger custom capacities still count
   * everyone in the simulation.
   */
  seatMask(v: Vehicle) {
    const load = this.loads.get(v)
    if (!load) return 0
    let mask = 0
    for (const p of load) if (p.seat < seatMaskBits) mask |= 1 << p.seat
    return mask
  }

  /** Bus dwell time in seconds, long enough for everyone queuing or getting off. */
  busDwellSeconds(v: Motor) {
    const id = v.coach + '/' + v.lane.key
    let queue = 0
    for (const w of this.walkers) if (!w.next && w.from.platform?.id === id) queue++
    const load = this.loads.get(v)
    let exiting = 0
    if (load)
      for (const p of load)
        if (p.origin !== id && p.intermediate !== null && p.intermediate !== id) exiting++
    const count = exiting + queue
    return Math.max(
      roadTraffic.dwell_seconds,
      2 * scenery.fleet.door_seconds + count * cityLife.exchange_seconds,
    )
  }

  /** Whether someone is queuing at the taxi rank on `lane`. */
  waitingForTaxi(lane: string) {
    const id = 'taxi/' + lane
    if (!this.queues.has(id)) return false
    for (const w of this.walkers) if (w.from.platform?.id === id && !w.next) return true
    return false
  }

  /**
   * Rebuild the pavement graph when the eye has moved half a chunk or the
   * crowd settings changed, carrying walkers, bookings and exchanges over.
   */
  stream(
    eye: Vector3,
    obstacles?: Obstacles,
    platforms: StreetStop[] = [],
    world?: World,
    time = 0,
    rain = 0,
  ) {
    this.obstacles = obstacles
    const radius = scenery.visibility.model_end + chunkSize
    if (
      this.chance === street.pedestrian_chance &&
      this.spacing === street.pavement_spacing_m &&
      distance(this.anchor, eye) < chunkSize / 2
    )
      return
    validateCrowd()
    this.chance = street.pedestrian_chance
    this.spacing = street.pavement_spacing_m
    const opening = !Number.isFinite(this.anchor.x)
    this.anchor.copy(eye)

    const { points, homes, queues } = footways(eye, radius, obstacles, platforms, world)
    this.queues = queues
    this.entrances = [...points.values()].filter((p) => p.door)
    for (const trip of this.drivers.values()) {
      const mapped = points.get(trip.goal.id)
      if (mapped) {
        trip.goal = mapped
        mapped.booked = true
      }
    }

    // A move removes distant residents from local demand. Their
    // lightweight routine remains available for a later visit.
    for (const id of this.away.keys()) {
      if (homes.has(id)) homes.delete(id)
      else this.away.delete(id)
    }
    for (const load of this.loads.values()) for (const p of load) homes.delete(p.id)
    for (const [v, e] of this.exchanges) {
      homes.delete(e.passenger.id)
      const slot = points.get(e.slot.id)
      if (slot) {
        slot.booked = true
        e.slot = slot
      } else this.exchanges.delete(v)
    }

    for (let i = this.fallen.length - 1; i >= 0; i--) {
      const body = this.fallen[i]
      if (distance(body.p, eye) > radius + chunkSize) this.fallen.splice(i, 1)
      else if (body.id !== undefined) homes.delete(body.id)
    }
    const old = this.walkers
    this.walkers = this.walkers.filter((w) =>
      this.remapWalker(w, points, homes, eye, radius + chunkSize),
    )
    const kept = new Set(this.walkers)
    for (const w of old) if (!kept.has(w)) this.remember(w, w.lastRide)

    for (const [id, home] of homes) {
      if (home.edges.length < 2) continue
      const saved = this.memory.get(id)
      const person = new Walker(id, home, time, rain, saved, saved?.lastRide)
      if (person.next) this.walkers.push(person)
    }
    if (opening) this.seedFirstQueues(time)
  }

  /** Advance every walker, driver errand and passenger exchange by `dt` seconds. */
  tick(
    dt: number,
    time: number,
    traffic: readonly Motor[],
    player?: Vector3,
    riders: readonly Rider[] = [],
    rain = 0,
    shuttles: readonly Shuttle[] = [],
    cityTime = time,
  ) {
    for (const body of this.fallen)
      body.elapsed = Math.min(cityCombat.pedestrian_fall_s, body.elapsed + dt)
    this.releaseDrivers(traffic)
    this.dispatchDrivers(traffic, cityTime, rain, player)
    this.serviceStops(dt, cityTime, rain, traffic, shuttles)

    const alerts = this.alerts
    alerts.length = 0
    for (const v of traffic) if (v.honking || v.kind === 'rescue') alerts.push(v)

    this.neighbours.clear()
    this.bikes.clear()
    for (const w of this.walkers) if (!w.indoors) this.neighbours.add(w.p.x, w.p.z, w)
    for (const r of riders) this.bikes.add(r.x, r.z, r)

    for (const w of this.walkers) {
      const near = this.neighbours.around(w.p)
      this.updateCompanion(w, near)
      w.tick(
        dt,
        time,
        traffic,
        near,
        player,
        this.obstacles,
        this.bikes.around(w.p),
        rain,
        cityTime,
        alerts,
      )
    }
  }

  /**
   * Map a walker onto a rebuilt graph. Returns false to drop it. Keeps
   * as much of its route as still connects, and books its destination.
   */
  private remapWalker(
    w: Walker,
    points: Map<string, Waypoint>,
    homes: Map<number, Waypoint>,
    eye: Vector3,
    keepRadius: number,
  ) {
    if (w.car) return true
    if (distance(w.p, eye) > keepRadius || fraction(w.id, 77) >= this.chance) return false
    const from = points.get(w.from.id),
      next = w.next && points.get(w.next.id)
    if (!from || (w.next && !next)) return false
    if (w.visitDuration) {
      if (!from.door) return false
      from.opening = w.from.opening
    }
    w.from = from
    const mapped: Waypoint[] = []
    let last = from
    for (let i = w.path.length - 1; i >= 0; i--) {
      const p = points.get(w.path[i].id)
      if (!p || !last.edges.some((e) => e.to === p)) break
      mapped.push(p)
      last = p
    }
    w.path = mapped.reverse()
    if (next && w.next !== next) return false
    w.previous = w.previous && points.get(w.previous.id)
    const goal = w.path[0] ?? from
    if (goal.visit) goal.booked = true
    homes.delete(w.id)
    return true
  }

  /**
   * The first departure is already at the kerb. Start the closest
   * traveller assigned to each scheduled stop there, once per city.
   */
  private seedFirstQueues(time: number) {
    const waiting = new Map<string, Walker>()
    for (const w of this.walkers) {
      const goal = w.path[0]
      const stop = goal?.platform
      if (!stop || stop.line === 'taxi') continue
      const closest = waiting.get(stop.id)
      if (!closest || distance(w.p, goal) < distance(closest.p, closest.path[0]))
        waiting.set(stop.id, w)
    }
    for (const w of waiting.values()) {
      w.from = w.path[0]
      w.path = []
      w.p.set(w.from.x, sidewalkTop, w.from.z)
      w.yaw = w.heading
      w.arrived = time
      w.rest = roadTraffic.bus_interval_seconds * cityLife.patience_intervals
    }
  }

  /** Pair walkers heading the same way and start chats between acquaintances. */
  private updateCompanion(w: Walker, near: Walker[]) {
    if (w.alarm) return
    if (w.indoors || w.visitDuration || w.car) w.companion = undefined
    if (w.companion !== undefined && !containsId(near, w.companion)) w.companion = undefined
    if (
      w.companion === undefined &&
      !w.car &&
      w.next &&
      fraction(hash(w.id, 842), 31) < cityLife.pair_fraction
    ) {
      const friend = findWalkingPartner(w, near)
      if (friend) {
        w.companion = friend.id
        friend.companion = w.id
      }
    }
    // Acquaintances pause off the crossings, never while rushing to a stop.
    if (
      !w.car &&
      w.companion === undefined &&
      w.next &&
      !w.edge?.cross &&
      !w.from.visit &&
      !w.next.visit &&
      !w.path[0].platform &&
      w.trips !== w.lastChat &&
      fraction(hash(w.id, w.trips), 361) < cityLife.conversation_fraction
    ) {
      const friend = this.findChatPartner(w, near)
      if (friend) {
        w.companion = friend.id
        friend.companion = w.id
        w.lastChat = w.trips
        friend.lastChat = friend.trips
        w.conversation = friend.conversation = cityLife.conversation_seconds
      }
    }
  }

  /** A free walker at conversational distance with a clear line of sight. */
  private findChatPartner(w: Walker, near: Walker[]) {
    for (const q of near)
      if (
        q !== w &&
        !q.car &&
        q.companion === undefined &&
        q.next &&
        !q.edge?.cross &&
        !q.from.visit &&
        !q.next.visit &&
        !q.path[0].platform &&
        q.lastChat !== q.trips &&
        distance(q.p, w.p) > 0.9 &&
        distance(q.p, w.p) < 1.6 &&
        !this.obstacles?.hit(w.p, q.p, 0.3)
      )
        return q
    return undefined
  }

  /** End driver trips whose car has left, was taken over or whose driver is back aboard. */
  private releaseDrivers(traffic: readonly Motor[]) {
    for (const [v, trip] of this.drivers) {
      const { walker: w, goal, door } = trip
      goal.opening = door.opening
      if (
        v.dwell &&
        !v.free &&
        traffic.includes(v) &&
        this.covers(v.p) &&
        !(w.returning && !w.next && w.boardingTime >= cityLife.exchange_seconds)
      )
        continue
      goal.booked = false
      goal.opening = 0
      this.drivers.delete(v)
      const index = this.walkers.indexOf(w)
      if (index >= 0) this.walkers.splice(index, 1)
      if (v.dwell && !v.free) v.dwell = Math.min(v.dwell, scenery.fleet.door_seconds)
    }
  }

  /** Send the driver of each newly parked coupe or van to a nearby door. */
  private dispatchDrivers(traffic: readonly Motor[], time: number, rain: number, player?: Vector3) {
    if (!this.entrances.length) return
    for (const v of traffic) {
      if (
        !v.dwell ||
        v.free ||
        v.incident ||
        (v.kind !== 'coupe' && v.kind !== 'van') ||
        v.speed > roadTraffic.stopped_mps ||
        v.dwell <= scenery.fleet.door_seconds ||
        v.stopDuration - v.dwell < scenery.fleet.door_seconds ||
        this.drivers.has(v) ||
        !this.covers(v.p) ||
        !v.lane.X ||
        v.inner ||
        v.pull < 0.9
      )
        continue
      const side = v.lane.X
      const start: Waypoint = {
        x: v.p.x,
        z: v.p.z + side * (roadTraffic.parking_clearance + physics.body.radius),
        id: 'car/' + v.id,
        edges: [],
      }
      if (
        (player && distance(player, start) < 1) ||
        this.walkers.some((w) => !w.indoors && distance(w.p, start) < 0.85)
      )
        continue
      const goal = this.driverGoal(v, start, side, time)
      if (!goal) continue
      // A private, reversible spur never introduces a shortcut into the shared graph.
      const door = { ...goal, edges: [] as WalkEdge[] },
        length = distance(start, door)
      start.edges.push({ to: door, length })
      door.edges.push({ to: start, length })
      const walker = new Walker(-1 - v.id, start, time, rain, undefined, -Infinity, v)
      goal.booked = true
      this.walkers.push(walker)
      this.drivers.set(v, { walker, goal, door })
    }
  }

  /** The closest free, open entrance on the kerb side within walking range of `start`. */
  private driverGoal(v: Motor, start: Waypoint, side: number, time: number) {
    let best: Waypoint | undefined,
      bestCost = Infinity
    for (const p of this.entrances) {
      if (
        p.booked ||
        Math.cos(p.face!) * side < 0.9 ||
        (p.z - start.z) * side <= 0 ||
        (p.z - start.z) * side > worldgen.roads.sidewalk_width ||
        (p.venue === 'shop' && shopPower(p.closure!, dayPhase(time)) < 0.1)
      )
        continue
      const d = distance(start, p)
      // Couriers prefer shops and offices to houses.
      const cost = d * (v.kind === 'van' && p.venue === 'home' ? 2 : 1)
      if (
        d > cityLife.driver_walk_m ||
        cost >= bestCost ||
        this.obstacles?.hit(start, p, spotClearance)
      )
        continue
      best = p
      bestCost = cost
    }
    return best
  }

  /** Board and alight passengers at every dwelling bus, taxi and shuttle. */
  private serviceStops(
    dt: number,
    time: number,
    rain: number,
    traffic: readonly Motor[],
    shuttles: readonly Shuttle[],
  ) {
    const door = this.door
    for (const v of traffic)
      if ((v.kind === 'bus' || v.kind === 'taxi') && v.dwell && !v.free) {
        const { X, Z } = v.lane
        door.copy(v.p)
        const along = v.kind === 'bus' ? busDoorAlong : taxiDoorAlong
        door.x += along * X - (v.width / 2) * Z
        door.z += along * Z + (v.width / 2) * X
        const key = (v.kind === 'bus' ? v.coach + '/' : 'taxi/') + v.lane.key
        this.service(v, key, v.dwell, door, time, rain, dt)
      }
    for (const v of shuttles)
      if (v.at) {
        door.copy(v.at.p)
        // Continue past the threshold so the last step is behind the door frame.
        door.z += v.width / 2 - physics.body.radius
        door.y = sidewalkTop + worldgen.roads.curb_height
        this.service(v, v.at.id, roadTraffic.dwell_seconds - v.clock, door, time, rain, dt)
      }

    // Abandon exchanges and loads of vehicles that left or stopped dwelling.
    for (const [v, e] of this.exchanges)
      if (
        'shuttle' in v ? !v.at || !shuttles.includes(v) : !v.dwell || v.free || !traffic.includes(v)
      ) {
        this.exchanges.delete(v)
        e.slot.booked = false
        this.remember(e.passenger, time)
      }
    for (const [v, load] of this.loads)
      if ('shuttle' in v ? !shuttles.includes(v) : v.free || !traffic.includes(v)) {
        for (const p of load) this.leave(p, time)
        this.loads.delete(v)
      }
  }

  /**
   * Run one exchange step for vehicle `v` dwelling at platform `key`, with
   * `left` seconds of dwell remaining and its door at `door`.
   */
  private service(
    v: Vehicle,
    key: string,
    left: number,
    door: Vector3,
    time: number,
    rain: number,
    dt: number,
  ) {
    if (left <= 0) return
    const slots = this.queues.get(key)
    const load = this.loads.get(v) ?? []
    for (const p of load) if (p.origin !== key && p.intermediate === null) p.intermediate = key
    if (!slots) {
      // Beyond detailed pavements end the trip statistically at the next stop.
      for (let i = load.length - 1; i >= 0; i--)
        if (getsOffAt(load[i], key)) this.leave(load.splice(i, 1)[0], time)
      if (!load.length) this.loads.delete(v)
      return
    }
    let exchange = this.exchanges.get(v)
    if (!exchange) {
      exchange = this.beginExchange(v, key, left, door, load, slots, time)
      if (!exchange) return
      this.exchanges.set(v, exchange)
    }

    exchange.elapsed += dt
    const f = Math.min(1, exchange.elapsed / cityLife.exchange_seconds)
    exchange.p.copy(exchange.start).lerp(door, exchange.boarding ? f : 1 - f)
    exchange.yaw =
      Math.atan2(door.x - exchange.start.x, door.z - exchange.start.z) +
      (exchange.boarding ? 0 : Math.PI)
    if (f < 1) return
    this.exchanges.delete(v)
    if (exchange.boarding) {
      exchange.slot.booked = false
      load.push(exchange.passenger)
      this.loads.set(v, load)
      this.boarded++
    } else {
      const w = new Walker(
        exchange.passenger.id,
        exchange.slot,
        time,
        rain,
        exchange.passenger,
        time,
      )
      exchange.slot.booked = true
      this.walkers.push(w)
      this.alighted++
    }
  }

  /**
   * Start the next exchange if the dwell has time for it. Alighting comes
   * first and needs a clear exit slot. Otherwise a returning resident may
   * step off an empty vehicle, or the longest-waiting walker boards.
   */
  private beginExchange(
    v: Vehicle,
    key: string,
    left: number,
    door: Vector3,
    load: Passenger[],
    slots: Waypoint[],
    time: number,
  ): Exchange | undefined {
    const duration = 'shuttle' in v ? roadTraffic.dwell_seconds : v.stopDuration
    if (
      left > duration - scenery.fleet.door_seconds ||
      left < cityLife.exchange_seconds + scenery.fleet.door_seconds
    )
      return
    let out = -1
    for (let i = 0; i < load.length; i++)
      if (getsOffAt(load[i], key)) {
        out = i
        break
      }
    const slot = slots[0]
    const available = !this.walkers.some((w) => distance(w.p, slot) < 0.75)
    if (out >= 0 && !available) return
    const passenger =
      out >= 0
        ? load.splice(out, 1)[0]
        : available && !load.length
          ? this.returningPassenger(key, time)
          : undefined
    if (passenger)
      return {
        passenger,
        slot,
        elapsed: 0,
        boarding: false,
        start: new Vector3(slot.x, sidewalkTop, slot.z),
        p: door.clone(),
        yaw: 0,
        variant: fraction(hash(passenger.id, 741), 41),
      }

    const capacity =
      'shuttle' in v ? cityLife.shuttle_capacity : v.kind === 'taxi' ? 1 : cityLife.bus_capacity
    if (load.length >= capacity) return
    let first: Walker | undefined
    for (const w of this.walkers)
      if (!w.next && w.from.platform?.id === key && (!first || w.arrived < first.arrived)) first = w
    if (!first) return
    this.walkers.splice(this.walkers.indexOf(first), 1)
    const { id, trips, variant } = first
    let seat = hash(id, trips) % capacity
    while (load.some((p) => p.seat === seat)) seat = (seat + 1) % capacity
    // Commuters and shift workers ride the N07 through one stop and get off at the next.
    const through =
      key.startsWith('N07/') && (first.role === 'commuter' || first.role === 'shift worker')
    return {
      passenger: {
        id,
        trips,
        home: first.home,
        workplace: first.workplace,
        origin: key,
        seat,
        intermediate: through ? null : undefined,
      },
      slot: first.from,
      elapsed: 0,
      boarding: true,
      start: first.p.clone(),
      p: first.p.clone(),
      yaw: first.yaw,
      variant,
    }
  }

  /** Record a passenger leaving the streamed area, due back after one service interval. */
  private leave(p: Passenger, time: number) {
    this.remember(p, time)
    const interval = p.origin.startsWith('A02/')
      ? roadTraffic.shuttle_interval_seconds
      : roadTraffic.bus_interval_seconds
    this.away.set(p.id, { passenger: p, due: time + interval })
    if (this.away.size > cityLife.memory_size) this.away.delete(this.away.keys().next().value!)
  }

  /** Take back a passenger who left from the same line and is now due. */
  private returningPassenger(key: string, time: number) {
    if (!this.away.size) return
    const line = key.slice(0, key.indexOf('/') + 1)
    for (const [id, { passenger, due }] of this.away) {
      if (time < due || !passenger.origin.startsWith(line)) continue
      this.away.delete(id)
      return passenger
    }
  }

  /** Store a routine as the most recent entry, evicting the oldest beyond the memory size. */
  private remember({ id, trips, home, workplace }: Routine & { id: number }, lastRide: number) {
    this.memory.delete(id)
    this.memory.set(id, { trips, home, workplace, lastRide })
    if (this.memory.size > cityLife.memory_size)
      this.memory.delete(this.memory.keys().next().value!)
  }
}

function containsId(list: readonly Walker[], id: number) {
  for (const q of list) if (q.id === id) return true
  return false
}

/** An unpaired walker on the same edge within companion distance. */
function findWalkingPartner(w: Walker, near: Walker[]) {
  for (const q of near)
    if (
      q !== w &&
      !q.car &&
      q.companion === undefined &&
      q.next === w.next &&
      q.from === w.from &&
      distance(q.p, w.p) < cityLife.companion_gap_m
    )
      return q
  return undefined
}
