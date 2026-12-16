import { MathUtils, Vector3 as V } from 'three'
import { scenery, worldgen, roadTraffic as cars, physics } from './config.ts'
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
    s.pavement_spacing_m >= 2 &&
    s.cycle_spacing_m >= 4 &&
    s.cyclist_density >= 0 &&
    s.cyclist_density <= 2 &&
    Number.isFinite(s.pavement_spacing_m + s.cycle_spacing_m)
  ))
    throw RangeError('Invalid street crowd density or spacing')
}
validateCrowd()

type Crossing = { walk: Walk; signal: Node }
type Point = { x: number; z: number; id: string; edges: Edge[]; face?: number }
type Edge = { to: Point; length: number; cross?: Crossing }
const distance = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.hypot(a.x - b.x, a.z - b.z)
const key = (x: number, z: number) => Math.round(x * 100) + ',' + Math.round(z * 100)
const curb = 1.4 // walking line and crossing endpoints, in metres from the kerb
const halfX = (half: number) => (half === roads.major_width / 2 ? laneHalf : half)

// Build a connected perimeter for each dry block. Split it at every marked
// crossing so pedestrians never take diagonal shortcuts through a junction.
export function footways(eye: V, radius: number) {
  const points = new Map<string, Point>()
  const homes = new Map<number, Point>()
  function node(x: number, z: number) {
    const id = key(x, z)
    let p = points.get(id)
    if (!p) {
      p = { id, x, z, edges: [] }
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
    a.edges.push({ to: b, length, cross })
    b.edges.push({ to: a, length, cross })
  }
  const reach = radius + roads.major_spacing
  const xs = roadsBetween(eye.x - reach, eye.x + reach),
    zs = roadsBetween(eye.z - reach, eye.z + reach)
  // Footway detours use the same plots as shelters and kiosks.
  const obstacles: { across: boolean; line: number; at: number; half: number; offset: number }[] =
    []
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
              line: shelter.x,
              at: shelter.z,
              half: 2.25,
              offset: x + 0.4,
            })
          const kiosk = kioskAt(x, z, X, Z, seed)
          if (kiosk)
            obstacles.push({
              across: true,
              line: kiosk.z,
              at: kiosk.x,
              half: 0.85,
              offset: z + 2.22,
            })
        }
    }
  }
  const gates: Point[] = []
  for (const walk of crossings(eye, reach, 1)) {
    if (walk.raised) continue
    const { x, z, alongX, half } = walk
    const dx = alongX ? half + curb : 0,
      dz = alongX ? 0 : half + curb
    const a = node(x - dx, z - dz),
      b = node(x + dx, z + dz)
    gates.push(a, b)
    const id = hash(worldgen.seed, x * 100, z * 100, 901)
    if (distance(a, eye) <= radius && fraction(id, 77) < street.pedestrian_chance)
      homes.set(id, walk.offset > 0.5 ? a : b)
    connect(a, b, { walk, signal: new Node(nearestRoad(x).position, nearestRoad(z).position) })
  }
  function side(across: boolean, line: number, start: number, end: number, face: number) {
    const blocks = obstacles.filter(
      (o) => o.across === across && Math.abs(o.line - line) < 1.1 && o.at > start && o.at < end,
    )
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
    for (const p of gates)
      if ((across ? p.z : p.x) === line && along(p) > start && along(p) < end) path.push(p)
    const count = Math.max(1, Math.ceil((end - start) / street.pavement_spacing_m))
    for (let i = 0; i < count; i++) {
      const seed = hash(worldgen.seed, line * 100, start * 100, i, +across)
      const spot = start + ((end - start) * (i + 0.32 + 0.36 * fraction(seed, 91))) / count
      if (path.some((q) => Math.abs(along(q) - spot) < 0.85)) continue
      const p = at(spot)
      p.face = face
      path.push(p)
      if (distance(p, eye) <= radius && fraction(seed, 77) < street.pedestrian_chance)
        homes.set(seed, p)
    }
    path.sort((a, b) => along(a) - along(b))
    for (let i = 1; i < path.length; i++) connect(path[i - 1], path[i])
  }
  for (let i = 1; i < xs.length; i++)
    for (let j = 1; j < zs.length; j++) {
      const x = xs[i - 1].position + halfX(xs[i - 1].half) + curb,
        X = xs[i].position - halfX(xs[i].half) - curb
      const z = zs[j - 1].position + zs[j - 1].half + curb,
        Z = zs[j].position - zs[j].half - curb
      if (x > X || z > Z) continue
      side(true, z, x, X, 0)
      side(true, Z, x, X, Math.PI)
      side(false, x, z, Z, Math.PI / 2)
      side(false, X, z, Z, -Math.PI / 2)
    }
  return { points, homes }
}

