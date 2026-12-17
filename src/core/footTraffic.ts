import type { Rider } from './cycles.ts'
import type { Obstacles } from './obstacles.ts'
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
type Visit = 'shelter' | 'kiosk' | 'frontage'
type Point = {
  x: number
  z: number
  id: string
  edges: Edge[]
  face?: number
  visit?: Visit
  booked?: boolean
}
type Edge = { to: Point; length: number; cross?: Crossing }
const distance = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.hypot(a.x - b.x, a.z - b.z)
const key = (x: number, z: number) => Math.round(x * 100) + ',' + Math.round(z * 100)
const curb = 1.4 // walking line and crossing endpoints, in metres from the kerb
const halfX = (half: number) => (half === roads.major_width / 2 ? laneHalf : half)

// Build a connected perimeter for each dry block. Split it at every marked
// crossing so pedestrians never take diagonal shortcuts through a junction.
export function footways(eye: V, radius: number, blocksField?: Obstacles) {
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
      if (points.has(key(x, z)) || (blocksField && !blocksField.clear(x, z, 0.36))) return
      if (blocksField?.hit(entry, { x, z }, 0.33)) return
      const stop = node(x, z, true)
      connect(entry, stop)
      if (!stop.edges.length) return
      stop.face = yaw
      stop.visit = visit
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
  return { points, homes }
}

// Select a reachable frontage from the shortest-path tree. Penalise
// kerb waits and favour visiting a different street over retracing steps.
function itinerary(start: Point, seed: number, previous?: Point) {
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
    if (p !== start && p.visit && !p.booked) {
      const rank =
        fraction(hash(seed, p.x * 100, p.z * 100), 69) *
        (p.face === start.face ? 0.65 : 1) *
        (p.visit === preference ? 3 : p.visit === 'frontage' ? 1 : 2) *
        MathUtils.smoothstep(cost.get(p)!, 0, street.pavement_spacing_m)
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
  path: Point[] = []
  previous?: Point
  id: number
  from: Point
  look = 0
  private phase: number
  private lateral = 0
  private stride: number
  private tempo: number
  constructor(id: number, from: Point) {
    this.id = id
    this.from = from
    this.p = new V(from.x, sidewalkTop, from.z)
    this.variant = fraction(hash(id, 741), 41)
    this.phase = fraction(hash(id, 921), 5) * 2 * Math.PI
    this.tempo = fraction(hash(id, 817), 73) * 2 - 1
    this.stride = 1.19 + 0.14 * this.tempo + 0.24 * fraction(hash(id, 639), 17)
    const crossing = from.edges.find((e) => e.cross)
    if (crossing) {
      this.path = [crossing.to]
      this.rest = street.curb_wait_seconds * fraction(id, 211)
    } else this.plan()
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
  plan() {
    if (this.from.visit) this.from.booked = false
    this.path = itinerary(this.from, hash(this.id, this.trips++), this.previous)
  }
  tick(
    dt: number,
    time: number,
    traffic: readonly Motor[],
    others: Walker[],
    player?: V,
    blocks?: Obstacles,
    riders: readonly Rider[] = [],
  ) {
    const edge = this.edge
    const waiting = this.rest > 0 || !edge
    let pace = street.walking_speed * (1 + street.pace_variation * this.tempo)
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
    let glance = check
      ? 0.76 * Math.sin(time * 2.3 + (this.id % 31))
      : waiting
        ? (this.from.visit === 'shelter' ? 0.68 : 0.23) *
          Math.sin(time * (0.53 + 0.21 * this.variant) + (this.id % 31)) ** 3
        : 0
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
    const turn = angleDelta(heading + bend * 0.5 - this.yaw)
    const focus = MathUtils.clamp(angleDelta(heading + lead + glance - this.yaw), -0.74, 0.74)
    this.look = MathUtils.damp(this.look, focus, 8, dt)
    this.yaw += MathUtils.clamp(turn * (1 - Math.exp(-dt * 9)), -dt * 4, dt * 4)
    if (hold || !edge) {
      this.speed = 0
      this.reach = MathUtils.damp(this.reach, 0, 13, dt)
      this.lift = MathUtils.damp(this.lift, 0, 16, dt)
      this.rest = Math.max(0, this.rest - dt)
      if (!this.rest && !edge) this.plan()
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
      const sign = side > 0.1 ? -1 : 1
      const strafe = sign * (radius + 0.18)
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
    const drift = this.lateral * MathUtils.smoothstep(stretch, 0, 0.8) * (cross ? 0.65 : 1)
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
    this.phase += (Math.hypot(x - this.p.x, z - this.p.z) * 2 * Math.PI) / this.stride
    this.p.set(x, y, z)
    const moving = MathUtils.smoothstep(this.speed, 0, 0.65)
    const weight = moving * (stop ? MathUtils.smoothstep(length - s, 0, 0.5) : 1)
    this.reach = ((Math.asin(Math.sin(this.phase)) * this.stride) / (2 * Math.PI)) * weight
    this.lift = Math.cos(this.phase) * weight
    if (s >= length) {
      if (stop) this.speed = 0
      this.previous = this.from
      this.from = this.path.pop()!
      this.progress = 0
      if (!this.next && !this.from.visit) this.plan()
      else if (!this.next)
        this.rest =
          street.curb_wait_seconds *
          (this.from.visit === 'shelter' ? 1.35 : this.from.visit === 'kiosk' ? 0.78 : 0.38) *
          (0.6 + 0.8 * fraction(hash(this.id, this.trips), 712))
      else if (this.edge?.cross) this.rest = street.curb_wait_seconds * 0.16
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

export class FootTraffic {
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
  stream(eye: V, obstacles?: Obstacles) {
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
    this.anchor.copy(eye)
    const { points, homes } = footways(eye, radius, obstacles)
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
      const goal = w.path[0] ?? from
      if (goal.visit) goal.booked = true
      homes.delete(w.id)
      return true
    })
    for (const [id, home] of homes) {
      if (home.edges.length < 2) continue
      const person = new Walker(id, home)
      if (person.next) this.walkers.push(person)
    }
  }
  tick(
    dt: number,
    time: number,
    cars: readonly Motor[],
    player?: V,
    riders: readonly Rider[] = [],
  ) {
    this.neighbours.clear()
    this.bikes.clear()
    for (const w of this.walkers) this.neighbours.add(w.p.x, w.p.z, w)
    for (const r of riders) this.bikes.add(r.x, r.z, r)
    for (const w of this.walkers)
      w.tick(
        dt,
        time,
        cars,
        this.neighbours.around(w.p),
        player,
        this.obstacles,
        this.bikes.around(w.p),
      )
  }
}
