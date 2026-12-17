import {
  activity,
  address,
  pedestrianArea,
  night,
  trainPulse,
  type Area,
  type Entrance,
  type Venue,
} from './cityLife.ts'
import { shopPower } from './shopHours.ts'
import { regular } from './wardrobe.ts'
import type { StreetStop as Platform, Shuttle } from './transit.ts'
import type { World } from './world.ts'
import type { Rider } from './cycles.ts'
import type { Obstacles } from './obstacles.ts'
import { MathUtils, Vector3 as V } from 'three'
import { scenery, worldgen, roadTraffic as cars, physics, cityLife as life } from './config.ts'
import { crossings, sidewalkTop, shelterAt, kioskAt, type Walk } from './crosswalks.ts'
import { supports, pierOffset } from './viaduct.ts'
import { roadsBetween, nearestRoad, chunkSize, spans } from './roads.ts'
import { Node, aspect } from './lanes.ts'
import { laneHalf } from './streetPlan.ts'
import { touchesChannel, dryLot } from './waterways.ts'
import { hash, fraction } from './seed.ts'
import type { Motor } from './motor.ts'

const { roads } = worldgen
const { street } = scenery
export function validateCrowd(s = street) {
  if (!(
    s.walking_speed > 0 &&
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

type Crossing = { walk: Walk; signal: Node }
type Visit = 'shelter' | 'kiosk' | 'frontage' | 'platform'
type Role =
  'commuter' | 'shopper' | 'resident' | 'shift worker' | 'busker' | 'photographer' | 'backpacker'
function role(id: number, variant: number): Role {
  const gear = regular(variant)
  if (gear && gear !== 'headphones') return gear
  return (['commuter', 'shopper', 'resident', 'shift worker'] as const)[hash(id, 837) % 4]
}
type Point = {
  x: number
  z: number
  id: string
  edges: Edge[]
  face?: number
  visit?: Visit
  booked?: boolean
  area?: Area
  venue?: Venue
  closure?: number
  platform?: Platform
  exitOnly?: boolean
  door?: Entrance
  opening?: number
}
type Edge = { to: Point; length: number; cross?: Crossing }
const distance = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.hypot(a.x - b.x, a.z - b.z)
const key = (x: number, z: number) => Math.round(x * 100) + ',' + Math.round(z * 100)
const curb = 1.4 // walking line and crossing endpoints, in metres from the kerb
const halfX = (half: number) => (half === roads.major_width / 2 ? laneHalf : half)

// Build a connected perimeter for each dry block. Split it at every marked
// crossing so pedestrians never take diagonal shortcuts through a junction.
export function footways(
  eye: V,
  radius: number,
  blocksField?: Obstacles,
  platforms: Platform[] = [],
  world?: World,
) {
  const points = new Map<string, Point>()
  const homes = new Map<number, Point>()
  function node(x: number, z: number, fixed = false) {
    const id = key(x, z)
    let p = points.get(id)
    if (!p) {
      p = { id, x, z, edges: [] }
      if (!fixed) blocksField?.project(p, 0.65)
      points.set(id, p)
    }
    return p
  }
  function connect(a: Point, b: Point, cross?: Crossing) {
    const length = distance(a, b)
    if (
      length < 0.001 ||
      touchesChannel(Math.min(a.x, b.x), Math.min(a.z, b.z), Math.max(a.x, b.x), Math.max(a.z, b.z))
    )
      return
    if (a.edges.some((e) => e.to === b)) return
    a.edges.push({ to: b, length, cross })
    b.edges.push({ to: a, length, cross })
  }
  const reach = radius + roads.major_spacing
  const xs = roadsBetween(eye.x - reach, eye.x + reach),
    zs = roadsBetween(eye.z - reach, eye.z + reach)
  // Footway detours use the same plots as shelters and kiosks.
  const obstacles: {
    visit?: Visit
    across: boolean
    line: number
    at: number
    half: number
    offset: number
  }[] = []
  for (
    let i = Math.floor((eye.x - reach) / chunkSize);
    i <= Math.floor((eye.x + reach) / chunkSize);
    i++
  ) {
    for (const x of supports(i))
      for (const sign of [-1, 1])
        obstacles.push({
          across: true,
          line: sign * pierOffset,
          at: x,
          half: 1.65,
          offset: sign * (roads.major_width / 2 + 0.44),
        })
    for (
      let j = Math.floor((eye.z - reach) / chunkSize);
      j <= Math.floor((eye.z + reach) / chunkSize);
      j++
    ) {
      const seed = hash(worldgen.seed, i, j)
      for (const col of spans(i))
        for (const row of spans(j)) {
          const lot = dryLot(col.min, row.min, col.max, row.max)
          if (!lot) continue
          const x = col.min,
            z = lot.min,
            X = col.max,
            Z = lot.max
          const shelter = shelterAt(x, z, X, Z, seed)
          if (shelter)
            obstacles.push({
              across: false,
              visit: 'shelter',
              line: shelter.x,
              at: shelter.z,
              half: 2.25,
              offset: x + 0.4,
            })
          const kiosk = kioskAt(x, z, X, Z, seed)
          if (kiosk)
            obstacles.push({
              across: true,
              visit: 'kiosk',
              line: kiosk.z,
              at: kiosk.x,
              half: 0.85,
              offset: z + 2.22,
            })
        }
    }
  }
  // A side only uses gates on its exact walking line. Keep insertion
  // order within each line so ties in the route graph stay deterministic.
  const horizontal = new Map<number, Point[]>()
  const vertical = new Map<number, Point[]>()
  function addGate(lines: Map<number, Point[]>, line: number, p: Point) {
    const list = lines.get(line)
    if (list) list.push(p)
    else lines.set(line, [p])
  }
  for (const walk of crossings(eye, reach, 1)) {
    if (walk.raised) continue
    const { x, z, alongX, half } = walk
    const dx = alongX ? half + curb : 0,
      dz = alongX ? 0 : half + curb
    const a = node(x - dx, z - dz, true),
      b = node(x + dx, z + dz, true)
    for (const p of [a, b]) {
      addGate(horizontal, p.z, p)
      addGate(vertical, p.x, p)
    }
    const id = hash(worldgen.seed, x * 100, z * 100, 901)
    if (distance(a, eye) <= radius && fraction(id, 77) < street.pedestrian_chance)
      homes.set(id, walk.offset > 0.5 ? a : b)
    connect(a, b, { walk, signal: new Node(nearestRoad(x).position, nearestRoad(z).position) })
  }
  function side(across: boolean, line: number, start: number, end: number, face: number) {
    // A short spur lets a visitor step out of the passing stream. Avoid
    // putting a waiting walker in the cycle lane on wider avenues.
    function destination(entry: Point, x: number, z: number, visit: Visit, yaw: number) {
      const place = visit === 'frontage' ? address(world, x, z, yaw) : undefined
      if (place?.approachX !== undefined) x = place.approachX
      if (points.has(key(x, z)) || (blocksField && !blocksField.clear(x, z, 0.36))) return
      if (blocksField?.hit(entry, { x, z }, 0.33)) return
      const stop = node(x, z, true)
      connect(entry, stop)
      if (!stop.edges.length) return
      stop.face = yaw
      stop.visit = visit
      stop.area = pedestrianArea(x, z)
      if (visit === 'frontage') {
        Object.assign(stop, place)
        if (stop.door) {
          const target = {
            x: stop.door.x - Math.sin(yaw) * physics.body.radius,
            z: stop.door.z - Math.cos(yaw) * physics.body.radius,
          }
          if (
            distance(stop, stop.door) > roads.sidewalk_width ||
            blocksField?.hit(stop, target, 0.33)
          )
            stop.door = undefined
        }
      }
    }
    const nearby = obstacles.filter(
      (o) =>
        o.across === across &&
        Math.abs(o.line - line) <= roads.sidewalk_width &&
        o.at > start &&
        o.at < end,
    )
    const blocks = nearby.filter((o) => Math.abs(o.line - line) < 1.1)
    const at = (s: number) => {
      let offset = line
      for (const o of blocks)
        offset = MathUtils.lerp(
          offset,
          o.offset,
          1 - MathUtils.smoothstep(Math.abs(s - o.at), o.half, o.half + 1.5),
        )
      return across ? node(s, offset) : node(offset, s)
    }
    const along = (p: Point) => (across ? p.x : p.z)
    const path = [
      across ? node(start, line) : node(line, start),
      across ? node(end, line) : node(line, end),
    ]
    for (const o of blocks)
      for (const sign of [-1, 1])
        for (const pad of [0, 1.5]) {
          const t = o.at + sign * (o.half + pad)
          if (t > start && t < end) path.push(at(t))
        }
    const gates = (across ? horizontal : vertical).get(line)
    if (gates) for (const p of gates) if (along(p) > start && along(p) < end) path.push(p)
    for (const o of nearby) {
      if (!o.visit || o.at < start + 2 || o.at > end - 2) continue
      const shelter = o.visit === 'shelter'
      const t = o.at - (shelter ? 0.87 : 1.52)
      const entry = path.find((q) => Math.abs(along(q) - t) < 0.35) ?? at(t)
      if (!path.includes(entry)) path.push(entry)
      if (shelter) destination(entry, o.line - 0.96, t, 'shelter', Math.PI / 2)
      else destination(entry, t, o.line - 0.32, 'kiosk', Math.atan2(o.at - t, 0.32))
    }
    const count = Math.max(1, Math.ceil((end - start) / street.pavement_spacing_m))
    for (let i = 0; i < count; i++) {
      const seed = hash(worldgen.seed, line * 100, start * 100, i, +across)
      const spot = start + ((end - start) * (i + 0.32 + 0.36 * fraction(seed, 91))) / count
      if (path.some((q) => Math.abs(along(q) - spot) < 0.85)) continue
      const p = at(spot)
      // Keep the access path clear of supports, shelters and signs.
      if (
        !nearby.some(
          (o) =>
            o.across === across &&
            Math.abs(o.line - line) < roads.sidewalk_width &&
            Math.abs(o.at - spot) < o.half + 1.5,
        )
      ) {
        const wide = !across && Math.abs(line) % roads.major_spacing === laneHalf + curb
        const step = wide ? roads.bridge_footway_width + 1 : 1
        destination(p, p.x + step * Math.sin(face), p.z + step * Math.cos(face), 'frontage', face)
      }
      path.push(p)
      if (distance(p, eye) <= radius && fraction(seed, 77) < street.pedestrian_chance)
        homes.set(seed, p)
    }
    path.sort((a, b) => along(a) - along(b))
    for (let i = 1; i < path.length; i++) {
      let a = path[i - 1]
      const b = path[i]
      const around = blocksField ? blocksField.detour(a, b) : []
      if (!around) continue
      for (const p of around) {
        const q = node(p.x, p.z, true)
        if (!q.edges.some((e) => e.to === a)) connect(a, q)
        a = q
      }
      if (!a.edges.some((e) => e.to === b)) connect(a, b)
    }
  }
  for (let i = 1; i < xs.length; i++)
    for (let j = 1; j < zs.length; j++) {
      const x = xs[i - 1].position + halfX(xs[i - 1].half) + curb,
        X = xs[i].position - halfX(xs[i].half) - curb
      const z = zs[j - 1].position + zs[j - 1].half + curb,
        Z = zs[j].position - zs[j].half - curb
      if (x > X || z > Z) continue
      // Keep a complete extra block around the retention circle.
      if (
        Math.hypot(Math.max(0, x - eye.x, eye.x - X), Math.max(0, z - eye.z, eye.z - Z)) >
        radius + chunkSize + roads.minor_spacing
      )
        continue
      side(true, z, x, X, 0)
      side(true, Z, x, X, Math.PI)
      side(false, x, z, Z, Math.PI / 2)
      side(false, X, z, Z, -Math.PI / 2)
    }
  // Access from the same pavement only. Leave a separate slot for
  // alighting so an arriving passenger never displaces a waiting one.
  const queues = new Map<string, Point[]>()
  const access = [...points.values()].filter((p) => !p.visit && p.edges.length)
  for (const platform of platforms) {
    const {
      kerb,
      lane: { X, Z },
    } = platform
    if (distance(eye, kerb) > radius + chunkSize) continue
    const slots: Point[] = []
    const candidates = access.filter(
      (p) =>
        Math.abs((p.x - kerb.x) * Z - (p.z - kerb.z) * X) < roads.sidewalk_width / 2 &&
        distance(p, kerb) < street.pavement_spacing_m,
    )
    for (let i = 0; i <= life.queue_slots; i++) {
      // Stay on the kerb side of the bench, rear glass and posts at ±2.2 m.
      const along = i === 0 ? (platform.line === 'N07' ? 4.8 : -1.55) : 0.6 + i * 0.85
      const x = kerb.x + X * along + Z * 0.09,
        z = kerb.z + Z * along - X * 0.09
      if (points.has(key(x, z)) || (blocksField && !blocksField.clear(x, z, 0.36))) continue
      const target = { x, z }
      const door = platform.line === 'N07' ? 3.55 : platform.line === 'taxi' ? -0.6 : 0
      if (
        blocksField?.hit(
          target,
          {
            x: kerb.x + X * door + Z * cars.platform_inset,
            z: kerb.z + Z * door - X * cars.platform_inset,
          },
          0.33,
        )
      )
        continue
      const entry = candidates
        .sort((a, b) => distance(a, target) - distance(b, target))
        .find((p) => !blocksField?.hit(p, target, 0.33))
      if (!entry) continue
      const stop = node(x, z, true)
      connect(entry, stop)
      if (!stop.edges.length) continue
      stop.visit = 'platform'
      stop.platform = platform
      stop.area = pedestrianArea(x, z)
      stop.face = Math.atan2(Z, -X)
      stop.exitOnly = !slots.length
      slots.push(stop)
    }
    if (slots.length > 1) queues.set(platform.id, slots)
  }
  return { points, homes, queues }
}

function preferenceWeight(p: Point, w: Walker, time: number, rain: number) {
  const phase = night(time)
  const shopping = w.role === 'shopper' || w.role === 'busker'
  const transit = w.role === 'commuter' || w.role === 'backpacker'
  if (p.visit === 'platform') {
    if (w.lastRide + cars.shuttle_interval_seconds > time) return 0
    if (p.platform?.line === 'taxi') return 0.4 + rain * 3
    return transit ? 8 : 1 + rain
  }
  if (p.visit === 'shelter') return 1 + rain * 5
  if (p.visit === 'kiosk') return shopping ? 3 : 1
  const working =
    w.role === 'shift worker'
      ? phase > life.shift_start && phase < life.shift_end
      : phase < life.office_close || phase > life.shift_end
  if (p.venue === 'home') {
    if (w.role !== 'resident' && (working || w.trips % 2)) return 1
    return w.home === p.id ? 24 : 5
  }
  if (p.venue === 'work') {
    if (!working || (!transit && w.role !== 'shift worker')) return 1
    return w.workplace === p.id ? 24 : 5
  }
  if (p.venue === 'shop') {
    const light = shopPower(p.closure!, phase)
    return light < 0.1 ? 0 : (shopping ? 5 : 2) * light
  }
  return w.role === 'photographer' && (p.area === 'quay' || p.area === 'rail') ? 5 : 1
}

// Select a reachable frontage from the shortest-path tree. Penalise
// kerb waits and favour visiting a different street over retracing steps.
function itinerary(
  start: Point,
  seed: number,
  previous: Point | undefined,
  w: Walker,
  time: number,
  rain: number,
  blocked?: Point,
) {
  const preference: Visit = fraction(seed, 543) < 0.5 ? 'shelter' : 'kiosk'
  const fringe = new Set([start]),
    cost = new Map([[start, 0]]),
    parent = new Map<Point, Point>()
  let best: Point | undefined,
    score = -1
  for (let visited = 0; fringe.size && visited < 48; visited++) {
    let p = fringe.values().next().value!
    for (const q of fringe) if (cost.get(q)! < cost.get(p)!) p = q
    fringe.delete(p)
    if (p !== start && p.visit && !p.exitOnly && !p.booked) {
      const area = p.area ?? 'court'
      const rush = area === 'rail' ? trainPulse(p.x, p.z, time) : 0
      const purpose = preferenceWeight(p, w, time, rain)
      const rank =
        purpose *
        activity(area, time) *
        (1 + rush) *
        fraction(hash(seed, p.x * 100, p.z * 100), 69) *
        (p.face === start.face ? 0.65 : 1) *
        (p.visit === preference ? 3 : p.visit === 'frontage' ? 1 : 2) *
        MathUtils.smoothstep(cost.get(p)!, 0, street.pavement_spacing_m)
      if (rank > 0 && rank > score) {
        score = rank
        best = p
      }
    }
    for (const e of p.edges) {
      if (p === start && e.to === blocked) continue
      const c =
        cost.get(p)! +
        e.length +
        (e.cross ? street.curb_wait_seconds * street.walking_speed : 0) +
        (p === start && e.to === previous ? roads.minor_spacing : 0)
      if (c < (cost.get(e.to) ?? Infinity)) {
        cost.set(e.to, c)
        parent.set(e.to, p)
        fringe.add(e.to)
      }
    }
  }
  if (best) best.booked = true
  const path: Point[] = []
  for (let p = best; p && p !== start; p = parent.get(p)) path.push(p)
  return path
}

export function safeToCross(
  cross: Crossing,
  time: number,
  traffic: readonly Motor[],
  from?: Point,
  pace = street.walking_speed,
) {
  const { walk: w, signal } = cross
  if (signal.signal && aspect(signal, w.alongX ? 0 : 1, time) !== 'green') return false
  for (const v of traffic) {
    const dx = w.x - v.p.x,
      dz = w.z - v.p.z
    const along = w.alongX ? dz : dx,
      across = w.alongX ? dx : dz
    if (Math.abs(across) > w.half + v.width / 2) continue
    const gap = Math.abs(along) - v.length / 2
    if (gap < physics.body.radius) return false
    const speed = v.speed * (w.alongX ? Math.cos(v.yaw) : Math.sin(v.yaw)) * Math.sign(along)
    // Let moving traffic through if it would reach our lane before we
    // clear it. A stopped driver can still yield to a waiting pedestrian.
    if (from && speed > 0) {
      const lane = w.alongX ? v.p.x - from.x : v.p.z - from.z
      const clear = Math.abs(lane) + v.width / 2 + physics.body.radius
      if (gap < speed * (clear / pace + cars.headway_seconds)) return false
    }
    if (speed > 0 && gap < speed * cars.headway_seconds + (speed * speed) / (2 * cars.braking))
      return false
  }
  return true
}

const angleDelta = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle))
export class Walker {
  p: V
  yaw = 0
  reach = 0
  lift = 0
  progress = 0
  rest = 0
  speed = 0
  trips = 0
  variant: number
  role: Role
  home?: string
  workplace?: string
  lastRide = -Infinity
  arrived = 0
  companion?: number
  // During a visit only the approach and departure occupy pavement space.
  threshold?: V
  lastChat = -1
  visitTime = 0
  visitDuration = 0
  indoors = false
  shopping = false
  conversation = 0
  gesture = 0
  delivery = false
  car?: Motor
  boardingTime = 0
  returning = false
  get intention() {
    if (this.returning) return 'return to vehicle'
    if (this.delivery) return 'delivery'
    const p = this.path[0] ?? this.from
    return p.platform?.line ?? (p.visit === 'frontage' ? p.venue : p.visit) ?? 'crossing'
  }
  get status() {
    if (this.car && this.returning && !this.next) return 'getting in'
    if (this.car && this.boardingTime) return 'getting out'
    if (this.indoors)
      return this.delivery
        ? 'delivering'
        : this.from.venue === 'shop'
          ? 'shopping'
          : this.from.venue === 'home'
            ? 'at home'
            : 'inside'
    if (this.visitDuration) return this.visitTime < this.visitDuration / 2 ? 'entering' : 'leaving'
    if (this.conversation) return 'chatting'
    if (this.returning) return 'returning to vehicle'
    if (this.delivery) return 'carrying parcel'
    if (this.next)
      return this.speed ? 'walking' : this.edge?.cross ? 'checking traffic' : 'yielding'
    if (this.from.platform) return 'queuing'
    if (this.from.visit === 'shelter') return 'sheltering'
    if (this.role === 'busker' && this.from.visit === 'frontage' && this.from.venue !== 'home')
      return 'performing'
    if (this.from.venue === 'home') return 'at home'
    if (this.from.venue === 'shop') return 'browsing'
    return 'visiting'
  }
  path: Point[] = []
  previous?: Point
  id: number
  from: Point
  look = 0
  private phase: number
  private lateral = 0
  private stalled = 0
  private closest = Infinity
  private redirect(edge: Edge, time: number, rain: number) {
    this.stalled = 0
    // A crossing is a commitment. A pedestrian can change their mind
    // on the kerb, but must always finish crossing once on the road.
    if (this.car) {
      // A blocked outbound walk can be abandoned without stranding the car.
      if (!this.returning) {
        this.returning = true
        this.path = [this.from]
        this.from = edge.to
        this.progress = edge.length - this.progress
        this.lateral *= -1
      }
      return
    }
    if (edge.cross && this.progress) return
    const alternate = itinerary(
      this.from,
      hash(this.id, this.trips),
      this.previous,
      this,
      time,
      rain,
      edge.to,
    )
    if (!alternate.length) return
    const old = this.path[0]
    if (old.visit) old.booked = false
    if (this.progress > 0) {
      // Walk back along the same pavement. Reversing both the position
      // along the edge and the side offset preserves the physical pose.
      alternate.push(this.from)
      this.from = edge.to
      this.progress = edge.length - this.progress
      this.lateral = -this.lateral
      this.previous = undefined
    }
    this.path = alternate
    this.closest = Infinity
    this.speed = 0
  }
  private stride: number
  private tempo: number
  constructor(
    id: number,
    from: Point,
    time = 0,
    rain = 0,
    routine?: Routine,
    lastRide = -Infinity,
    car?: Motor,
  ) {
    this.id = id
    this.from = from
    this.p = new V(from.x, sidewalkTop, from.z)
    this.variant = fraction(hash(id, 741), 41)
    this.role = role(id, this.variant)
    this.trips = routine?.trips ?? 0
    this.home = routine?.home
    this.workplace = routine?.workplace
    this.lastRide = lastRide
    this.phase = fraction(hash(id, 921), 5) * 2 * Math.PI
    this.tempo = fraction(hash(id, 817), 73) * 2 - 1
    this.stride = 1.19 + 0.14 * this.tempo + 0.24 * fraction(hash(id, 639), 17)
    if (car) {
      this.car = car
      this.boardingTime = life.exchange_seconds
      this.delivery = car.kind === 'van'
      this.path = [from.edges[0].to]
      this.yaw = this.heading
      return
    }
    const crossing = from.edges.find((e) => e.cross)
    if (crossing) {
      this.path = [crossing.to]
      this.rest = street.curb_wait_seconds * fraction(id, 211)
    } else this.plan(time, rain)
    this.yaw = this.heading
  }
  get next() {
    return this.path.at(-1)
  }
  get heading() {
    return this.next
      ? Math.atan2(this.next.x - this.from.x, this.next.z - this.from.z)
      : (this.from.face ?? this.yaw)
  }
  get edge() {
    return this.from.edges.find((e) => e.to === this.next)
  }
  get destination() {
    return this.path.length ? this.path[0].visit : this.from.visit
  }
  plan(time = 0, rain = 0) {
    this.closest = Infinity
    this.stalled = 0
    this.lateral = 0
    if (this.car) return
    if (this.from.visit) this.from.booked = false
    this.path = itinerary(this.from, hash(this.id, this.trips++), this.previous, this, time, rain)
    if (!this.path.length) {
      this.rest = cars.headway_seconds
      if (this.from.visit) this.from.booked = true
    }
  }
  private visit(dt: number, others: Walker[], player?: V) {
    const point = this.from,
      door = point.door!
    const walk = distance(point, door) + physics.body.radius
    const step = walk / street.walking_speed
    const slide = scenery.fleet.door_seconds
    const left = this.visitDuration - this.visitTime
    const out = left < this.visitDuration / 2
    if (
      out &&
      this.indoors &&
      left <= step + slide + dt &&
      (others.some((w) => w !== this && !w.indoors && distance(w.p, point) < 0.8) ||
        (player && Math.abs(player.y - sidewalkTop) < 2 && distance(player, point) < 0.8))
    )
      return
    this.visitTime = Math.min(this.visitDuration, this.visitTime + dt)
    const elapsed = Math.min(this.visitTime, this.visitDuration - this.visitTime)
    const f = MathUtils.clamp((elapsed - slide) / step, 0, 1)
    point.opening =
      MathUtils.smoothstep(elapsed, 0, slide) *
      (1 - MathUtils.smoothstep(elapsed, step + slide, step + 2 * slide))
    this.indoors = f >= 1
    const heading = Math.atan2(door.x - point.x, door.z - point.z) + (out ? Math.PI : 0)
    this.yaw += angleDelta(heading - this.yaw) * Math.min(1, dt * 10)
    this.look = 0
    // Clip the last step behind the drawn jamb. Keep the collision body
    // on the public side of the wall even while the resident is inside.
    const span = walk / (walk - physics.body.radius)
    const x = MathUtils.lerp(point.x, door.x, f * span),
      z = MathUtils.lerp(point.z, door.z, f * span)
    const pose = (this.threshold ??= this.p.clone())
    const moved = Math.hypot(pose.x - x, pose.z - z)
    pose.set(x, sidewalkTop, z)
    const outside = Math.min(f * span, 1 - physics.body.radius / distance(point, door))
    this.p.set(
      MathUtils.lerp(point.x, door.x, outside),
      sidewalkTop,
      MathUtils.lerp(point.z, door.z, outside),
    )
    this.speed = moved / Math.max(dt, Number.EPSILON)
    this.phase += (moved * 2 * Math.PI) / this.stride
    this.reach = this.speed ? Math.sin(this.phase) * 0.21 : 0
    this.lift = this.speed ? Math.cos(this.phase) : 0
    if (out && point.venue === 'shop' && !this.delivery) this.shopping = true
    if (out && point.venue === 'home') this.shopping = false
    if (this.visitTime >= this.visitDuration) {
      this.visitDuration = 0
      this.threshold = undefined
      this.rest = 0
      if (this.car) {
        this.returning = true
        this.path = [this.previous!]
      }
    }
  }
  tick(
    dt: number,
    time: number,
    traffic: readonly Motor[],
    others: Walker[],
    player?: V,
    blocks?: Obstacles,
    riders: readonly Rider[] = [],
    rain = 0,
    cityTime = time,
    alerts: readonly Motor[] = traffic,
  ) {
    if (this.car && (this.boardingTime > 0 || (this.returning && !this.next))) {
      const v = this.car
      this.boardingTime = MathUtils.clamp(
        this.boardingTime + (this.returning ? dt : -dt),
        0,
        life.exchange_seconds,
      )
      const f = this.boardingTime / life.exchange_seconds
      const side = v.lane.X
      const pose = (this.threshold ??= this.p.clone())
      pose.copy(this.p).lerp(v.p, f)
      pose.y = sidewalkTop - 0.38 * f * f
      this.yaw = (this.returning ? side > 0 : side < 0) ? Math.PI : 0
      this.reach = Math.sin(f * 2 * Math.PI) * 0.2
      this.lift = Math.cos(f * 2 * Math.PI)
      if (!f) this.threshold = undefined
      return
    }
    const edge = this.edge
    this.gesture = MathUtils.damp(this.gesture, 0, 7, dt)
    if (this.visitDuration) {
      this.visit(dt, others, player)
      return
    }
    // Let the rail frontage empty in waves as each train passes.
    if (
      !edge &&
      this.from.area === 'rail' &&
      this.from.venue === 'work' &&
      this.role === 'commuter' &&
      trainPulse(this.p.x, this.p.z, cityTime) > 0.9 &&
      cityTime - this.arrived > cars.headway_seconds
    )
      this.rest = 0
    const waiting = this.rest > 0 || !edge
    let pace = street.walking_speed * (1 + street.pace_variation * this.tempo)
    const peer =
      this.companion === undefined ? undefined : others.find((q) => q.id === this.companion)
    if (edge?.cross && this.progress) this.stalled = 0
    if (this.conversation > 0) {
      this.conversation = peer ? Math.max(0, this.conversation - dt) : 0
      if (this.conversation && peer) {
        const turn = angleDelta(Math.atan2(peer.p.x - this.p.x, peer.p.z - this.p.z) - this.yaw)
        this.yaw += MathUtils.clamp(turn, -dt * 3, dt * 3)
        this.look = MathUtils.damp(this.look, MathUtils.clamp(turn, -0.6, 0.6), 7, dt)
        this.speed = 0
        this.reach = MathUtils.damp(this.reach, 0, 12, dt)
        this.lift = MathUtils.damp(this.lift, 0, 12, dt)
        const speaking = Math.sin(this.conversation * 4) * (this.id < peer.id ? 1 : -1)
        this.gesture = MathUtils.damp(this.gesture, Math.max(0, speaking) * 1.25, 12, dt)
        return
      }
    }
    if (!edge?.cross) {
      if (peer && peer.next === this.next && peer.from === this.from) {
        const gap = this.progress - peer.progress
        if (gap > life.companion_gap_m) pace *= 0.35
        else if (gap > 0)
          pace = Math.min(pace, street.walking_speed * (1 + street.pace_variation * peer.tempo))
      }
      if (
        this.path[0]?.platform &&
        distance(this.p, this.path[0]) < cars.platform_radius * 2 &&
        traffic.some((v) => v.dwell && v.lane.key === this.path[0].platform?.lane.key)
      )
        pace *= 1.2
    }
    const check = edge?.cross && !this.progress
    const hold = waiting || (check && !safeToCross(edge.cross!, time, traffic, this.from, pace))
    const remaining = edge ? edge.length - this.progress : 0
    const after = this.path.at(-2)
    const heading = this.heading
    let lead = 0,
      bend = 0
    const stop = !after || !!edge?.to.edges.some((e) => e.to === after && e.cross)
    const leadDistance = 1.65
    if (edge && !edge.cross && after && !stop && remaining < leadDistance) {
      const turn = angleDelta(Math.atan2(after.x - edge.to.x, after.z - edge.to.z) - heading)
      lead = turn * (1 - MathUtils.smoothstep(remaining, 0, leadDistance))
      bend = turn * (1 - MathUtils.smoothstep(remaining, 0, 0.82))
    }
    // Look into turns first. At a crossing, check both directions while
    // standing on the kerb. At a shelter, look along the road for the bus.
    const idle =
      !check && (waiting || peer)
        ? Math.sin(time * (0.53 + 0.21 * this.variant) + (this.id % 31))
        : 0
    let glance = check
      ? 0.76 * Math.sin(time * 2.3 + (this.id % 31))
      : waiting
        ? (this.from.visit === 'shelter' ? 0.68 : 0.23) * idle ** 3
        : 0
    if (peer && !check && !edge?.cross && idle > 0)
      glance += idle * angleDelta(Math.atan2(peer.p.x - this.p.x, peer.p.z - this.p.z) - heading)
    // Brief eye contact while passing. Crossing checks always take priority.
    if (
      player &&
      !check &&
      !edge?.cross &&
      Math.abs(player.y - this.p.y) < 2 &&
      this.variant > 0.38
    ) {
      const x = player.x - this.p.x,
        z = player.z - this.p.z,
        d2 = x * x + z * z
      if (d2 < 10) {
        const angle = angleDelta(Math.atan2(x, z) - heading)
        glance +=
          angle *
          (1 - MathUtils.smoothstep(Math.abs(angle), 0.83, 1.62)) *
          (1 - MathUtils.smoothstep(d2, 2, 10))
      }
    }
    if (!check && !edge?.cross) {
      for (const v of alerts) {
        if (!(v.honking || (v.kind === 'rescue' && v.speed > cars.stopped_mps))) continue
        const gap = distance(this.p, v.p)
        if (gap > street.pavement_spacing_m) continue
        glance = angleDelta(Math.atan2(v.p.x - this.p.x, v.p.z - this.p.z) - heading)
        if (!waiting) pace *= 0.8
        break
      }
      if (
        waiting &&
        this.from.platform?.line === 'taxi' &&
        traffic.some(
          (v) => v.kind === 'taxi' && !v.dwell && distance(this.p, v.p) < street.pavement_spacing_m,
        )
      )
        this.gesture = MathUtils.damp(this.gesture, 2.3, 10, dt)
    }
    const turn = angleDelta(heading + bend * 0.5 - this.yaw)
    const focus = MathUtils.clamp(angleDelta(heading + lead + glance - this.yaw), -0.74, 0.74)
    this.look = MathUtils.damp(this.look, focus, 8, dt)
    this.yaw += MathUtils.clamp(turn * (1 - Math.exp(-dt * 9)), -dt * 4, dt * 4)
    if (hold || !edge) {
      this.speed = 0
      this.reach = MathUtils.damp(this.reach, 0, 13, dt)
      this.lift = MathUtils.damp(this.lift, 0, 16, dt)
      this.rest = Math.max(0, this.rest - dt)
      if (!this.rest && !edge) this.plan(cityTime, rain)
      if (!waiting && check) {
        this.stalled += dt
        const cycle = 2 * (cars.green_seconds + cars.amber_seconds + cars.clear_seconds)
        if (this.stalled > cycle) this.redirect(edge, cityTime, rain)
      }
      return
    }
    const { length, cross, to } = edge
    const dx = (to.x - this.from.x) / length,
      dz = (to.z - this.from.z) / length
    if (!cross) {
      if (stop) pace *= 0.22 + 0.78 * MathUtils.smoothstep(remaining, 0, 1.2)
      pace *= 1 - 0.28 * Math.min(1, Math.abs(lead))
      // Finish turning away from a counter before stepping off.
      pace *= 1 - MathUtils.smoothstep(Math.abs(turn), 0.65, 1.6)
    }
    // Steer early, then constrain the proposed step against the nearest
    // body. Right-hand passing also separates opposing flows on stripes.
    let shift = 0,
      nearest = Infinity,
      ox = 0,
      oz = 0,
      clearance = 0
    const avoid = (q: { x: number; z: number }, radius: number, other?: Walker) => {
      const x = q.x - this.p.x,
        z = q.z - this.p.z
      const gap = x * x + z * z
      if (gap > 10) return
      if (gap - radius * radius < nearest) {
        nearest = gap - radius * radius
        ox = q.x
        oz = q.z
        clearance = radius
      }
      const front = x * dx + z * dz,
        side = x * dz - z * dx
      if (front < -0.25 || front > 2.9 || Math.abs(side) > radius + 0.32) return
      if (other && other.speed > 0.1 && Math.cos(other.yaw - this.yaw) > 0.7 && front >= 0) {
        pace *= MathUtils.smoothstep(front, 0.85, 1.75)
        return
      }
      // Keep the chosen side while passing. Switch only when that
      // side leads into a wall or a street fixture.
      const sign = Math.abs(this.lateral) > 0.35 ? Math.sign(this.lateral) : side > 0.1 ? -1 : 1
      let strafe = sign * (radius + 0.18)
      if (!cross && blocks && front > 0) {
        const blocked = (offset: number) =>
          blocks.hit(this.p, { x: q.x + dz * offset, z: q.z - dx * offset }, 0.33)
        if (blocked(strafe)) strafe = blocked(-strafe) ? 0 : -strafe
      }
      if (Math.abs(strafe) > Math.abs(shift)) shift = strafe
      if (!cross && front >= 0 && Math.abs(side) < radius * 0.8)
        pace *= 0.35 + 0.65 * MathUtils.smoothstep(front, 0.5, 1.45)
    }
    for (const other of others)
      if (
        other !== this &&
        Math.abs(other.p.x - this.p.x) < 3.2 &&
        Math.abs(other.p.z - this.p.z) < 3.2
      )
        avoid(other.p, 0.64, other)
    if (player && Math.abs(player.y - this.p.y) < 2) avoid(player, 0.78)
    for (const r of riders)
      if (Math.abs(r.x - this.p.x) < 3.2 && Math.abs(r.z - this.p.z) < 3.2) avoid(r, 0.94)
    this.speed = MathUtils.lerp(this.speed, pace, Math.min(1, dt * 6))
    this.progress = Math.min(length, this.progress + this.speed * dt)
    const s = this.progress
    const stretch = Math.min(s, length - s)
    this.lateral = MathUtils.damp(this.lateral, shift, 5, dt)
    const margin = MathUtils.smoothstep(stretch, 0, 0.8)
    const bypass = shift
      ? MathUtils.clamp(this.lateral, -0.72, 0.72) *
        (after ? 1 : MathUtils.smoothstep(length - s, 0, 0.8))
      : 0
    const drift = MathUtils.lerp(bypass, this.lateral, margin) * (cross ? 0.65 : 1)
    let x = this.from.x + dx * s + dz * drift,
      z = this.from.z + dz * s - dx * drift
    // Quadratic fillets shared by the incoming and outgoing edge. Never
    // cut a corner into a crossing or round away a required stop.
    const round = (a: Point | undefined, vertex: Point, d: number, sign: number) => {
      if (!a || cross || d >= 0.85 || vertex.visit) return
      const other = vertex.edges.find((e) => e.to === a)
      if (!other || other.cross) return
      const r = Math.min(0.85, length / 2, other.length / 2)
      if (d >= r) return
      const weight = (r - d) ** 2 / (4 * r)
      x += weight * ((a.x - vertex.x) / other.length + dx * sign)
      z += weight * ((a.z - vertex.z) / other.length + dz * sign)
    }
    round(this.previous, this.from, s, 1)
    round(after, to, length - s, -1)
    {
      // Ease back to the centreline before a narrow gap. Never step
      // sideways through a post when another pedestrian passes it.
      const next = { x, z }
      if (!cross && drift && blocks?.hit(this.p, next, 0.34)) {
        next.x -= dz * drift
        next.z += dx * drift
      }
      // Slide around the current side of a stopped body even when
      // the nominal path has already advanced beyond its centre.
      if (nearest < 0.5) {
        const ax = this.p.x - ox,
          az = this.p.z - oz
        const gap = Math.hypot(ax, az)
        if (gap > 0) {
          const penetration = clearance - ((next.x - ox) * ax + (next.z - oz) * az) / gap
          if (penetration > 0) {
            next.x += (ax / gap) * penetration
            next.z += (az / gap) * penetration
          }
        }
      }
      const step = Math.hypot(next.x - this.p.x, next.z - this.p.z)
      if (step > dt * (pace + 1.35)) {
        const f = (dt * (pace + 1.35)) / step
        next.x = MathUtils.lerp(this.p.x, next.x, f)
        next.z = MathUtils.lerp(this.p.z, next.z, f)
      }
      if (!cross) {
        blocks?.project(next, 0.33)
        const d = Math.hypot(next.x - this.p.x, next.z - this.p.z)
        if (d > dt * (pace + 1.35)) {
          const f = (dt * (pace + 1.35)) / d
          next.x = MathUtils.lerp(this.p.x, next.x, f)
          next.z = MathUtils.lerp(this.p.z, next.z, f)
        }
      }
      x = next.x
      z = next.z
    }
    const y = cross
      ? MathUtils.lerp(
          worldgen.roads.road_height,
          sidewalkTop,
          MathUtils.smoothstep(curb - stretch, -0.14, 0.14),
        )
      : sidewalkTop
    // A continuous distance clock keeps a planted foot planted even
    // across very short graph edges. Ease both feet down at a real stop.
    const moved = Math.hypot(x - this.p.x, z - this.p.z)
    this.phase += (moved * 2 * Math.PI) / this.stride
    this.p.set(x, y, z)
    const moving = MathUtils.smoothstep(
      Math.min(this.speed, moved / Math.max(dt, Number.EPSILON)),
      0,
      0.65,
    )
    const weight = moving * (stop ? MathUtils.smoothstep(length - s, 0, 0.5) : 1)
    this.reach = ((Math.asin(Math.sin(this.phase)) * this.stride) / (2 * Math.PI)) * weight
    this.lift = Math.cos(this.phase) * weight
    // A projected step can be much shorter than the requested stride.
    // Limit the route cursor to the actual body, allowing the corner fillet.
    const gap = distance(this.p, to)
    // Through traffic may pass a waypoint shoulder to shoulder with a
    // person waiting there. Visits still require reaching the actual spot.
    const tolerance = after
      ? Math.max(physics.body.radius * 2, clearance)
      : to.door
        ? 0.08
        : physics.body.radius
    // A blocked corner may leave us already alongside the outgoing
    // pavement. Join it where we stand, never jumping to a shop or kerb.
    if (after && !cross && gap > tolerance && gap < curb && this.stalled > cars.headway_seconds) {
      const exit = to.edges.find((e) => e.to === after)
      if (exit && !exit.cross && !after.visit) {
        const u = (after.x - to.x) / exit.length,
          v = (after.z - to.z) / exit.length
        const forward = (x - to.x) * u + (z - to.z) * v
        const side = (x - to.x) * v - (z - to.z) * u
        const join = { x: to.x + forward * u, z: to.z + forward * v }
        if (
          forward > 0 &&
          forward < exit.length &&
          Math.abs(side) < tolerance &&
          !blocks?.hit(this.p, join, 0.33)
        ) {
          this.previous = this.from
          this.from = this.path.pop()!
          this.progress = forward
          this.lateral = side
          this.stalled = 0
          this.closest = Infinity
          return
        }
      }
    }
    if (gap > tolerance) {
      const along = (x - this.from.x) * dx + (z - this.from.z) * dz
      this.progress = Math.min(s, Math.max(0, along + physics.body.radius))
      if (!cross) {
        if (gap < this.closest - 0.1) {
          this.closest = gap
          this.stalled = 0
        } else if ((this.stalled += dt) > life.obstruction_seconds)
          this.redirect(edge, cityTime, rain)
      }
    }
    if (s >= length && gap <= tolerance) {
      this.closest = Infinity
      this.stalled = 0
      if (stop) this.speed = 0
      this.previous = this.from
      this.from = this.path.pop()!
      // A left/right offset is relative to the current direction. Carry
      // over only its projection onto the new edge when turning.
      this.lateral = after
        ? (x - to.x) * Math.cos(this.heading) - (z - to.z) * Math.sin(this.heading)
        : 0
      this.progress = 0
      if (!this.next && !this.from.visit) this.plan(cityTime, rain)
      else if (!this.next) {
        this.arrived = cityTime
        if (this.from.venue === 'home') this.home ??= this.from.id
        if (this.from.venue === 'work') this.workplace ??= this.from.id
        this.rest = this.from.platform
          ? cars.bus_interval_seconds * life.patience_intervals
          : street.curb_wait_seconds *
            (this.from.visit === 'shelter' ? 1.35 : this.from.visit === 'kiosk' ? 0.78 : 0.38) *
            (0.6 + 0.8 * fraction(hash(this.id, this.trips), 712))
        if (this.from.visit === 'shelter') this.rest *= 1 + rain
        if (this.from.venue === 'home' || this.role === 'busker') this.rest *= 3
        if (!this.from.platform) this.rest /= activity(this.from.area ?? 'court', cityTime)
        if (
          this.from.door &&
          (this.car || this.role !== 'busker') &&
          (this.from.venue !== 'shop' || shopPower(this.from.closure!, night(cityTime)) > 0.1)
        ) {
          this.rest = 0
          this.visitTime = 0
          const walk =
            (distance(this.from, this.from.door) + physics.body.radius) / street.walking_speed
          const stay = this.delivery
            ? life.delivery_seconds
            : life.visit_seconds * (0.75 + this.variant)
          this.visitDuration = 2 * (walk + 2 * scenery.fleet.door_seconds) + stay
          this.p.set(this.from.x, sidewalkTop, this.from.z)
        } else if (this.car && !this.returning) {
          this.returning = true
          this.path = [this.previous!]
          this.rest = 0
        }
      } else if (this.edge?.cross) this.rest = street.curb_wait_seconds * 0.16
    }
  }
}

// A walker only reacts to bodies within 3.2 m. Reuse buckets and
// scratch lists so neighbour queries create no arrays during a tick.
export class Nearby<T> {
  private cells = new Map<number, T[]>()
  private pool: T[][] = []
  private result: T[] = []
  clear() {
    for (const bin of this.cells.values()) {
      bin.length = 0
      this.pool.push(bin)
    }
    this.cells.clear()
  }
  add(x: number, z: number, value: T) {
    const key = Math.floor(x / 8) * 65536 + Math.floor(z / 8)
    let bin = this.cells.get(key)
    if (!bin) this.cells.set(key, (bin = this.pool.pop() ?? []))
    bin.push(value)
  }
  around(p: { x: number; z: number }, reach = 4) {
    this.result.length = 0
    for (let i = Math.floor((p.x - reach) / 8); i <= Math.floor((p.x + reach) / 8); i++)
      for (let j = Math.floor((p.z - reach) / 8); j <= Math.floor((p.z + reach) / 8); j++) {
        const bin = this.cells.get(i * 65536 + j)
        if (bin) for (const item of bin) this.result.push(item)
      }
    return this.result
  }
}

type Routine = { trips: number; home?: string; workplace?: string }
type Passenger = Routine & {
  id: number
  origin: string
  seat: number
  // Through riders remember the intermediate stop across all ticks of its dwell.
  intermediate?: string | null
}
type Vehicle = Motor | Shuttle
type Exchange = {
  passenger: Passenger
  start: V
  slot: Point
  elapsed: number
  boarding: boolean
  p: V
  yaw: number
  variant: number
}
export class FootTraffic {
  entrances: Point[] = []
  private drivers = new Map<Motor, { walker: Walker; goal: Point; door: Point }>()
  driverAway(v: Motor) {
    return this.drivers.has(v)
  }
  private errands(traffic: readonly Motor[], time: number, rain: number, player?: V) {
    for (const [v, trip] of this.drivers) {
      const { walker: w, goal, door } = trip
      goal.opening = door.opening
      if (
        v.dwell &&
        !v.free &&
        traffic.includes(v) &&
        this.covers(v.p) &&
        !(w.returning && !w.next && w.boardingTime >= life.exchange_seconds)
      )
        continue
      goal.booked = false
      goal.opening = 0
      this.drivers.delete(v)
      const index = this.walkers.indexOf(w)
      if (index >= 0) this.walkers.splice(index, 1)
      if (v.dwell && !v.free) v.dwell = Math.min(v.dwell, scenery.fleet.door_seconds)
    }
    if (!this.entrances.length) return
    for (const v of traffic) {
      if (
        !v.dwell ||
        v.free ||
        v.incident ||
        (v.kind !== 'coupe' && v.kind !== 'van') ||
        v.speed > cars.stopped_mps ||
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
      const start: Point = {
        x: v.p.x,
        z: v.p.z + side * (cars.parking_clearance + physics.body.radius),
        id: 'car/' + v.id,
        edges: [],
      }
      if (
        (player && distance(player, start) < 1) ||
        this.walkers.some((w) => !w.indoors && distance(w.p, start) < 0.85)
      )
        continue
      let best: Point | undefined,
        cost = Infinity
      for (const p of this.entrances) {
        if (
          p.booked ||
          Math.cos(p.face!) * side < 0.9 ||
          (p.z - start.z) * side <= 0 ||
          (p.z - start.z) * side > roads.sidewalk_width ||
          (p.venue === 'shop' && shopPower(p.closure!, night(time)) < 0.1)
        )
          continue
        const d = distance(start, p)
        const score = d * (v.kind === 'van' && p.venue === 'home' ? 2 : 1)
        if (d > life.driver_walk_m || score >= cost || this.obstacles?.hit(start, p, 0.36)) continue
        best = p
        cost = score
      }
      if (!best) continue
      // A private, reversible spur never introduces a shortcut into the shared graph.
      const door = { ...best, edges: [] as Edge[] },
        length = distance(start, door)
      start.edges.push({ to: door, length })
      door.edges.push({ to: start, length })
      const walker = new Walker(-1 - v.id, start, time, rain, undefined, -Infinity, v)
      best.booked = true
      this.walkers.push(walker)
      this.drivers.set(v, { walker, goal: best, door })
    }
  }
  queues = new Map<string, Point[]>()
  loads = new Map<Vehicle, Passenger[]>()
  exchanges = new Map<Vehicle, Exchange>()
  private memory = new Map<number, Routine & { lastRide: number }>()
  // Retain only identities outside the walking graph. A later inbound
  // service on the same line can bring a resident back after a round trip.
  private away = new Map<number, { passenger: Passenger; due: number }>()
  private leave(p: Passenger, time: number) {
    this.remember(p, time)
    const interval = p.origin.startsWith('A02/')
      ? cars.shuttle_interval_seconds
      : cars.bus_interval_seconds
    this.away.set(p.id, { passenger: p, due: time + interval })
    if (this.away.size > life.memory_size) this.away.delete(this.away.keys().next().value!)
  }
  private returning(key: string, time: number) {
    if (!this.away.size) return
    const line = key.slice(0, key.indexOf('/') + 1)
    for (const [id, { passenger, due }] of this.away) {
      if (time < due || !passenger.origin.startsWith(line)) continue
      this.away.delete(id)
      return passenger
    }
  }
  // One float instance attribute can carry 24 exact seat bits. Larger
  // custom capacities still count everyone in the simulation.
  seatMask(v: Vehicle) {
    const load = this.loads.get(v)
    if (!load) return 0
    let mask = 0
    for (const p of load) if (p.seat < 24) mask |= 1 << p.seat
    return mask
  }
  boarded = 0
  alighted = 0
  private remember({ id, trips, home, workplace }: Routine & { id: number }, lastRide: number) {
    this.memory.delete(id)
    this.memory.set(id, { trips, home, workplace, lastRide })
    if (this.memory.size > life.memory_size) this.memory.delete(this.memory.keys().next().value!)
  }
  private service(
    v: Vehicle,
    key: string,
    left: number,
    door: V,
    time: number,
    rain: number,
    dt: number,
  ) {
    if (left <= 0) return
    const slots = this.queues.get(key)
    const load = this.loads.get(v) ?? []
    for (const p of load) if (p.origin !== key && p.intermediate === null) p.intermediate = key
    const gettingOff = (p: Passenger) => p.origin !== key && p.intermediate !== key
    if (!slots) {
      // Beyond detailed pavements end the trip statistically at the next stop.
      for (let i = load.length - 1; i >= 0; i--)
        if (gettingOff(load[i])) this.leave(load.splice(i, 1)[0], time)
      if (!load.length) this.loads.delete(v)
      return
    }
    let exchange = this.exchanges.get(v)
    if (!exchange) {
      const duration = 'shuttle' in v ? cars.dwell_seconds : v.stopDuration
      if (
        left > duration - scenery.fleet.door_seconds ||
        left < life.exchange_seconds + scenery.fleet.door_seconds
      )
        return
      const out = load.findIndex(gettingOff)
      const slot = slots[0]
      const available = !this.walkers.some((w) => distance(w.p, slot) < 0.75)
      if (out >= 0 && !available) return
      const passenger =
        out >= 0
          ? load.splice(out, 1)[0]
          : available && !load.length
            ? this.returning(key, time)
            : undefined
      if (passenger) {
        exchange = {
          passenger,
          slot,
          elapsed: 0,
          boarding: false,
          start: new V(slot.x, sidewalkTop, slot.z),
          p: door.clone(),
          yaw: 0,
          variant: fraction(hash(passenger.id, 741), 41),
        }
      } else {
        const capacity =
          'shuttle' in v ? life.shuttle_capacity : v.kind === 'taxi' ? 1 : life.bus_capacity
        if (load.length >= capacity) return
        let first: Walker | undefined
        for (const w of this.walkers)
          if (!w.next && w.from.platform?.id === key && (!first || w.arrived < first.arrived))
            first = w
        if (!first) return
        this.walkers.splice(this.walkers.indexOf(first), 1)
        const { id, trips, variant } = first
        let seat = hash(id, trips) % capacity
        while (load.some((p) => p.seat === seat)) seat = (seat + 1) % capacity
        const through =
          key.startsWith('N07/') && (first.role === 'commuter' || first.role === 'shift worker')
        exchange = {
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
      this.exchanges.set(v, exchange)
    }
    const e = exchange,
      { slot, passenger } = e
    e.elapsed += dt
    const f = Math.min(1, e.elapsed / life.exchange_seconds)
    e.p.copy(e.start).lerp(door, e.boarding ? f : 1 - f)
    e.yaw = Math.atan2(door.x - e.start.x, door.z - e.start.z) + (e.boarding ? 0 : Math.PI)
    if (f < 1) return
    this.exchanges.delete(v)
    if (e.boarding) {
      slot.booked = false
      load.push(passenger)
      this.loads.set(v, load)
      this.boarded++
    } else {
      const w = new Walker(passenger.id, slot, time, rain, passenger, time)
      slot.booked = true
      this.walkers.push(w)
      this.alighted++
    }
  }
  dwell(v: Motor) {
    const id = 'N07/' + v.lane.key
    const queue = this.walkers.filter((w) => !w.next && w.from.platform?.id === id).length
    const exiting =
      this.loads
        .get(v)
        ?.filter((p) => p.origin !== id && p.intermediate !== null && p.intermediate !== id)
        .length ?? 0
    const count = exiting + queue
    return Math.max(
      cars.dwell_seconds,
      2 * scenery.fleet.door_seconds + count * life.exchange_seconds,
    )
  }
  waitingForTaxi(lane: string) {
    return (
      this.queues.has('taxi/' + lane) &&
      this.walkers.some((w) => w.from.platform?.id === 'taxi/' + lane && !w.next)
    )
  }
  private door = new V()
  private exchange(
    dt: number,
    time: number,
    rain: number,
    traffic: readonly Motor[],
    shuttles: readonly Shuttle[],
  ) {
    for (const v of traffic)
      if ((v.kind === 'bus' || v.kind === 'taxi') && v.dwell && !v.free) {
        const { X, Z } = v.lane
        this.door.copy(v.p)
        const front = v.kind === 'bus' ? 3.55 : -0.6
        this.door.x += front * X - (v.width / 2) * Z
        this.door.z += front * Z + (v.width / 2) * X
        this.service(
          v,
          (v.kind === 'bus' ? 'N07/' : 'taxi/') + v.lane.key,
          v.dwell,
          this.door,
          time,
          rain,
          dt,
        )
      }
    for (const v of shuttles)
      if (v.at) {
        this.door.copy(v.at.p)
        // Continue past the threshold so the last step is behind the door frame.
        this.door.z += v.width / 2 - physics.body.radius
        this.door.y = sidewalkTop + worldgen.roads.curb_height
        this.service(v, v.at.id, cars.dwell_seconds - v.clock, this.door, time, rain, dt)
      }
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

  private neighbours = new Nearby<Walker>()
  private bikes = new Nearby<Rider>()
  walkers: Walker[] = []
  private anchor = new V(Infinity, 0, Infinity)
  covers(p: { x: number; z: number }) {
    return distance(this.anchor, p) < scenery.visibility.model_end + chunkSize
  }
  private chance = -1
  private spacing = 0
  private obstacles?: Obstacles
  stream(
    eye: V,
    obstacles?: Obstacles,
    platforms: Platform[] = [],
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
    const old = this.walkers
    this.walkers = this.walkers.filter((w) => {
      if (w.car) return true
      if (distance(w.p, eye) > radius + chunkSize || fraction(w.id, 77) >= this.chance) return false
      const from = points.get(w.from.id),
        next = w.next && points.get(w.next.id)
      if (!from || (w.next && !next)) return false
      if (w.visitDuration) {
        if (!from.door) return false
        from.opening = w.from.opening
      }
      w.from = from
      const mapped: Point[] = []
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
    })
    const kept = new Set(this.walkers)
    for (const w of old) if (!kept.has(w)) this.remember(w, w.lastRide)
    for (const [id, home] of homes) {
      if (home.edges.length < 2) continue
      const saved = this.memory.get(id)
      const person = new Walker(id, home, time, rain, saved, saved?.lastRide)
      if (person.next) this.walkers.push(person)
    }
    if (opening) {
      // The first departure is already at the kerb. Start the closest
      // traveller assigned to each scheduled stop there, once per city.
      const waiting = new Map<string, Walker>()
      for (const w of this.walkers) {
        const goal = w.path[0]
        const stop = goal?.platform
        if (!stop || stop.line === 'taxi') continue
        const prev = waiting.get(stop.id)
        if (!prev || distance(w.p, goal) < distance(prev.p, prev.path[0])) waiting.set(stop.id, w)
      }
      for (const w of waiting.values()) {
        w.from = w.path[0]
        w.path = []
        w.p.set(w.from.x, sidewalkTop, w.from.z)
        w.yaw = w.heading
        w.arrived = time
        w.rest = cars.bus_interval_seconds * life.patience_intervals
      }
    }
  }
  tick(
    dt: number,
    time: number,
    cars: readonly Motor[],
    player?: V,
    riders: readonly Rider[] = [],
    rain = 0,
    shuttles: readonly Shuttle[] = [],
    cityTime = time,
  ) {
    this.errands(cars, cityTime, rain, player)
    this.exchange(dt, cityTime, rain, cars, shuttles)
    const alerts = cars.filter((v) => v.honking || v.kind === 'rescue')
    this.neighbours.clear()
    this.bikes.clear()
    for (const w of this.walkers) if (!w.indoors) this.neighbours.add(w.p.x, w.p.z, w)
    for (const r of riders) this.bikes.add(r.x, r.z, r)
    for (const w of this.walkers) {
      const near = this.neighbours.around(w.p)
      if (w.indoors || w.visitDuration || w.car) w.companion = undefined
      if (w.companion !== undefined && !near.some((q) => q.id === w.companion))
        w.companion = undefined
      if (
        w.companion === undefined &&
        !w.car &&
        w.next &&
        fraction(hash(w.id, 842), 31) < life.pair_fraction
      ) {
        const friend = near.find(
          (q) =>
            q !== w &&
            !q.car &&
            q.companion === undefined &&
            q.next === w.next &&
            q.from === w.from &&
            distance(q.p, w.p) < life.companion_gap_m,
        )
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
        fraction(hash(w.id, w.trips), 361) < life.conversation_fraction
      ) {
        const friend = near.find(
          (q) =>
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
            !this.obstacles?.hit(w.p, q.p, 0.3),
        )
        if (friend) {
          w.companion = friend.id
          friend.companion = w.id
          w.lastChat = w.trips
          friend.lastChat = friend.trips
          w.conversation = friend.conversation = life.conversation_seconds
        }
      }
      w.tick(
        dt,
        time,
        cars,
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
}