// Select a reachable frontage from the shortest-path tree. Penalise
// kerb waits and favour visiting a different street over retracing steps.
function itinerary(start: Point, seed: number, previous?: Point) {
  const fringe = new Set([start]),
    cost = new Map([[start, 0]]),
    parent = new Map<Point, Point>()
  let best: Point | undefined,
    score = -1
  for (let visited = 0; fringe.size && visited < 48; visited++) {
    let p = fringe.values().next().value!
    for (const q of fringe) if (cost.get(q)! < cost.get(p)!) p = q
    fringe.delete(p)
    if (p !== start && p.face !== undefined) {
      const rank =
        fraction(hash(seed, p.x * 100, p.z * 100), 69) * (p.face === start.face ? 0.45 : 1)
      if (rank > score) {
        score = rank
        best = p
      }
    }
    for (const e of p.edges) {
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
  path: Point[] = []
  previous?: Point
  id: number
  from: Point
  constructor(id: number, from: Point) {
    this.id = id
    this.from = from
    this.p = new V(from.x, sidewalkTop, from.z)
    this.variant = fraction(id, 41)
    this.plan()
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
  plan() {
    this.path = itinerary(this.from, hash(this.id, this.trips++), this.previous)
  }
  tick(dt: number, time: number, traffic: readonly Motor[], others: Walker[], player?: V) {
    const turn = this.heading - this.yaw
    this.yaw += MathUtils.clamp(Math.atan2(Math.sin(turn), Math.cos(turn)), -dt * 5, dt * 5)
    const edge = this.edge
    if (this.rest > 0 || !edge) {
      this.rest -= dt
      if (this.rest <= 0 && !edge) this.plan()
      return
    }
    const { length, cross, to } = edge

    const dx = (to.x - this.from.x) / length,
      dz = (to.z - this.from.z) / length
    let pace = street.walking_speed * (0.86 + 0.28 * this.variant),
      shift = 0
    if (!this.progress && cross && !safeToCross(cross, time, traffic, this.from, pace)) return
    if (!cross) {
      const avoid = (q: V, other?: Walker) => {
        const x = q.x - this.p.x,
          z = q.z - this.p.z
        const front = x * dx + z * dz
        if (front < 0 || front > 2.6 || Math.abs(x * dz - z * dx) > 1.1) return
        if (other && Math.cos(other.heading - this.heading) > 0.7) {
          pace *= MathUtils.smoothstep(front, 0.85, 1.75)
        } else {
          shift = 0.57
          if (!other) pace *= MathUtils.smoothstep(front, 0.65, 1.45)
        }
      }
      for (const other of others) if (other !== this) avoid(other.p, other)
      if (player && Math.abs(player.y - this.p.y) < 2) avoid(player)
    }
    this.speed = MathUtils.lerp(this.speed, pace, Math.min(1, dt * 6))
    this.progress = Math.min(length, this.progress + this.speed * dt)
    const s = this.progress
    const stretch = Math.min(s, length - s)
    const side = (this.p.x - this.from.x) * dz - (this.p.z - this.from.z) * dx
    const drift = MathUtils.lerp(side, shift, Math.min(1, dt * 4)) * Math.min(1, stretch)
    const y = cross
      ? MathUtils.lerp(
          worldgen.roads.road_height,
          sidewalkTop,
          MathUtils.smoothstep(curb - stretch, -0.14, 0.14),
        )
      : sidewalkTop
    this.p.set(this.from.x + dx * s + dz * drift, y, this.from.z + dz * s - dx * drift)
    const cycle = length / Math.max(1, Math.round(length / 1.44)),
      phase = (s * 2 * Math.PI) / cycle
    this.reach = (Math.asin(Math.sin(phase)) * cycle) / (2 * Math.PI)
    this.lift =
      Math.cos(phase) * MathUtils.smoothstep(stretch, 0, cycle / 4) * Math.min(1, this.speed)
    if (s >= length) {
      this.previous = this.from
      this.from = this.path.pop()!
      this.progress = 0
      if (!this.next && this.from.face === undefined) this.plan()
      else if (!this.next)
        this.rest = street.curb_wait_seconds * (0.22 + 0.55 * fraction(this.id, this.trips))
      else if (this.edge?.cross) this.rest = street.curb_wait_seconds * 0.16
    }
  }
}

export class FootTraffic {
  walkers: Walker[] = []
  private anchor = new V(Infinity, 0, Infinity)
  covers(p: { x: number; z: number }) {
    return distance(this.anchor, p) < scenery.visibility.model_end + chunkSize
  }
  private chance = -1
  private spacing = 0
  stream(eye: V) {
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
    this.anchor.copy(eye)
    const { points, homes } = footways(eye, radius)
    this.walkers = this.walkers.filter((w) => {
      if (distance(w.p, eye) > radius + chunkSize || fraction(w.id, 77) >= this.chance) return false
      const from = points.get(w.from.id),
        next = w.next && points.get(w.next.id)
      if (!from || (w.next && !next)) return false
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
      homes.delete(w.id)
      return true
    })
    for (const [id, home] of homes) {
      if (home.edges.length < 2) continue
      const person = new Walker(id, home)
      const crossing = home.edges.find((e) => e.cross)
      if (crossing) {
        person.path = [crossing.to]
        person.yaw = person.heading
        person.rest = street.curb_wait_seconds * fraction(id, 211)
      }
      if (person.next) this.walkers.push(person)
    }
  }
  tick(dt: number, time: number, cars: readonly Motor[], player?: V) {
    for (const w of this.walkers) w.tick(dt, time, cars, this.walkers, player)
  }
}
