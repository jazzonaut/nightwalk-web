import { activity, drivePlan, neighbourhood } from './cityLife.ts'
import { FreeDrive, clearanceAhead } from './driving.ts'
import { ExpressTraffic, exitHold, type Journey } from './expressTraffic.ts'
import { CycleTraffic } from './cycles.ts'
import { Obstacles } from './obstacles.ts'
import type { World } from './world.ts'
import { FootTraffic } from './footTraffic.ts'
import { Transit, busPlatform, busStop, platform, type StreetStop } from './transit.ts'
import { Vector3 as V, MathUtils, Box3, Ray } from 'three'
import { worldgen, scenery, roadTraffic as c, physics, cityLife as life } from './config.ts'
import { approachClearance } from './streetPlan.ts'
import { roadsBetween, chunkSize } from './roads.ts'
import { aspect, Lane, Network, Turn, roadHeight, type Node } from './lanes.ts'
import { hash, Rng, fraction } from './seed.ts'
import { crossings, walkAt, type Walk } from './crosswalks.ts'
import { touchesChannel } from './waterways.ts'

export type Kind = keyof typeof c.fleet
export const garage = ['drift', 'superbike', 'lowrider', 'rocket', 'monster', 'monowheel'] as const
export function isGarageVehicle(kind: Kind): kind is (typeof garage)[number] {
  return garage.some((entry) => entry === kind)
}
const { clamp, smoothstep } = MathUtils
export function validateTraffic(s = c) {
  const { driving, fleet, spawn_cutoffs: mix, shuttle_body, shelter_target, ...numbers } = s
  const ordered = (...values: number[]) =>
    values.every((v, i) => v >= (values[i - 1] ?? 0) && v <= 1)
  const { minor, major, bay } = mix
  if (
    ![
      ...Object.values(numbers),
      ...Object.values(driving),
      ...Object.values(shuttle_body),
      ...Object.values(shelter_target),
    ].every((v) => Number.isFinite(v) && v > 0) ||
    driving.spring_hz > 6 ||
    driving.drift_grip >= 1 ||
    driving.superbike_pitch_rad >= Math.PI / 4 ||
    driving.rocket_lift_mps2 >= physics.movement.gravity ||
    driving.monster_jump_mps > driving.top_speed_mps ||
    driving.superbike_power * driving.nitro_top_speed_mps > 100 ||
    driving.air_roll_rad_s2 > 4 * Math.PI ||
    driving.stunt_jump_mps < physics.jump.force ||
    driving.stunt_jump_mps > driving.top_speed_mps ||
    driving.stunt_torque_rad_s2 > 12 * Math.PI ||
    driving.body_friction > 1 ||
    driving.impact_roll_gain > 1 ||
    driving.damping_ratio > 1 ||
    driving.track_fraction > 1 ||
    driving.travel_m > Math.min(...Object.values(fleet).map((v) => v[2])) / 2 ||
    driving.load_transfer > 1 ||
    driving.limp_power > 1 ||
    driving.wreck_mps <= driving.damage_start_mps ||
    driving.steer_angle_rad >= Math.PI / 2 ||
    driving.handbrake_grip > 1 ||
    driving.restitution > 1 ||
    driving.reverse_mps > driving.top_speed_mps ||
    driving.nitro_top_speed_mps <= driving.top_speed_mps ||
    driving.nitro_top_speed_mps > 100 ||
    driving.nitro_launch_multiplier < 1 ||
    driving.nitro_acceleration_mps2 <=
      driving.acceleration_mps2 * driving.nitro_launch_multiplier ||
    !ordered(minor.bike, minor.van, minor.sweeper) ||
    !mix.garage ||
    !ordered(...garage.map((kind) => mix.garage[kind])) ||
    !ordered(major.rescue, major.freight, major.van, major.bike) ||
    !ordered(major.freight, mix.quay_freight) ||
    ![mix.north_south_taxi, mix.east_west_taxi].every((taxi) =>
      ordered(Math.max(major.bike, mix.quay_freight), taxi),
    ) ||
    !ordered(bay.works, bay.fault, bay.stand, bay.loading) ||
    s.motorway_turn_chance > 1 ||
    s.motorway_ramp_mps > s.motorway_speed_mps ||
    s.motorway_lane_change_m < fleet.bus[0] ||
    s.street_lane_change_m < Math.max(...Object.values(fleet).map(([l]) => l)) ||
    s.pull_in_fraction >= 0.5 ||
    s.wheelbase_fraction > 1 ||
    s.stop_arrival_tolerance_m > s.platform_tolerance_m ||
    s.minimum_parking_length_m > s.minimum_bay_length ||
    s.fade_end + s.spawn_buffer_m >= s.radius ||
    s.parked_bike_chance > 1 ||
    !Number.isInteger(s.capacity) ||
    s.capacity > 1024 ||
    !Number.isInteger(s.race_blocks) ||
    s.race_blocks > 64 ||
    s.through_lane_fraction >= 1 ||
    s.bend_lane_fraction >= 1 ||
    s.reverse_mps > s.local_mps ||
    s.feed_seconds > s.bus_interval_seconds ||
    s.hint_range < Math.max(s.boarding_range, s.platform_radius) ||
    s.hint_range > s.fade_start ||
    s.parking_clearance >= worldgen.roads.minor_width / 2 ||
    !(
      s.fade_start < s.fade_end &&
      s.fade_end + chunkSize <= s.radius &&
      s.radius <= worldgen.chunks.load_radius * chunkSize
    ) ||
    Math.max(
      s.night_density_reduction,
      s.heavy_speed_fraction,
      s.sweeper_speed_fraction,
      s.wet_speed_fraction,
      s.major_density,
      s.minor_density,
      s.parking_chance,
      s.turn_chance,
      s.service_chance,
    ) > 1 ||
    Object.values(fleet).some(
      ([l, w, h]) =>
        !(
          l > 0 &&
          l <= 10 &&
          w > 0 &&
          w <= (worldgen.roads.minor_width - worldgen.roads.curb_extension) / 2 &&
          h > 0 &&
          h < 5
        ),
    )
  )
    throw RangeError('Invalid traffic settings')
}
validateTraffic()
const front = new V(),
  back = new V(),
  up = new V(0, 1, 0)
