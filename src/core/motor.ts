import { CycleTraffic } from './cycles.ts'
import { Obstacles } from './obstacles.ts'
import type { World } from './world.ts'
import { FootTraffic } from './footTraffic.ts'
import { Transit, busPlatform, busStop } from './transit.ts'
import { Vector3 as V, MathUtils, Box3, Ray } from 'three'
import { worldgen, scenery, roadTraffic as c, physics } from './config.ts'
import { approachClearance } from './streetPlan.ts'
import { roadsBetween, chunkSize } from './roads.ts'
import { aspect, Lane, Network, Turn, roadHeight, type Node } from './lanes.ts'
import { hash, Rng } from './seed.ts'
import { crossings, walkAt, type Walk } from './crosswalks.ts'
import { touchesChannel } from './waterways.ts'

export type Kind = keyof typeof c.fleet
const { clamp, smoothstep } = MathUtils
export function validateTraffic(s = c) {
  const { fleet, spawn_cutoffs: mix, shuttle_body, shelter_target, ...numbers } = s
  const ordered = (...values: number[]) =>
    values.every((v, i) => v >= (values[i - 1] ?? 0) && v <= 1)
  const { minor, major, bay } = mix
  if (
    ![
      ...Object.values(numbers),
      ...Object.values(shuttle_body),
      ...Object.values(shelter_target),
    ].every((v) => Number.isFinite(v) && v > 0) ||
    !ordered(minor.bike, minor.van, minor.sweeper) ||
    !ordered(major.rescue, major.freight, major.van, major.bike) ||
    !ordered(major.freight, mix.quay_freight) ||
    ![mix.north_south_taxi, mix.east_west_taxi].every((taxi) =>
      ordered(Math.max(major.bike, mix.quay_freight), taxi),
    ) ||
    !ordered(bay.works, bay.fault, bay.stand, bay.loading) ||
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
  id: number
  kind: Kind
  lane: Lane
  next: Lane
  turn?: Turn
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
  constructor(id: number, kind: Kind, lane: Lane, s: number, net: Network) {
    this.id = id
    this.kind = kind
    this.lane = lane
    this.s = s
    ;[this.length, this.width, this.height] = c.fleet[kind]
    this.cargo = kind === 'van' || kind === 'freight'
    this.next = this.route(net)
    this.pose()
    this.prev.copy(this.p)
    this.lastYaw = this.yaw
  }
  get heavy() {
    return this.kind === 'bus' || this.kind === 'freight'
  }
  get indicator() {
    return (this.next.d + 4 - this.lane.d) % 4
  }
  get roof() {
    return this.p.y + this.height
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
    return this.lane.point(s, out, pull)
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
  return v.kind === 'bus' ? busStop(l) : (v.kind === 'taxi' || v.kind === 'van') && serviceLane(l)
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
  transit = new Transit()
  cars: Motor[] = []
  parked: Motor[] = []
  bays: Bay[] = []
  signals: Node[] = []
  stops: Lane[] = []
  network = new Network()
  time = 0
  rain = 0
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
  private owners = new Map<string, Motor>()
  private spareQueues: Motor[][] = []
  private queues = new Map<string, Motor[]>()
  private serial = 0
  private pending = new Map<string, Motor>()
  private departures = new Map<string, number>()
  private terminals = new Map<string, Lane>()
  private spawn(l: Lane, initial: boolean, bus = initial && busStop(l)) {
    const r = new Rng(hash(l.seed, initial ? 0 : this.generation, 288))
    const density =
      c.density_scale *
      (l.major ? c.major_density : c.minor_density) *
      (1 -
        (c.night_density_reduction *
          (1 - Math.cos((2 * Math.PI * this.time) / scenery.blocks.night_cycle_seconds))) /
          2)
    if (!bus && r.double() > density) return

    const kind = bus ? 'bus' : vehicle(l, r)
    const length = c.fleet[kind][0]
    if (l.length < length + c.gap * 2 || this.cars.length >= c.capacity) return
    const s = bus ? l.length / 2 : r.range(length / 2 + c.gap, l.length - length / 2 - c.gap)
    const p = l.point(s)
    if (
      !initial &&
      Math.hypot(p.x - this.anchor.x, p.z - this.anchor.z) < c.fade_end + chunkSize / 2
    )
      return
    if (
      this.owners.get(l.a.key)?.next.key === l.key ||
      this.cars.some(
        (v) =>
          v.p.distanceToSquared(p) <
            ((v.length + length) / 2 + c.gap + v.speed * c.headway_seconds) ** 2 ||
          v.turn?.to.key === l.key ||
          v.lane.key === l.key,
      )
    )
      return
    const v = new Motor(++this.serial, kind, l, s, this.network)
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
    this.foot.stream(eye, this.obstacles)
    this.cycles.stream(eye, this.time, this.obstacles)
    const x = eye.x,
      z = eye.z
    const dist = Math.hypot(this.anchor.x - x, this.anchor.z - z)
    if (dist < chunkSize / 2) return
    this.nextFeed = this.time
    const reset = dist > c.radius
    this.anchor.set(x, 0, z)
    if (reset) {
      this.cars = []
      this.owners.clear()
      this.departures.clear()
    }
    this.network = new Network()
    this.transit.rebuild(this.network, eye, this.time)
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
            this.transit.pads.has(l.key) ||
            !l.major ||
            l.length < c.minimum_parking_length_m ||
            touchesChannel(p.x - l.width, p.z - l.width, p.x + l.width, p.z + l.width)
          )
            continue
          const rng = new Rng(hash(l.seed, 528))
          const stop = busStop(l)
          if (stop) this.transit.platforms.push(busPlatform(l))
          if (!stop && (serviceLane(l) || rng.double() > c.parking_chance)) continue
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
          if (stop || kind === 'works') continue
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
    lanes.sort((a, b) => Math.hypot(a.a.x - x, a.a.z - z) - Math.hypot(b.a.x - x, b.a.z - z))
    for (const l of lanes) {
      if (!reset && this.cars.length >= this.population) break
      this.spawn(l, true)
    }
    if (reset) {
      this.initialBuses = this.cars.filter((v) => v.kind === 'bus').length
      this.ordinaryBudget = (this.cars.length - this.initialBuses) / c.density_scale
    }
  }
  private release(v: Motor) {
    if (this.owners.get(v.lane.a.key) === v) this.owners.delete(v.lane.a.key)
  }
  committed(v: Motor) {
    return this.owners.get(v.lane.b.key) === v
  }
  private canEnter(v: Motor) {
    const l = v.lane,
      n = l.b
    const owner = this.owners.get(n.key)
    if (owner) return owner === v
    if (this.pending.get(n.key) !== v) return false

    this.owners.set(n.key, v)
    return true
  }
  tick(dt: number, eye: V, control?: Controls, player?: V) {
    this.time += dt
    this.stream(eye)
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
        if (this.owners.get(v.lane.b.key) === v) this.owners.delete(v.lane.b.key)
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
    for (const v of this.cars) {
      if (v.turn) continue
      let q = this.queues.get(v.lane.key)
      if (!q) this.queues.set(v.lane.key, (q = this.spareQueues.pop() ?? []))
      q.push(v)
    }
    for (const q of this.queues.values()) {
      if (q.length > 1) q.sort((a, b) => b.s - a.s)
      const v = q[0],
        l = v.lane,
        n = l.b
      if (v.dwell > 0) continue
      if (
        control?.car === v &&
        control.drive &&
        v.speed === 0 &&
        !control.keys.has('KeyW') &&
        l.length - v.s >= v.length / 2 - 0.001
      ) {
        if (this.committed(v)) this.owners.delete(n.key)
        continue
      }
      if (
        this.owners.get(n.key) === v &&
        l.length - v.s >= v.length / 2 + v.speed ** 2 / (2 * c.braking) &&
        v.kind !== 'rescue' &&
        aspect(n, l.d, this.time) !== 'green'
      )
        this.owners.delete(n.key)
      if (this.owners.has(n.key)) continue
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

      const tail = this.queues.get(v.next.key)?.at(-1)
      if (tail && tail.s - tail.length / 2 < v.length + c.gap) {
        if (v.waiting > c.green_seconds * 2 && v !== control?.car && v.kind !== 'bus') {
          const open = this.network.exits(l, v.heavy).find((edge) => !this.queues.has(edge.key))
          if (open) v.next = open
        }
        continue
      }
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
    this.foot.tick(dt, this.time, this.cars, player, this.cycles.riders)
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
      v.prev.copy(v.p)
      v.lastYaw = v.yaw
      const l = v.lane,
        driver = control?.car === v && control.drive
      const cruise =
        (l.major ? c.speed_mps : c.local_mps) *
        (1 - clamp(this.rain, 0, 1) * (1 - c.wet_speed_fraction))
      let target =
        cruise *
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
        const leader = q[q.indexOf(v) - 1]
        const line = l.length - v.s - v.length / 2
        const service = serves(v, l)
        if (service && !v.served && !driver) {
          const gap = l.length / 2 - v.s
          if (gap < c.stop_arrival_tolerance_m) {
            v.dwell = c.dwell_seconds
            v.served = true
          } else limit(gap)
        }
        if (v.dwell > 0) {
          v.dwell = Math.max(0, v.dwell - dt)
          target = 0
        }
        if (leader) {
          const gap = leader.s - v.s - (v.length + leader.length) / 2 - c.gap
          limit(gap, leader.speed)
          room = Math.min(room, gap)
          target = Math.min(target, Math.max(0, gap / c.headway_seconds))
        }
        const crossing = this.owners.get(l.b.key)
        if (crossing?.turn && crossing.lane.key === l.key)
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
        if (v.indicator) target = Math.min(target, c.turn_mps)
        const remaining = v.turn.length - v.s
        const tail = this.queues.get(v.next.key)?.at(-1)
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
      v.brake = target < v.speed - 0.05 || v.speed < 0.15
      if (l.span && !v.turn) target = Math.min(target, c.turn_mps)
      const backing =
        driver &&
        control.keys.has('KeyS') &&
        !v.turn &&
        !this.committed(v) &&
        !v.pull &&
        v.s > v.length / 2 + c.gap &&
        v.speed === 0
      const old = v.speed
      v.speed += clamp(target - v.speed, -c.braking * dt, c.acceleration * dt)
      const step = Math.max(0, Math.min(room, ((old + v.speed) * dt) / 2))
      if (step === 0 && room <= 0) v.speed = 0
      v.reverse = backing
        ? Math.min(
            c.reverse_mps + c.reverse_delay_seconds * c.acceleration,
            v.reverse + c.acceleration * dt,
          )
        : 0
      v.step = step
      if (v.reverse > 0) {
        const behind = this.queues.get(l.key)![1 + this.queues.get(l.key)!.indexOf(v)]
        const clearance = v.s - v.length / 2 - c.gap
        const speed = Math.max(0, v.reverse - c.reverse_delay_seconds * c.acceleration)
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
      const l = v.lane,
        driver = control?.car === v && control.drive
      v.s += v.step
      v.distance += v.step
      if (!v.turn && v.s >= l.length) {
        this.release(v)
        v.turn = new Turn(l, v.next)
        v.s -= l.length
      }
      if (v.turn && v.s >= v.turn.length) {
        v.s -= v.turn.length
        v.turn = undefined
        v.exit = l.b.key
        v.lane = v.next
        v.trips++
        v.next = v.route(this.network)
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
  }
  occludes(origin: V, end: V) {
    for (const v of [...this.cars, ...this.parked]) {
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
