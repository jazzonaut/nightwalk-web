// Public transport: kerbside platforms for the N07 bus and taxi ranks, and the
// A02 Northline air shuttles that hop between two dry bays on each block.

import { reserveAvenue, reserveRegional, type Coach } from './crosstown.ts'
import { MathUtils, Vector3 as V } from 'three'

import { roadTraffic, skycraft, worldgen } from './config.ts'
import { sidewalkTop } from './crosswalks.ts'
import { Lane, Network } from './lanes.ts'
import { hash } from './seed.ts'
import type { RenderedFlight } from './traffic.ts'
import { touchesChannel } from './waterways.ts'

const up = new V(0, 1, 0)
const roads = worldgen.roads,
  block = roads.major_spacing

/** Half a shuttle cycle in seconds: one dwell, lift, cruise and landing. */
const halfPeriod = roadTraffic.shuttle_interval_seconds / 2

/** Height in metres of a resting shuttle above its bay. */
const settleAltitude = skycraft.landing.settle_altitude

/** Throw if the transit settings leave no room for a coach, both lifts or a positive flight time. */
export function validateTransit(settings = roadTraffic) {
  const tallestVehicle = Math.max(...Object.values(settings.fleet).map((size) => size[2]))
  if (!(
    settings.shuttle_body.width_m / 2 < settings.parking_clearance &&
    settings.shuttle_body.length_m + 2 * settings.gap < settings.minimum_bay_length &&
    settings.shuttle_lift_seconds > 0 &&
    settings.dwell_seconds > 0 &&
    settings.shuttle_interval_seconds / 2 >
      settings.dwell_seconds + 2 * settings.shuttle_lift_seconds &&
    settings.shuttle_height > tallestVehicle + settleAltitude &&
    settings.shuttle_height + settleAltitude < skycraft.landing.takeoff_clearance / 2 &&
    settings.platform_inset < roads.sidewalk_width &&
    settings.minimum_bay_length > settings.fleet.bus[0] + 2 * settings.gap
  ))
    throw RangeError('Transit needs room for the coach, both lifts and a positive flight time')
}

validateTransit()

/** A scheduled stop: where the vehicle halts (`p`) and where passengers wait (`kerb`). */
export type Platform = {
  id: string
  line: 'A02' | Coach
  lane: Lane
  p: V
  kerb: V
  heading: string
}

/** Any kerbside stop, including taxi ranks. */
export type StreetStop = Omit<Platform, 'line'> & { line: Platform['line'] | 'taxi' }

/**
 * Build a stop at the middle of `lane`. The vehicle stops in the pulled-over
 * position on the road; passengers wait on the pavement beside it.
 */
export function platform<T extends StreetStop['line']>(
  lane: Lane,
  line: T,
  heading: string,
): StreetStop & { line: T } {
  const p = lane.point(lane.length / 2, new V(), 1)
  p.y = roads.road_height
  const kerb = p.clone()
  const kerbOffset = roadTraffic.parking_clearance + roadTraffic.platform_inset
  kerb.x -= lane.Z * kerbOffset
  kerb.z += lane.X * kerbOffset
  kerb.y = sidewalkTop
  return { lane, p, kerb, id: line + '/' + lane.key, line, heading }
}

/** Whether `lane` is long enough for a bay and its midpoint stays clear of canals. */
function dryBay(lane: Lane) {
  if (lane.length < roadTraffic.minimum_bay_length) return false
  const p = lane.point(lane.length / 2)
  return !touchesChannel(p.x - lane.width, p.z - lane.width, p.x + lane.width, p.z + lane.width)
}

/** A scheduled stop requires a surveyed kerb. */
export function busStop(lane: Lane) {
  return !!lane.coach
}
/** The coach platform on a lane accepted by {@link busStop}. */
export function busPlatform(lane: Lane) {
  if (lane.coach && lane.coach !== 'N07')
    return platform(lane, lane.coach, lane.X > 0 ? 'East' : 'West')
  return platform(lane, 'N07', lane.Z > 0 ? 'South' : 'North')
}

/**
 * Upper bound on simultaneous shuttles: one per block in the square that
 * covers the streaming radius, with a block of margin either side.
 */
export const shuttleCapacity = (2 * Math.ceil(roadTraffic.radius / block) + 2) ** 2

/**
 * One bidirectional Northline coach per block, between its first and last
 * dry eastbound bays. Its position is
 * a pure function of absolute time, so timetable slots survive streaming,
 * including at negative block coordinates.
 */
export class Shuttle implements RenderedFlight {
  readonly shuttle = true
  profile = 'commuter' as const
  fleetId: number
  stops: Platform[]
  p = new V()
  prev = new V()
  yaw = Math.PI / 2
  lastYaw = this.yaw
  pitch = 0
  speed = 0
  scale = 1
  hue = 0
  landingHeight = 0
  phase: RenderedFlight['phase'] = 'rest'

  /** Index into `stops` of the platform the current half cycle departs from. */
  index = 0

  /** Seconds since the current half cycle began. */
  clock = 0

  /** Northline hull length in metres, excluding lamps and landing shoes. */
  length = roadTraffic.shuttle_body.length_m

  /** Northline hull width in metres, excluding lamps and landing shoes. */
  width = roadTraffic.shuttle_body.width_m

  constructor(a: Lane, b: Lane) {
    this.stops = [platform(a, 'A02', 'East'), platform(b, 'A02', 'West')]
    this.fleetId = hash(a.seed, b.seed)
  }

  /** Height of the walkable roof in metres. */
  get roof() {
    return this.p.y + roadTraffic.shuttle_body.roof_offset_m
  }

