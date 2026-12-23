// A single road vehicle: its build, lane position, route choice, stop service
// and damage, plus the seeded rules that pick which build fills a lane slot.

import { Vector3 as V, MathUtils } from 'three'

import { roadTraffic, cityLife, cityCombat, worldgen } from './config.ts'
import type { FreeDrive } from './driving.ts'
import type { Journey } from './express-traffic.ts'
import { Lane, Network, Turn, roadHeight } from './lanes.ts'
import { hash, Rng, fraction } from './seed.ts'
import { type Coach } from './crosstown.ts'
import { busStop } from './transit.ts'
import { touchesChannel } from './waterways.ts'

const { smoothstep } = MathUtils

/** A fleet build name: a key of `roadTraffic.fleet`, which holds [length, width, height] in m. */
export type Kind = keyof typeof roadTraffic.fleet

/** Custom builds the player can cycle through, in garage order. */
export const garage = ['drift', 'superbike', 'lowrider', 'rocket', 'monster', 'monowheel'] as const

/** Whether `kind` is one of the custom garage builds. */
export function isGarageVehicle(kind: Kind): kind is (typeof garage)[number] {
  return garage.some((entry) => entry === kind)
}

/** The car a player sits on and whether they drive it, with their held keys. */
export type Controls = { car: Motor; keys: Set<string>; drive: boolean }

/** Scratch points for the axle samples in {@link Motor.pose}. */
const front = new V(),
  back = new V(),
  up = new V(0, 1, 0)

/**
 * Kerbward pull from 0 to 1 at fraction `f` along a serviced lane. A short
 * straight section at the centre lets doors meet the kerb.
 */
export function pullOver(f: number) {
  return (
    smoothstep(f, 0, roadTraffic.pull_in_fraction) *
    (1 - smoothstep(f, 1 - roadTraffic.pull_in_fraction, 1))
  )
}

/** Whether taxis and vans may stop on this westbound avenue link (seeded per lane). */
export function serviceLane(lane: Lane) {
  return (
    lane.major &&
    lane.length >= roadTraffic.minimum_bay_length &&
    lane.direction === 2 &&
    !lane.coach &&
    new Rng(hash(lane.seed, 141)).double() < roadTraffic.service_chance &&
    !touchesChannel(
      lane.a.x - lane.width,
      lane.a.z - lane.width,
      lane.a.x + lane.width,
      lane.a.z + lane.width,
    )
  )
}

/** Whether `v` stops at the middle of `lane`: a bus stop, its assigned bay or a service kerb. */
export function serves(v: Motor, lane: Lane) {
  return v.kind === 'bus'
    ? busStop(lane) && (lane.coach ?? 'N07') === v.coach
    : v.bay === lane.key || ((v.kind === 'taxi' || v.kind === 'van') && serviceLane(lane))
}

/**
 * The build for a private car slot, drawn from `seed`. Only private car
 * slots are eligible for garage builds, which keeps service vehicles and
 * scheduled routes intact. Monster trucks stay on avenues.
 */
export function privateCar(seed: number, major: boolean): Kind {
  const roll = fraction(seed, 290)
  for (const kind of garage) {
    if (roll < roadTraffic.spawn_cutoffs.garage[kind])
      return kind === 'monster' && !major ? 'coupe' : kind
  }
  return 'coupe'
}

/** Seeded stock build for a new car on `lane`. Draws exactly one number from `rng`. */
export function laneVehicleKind(lane: Lane, rng: Rng): Kind {
  const roll = rng.double()
  const mix = roadTraffic.spawn_cutoffs,
    { minor, major } = mix
  if (!lane.major)
    return roll < minor.bike
      ? 'bike'
      : roll < minor.van
        ? 'van'
        : roll < minor.sweeper
          ? 'sweeper'
          : 'coupe'
  const quayRange = roadTraffic.quay_range_m
  const quay = touchesChannel(
    lane.a.x - quayRange,
    lane.a.z - quayRange,
    lane.a.x + quayRange,
    lane.a.z + quayRange,
  )
  if (roll < major.rescue) return 'rescue'
  // Quays give freight first claim on part of the usual van and bike mix.
  if (roll < (quay ? mix.quay_freight : major.freight)) return 'freight'
  if (roll < major.van) return 'van'
  if (roll < major.bike) return 'bike'
  return roll < (lane.direction % 2 ? mix.north_south_taxi : mix.east_west_taxi) ? 'taxi' : 'coupe'
}