// A short straight section at the centre lets doors meet the kerb.
function pullOver(f: number) {
  return smoothstep(f, 0, c.pull_in_fraction) * (1 - smoothstep(f, 1 - c.pull_in_fraction, 1))
}
export class Motor {
  private original?: Kind
  get singleTrack() {
    return this.kind === 'bike' || this.kind === 'superbike' || this.kind === 'monowheel'
  }
  cycleGarage() {
    if (this.kind === 'bus') return
    this.original ??= this.kind
    const index = garage.findIndex((kind) => kind === this.kind)
    this.kind = garage.at(index + 1) ?? (isGarageVehicle(this.original) ? garage[0] : this.original)
    ;[this.length, this.width, this.height] = c.fleet[this.kind]
    this.free?.resize(this)
    // Boarding already collected any delivery. A preview must not refill it.
    this.cargo = false
  }
  free?: FreeDrive
  damage = 0
  // Local front, rear, left and right crush, retained across driver changes.
  dents = [0, 0, 0, 0]
  hit(speed: number, zone: number) {
    const { damage_start_mps: start, wreck_mps: end } = c.driving
    if (speed <= start) return
    const loss = (speed * speed - start * start) / (end * end - start * start)
    this.damage = Math.min(1, this.damage + loss)
    this.dents[zone] = Math.min(1, this.dents[zone] + loss)
  }
  journey?: Journey
  motorwayRequested = false
  id: number
  kind: Kind
  lane!: Lane
  next!: Lane
  turn?: Turn
  // Inner is the lane next to the centre line. During a manoeuvre the
  // vehicle reserves both lanes until it reaches the new centre line.
  inner = false
  changingAt?: number
  requestedInner?: boolean
  occupies(inner: boolean) {
    return this.inner === inner || this.changingAt !== undefined
  }
  get destinationInner(): boolean {
    if (this.turn) return !!this.turn.toInner
    if (!this.next.major || this.kind === 'bus' || serves(this, this.next)) return false
    if (this.next.d === this.lane.d) return this.inner
    return this.indicator === 3
  }
  s: number
  p = new V()
  prev = new V()
  yaw = 0
  lastYaw = 0
  pitch = 0
  reverse = 0
  speed = 0
  brake = false
  parked = false
  served = false
  dwell = 0
  stopDuration = c.dwell_seconds
  stops = 0
  itinerary: string[] = []
  destination?: string
  bay?: string
  incident = false
  get honking() {
    return (
      this.waiting > 5 &&
      this.waiting < 6 &&
      this.id % 5 === 0 &&
      this.delay !== 'waiting at lights'
    )
  }
  get style() {
    return 1 - life.driver_variation * fraction(hash(this.id, 758), 271)
  }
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
  delay = 'yielding'
  nextRetry = 0
  waiting = 0
  step = 0
  distance = 0
  pull = 0
  length: number
  width: number
  height: number
  cargo: boolean
  trips = 0
  exit?: string
  constructor(id: number, kind: Kind, lane: Lane | Journey, s: number, net: Network) {
    this.id = id
    this.kind = kind
    this.s = s
    ;[this.length, this.width, this.height] = c.fleet[kind]
    this.cargo = kind === 'van' || kind === 'freight'
    // Express journeys acquire their surface lane at the exit.
    if ('edge' in lane) {
      this.journey = lane
      return
    }
    this.lane = lane
    this.next = this.route(net)
    this.inner = lane.major && !lane.X && kind !== 'bus'
    this.pose()
    this.prev.copy(this.p)
    this.lastYaw = this.yaw
  }
  get heavy() {
    return this.kind === 'bus' || this.kind === 'freight' || this.kind === 'monster'
  }
  get indicator() {
    if (this.free) return 0
    if (this.journey) return this.motorwayRequested ? 1 : 0
    return (this.next.d + 4 - this.lane.d) % 4
  }
  get roof() {
    return this.p.y + this.height + (this.free?.bodyLift ?? 0)
  }
  route(net: Network) {
    const choices = net.exits(this.lane, this.heavy)
    const rng = new Rng(hash(this.id, this.lane.seed, this.trips))
    const straight = choices[0].d === this.lane.d
    if (straight && (this.kind === 'bus' || rng.double() >= c.turn_chance)) return choices[0]
    return choices[rng.int(choices.length)]
  }
  local(p: V, out = new V()) {
    return out.subVectors(p, this.p).applyAxisAngle(up, -this.yaw)
  }
  sample(s: number, out: V) {
    if (this.turn) return this.turn.point(s, out)
    const pull = this.pull && !this.parked ? pullOver(s / this.lane.length) : this.pull
    const f =
      this.changingAt === undefined
        ? 0
        : smoothstep(s, this.changingAt, this.changingAt + c.street_lane_change_m)
    return this.lane.point(s, out, pull, this.inner ? 1 - f : f)
  }
  pose() {
    this.sample(this.s, this.p)
    const wheelbase = this.length * c.wheelbase_fraction
    this.sample(this.s + wheelbase / 2, front)
    this.sample(this.s - wheelbase / 2, back)
    this.yaw = Math.atan2(front.x - back.x, front.z - back.z)
    const a = roadHeight(front),
      b = roadHeight(back)
    this.p.y = (a + b) / 2
    this.pitch = -Math.atan2(a - b, wheelbase)
  }
}
export type Bay = {
  lane: Lane
  kind: 'stop' | 'works' | 'parking' | 'fault' | 'stand' | 'loading'
  p: V
}
function serviceLane(l: Lane) {
  return (
    l.major &&
    l.length >= c.minimum_bay_length &&
    l.d === 2 &&
    new Rng(hash(l.seed, 141)).double() < c.service_chance &&
    !touchesChannel(l.a.x - l.width, l.a.z - l.width, l.a.x + l.width, l.a.z + l.width)
  )
}
function serves(v: Motor, l: Lane) {
  return v.kind === 'bus'
    ? busStop(l)
    : v.bay === l.key || ((v.kind === 'taxi' || v.kind === 'van') && serviceLane(l))
}
// Only private car slots are eligible. Keep service vehicles and scheduled routes intact.
export function privateCar(seed: number, major: boolean): Kind {
  const roll = fraction(seed, 290)
  for (const kind of garage) {
    if (roll < c.spawn_cutoffs.garage[kind]) return kind === 'monster' && !major ? 'coupe' : kind
  }
  return 'coupe'
}
function vehicle(l: Lane, r: Rng): Kind {
  const q = r.double()
  const mix = c.spawn_cutoffs,
    { minor, major } = mix
  if (!l.major)
    return q < minor.bike ? 'bike' : q < minor.van ? 'van' : q < minor.sweeper ? 'sweeper' : 'coupe'
  const d = c.quay_range_m
  const quay = touchesChannel(l.a.x - d, l.a.z - d, l.a.x + d, l.a.z + d)
  if (q < major.rescue) return 'rescue'
  // Quays give freight first claim on part of the usual van and bike mix.
  if (q < (quay ? mix.quay_freight : major.freight)) return 'freight'
  if (q < major.van) return 'van'
  if (q < major.bike) return 'bike'
  return q < (l.d % 2 ? mix.north_south_taxi : mix.east_west_taxi) ? 'taxi' : 'coupe'
}
export type Controls = { car: Motor; keys: Set<string>; drive: boolean }
export class MotorTraffic {
  express = new ExpressTraffic()
  transit = new Transit()
  private stopsOnFoot: StreetStop[] = []
  cars: Motor[] = []
  parked: Motor[] = []
  private vacatedBays = new Set<string>()
  bays: Bay[] = []
  signals: Node[] = []
  stops: Lane[] = []
  network = new Network()
  time = 0
  rain = 0
  cityOffset = 0
  get cityTime() {
    return this.time + this.cityOffset
  }
  foot = new FootTraffic()
  cycles = new CycleTraffic()
  obstacles = new Obstacles()
  world?: World
  walkers: Walk[] = []
  private anchor = new V(Infinity, 0, Infinity)
  private initialBuses = 0
  private ordinaryBudget = 0
  // Feed changes through entry lanes so a density edit never removes
  // an occupied vehicle or breaks an active junction reservation.
  private get population() {
    return Math.min(
      c.capacity,
      this.initialBuses + Math.round(this.ordinaryBudget * c.density_scale),
    )
  }
  private generation = 0
  private nextFeed = 0
  private entrances: Lane[] = []
  // A through movement reserves its direction and lane. Crossing turns,
  // narrow streets and changes of lane through a junction require it all.
  private owners = new Map<string, Map<Motor, number>>()
  private movement(v: Motor) {
    return v.lane.major && v.next.d === v.lane.d && v.destinationInner === v.inner
      ? 2 * v.lane.d + Number(v.inner)
      : -1
  }
  private conflicts(v: Motor) {
    const owners = this.owners.get(v.lane.b.key)
    if (!owners) return false
    // Bit zero selects the lane, bit one the road axis, bit two the direction.
    const path = this.movement(v)
    for (const other of owners.values()) {
      if (path < 0 || other < 0 || path === other || ((path ^ other) & 2) !== 0) return true
    }
    return false
  }
  private free(key: string, v: Motor) {
    const group = this.owners.get(key)
    if (group?.delete(v) && !group.size) this.owners.delete(key)
  }
  private spareQueues: Motor[][] = []
  private queues = new Map<string, Motor[]>()
  private serial = 0
  private pending = new Map<string, Motor>()
  private departures = new Map<string, number>()
  private terminals = new Map<string, Lane>()
  // A vacant parking strip must exclude the ramps, transit and scenery bays.
  private vacant(l: Lane) {
    return (
      l.major &&
      !!l.X &&
      l.length >= c.minimum_bay_length &&
      !this.transit.pads.has(l.key) &&
      !this.express.entries.has(l.key) &&
      !this.express.exits.has(l.key) &&
      !this.bays.some((b) => b.lane.key === l.key) &&
      !this.cars.some((v) => v.bay === l.key) &&
      !touchesChannel(l.a.x - l.width, l.a.z - l.width, l.a.x + l.width, l.a.z + l.width)
    )
  }
  private requestedPickup(v: Motor, l: Lane) {
    return (
      this.foot.waitingForTaxi(l.key) &&
      !this.cars.some(
        (u) =>
          u !== v &&
          u.kind === 'taxi' &&
          (u.destination === l.key || (u.dwell && u.lane.key === l.key)),
      )
    )
  }
  private directions(v: Motor, bypass = false) {
    if (v.kind === 'bus') return v.route(this.network)
    const choices = this.network.exits(v.lane, v.heavy)
    let step = bypass ? undefined : choices.find((l) => l.key === v.itinerary.at(-1))
    if (!step) {
      const service = v.kind === 'van' || v.kind === 'taxi'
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
              : v.kind === 'coupe' && this.vacant(l),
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
    if (step.key === v.destination && v.kind === 'coupe' && this.vacant(step)) v.bay = step.key
    return step
  }
  private spawn(l: Lane, initial: boolean, bus = initial && busStop(l), alongside?: Motor) {
    const r = new Rng(hash(l.seed, initial ? 0 : this.generation, alongside ? 289 : 288))
    const density =
      c.density_scale *
      (l.major ? c.major_density : c.minor_density) *
      (1 -
        (c.night_density_reduction *
          (1 - Math.cos((2 * Math.PI * this.time) / scenery.blocks.night_cycle_seconds))) /
          2)
    if (
      !bus &&
      r.double() > density * (initial ? 1 : activity(neighbourhood(l.a.x, l.a.z), this.cityTime))
    )
      return

    const stock = bus ? 'bus' : vehicle(l, r)
    // Derive the build without advancing the lane's position and spacing sequence.
    const kind = stock === 'coupe' ? privateCar(r.state, l.major) : stock
    // Reserve the full car slot even for smaller builds so they don't crowd the lane.
    const length = Math.max(c.fleet[stock][0], c.fleet[kind][0])
    if (l.length < length + c.gap * 2 || this.cars.length >= c.capacity) return
    const s = bus ? l.length / 2 : r.range(length / 2 + c.gap, l.length - length / 2 - c.gap)
    const v = new Motor(this.serial + 1, kind, l, s, this.network)
    v.inner =
      l.major &&
      !bus &&
      !serves(v, l) &&
      !this.express.entries.has(l.key) &&
      (v.indicator === 3 || (!v.indicator && !v.heavy && !!(hash(l.seed, v.id, 258) & 1)))
    if (alongside) {
      if (serves(v, l) || v.indicator || this.express.entries.has(l.key)) return
      v.inner = !alongside.inner
    }
    v.pose()
    const p = v.p
    // The actual spawn can lie beyond the lane midpoint at the edge
    // of the stream. Apply the same radius as the recycling pass.
    const distance = Math.hypot(p.x - this.anchor.x, p.z - this.anchor.z)
    if (
      distance >= c.radius + (bus ? chunkSize : 0) ||
      (!initial && distance < c.fade_end + chunkSize / 2)
    )
      return
    if (
      this.owners.has(l.a.key) ||
      this.cars.some((u) => {
        if (!u.free && !u.turn && u.lane.key === l.key) return u.occupies(v.inner)
        return (
          u.turn?.to.key === l.key ||
          u.p.distanceToSquared(p) <
            ((u.length + length) / 2 + c.gap + u.speed * c.headway_seconds) ** 2
        )
      })
    )
      return
    this.serial++
    v.prev.copy(v.p)
    if (serves(v, l) && s > l.length / 2) v.served = true
    if (bus && busStop(l)) {
      v.dwell = c.dwell_seconds
      v.pull = 1
      v.served = true
      v.pose()
      v.prev.copy(v.p)
    } else v.speed = Math.min(c.turn_mps, Math.sqrt(2 * c.braking * (l.length - s - length / 2)))
    this.cars.push(v)
    return true
  }
  stream(eye: V) {
    if (this.world) this.obstacles.update(this.world)
    const x = eye.x,
      z = eye.z
    const dist = Math.hypot(this.anchor.x - x, this.anchor.z - z)
    if (dist < chunkSize / 2) {
      this.cycles.stream(eye, this.time, this.obstacles, this.stopsOnFoot)
      this.foot.stream(eye, this.obstacles, this.stopsOnFoot, this.world, this.cityTime, this.rain)
      return
    }
    this.nextFeed = this.time
    const reset = dist > c.radius
    this.anchor.set(x, 0, z)
    if (reset) {
      this.cars = []
      this.owners.clear()
      this.departures.clear()
    }
    this.network = new Network()
    this.express.stream(this, eye, reset)
    this.transit.rebuild(
      this.network,
      eye,
      this.time,
      (l) => this.express.entries.has(l.key) || this.express.exits.has(l.key),
    )
    this.stopsOnFoot = []
    // Keep passengers and roof riders attached to the same car across chunk boundaries.
    const parked = new Map(this.parked.map((v) => [v.lane.key, v]))
    this.parked = []
    this.bays = []
    this.signals = []
    this.stops = []
    this.entrances = []
    this.walkers = crossings(eye, c.radius).filter((w) => w.raised)
    // Reserve inflow for each bus line independently of ordinary traffic.
    // A short block at the streaming edge may not fit a coach.
    this.terminals.clear()
    const block = worldgen.roads.major_spacing
    for (let col = Math.ceil((x - c.radius) / block) * block; col <= x + c.radius; col += block) {
      const reach = Math.sqrt(c.radius ** 2 - (col - x) ** 2)
      for (const d of [1, 3]) {
        const sign = d === 1 ? 1 : -1
        const edge = z - sign * reach
        for (const row of roadsBetween(edge - block, edge + block)) {
          const l = this.network.lane(this.network.node(col, row.position), d)
          if (!l || l.length < c.fleet.bus[0] + c.gap * 2) continue
          const p = l.point(l.length / 2),
            dist = Math.hypot(p.x - x, p.z - z)
          if (
            dist < c.fade_end + chunkSize / 2 ||
            dist > c.radius + chunkSize ||
            (p.z - z) * sign >= 0
          )
            continue
          const key = col + '/' + d
          this.terminals.set(key, l)
          if (!this.departures.has(key))
            this.departures.set(key, this.time + (reset ? c.dwell_seconds : c.bus_interval_seconds))
          break
        }
      }
    }
    for (const key of this.departures.keys())
      if (!this.terminals.has(key)) this.departures.delete(key)
    const lanes: Lane[] = []
    const xs = roadsBetween(x - c.radius, x + c.radius),
      zs = roadsBetween(z - c.radius, z + c.radius)
    for (const col of xs)
      for (const row of zs) {
        const a = this.network.node(col.position, row.position)
        if (a.signal) this.signals.push(a)
        for (let d = 0; d < 4; d++) {
          const l = this.network.lane(a, d)
          if (!l || l.length <= 0) continue
          const p = l.point(l.length / 2)
          const distance = Math.hypot(p.x - x, p.z - z)
          if (distance > c.radius) continue
          if (l.stopSign) this.stops.push(l)
          if (distance > c.fade_end + c.spawn_buffer_m && (p.x - x) * l.X + (p.z - z) * l.Z < 0)
            this.entrances.push(l)
          if (reset || distance > c.fade_end + c.spawn_buffer_m) lanes.push(l)
          if (
            this.express.entries.has(l.key) ||
            this.express.exits.has(l.key) ||
            this.transit.pads.has(l.key) ||
            !l.major ||
            l.length < c.minimum_parking_length_m ||
            touchesChannel(p.x - l.width, p.z - l.width, p.x + l.width, p.z + l.width)
          )
            continue
          const rng = new Rng(hash(l.seed, 528))
          const stop = busStop(l)
          if (stop) this.transit.platforms.push(busPlatform(l))
          // Only east–west avenues have a parking strip outside both lanes.
          if (serviceLane(l)) this.stopsOnFoot.push(platform(l, 'taxi', 'West'))
          if (!stop && (l.Z || serviceLane(l) || rng.double() > c.parking_chance)) continue
          const roll = rng.double(),
            bay = c.spawn_cutoffs.bay
          const kind = stop
            ? 'stop'
            : roll < bay.works
              ? 'works'
              : roll < bay.fault
                ? 'fault'
                : roll < bay.stand
                  ? 'stand'
                  : roll < bay.loading
                    ? 'loading'
                    : 'parking'
          l.point(l.length / 2, p, 1)
          p.y = roadHeight(p)
          this.bays.push({ lane: l, kind, p })
          if (stop || kind === 'works' || this.vacatedBays.has(l.key)) continue
          const existing = parked.get(l.key)
          if (existing) {
            existing.lane = l
            this.parked.push(existing)
            continue
          }
          const v = new Motor(
            -l.seed,
            kind === 'loading'
              ? 'freight'
              : kind === 'stand'
                ? 'taxi'
                : rng.double() < c.parked_bike_chance
                  ? 'bike'
                  : 'coupe',
            l,
            l.length / 2,
            this.network,
          )
          v.parked = true
          v.pull = 1
          v.pose()
          v.prev.copy(v.p)
          this.parked.push(v)
        }
      }
    this.stopsOnFoot.push(...this.transit.platforms)
    this.cycles.stream(eye, this.time, this.obstacles, this.stopsOnFoot)
    this.foot.stream(eye, this.obstacles, this.stopsOnFoot, this.world, this.cityTime, this.rain)
    lanes.sort((a, b) => Math.hypot(a.a.x - x, a.a.z - z) - Math.hypot(b.a.x - x, b.a.z - z))
    for (const l of lanes) {
      if (!reset && this.cars.length >= this.population) break
      this.spawn(l, true)
    }
    if (reset) {
      // A second seeded pass fills free avenue lanes without displacing
      // the scheduled buses or changing the first population's IDs.
      for (const v of this.cars.slice()) if (v.lane.major) this.spawn(v.lane, true, false, v)
      this.initialBuses = this.cars.filter((v) => v.kind === 'bus').length
      this.ordinaryBudget = (this.cars.length - this.initialBuses) / c.density_scale
    }
  }
  private release(v: Motor) {
    this.free(v.lane.a.key, v)
  }
  takeWheel(v: Motor) {
    if (v.parked) {
      this.vacatedBays.add(v.lane.key)
      this.parked = this.parked.filter((car) => car !== v)
      v.parked = false
      this.cars.push(v)
    }
    this.release(v)
    this.free(v.lane.b.key, v)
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
  committed(v: Motor) {
    return this.owners.get(v.lane.b.key)?.has(v) ?? false
  }
  private leader(q: Motor[], v: Motor) {
    for (let i = q.indexOf(v) - 1; i >= 0; i--)
      if (v.changingAt !== undefined || q[i].occupies(v.inner)) return q[i]
  }
  private receiving(v: Motor) {
    const inner = v.destinationInner
    return this.queues.get(v.next.key)?.findLast((u) => u.occupies(inner))
  }
  canChangeLane(v: Motor) {
    const l = v.lane
    return (
      l.major &&
      !v.turn &&
      v.changingAt === undefined &&
      v.kind !== 'bus' &&
      !v.pull &&
      !v.dwell &&
      !v.reverse &&
      !this.committed(v) &&
      !this.express.entries.has(l.key) &&
      !this.express.exits.has(l.key) &&
      v.s + c.street_lane_change_m + v.length / 2 < l.length
    )
  }
  private changeLane(v: Motor, q: Motor[], driver: boolean) {
    if (v.speed < c.stopped_mps || !this.canChangeLane(v)) return
    const l = v.lane,
      run = c.street_lane_change_m
    let desired = v.inner
    if (driver && v.requestedInner !== undefined) desired = v.requestedInner
    else if (
      !driver &&
      q.some(
        (u) =>
          u.kind === 'rescue' &&
          u.s < v.s &&
          u.inner === v.inner &&
          v.s - u.s < c.pedestrian_lookahead_m,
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
    for (const u of q) {
      if (u === v) continue
      const delta = u.s - v.s,
        gap = (u.length + v.length) / 2 + c.gap
      if (!u.occupies(desired)) {
        if (delta > 0 && delta < gap + run && u.speed < c.stopped_mps) return
        continue
      }
      const closing = delta > 0 ? v.speed - u.speed : u.speed - v.speed
      if (
        Math.abs(delta) <
        gap + Math.max(0, closing) * (c.headway_seconds + (v.speed + u.speed) / (2 * c.braking))
      )
        return
    }
    const group = this.owners.get(l.a.key)
    if (group)
      for (const entering of group.keys())
        if (
          entering.turn?.to.key === l.key &&
          !!entering.turn.toInner === desired &&
          v.s < (v.length + entering.length) / 2 + c.gap + entering.speed * c.headway_seconds
        )
          return
    v.changingAt = v.s
  }
  private canEnter(v: Motor) {
    const l = v.lane,
      n = l.b
    if (this.committed(v)) return true
    if (this.pending.get(n.key) !== v) return false
    let group = this.owners.get(n.key)
    if (!group) this.owners.set(n.key, (group = new Map()))
    group.set(v, this.movement(v))
    return true
  }
  tick(dt: number, eye: V, control?: Controls, player?: V) {
    this.time += dt
    this.stream(eye)
    this.express.tick(this, dt, eye, control)
    for (const s of this.transit.shuttles) s.update(this.time)
    if (this.time >= this.nextFeed) {
      this.nextFeed = this.time + c.feed_seconds
      this.generation++
      this.cars = this.cars.filter((v) => {
        if (
          v === control?.car ||
          Math.hypot(v.p.x - eye.x, v.p.z - eye.z) < c.radius + (v.kind === 'bus' ? chunkSize : 0)
        )
          return true
        this.release(v)
        this.free(v.lane.b.key, v)
        return false
      })
      for (const [key, l] of this.terminals) {
        if (this.time >= this.departures.get(key)! && this.spawn(l, false, true))
          this.departures.set(key, this.time + c.bus_interval_seconds)
      }
      for (let i = 0; i < this.entrances.length && this.cars.length < this.population; i++)
        this.spawn(this.entrances[(i + this.generation) % this.entrances.length], false)
    }
    for (const q of this.queues.values()) {
      q.length = 0
      this.spareQueues.push(q)
    }
    this.queues.clear()
    this.pending.clear()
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
    for (const q of this.queues.values()) if (q.length > 1) q.sort((a, b) => b.s - a.s)
    for (const q of this.queues.values())
      for (const v of q) this.changeLane(v, q, control?.car === v && control.drive)
    for (const q of this.queues.values()) {
      for (const v of q) {
        if (this.leader(q, v) || v.changingAt !== undefined) continue
        const l = v.lane,
          n = l.b
        if (v.dwell > 0) continue
        if (
          control?.car === v &&
          control.drive &&
          v.speed === 0 &&
          !control.keys.has('KeyW') &&
          l.length - v.s >= v.length / 2 - 0.001
        ) {
          this.free(n.key, v)
          continue
        }
        if (
          this.committed(v) &&
          l.length - v.s >= v.length / 2 + v.speed ** 2 / (2 * c.braking) &&
          v.kind !== 'rescue' &&
          aspect(n, l.d, this.time) !== 'green'
        )
          this.free(n.key, v)
        if (this.committed(v) || this.conflicts(v)) continue
        const room = l.length - v.s - v.length / 2
        const stop = v.speed ** 2 / (2 * c.braking)
        if (room > stop + Math.max(3, v.speed * c.headway_seconds)) continue
        const light = aspect(n, l.d, this.time)
        const emergency = v.kind === 'rescue'
        if (
          !emergency &&
          light === 'amber' &&
          aspect(n, l.d, this.time + room / Math.max(0.01, v.speed)) === 'red'
        )
          continue
        if (!emergency && (light === 'red' || (light === 'amber' && room >= stop))) continue
        if (l.stopSign && (v.speed > c.stopped_mps || room > c.stop_line_tolerance_m)) continue

        const tail = this.receiving(v)
        if (tail && tail.s - tail.length / 2 < v.length + c.gap) {
          if (v.waiting > c.green_seconds * v.style && v !== control?.car && v.kind !== 'bus') {
            // Keep the original destination if the remaining legal graph
            // reaches it. Avoid running the search on every blocked tick.
            if (this.time >= v.nextRetry) {
              v.nextRetry = this.time + c.headway_seconds
              v.next = this.directions(v, true)
            }
          }
          continue
        }
        // Once a car commits to the flat part of an exit, keep its merge
        // clear. At the hold point serve the longer wait first, leaving
        // unrelated junction movements eligible for this same tick.
        if (
          !v.destinationInner &&
          this.express.exits.has(v.next.key) &&
          this.express.cars.some((u) => {
            const e = u.journey!.edge
            if (e.kind !== 'exit' || e.street?.key !== v.next.key) return false
            const left = e.length - u.s
            return (
              left < exitHold ||
              (left <= exitHold + c.stop_line_tolerance_m && u.waiting > v.waiting)
            )
          })
        )
          continue

        const other = this.pending.get(n.key)
        if (
          !other ||
          (emergency && other.kind !== 'rescue') ||
          (emergency === (other.kind === 'rescue') &&
            v.waiting + Number(l.major) * c.headway_seconds >
              other.waiting + Number(other.lane.major) * c.headway_seconds)
        )
          this.pending.set(n.key, v)
      }
    }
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
    const people = this.walkers.map((w) => ({
      ...walkAt(w, this.time),
      future: walkAt(w, this.time + c.speed_mps / c.braking),
    }))
    for (const w of this.foot.walkers) {
      const edge = w.edge
      if (!edge?.cross || !w.progress) continue
      const t = Math.min(1, (w.progress + (w.speed * c.speed_mps) / c.braking) / edge.length)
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
    for (const v of this.cars) {
      if (v.free) continue
      v.prev.copy(v.p)
      v.lastYaw = v.yaw
      const l = v.lane,
        driver = control?.car === v && control.drive
      const cruise =
        (l.major ? c.speed_mps : c.local_mps) *
        (1 - clamp(this.rain, 0, 1) * (1 - c.wet_speed_fraction))
      let target =
        cruise *
        (driver || v.kind === 'bus' || v.kind === 'rescue' ? 1 : v.style) *
        (v.kind === 'sweeper' ? c.sweeper_speed_fraction : v.heavy ? c.heavy_speed_fraction : 1)
      let room = Infinity
      if (driver)
        target = control.keys.has('KeyS')
          ? 0
          : control.keys.has('KeyW')
            ? target
            : Math.max(0, v.speed - dt)
      const limit = (distance: number, end = 0) => {
        target = Math.min(
          target,
          Math.sqrt(end ** 2 + 2 * c.braking * Math.max(0, distance - v.speed * dt)),
        )
        if (!end) room = Math.min(room, distance)
      }
      if (!v.turn) {
        const q = this.queues.get(l.key)!
        const leader = this.leader(q, v)
        if (v.changingAt !== undefined)
          target = Math.min(target, Math.sqrt(c.braking * c.street_lane_change_m))
        const line = l.length - v.s - v.length / 2
        const service =
          serves(v, l) &&
          (v.kind !== 'taxi' || this.foot.loads.get(v)?.length || this.foot.waitingForTaxi(l.key))
        if (service && !v.served && !driver) {
          const gap = l.length / 2 - v.s
          if (gap < c.stop_arrival_tolerance_m) {
            v.stops++
            v.incident =
              v.kind === 'coupe' && fraction(hash(v.id, v.stops), 919) < life.incident_fraction
            v.stopDuration =
              v.kind === 'bus'
                ? this.foot.dwell(v)
                : v.incident
                  ? life.incident_seconds
                  : v.kind === 'coupe'
                    ? life.parking_seconds
                    : c.dwell_seconds
            v.dwell = v.stopDuration
            v.served = true
          } else limit(gap)
        }
        if (v.dwell > 0) {
          if (
            v.incident &&
            q.some((u) => u.kind === 'rescue' && Math.abs(u.s - v.s) < c.minimum_bay_length)
          )
            v.dwell = Math.min(v.dwell, c.dwell_seconds)
          if (!this.foot.driverAway(v)) v.dwell = Math.max(0, v.dwell - dt)
          if (!v.dwell) v.incident = false
          target = 0
        }
        if (leader) {
          const gap = leader.s - v.s - (v.length + leader.length) / 2 - c.gap
          limit(gap, leader.speed)
          room = Math.min(room, gap)
          // Cautious drivers leave more space. Keep the hard braking limit
          // independent of style, including for vehicles under player control.
          const caution =
            driver || v.kind === 'bus' || v.kind === 'rescue'
              ? 1
              : v.style * MathUtils.lerp(1, c.wet_speed_fraction, clamp(this.rain, 0, 1))
          target = Math.min(target, Math.max(0, (gap * caution) / c.headway_seconds))
        }
        const group = this.owners.get(l.b.key)
        if (group)
          for (const crossing of group.keys())
            if (crossing.turn && crossing.lane.key === l.key && crossing.occupies(v.inner))
              limit(l.length - v.s + crossing.s - (v.length + crossing.length) / 2 - c.gap)
        if (v.indicator || v.next.span) limit(line, c.turn_mps)
        if (
          leader ||
          !this.canEnter(v) ||
          (line >= 0 && v.kind !== 'rescue' && aspect(l.b, l.d, this.time) === 'red')
        )
          limit(line)
        if (v.exit && v.s >= Math.min(v.length / 2, Math.max(0, l.length - approachClearance))) {
          this.release(v)
          v.exit = undefined
        }
      } else {
        if (v.indicator || this.express.entries.has(v.next.key))
          target = Math.min(target, c.turn_mps)
        const remaining = v.turn.length - v.s
        const tail = this.receiving(v)
        if (tail) limit(remaining + tail.s - (tail.length + v.length) / 2 - c.gap, tail.speed)
        if (v.next.span) limit(remaining, c.turn_mps)
        limit(
          remaining +
            (serves(v, v.next) && !driver ? v.next.length / 2 : v.next.length - v.length / 2),
        )
      }
      for (const p of people) {
        const x = p.x - v.p.x,
          z = p.z - v.p.z
        if (
          Math.abs(x) > c.pedestrian_lookahead_m ||
          Math.abs(z) > c.pedestrian_lookahead_m ||
          p.y >= v.roof - 0.1 ||
          p.y < v.p.y - 1
        )
          continue
        const ahead = x * Math.sin(v.yaw) + z * Math.cos(v.yaw)
        if (ahead <= 0) continue
        const side = x * Math.cos(v.yaw) - z * Math.sin(v.yaw)
        const nextSide =
          (p.future.x - v.p.x) * Math.cos(v.yaw) - (p.future.z - v.p.z) * Math.sin(v.yaw)
        const clearance = v.width / 2 + physics.body.radius
        // While pulling in, the instantaneous heading points through the
        // shelter. The path straightens at the bay. Only exclude people
        // who stay wholly beyond that path, including the projected step.
        if (v.pull && !v.turn) {
          const edge = l.width - c.parking_clearance + clearance
          const outside = (pos: { x: number; z: number }) =>
            (pos.z - l.a.z) * l.X - (pos.x - l.a.x) * l.Z >= edge
          if (outside(p) && outside(p.future)) continue
        }
        const timeToCross = Math.max(0, (ahead - v.length / 2) / Math.max(1, v.speed))
        const projected = MathUtils.lerp(
          side,
          nextSide,
          clamp((timeToCross * c.braking) / c.speed_mps, 0, 1),
        )
        if (
          Math.abs(side) < clearance ||
          Math.abs(projected) < clearance + c.pedestrian_margin_m ||
          side * projected < 0
        )
          limit(ahead - v.length / 2 - c.gap)
      }
      v.waiting = v.speed < c.stopped_mps ? v.waiting + dt : 0
      if (v.waiting && !v.turn && !v.dwell) {
        const queue = this.queues.get(l.key)!
        if (this.leader(queue, v)) v.delay = 'queued behind traffic'
        else if (aspect(l.b, l.d, this.time) !== 'green') v.delay = 'waiting at lights'
        else if (this.conflicts(v)) v.delay = 'waiting for junction'
        else if (this.receiving(v)) v.delay = 'waiting for space'
        else v.delay = 'yielding'
      }
      for (const car of independent) {
        const gap = clearanceAhead(v, car)
        if (gap < Infinity) limit(Math.max(0, gap - c.gap))
      }
      v.brake = target < v.speed - 0.05 || v.speed < 0.15
      if (l.span && !v.turn) target = Math.min(target, c.turn_mps)
      const backing =
        driver &&
        control.keys.has('KeyS') &&
        !v.turn &&
        !this.committed(v) &&
        v.changingAt === undefined &&
        !v.pull &&
        v.s > v.length / 2 + c.gap &&
        v.speed === 0
      const old = v.speed
      v.speed += clamp(
        target - v.speed,
        -c.braking * dt,
        c.acceleration * dt * (driver || v.kind === 'bus' ? 1 : v.style),
      )
      const step = Math.max(0, Math.min(room, ((old + v.speed) * dt) / 2))
      if (step === 0 && room <= 0) v.speed = 0
      v.reverse = backing ? Math.min(c.reverse_mps, v.reverse + c.acceleration * dt) : 0
      v.step = step
      if (v.reverse > 0) {
        const behind = this.queues.get(l.key)!.find((u) => u.s < v.s && u.occupies(v.inner))
        const clearance = v.s - v.length / 2 - c.gap
        const speed = v.reverse
        if (
          !behind ||
          behind.s + behind.length / 2 + behind.speed * c.headway_seconds + speed * dt < clearance
        ) {
          v.step = -Math.min(clearance, speed * dt)
        }
      }
    }
    // Keep all lane coordinates at the start of the tick while evaluating
    // followers. A leader starting a turn resets its longitudinal coordinate.
    for (const v of this.cars) {
      if (v.free) continue
      const l = v.lane,
        driver = control?.car === v && control.drive
      v.s += v.step
      v.distance += v.step
      if (v.changingAt !== undefined && v.s >= v.changingAt + c.street_lane_change_m) {
        v.inner = !v.inner
        v.changingAt = undefined
        v.requestedInner = undefined
      }
      if (this.express.enter(v, !!driver)) {
        this.release(v)
        this.free(v.lane.b.key, v)
        continue
      }
      if (!v.turn && v.s >= l.length) {
        this.release(v)
        v.requestedInner = undefined
        v.turn = new Turn(l, v.next, +v.inner, +v.destinationInner)
        v.s -= l.length
      }
      if (v.turn && v.s >= v.turn.length) {
        v.s -= v.turn.length
        v.inner = !!v.turn.toInner
        v.turn = undefined
        v.exit = l.b.key
        if (v.bay === l.key) v.bay = undefined
        v.lane = v.next
        v.trips++
        v.next = this.directions(v)
        v.served = false
      }
      if (!v.turn && serves(v, v.lane) && (!driver || v.pull > 0)) {
        const f = v.s / v.lane.length
        v.pull = pullOver(f)
      } else v.pull = Math.max(0, v.pull - dt)
      v.pose()
      const delta = Math.atan2(Math.sin(v.yaw - v.lastYaw), Math.cos(v.yaw - v.lastYaw))
      v.yaw =
        v.lastYaw + clamp(delta, -dt * c.steer_radians_per_second, dt * c.steer_radians_per_second)
    }
    this.cars = this.cars.filter((v) => !v.journey)
  }
  occludes(origin: V, end: V) {
    for (const v of [...this.cars, ...this.express.cars, ...this.parked]) {
      if (v.height < c.fleet.van[2]) continue
      const local = v.local(origin),
        dir = v.local(end).sub(local)
      const hit = new Ray(local, dir.clone().normalize()).intersectBox(
        new Box3(new V(-v.width / 2, 0, -v.length / 2), new V(v.width / 2, v.height, v.length / 2)),
        new V(),
      )
      if (hit && hit.distanceToSquared(local) < dir.lengthSq()) return true
    }
    return false
  }
}