  /** Express `p` in the shuttle's yaw-aligned frame. Allocates a new vector. */
  local(p: V) {
    return new V().subVectors(p, this.p).applyAxisAngle(up, -this.yaw)
  }

  get id() {
    return this.stops[0].id
  }

  /** The platform the shuttle is resting at, if any. */
  get at() {
    return this.phase === 'rest' ? this.stops[this.index] : undefined
  }

  /** The platform the shuttle is heading for. */
  get next() {
    return this.stops[1 - this.index]
  }

  /** Seconds until the shuttle is resting at `stop`. */
  eta(stop: Platform) {
    if (this.at?.id === stop.id) return 0
    return (this.stops[this.index].id === stop.id ? 2 : 1) * halfPeriod - this.clock
  }

  /** Place the shuttle for absolute time `time` in seconds. */
  update(time: number) {
    this.prev.copy(this.p)
    this.lastYaw = this.yaw
    const interval = roadTraffic.shuttle_interval_seconds
    const lift = roadTraffic.shuttle_lift_seconds

    // The origin shuttle keeps slot zero; others are spread over the interval.
    const shift =
      this.stops[0].lane.a.x === 0 && this.stops[0].lane.a.z === 0 ? 0 : this.fleetId % interval
    const cycleTime = (time + shift) % interval
    this.index = Number(cycleTime >= halfPeriod)
    const clock = (this.clock = cycleTime % halfPeriod)
    const elapsed = clock - roadTraffic.dwell_seconds
    const cruise = halfPeriod - roadTraffic.dwell_seconds - 2 * lift
    const progress = MathUtils.clamp((elapsed - lift) / cruise, 0, 1)
    const heightFraction =
      MathUtils.smoothstep(elapsed, 0, lift) * MathUtils.smoothstep(halfPeriod - clock, 0, lift)
    const start = this.stops[this.index].p,
      end = this.next.p

    this.phase =
      elapsed < 0
        ? 'rest'
        : elapsed < lift
          ? 'rise'
          : clock >= halfPeriod - lift
            ? 'land'
            : 'cruise'

    // Smoothstep along the span; its derivative 6f(1-f) gives the speed.
    this.p.lerpVectors(start, end, progress * progress * (3 - 2 * progress))
    this.p.y = MathUtils.lerp(settleAltitude, roadTraffic.shuttle_height, heightFraction)
    this.speed = (6 * progress * (1 - progress) * Math.abs(end.x - start.x)) / cruise

    // Turn high above the bay on arrival so the rear clears the sidewalk.
    const turn = MathUtils.smoothstep(clock, halfPeriod - lift * 2, halfPeriod - lift)
    this.yaw = Math.PI * (0.5 - this.index + (this.index ? 1 : -1) * turn)
  }
}

/** The streamed set of shuttles and bus/shuttle platforms around the player. */
export class Transit {
  shuttles: Shuttle[] = []

  /** Keys of the lanes reserved as shuttle bays. */
  pads = new Set<string>()

  platforms: Platform[] = []

  /**
   * Rebuild shuttles and platforms within the traffic radius of `eye`,
   * keeping existing shuttles by ID. `reserved` excludes lanes taken by
   * other uses such as motorway ramps.
   */
  rebuild(network: Network, eye: V, time: number, reserved?: (lane: Lane) => boolean) {
    const previous = new Map(this.shuttles.map((s) => [s.id, s]))
    this.shuttles = []
    this.platforms = []
    this.pads.clear()
    const reach = roadTraffic.radius
    // Include a full span beyond the dispatch rim so an incoming coach
    // sees its onward route before committing to a turn.

    for (let x = Math.ceil((eye.x - reach) / block) * block; x <= eye.x + reach; x += block)
      for (
        let z = Math.floor((eye.z - reach) / block) * block - block;
        z <= eye.z + reach + block;
        z += block
      )
        reserveAvenue(network, x, z, reserved)
    for (
      let x = Math.floor((eye.x - reach) / block) * block - block;
      x <= eye.x + reach + block;
      x += block
    )
      for (let z = Math.ceil((eye.z - reach) / block) * block; z <= eye.z + reach; z += block)
        reserveRegional(network, x, z, reserved)
    for (let x = Math.floor((eye.x - reach) / block) * block; x <= eye.x + reach; x += block)
      for (let z = Math.ceil((eye.z - reach) / block) * block; z <= eye.z + reach; z += block) {
        // Walk the eastbound links of this block and collect the dry bays.
        const bays: Lane[] = []
        let node = network.node(x, z)
        while (node.x < x + block) {
          const link = network.lane(node, 0)
          if (!link) break
          if (!link.coach && dryBay(link) && !reserved?.(link)) bays.push(link)
          node = link.b
        }
        if (node.x !== x + block || bays.length < 2) continue

        const first = bays[0],
          last = bays.at(-1)!
        const existing = previous.get('A02/' + first.key)
        const shuttle = existing ?? new Shuttle(first, last)
        if (!existing) {
          shuttle.update(time)
          shuttle.prev.copy(shuttle.p)
          shuttle.lastYaw = shuttle.yaw
        }
        this.shuttles.push(shuttle)
        this.platforms.push(...shuttle.stops)
        this.pads.add(first.key)
        this.pads.add(last.key)
      }
  }

  /** Nearest platform kerb to `p` within `range` metres, optionally on one line. */
  closest(p: V, line?: Platform['line'], range = Infinity) {
    let nearest: Platform | undefined
    for (const stop of this.platforms) {
      if (line && stop.line !== line) continue
      const distance = stop.kerb.distanceTo(p)
      if (distance < range) {
        nearest = stop
        range = distance
      }
    }
    return nearest
  }
}