/**
 * A road vehicle. On the street it follows `lane` at distance `s` metres,
 * then a `turn` onto `next`. On the motorway it follows a `journey` instead,
 * and under manual control its `free` chassis takes over.
 */
export class Motor {
  /** Public route and north-west corner of its circuit in metres. */
  coach: Coach = 'N07'
  loopWest = 0
  loopNorth = 0
  id: number
  kind: Kind

  /** Body size in metres, from the fleet table. */
  length: number
  width: number
  height: number

  get emergency() {
    return this.kind === 'rescue'
  }

  lane!: Lane
  next!: Lane
  turn?: Turn

  /** Motorway progress, while on the motorway network. */
  journey?: Journey

  /** Manual chassis, while the player drives freely. */
  free?: FreeDrive

  /** Distance in metres along the current lane, turn or motorway edge. */
  distanceAlong: number

  p = new V()
  prev = new V()

  /** Heading in radians; 0 faces +z. */
  yaw = 0
  lastYaw = 0
  pitch = 0

  /** Reversing speed in m/s for a driven lane car. */
  reverse = 0

  /** Forward speed in m/s. */
  speed = 0

  /** Signed distance in metres moved this tick. */
  step = 0

  /** Odometer in metres. */
  distance = 0

  brake = false

  /**
   * Inner is the lane next to the centre line. During a manoeuvre the
   * vehicle reserves both lanes until it reaches the new centre line.
   */
  inner = false

  /** Lane position `s` where the current lane change began. */
  changingAt?: number

  /** Lane the driving player asked to move to. */
  requestedInner?: boolean

  /** The player asked to take the next motorway entrance or ramp. */
  motorwayRequested = false

  /** Kerbward offset from 0 to 1 while pulling in to a stop. */
  pull = 0

  parked = false

  /** The stop on the current lane has already been served. */
  served = false

  /** Seconds left standing at a stop. */
  dwell = 0

  /** Length in seconds of the current stop. */
  stopDuration = roadTraffic.dwell_seconds

  /** Number of stops made. */
  stops = 0

  /** Planned lane keys to the destination, last step at the end. */
  itinerary: string[] = []

  /** Lane key of the planned destination. */
  destination?: string

  /** Lane key of the parking bay this car is heading for. */
  bay?: string

  /** Stopped with hazard lights, waiting for a rescue vehicle. */
  incident = false

  /** Reason shown in the status while waiting. */
  delay = 'yielding'

  /** Time in seconds before which a blocked car may not replan. */
  nextRetry = 0

  /** Seconds spent below walking pace. */
  waiting = 0

  /** Carries a collectable parcel. */
  cargo: boolean

  /** Junctions passed, used to seed route choices. */
  trips = 0

  /** Key of the junction just left, released once the car is clear of it. */
  exit?: string

  /** Overall damage from 0 to 1, reducing engine power. */
  damage = 0
  /** Time in seconds spent burning at full damage. More hits never reset it. */
  burn = 0
  get burning() {
    return this.damage >= 1
  }
  get destroyed() {
    return this.burn >= roadTraffic.driving.burn_s
  }
  /** Reserve the final percentage point for ignition. */
  get damagePercent() {
    return this.burning ? 100 : Math.min(99, Math.round(this.damage * 100))
  }

  /** Remaining simulation seconds of emergency braking and hazard lights. */
  alarm = 0

