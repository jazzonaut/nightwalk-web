import { MathUtils, Vector3 as V } from 'three'
import { roadTraffic as c, skycraft, worldgen } from './config.ts'
import { Lane, Network } from './lanes.ts'
import { touchesChannel } from './waterways.ts'
import { approachClearance as clearance } from './streetPlan.ts'
import { nextRoad } from './roads.ts'
import { hash } from './seed.ts'
import type { Flight } from './traffic.ts'
import { sidewalkTop } from './crosswalks.ts'

const up = new V(0, 1, 0)
const r = worldgen.roads,
  block = r.major_spacing
const halfPeriod = c.shuttle_interval_seconds / 2
const ground = skycraft.landing.settle_altitude
export function validateTransit(s = c) {
  if (!(
    s.shuttle_body.width_m / 2 < s.parking_clearance &&
    s.shuttle_body.length_m + 2 * s.gap < s.minimum_bay_length &&
    s.shuttle_lift_seconds > 0 &&
    s.dwell_seconds > 0 &&
    s.shuttle_interval_seconds / 2 > s.dwell_seconds + 2 * s.shuttle_lift_seconds &&
    s.shuttle_height > Math.max(...Object.values(s.fleet).map((v) => v[2])) + ground &&
    s.shuttle_height + ground < skycraft.landing.takeoff_clearance / 2 &&
    s.platform_inset < r.sidewalk_width &&
    s.minimum_bay_length > s.fleet.bus[0] + 2 * s.gap
  ))
    throw RangeError('Transit needs room for the coach, both lifts and a positive flight time')
}
validateTransit()

export type Platform = {
  id: string
  line: 'A02' | 'N07'
  lane: Lane
  p: V
  kerb: V
  heading: string
}
export type StreetStop = Omit<Platform, 'line'> & { line: Platform['line'] | 'taxi' }
export function platform<T extends StreetStop['line']>(
  lane: Lane,
  line: T,
  heading: string,
): StreetStop & { line: T } {
  const p = lane.point(lane.length / 2, new V(), 1)
  p.y = r.road_height
  const kerb = p.clone()
  kerb.x -= lane.Z * (c.parking_clearance + c.platform_inset)
  kerb.z += lane.X * (c.parking_clearance + c.platform_inset)
  kerb.y = sidewalkTop
  return { lane, p, kerb, id: line + '/' + lane.key, line, heading }
}
function dryBay(l: Lane) {
  if (l.length < c.minimum_bay_length) return false
  const p = l.point(l.length / 2)
  return !touchesChannel(p.x - l.width, p.z - l.width, p.x + l.width, p.z + l.width)
}
// When a minor road is very close to the junction the first block
// cannot take a whole bus. Put the pole on the following link instead.
export function busStop(l: Lane) {
  if (!l.major || !l.Z || !dryBay(l)) return false
  const z = l.a.z
  if (z % block === 0) return true
  const previous = nextRoad(z, -l.Z)
  return (
    previous % block === 0 &&
    Math.abs(previous - z) - r.major_width / 2 - l.a.row.half - 2 * clearance < c.minimum_bay_length
  )
}
export function busPlatform(l: Lane) {
  return platform(l, 'N07', l.Z > 0 ? 'South' : 'North')
}

// One bidirectional Northline coach per dry cross-town span. Absolute
// timetable slots survive streaming, including negative block coordinates.
export const shuttleCapacity = (2 * Math.ceil(c.radius / block) + 2) ** 2
export class Shuttle implements Flight {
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
  phase: Flight['phase'] = 'rest'
  index = 0
  clock = 0
  // Northline hull dimensions, excluding lamps and landing shoes.
  length = c.shuttle_body.length_m
  width = c.shuttle_body.width_m
  get roof() {
    return this.p.y + c.shuttle_body.roof_offset_m
  }
  local(p: V) {
    return new V().subVectors(p, this.p).applyAxisAngle(up, -this.yaw)
  }
  constructor(a: Lane, b: Lane) {
    this.stops = [platform(a, 'A02', 'East'), platform(b, 'A02', 'West')]
    this.fleetId = hash(a.seed, b.seed)
  }
  get id() {
    return this.stops[0].id
  }
  get at() {
    return this.phase === 'rest' ? this.stops[this.index] : undefined
  }
  get next() {
    return this.stops[1 - this.index]
  }
  eta(stop: Platform) {
    if (this.at?.id === stop.id) return 0
    return (this.stops[this.index].id === stop.id ? 2 : 1) * halfPeriod - this.clock
  }
  update(time: number) {
    this.prev.copy(this.p)
    this.lastYaw = this.yaw
    const shift =
      this.stops[0].lane.a.x === 0 && this.stops[0].lane.a.z === 0
        ? 0
        : this.fleetId % c.shuttle_interval_seconds
    const t = (time + shift) % c.shuttle_interval_seconds
    this.index = Number(t >= halfPeriod)
    const clock = (this.clock = t % halfPeriod)
    const elapsed = clock - c.dwell_seconds,
      lift = c.shuttle_lift_seconds
    const cruise = halfPeriod - c.dwell_seconds - 2 * lift
    const f = MathUtils.clamp((elapsed - lift) / cruise, 0, 1)
    const height =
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
    this.p.lerpVectors(start, end, f * f * (3 - 2 * f))
    this.p.y = MathUtils.lerp(ground, c.shuttle_height, height)
    this.speed = (6 * f * (1 - f) * Math.abs(end.x - start.x)) / cruise
    // Turn high above the bay on arrival. The rear clears the sidewalk.
    const angle = MathUtils.smoothstep(clock, halfPeriod - lift * 2, halfPeriod - lift)
    this.yaw = Math.PI * (0.5 - this.index + (this.index ? 1 : -1) * angle)
  }
}
export class Transit {
  shuttles: Shuttle[] = []
  pads = new Set<string>()
  platforms: Platform[] = []
  rebuild(net: Network, eye: V, time: number, reserved?: (lane: Lane) => boolean) {
    const previous = new Map(this.shuttles.map((s) => [s.id, s]))
    this.shuttles = []
    this.platforms = []
    this.pads.clear()
    const reach = c.radius
    for (let x = Math.floor((eye.x - reach) / block) * block; x <= eye.x + reach; x += block)
      for (let z = Math.ceil((eye.z - reach) / block) * block; z <= eye.z + reach; z += block) {
        const bays: Lane[] = []
        let node = net.node(x, z)
        while (node.x < x + block) {
          const link = net.lane(node, 0)
          if (!link) break
          if (dryBay(link) && !reserved?.(link)) bays.push(link)
          node = link.b
        }
        if (node.x !== x + block || bays.length < 2) continue
        const a = bays[0],
          b = bays.at(-1)!
        const old = previous.get('A02/' + a.key)
        const s = old ?? new Shuttle(a, b)
        if (!old) {
          s.update(time)
          s.prev.copy(s.p)
          s.lastYaw = s.yaw
        }
        this.shuttles.push(s)
        this.platforms.push(...s.stops)
        this.pads.add(a.key)
        this.pads.add(b.key)
      }
  }
  closest(p: V, line?: Platform['line'], range = Infinity) {
    let nearest: Platform | undefined
    for (const s of this.platforms) {
      if (line && s.line !== line) continue
      const distance = s.kerb.distanceTo(p)
      if (distance < range) {
        nearest = s
        range = distance
      }
    }
    return nearest
  }
}