  /** Panel facing a local point in metres, accounting for long vehicle bodies. */
  panel({ x, z }: V) {
    return Math.abs(x / this.width) > Math.abs(z / this.length) ? (x > 0 ? 3 : 2) : z > 0 ? 0 : 1
  }

  /** Rifle and blast impacts dent the facing panel by a fraction of total durability. */
  strike(zone: number, damage = cityCombat.vehicle_damage_fraction) {
    this.dent(damage, zone)
    this.alarm = cityCombat.vehicle_alarm_s
    this.brake = true
  }

  /** Speed limit in m/s after a strike. Damaged vehicles limp clear of junctions. */
  safeSpeed(speed: number) {
    return this.burning || this.alarm > 0
      ? 0
      : speed * MathUtils.lerp(1, roadTraffic.driving.limp_power, this.damage)
  }

  /** Local front, rear, right (-x) and left (+x) crush from 0 to 1, retained across driver changes. */
  dents = [0, 0, 0, 0]

  /** The stock build before the player cycled garage builds. */
  private original?: Kind

  /** Build a car on `lane` at `s` metres, or one starting a motorway `journey`. */
  constructor(id: number, kind: Kind, lane: Lane | Journey, s: number, network: Network) {
    this.id = id
    this.kind = kind
    this.distanceAlong = s
    ;[this.length, this.width, this.height] = roadTraffic.fleet[kind]
    this.cargo = kind === 'van' || kind === 'freight'
    // Express journeys acquire their surface lane at the exit.
    if ('edge' in lane) {
      this.journey = lane
      return
    }
    this.lane = lane
    if (kind === 'bus' && lane.corridor) this.coach = lane.corridor
    else if (kind === 'bus' && lane.coach === 'C01') {
      this.coach = lane.coach
      const block = worldgen.roads.major_spacing
      this.loopWest = Math.floor(lane.b.x / block) * block
      this.loopNorth = lane.a.z - block
    }
    this.next = this.route(network)
    this.inner = lane.major && !lane.X && kind !== 'bus'
    this.pose()
    this.prev.copy(this.p)
    this.lastYaw = this.yaw
  }

  /** Two-wheeled builds balance on a single track. */
  get singleTrack() {
    return this.kind === 'bike' || this.kind === 'superbike' || this.kind === 'monowheel'
  }

  get heavy() {
    return this.kind === 'bus' || this.kind === 'freight' || this.kind === 'monster'
  }

  /** Turn signal: 0 none or straight, 1 right, 3 left. On the motorway, 1 signals a ramp. */
  get indicator() {
    if (this.free) return 0
    if (this.journey) return this.motorwayRequested ? 1 : 0
    return (this.next.direction + 4 - this.lane.direction) % 4
  }

  /** Height of the walkable roof in metres. */
  get roof() {
    return this.p.y + this.height + (this.free?.bodyLift ?? 0)
  }

  /** Whether the car should be in the inner lane when it enters `next`. */
  get destinationInner(): boolean {
    if (this.turn) return !!this.turn.toInner
    if (!this.next.major || this.kind === 'bus' || serves(this, this.next)) return false
    if (this.next.direction === this.lane.direction) return this.inner
    return this.indicator === 3
  }

  /** Briefly sound the horn after waiting five seconds, for one car in five. */
  get honking() {
    if (this.alarm > 0 && !this.parked) return true
    return (
      this.waiting > 5 &&
      this.waiting < 6 &&
      this.id % 5 === 0 &&
      this.delay !== 'waiting at lights'
    )
  }

  /** Seeded driver temperament from 1 down to 1 - `driver_variation`; lower is more cautious. */
  get style() {
    return 1 - cityLife.driver_variation * fraction(hash(this.id, 758), 271)
  }

  /** Short description of what the car is doing. */
  get status() {
    if (this.free) return 'manual'
    if (this.parked) return 'parked'
    if (this.incident) return 'hazards'
    if (this.dwell)
      return this.kind === 'van' ? 'unloading' : this.kind === 'coupe' ? 'parked' : 'boarding'
    if (this.turn) return 'turning'
    if (this.waiting) return this.delay
    return this.brake ? 'braking' : 'driving'
  }

  /** Switch to the next garage build, returning to the stock build after the last. Buses stay buses. */
  cycleGarage() {
    if (this.kind === 'bus') return
    this.original ??= this.kind
    const index = garage.findIndex((kind) => kind === this.kind)
    this.kind = garage.at(index + 1) ?? (isGarageVehicle(this.original) ? garage[0] : this.original)
    ;[this.length, this.width, this.height] = roadTraffic.fleet[this.kind]
    this.free?.resize(this)
    // Boarding already collected any delivery. A preview must not refill it.
    this.cargo = false
  }

  /**
   * Record an impact at `speed` m/s on dent `zone`. Damage grows with the
   * kinetic energy above the damage threshold, reaching 1 at the wreck speed.
   */
  hit(speed: number, zone: number) {
    const { damage_start_mps: start, wreck_mps: end } = roadTraffic.driving
    if (speed <= start) return
    const loss = (speed * speed - start * start) / (end * end - start * start)
    this.dent(loss, zone)
  }

  private dent(loss: number, zone: number) {
    this.damage = Math.min(1, this.damage + loss)
    this.dents[zone] = Math.min(1, this.dents[zone] + loss)
  }

  /** Whether the car occupies the inner (or outer) lane, counting both during a lane change. */
  occupies(inner: boolean) {
    return this.inner === inner || this.changingAt !== undefined
  }

  /** Seeded choice of the next lane at the junction ahead. Buses go straight whenever they can. */
  route(network: Network) {
    if (this.kind === 'bus' && (this.coach === 'M05' || this.coach === 'X09')) {
      const straight = network.lane(this.lane.b, this.lane.direction)
      if (straight?.corridor === this.coach) return straight
      // Only a major junction can end a surveyed corridor.
      return network.lane(this.lane.b, (this.lane.direction + 2) % 4)!
    }
    const choices = network.exits(this.lane, this.heavy)
    const rng = new Rng(hash(this.id, this.lane.seed, this.trips))
    if (this.coach === 'C01' && this.lane.b.signal) {
      const right = choices.find((l) => l.direction === (this.lane.direction + 1) % 4)
      if (right) return right
    }
    const straight = choices[0].direction === this.lane.direction
    if (straight && (this.kind === 'bus' || rng.double() >= roadTraffic.turn_chance))
      return choices[0]
    return choices[rng.int(choices.length)]
  }

  /** Express `p` in the car's yaw-aligned frame. */
  local(p: V, out = new V()) {
    return out.subVectors(p, this.p).applyAxisAngle(up, -this.yaw)
  }

  /** Point at `s` metres along the current lane or turn, with pull-over and lane-change offsets. */
  sample(s: number, out: V) {
    if (this.turn) return this.turn.point(s, out)
    const pull = this.pull && !this.parked ? pullOver(s / this.lane.length) : this.pull
    const change =
      this.changingAt === undefined
        ? 0
        : smoothstep(s, this.changingAt, this.changingAt + roadTraffic.street_lane_change_m)
    return this.lane.point(s, out, pull, this.inner ? 1 - change : change)
  }

  /** Place the car at `s`, with yaw and pitch from its wheelbase ends on the road surface. */
  pose() {
    this.sample(this.distanceAlong, this.p)
    const wheelbase = this.length * roadTraffic.wheelbase_fraction
    this.sample(this.distanceAlong + wheelbase / 2, front)
    this.sample(this.distanceAlong - wheelbase / 2, back)
    this.yaw = Math.atan2(front.x - back.x, front.z - back.z)
    const frontHeight = roadHeight(front),
      backHeight = roadHeight(back)
    this.p.y = (frontHeight + backHeight) / 2
    this.pitch = -Math.atan2(frontHeight - backHeight, wheelbase)
  }
}
