// Pavement route graph for pedestrians. Builds a connected walking line
// around every dry block near the eye, with spurs to shop doors, shelters,
// kiosks and transit queues, and signalled links across marked crossings.

import { MathUtils, Vector3 } from 'three'

import { scenery, worldgen, roadTraffic, physics, cityLife } from './config.ts'
import { address, pedestrianArea, type Area, type Entrance, type Venue } from './city-life.ts'
import { crossings, kerbSetback, kioskAt, shelterAt, type Walk } from './crosswalks.ts'
import { passages } from './passages.ts'
import { Node } from './lanes.ts'
import type { Obstacles } from './obstacles.ts'
import { chunkSize, nearestRoad, roadsBetween, spans } from './roads.ts'
import { fraction, hash } from './seed.ts'
import { laneHalf } from './street-plan.ts'
import type { StreetStop } from './transit.ts'
import { pierOffset, supports } from './viaduct.ts'
import { dryLot, touchesChannel } from './waterways.ts'
import type { World } from './world.ts'

const { roads } = worldgen
const { street } = scenery

/** Clearance radius used when projecting free waypoints out of obstacles, in metres. */
const projectionRadius = 0.65

/** Body radius used for clearance and line-of-sight tests along spurs, in metres. */
const spurClearance = 0.33

/** Free radius required at a new stopping spot, in metres. */
const spotClearance = 0.36

/** Distance over which the walking line eases back after a fixture, in metres. */
const detourEase = 1.5

/** Distance from the kerb at which pedestrians board the N07 bus, in metres along the lane. */
const busDoorAlong = 3.55

/** Taxi rear door position along the lane, in metres. */
const taxiDoorAlong = -0.6

/** Why a pedestrian stops at a waypoint. */
export type Visit = 'shelter' | 'kiosk' | 'frontage' | 'platform'

/** A marked crossing and the junction whose signals govern it. */
export type KerbCrossing = { walk: Walk; signal: Node }

/** Undirected link between waypoints. `cross` marks a road crossing. */
export type WalkEdge = { to: Waypoint; length: number; covered?: boolean; cross?: KerbCrossing }

/**
 * A node in the pavement graph. Positions are in world metres. `id` is a
 * stable key derived from the rounded position, so a rebuilt graph can
 * remap walkers onto the same physical spot.
 */
export type Waypoint = {
  x: number
  z: number
  id: string
  edges: WalkEdge[]
  /** Yaw in radians a visitor faces while stopped here. */
  face?: number
  visit?: Visit
  /** Reserved by a walker already heading here or standing here. */
  booked?: boolean
  area?: Area
  venue?: Venue
  /** Shop closing code passed to `shopPower`. */
  closure?: number
  platform?: StreetStop
  /** The first queue slot is kept free for alighting passengers. */
  exitOnly?: boolean
  door?: Entrance
  /** Door opening fraction in [0, 1], written by the visiting walker. */
  opening?: number
}

/** Planar distance between two points, in metres. */
export const distance = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.hypot(a.x - b.x, a.z - b.z)

/** Stable waypoint key at centimetre precision. */
const pointKey = (x: number, z: number) => Math.round(x * 100) + ',' + Math.round(z * 100)

/** Arterial carriageways leave room for bridge footways, so use the lane half-width. */
const carriagewayHalf = (half: number) => (half === roads.major_width / 2 ? laneHalf : half)

/**
 * True when a north-south pavement line is the kerb of an arterial, where a cycle lane runs
 * between the kerb and the traffic lanes. Both kerbs of every arterial qualify.
 */
function besideCycleLane(line: number) {
  const road = nearestRoad(line)
  return (
    road.half === roads.major_width / 2 &&
    Math.abs(Math.abs(line - road.position) - (laneHalf + kerbSetback)) < 1e-6
  )
}

/**
 * A street fixture that the walking line bends around: a viaduct pier,
 * a bus shelter or a kiosk. `line` is the fixed coordinate of the pavement
 * it sits on and `at` its position along that pavement.
 */
type Fixture = {
  visit?: Visit
  /** True when the pavement runs along X, so `line` is a Z coordinate. */
  runsAlongX: boolean
  line: number
  at: number
  /** Half length of the fixture along the pavement, in metres. */
  half: number
  /** Coordinate of the walking line while passing the fixture. */
  detourLine: number
}

/**
 * Build a connected perimeter for each dry block within `radius` metres of
 * `eye`. Each side is split at every marked crossing so pedestrians never
 * take diagonal shortcuts through a junction. `homes` maps seeded walker
 * IDs to spawn points, `queues` maps platform IDs to their queue slots.
 */
export function footways(
  eye: Vector3,
  radius: number,
  blocksField?: Obstacles,
  platforms: StreetStop[] = [],
  world?: World,
) {
  const builder = new FootwayBuilder(eye, radius, blocksField, world)
  builder.build()
  const queues = builder.addPlatformQueues(platforms)
  return { points: builder.points, homes: builder.homes, queues }
}

class FootwayBuilder {
  readonly points = new Map<string, Waypoint>()
  readonly homes = new Map<number, Waypoint>()

  private readonly eye: Vector3
  private readonly radius: number
  private readonly field: Obstacles | undefined
  private readonly world: World | undefined
  private readonly reach: number
  private fixtures: Fixture[] = []

  // A side only uses gates on its exact walking line. Keep insertion
  // order within each line so ties in the route graph stay deterministic.
  private readonly horizontalGates = new Map<number, Waypoint[]>()
  private readonly verticalGates = new Map<number, Waypoint[]>()

  constructor(eye: Vector3, radius: number, field?: Obstacles, world?: World) {
    this.eye = eye
    this.radius = radius
    this.field = field
    this.world = world
    this.reach = radius + roads.major_spacing
  }

  build() {
    const { eye, reach, radius } = this
    const xs = roadsBetween(eye.x - reach, eye.x + reach),
      zs = roadsBetween(eye.z - reach, eye.z + reach)
    this.fixtures = collectFixtures(eye, reach)
    this.addCrossings()
    for (let i = 1; i < xs.length; i++)
      for (let j = 1; j < zs.length; j++) {
        const minX = xs[i - 1].position + carriagewayHalf(xs[i - 1].half) + kerbSetback,
          maxX = xs[i].position - carriagewayHalf(xs[i].half) - kerbSetback
        const minZ = zs[j - 1].position + zs[j - 1].half + kerbSetback,
          maxZ = zs[j].position - zs[j].half - kerbSetback
        if (minX > maxX || minZ > maxZ) continue
        // Keep a complete extra block around the retention circle.
        const outside = Math.hypot(
          Math.max(0, minX - eye.x, eye.x - maxX),
          Math.max(0, minZ - eye.z, eye.z - maxZ),
        )
        if (outside > radius + chunkSize + roads.minor_spacing) continue
        const north = this.addSide(true, minZ, minX, maxX, 0)
        const south = this.addSide(true, maxZ, minX, maxX, Math.PI)
        const west = this.addSide(false, minX, minZ, maxZ, Math.PI / 2)
        const east = this.addSide(false, maxX, minZ, maxZ, -Math.PI / 2)
        this.linkPassages(minX, minZ, maxX, maxZ, north, south, west, east)
      }
  }

  /** Connect opposite pavements only where the entire run has room for two people. */
  private linkPassages(
    x: number,
    z: number,
    X: number,
    Z: number,
    north: Waypoint[],
    south: Waypoint[],
    west: Waypoint[],
    east: Waypoint[],
  ) {
    if (!this.world || !this.field) return
    const walls = []
    const candidates = new Set<ReturnType<typeof passages>[number]>()
    for (let i = Math.floor(x / chunkSize); i <= Math.floor(X / chunkSize); i++)
      for (let j = Math.floor(z / chunkSize); j <= Math.floor(Z / chunkSize); j++) {
        const cell = this.world.cells.get(i + ',' + j)
        if (!cell) return
        for (const block of cell.blocks) if (!block.box.min.y) walls.push(block.box)
        for (const lane of passages(cell.blocks)) candidates.add(lane)
      }
    for (const lane of candidates) {
      const { across, line, start, end } = lane
      const lo = across ? x : z,
        hi = across ? X : Z
      if (start < lo || end > hi || line < (across ? z : x) || line > (across ? Z : X)) continue
      const along = across ? 'x' : 'z',
        cross = across ? 'z' : 'x'
      if (
        walls.some(
          (b) =>
            b.max[along] > lo &&
            b.min[along] < hi &&
            b.min[cross] < line + 1 &&
            b.max[cross] > line - 1,
        )
      )
        continue
      const a = across ? { x: lo + 2, z: line } : { x: line, z: lo + 2 }
      const b = across ? { x: hi - 2, z: line } : { x: line, z: hi - 2 }
      if (this.field.hit(a, b, projectionRadius) || touchesChannel(a.x, a.z, b.x, b.z)) continue
      const access = (path: Waypoint[], p: typeof a) =>
        path.find((q) => Math.abs(q[cross] - line) < 2 && !this.field!.hit(q, p, spurClearance))
      const from = access(across ? west : north, a),
        to = access(across ? east : south, b)
      if (!from || !to) continue
      const entry = this.node(a.x, a.z, true),
        exit = this.node(b.x, b.z, true)
      connect(from, entry)
      connect(entry, exit)
      if (lane.covered && end - start >= (hi - lo) * 0.5) {
        for (const edge of entry.edges) if (edge.to === exit) edge.covered = true
        for (const edge of exit.edges) if (edge.to === entry) edge.covered = true
      }
      connect(exit, to)
    }
  }

  /** Return the waypoint at (x, z), creating it if needed. Free points are projected clear of obstacles. */
  private node(x: number, z: number, fixed = false) {
    const id = pointKey(x, z)
    let point = this.points.get(id)
    if (!point) {
      point = { id, x, z, edges: [] }
      if (!fixed) this.field?.project(point, projectionRadius)
      this.points.set(id, point)
    }
    return point
  }

  private addGate(lines: Map<number, Waypoint[]>, line: number, point: Waypoint) {
    const list = lines.get(line)
    if (list) list.push(point)
    else lines.set(line, [point])
  }

  /** Link both ends of every marked surface crossing and register them as gates. */
  private addCrossings() {
    const { eye, radius } = this
    for (const walk of crossings(eye, this.reach, 1)) {
      if (walk.raised) continue
      const { x, z, alongX, half } = walk
      const dx = alongX ? half + kerbSetback : 0,
        dz = alongX ? 0 : half + kerbSetback
      const a = this.node(x - dx, z - dz, true),
        b = this.node(x + dx, z + dz, true)
      for (const end of [a, b]) {
        this.addGate(this.horizontalGates, end.z, end)
        this.addGate(this.verticalGates, end.x, end)
      }
      const id = hash(worldgen.seed, x * 100, z * 100, 901)
      if (distance(a, eye) <= radius && fraction(id, 77) < street.pedestrian_chance)
        this.homes.set(id, walk.offset > 0.5 ? a : b)
      const signal = new Node(nearestRoad(x).position, nearestRoad(z).position)
      connect(a, b, { walk, signal })
    }
  }

  /**
   * Add a short spur from `entry` to a stopping spot. It lets a visitor step
   * out of the passing stream and avoids putting a waiting walker in the
   * cycle lane on wider avenues.
   */
  private addDestination(entry: Waypoint, x: number, z: number, visit: Visit, yaw: number) {
    const { field } = this
    const place = visit === 'frontage' ? address(this.world, x, z, yaw) : undefined
    if (place?.approachX !== undefined) x = place.approachX
    if (this.points.has(pointKey(x, z)) || (field && !field.clear(x, z, spotClearance))) return
    if (field?.hit(entry, { x, z }, spurClearance)) return
    const stop = this.node(x, z, true)
    connect(entry, stop)
    if (!stop.edges.length) return
    stop.face = yaw
    stop.visit = visit
    stop.area = pedestrianArea(x, z)
    if (visit !== 'frontage') return
    Object.assign(stop, place)
    if (!stop.door) return
    // Drop a door that is too far away or whose threshold is obstructed.
    const threshold = {
      x: stop.door.x - Math.sin(yaw) * physics.body.radius,
      z: stop.door.z - Math.cos(yaw) * physics.body.radius,
    }
    if (
      distance(stop, stop.door) > roads.sidewalk_width ||
      field?.hit(stop, threshold, spurClearance)
    )
      stop.door = undefined
  }

  /**
   * Lay one side of a block from `start` to `end` along a walking line.
   * `face` is the yaw in radians that frontage visitors face.
   */
  private addSide(runsAlongX: boolean, line: number, start: number, end: number, face: number) {
    const { eye, radius } = this
    const nearby = this.fixtures.filter(
      (o) =>
        o.runsAlongX === runsAlongX &&
        Math.abs(o.line - line) <= roads.sidewalk_width &&
        o.at > start &&
        o.at < end,
    )
    const inLine = nearby.filter((o) => Math.abs(o.line - line) < 1.1)

    // Waypoint at a position along the side, eased around fixtures in line.
    const at = (s: number) => {
      let offset = line
      for (const o of inLine)
        offset = MathUtils.lerp(
          offset,
          o.detourLine,
          1 - MathUtils.smoothstep(Math.abs(s - o.at), o.half, o.half + detourEase),
        )
      return runsAlongX ? this.node(s, offset) : this.node(offset, s)
    }
    const along = (p: Waypoint) => (runsAlongX ? p.x : p.z)

    const path = [
      runsAlongX ? this.node(start, line) : this.node(line, start),
      runsAlongX ? this.node(end, line) : this.node(line, end),
    ]

    // Bend the line around each fixture.
    for (const o of inLine)
      for (const sign of [-1, 1])
        for (const pad of [0, detourEase]) {
          const s = o.at + sign * (o.half + pad)
          if (s > start && s < end) path.push(at(s))
        }

    // Split at crossing ends on this exact line.
    const gates = (runsAlongX ? this.horizontalGates : this.verticalGates).get(line)
    if (gates) for (const p of gates) if (along(p) > start && along(p) < end) path.push(p)

    // Shelter benches and kiosk counters.
    for (const o of nearby) {
      if (!o.visit || o.at < start + 2 || o.at > end - 2) continue
      const shelter = o.visit === 'shelter'
      const s = o.at - (shelter ? 0.87 : 1.52)
      const entry = path.find((q) => Math.abs(along(q) - s) < 0.35) ?? at(s)
      if (!path.includes(entry)) path.push(entry)
      if (shelter) this.addDestination(entry, o.line - 0.96, s, 'shelter', Math.PI / 2)
      else this.addDestination(entry, s, o.line - 0.32, 'kiosk', Math.atan2(o.at - s, 0.32))
    }

    // Seeded frontage visits and spawn points at regular spacing.
    const count = Math.max(1, Math.ceil((end - start) / street.pavement_spacing_m))
    for (let i = 0; i < count; i++) {
      const seed = hash(worldgen.seed, line * 100, start * 100, i, +runsAlongX)
      const spot = start + ((end - start) * (i + 0.32 + 0.36 * fraction(seed, 91))) / count
      if (path.some((q) => Math.abs(along(q) - spot) < 0.85)) continue
      const p = at(spot)
      // Keep the access path clear of supports, shelters and signs.
      const obstructed = nearby.some(
        (o) =>
          o.runsAlongX === runsAlongX &&
          Math.abs(o.line - line) < roads.sidewalk_width &&
          Math.abs(o.at - spot) < o.half + detourEase,
      )
      if (!obstructed) {
        const wide = !runsAlongX && besideCycleLane(line)
        const step = wide ? roads.bridge_footway_width + 1 : 1
        this.addDestination(
          p,
          p.x + step * Math.sin(face),
          p.z + step * Math.cos(face),
          'frontage',
          face,
        )
      }
      path.push(p)
      if (distance(p, eye) <= radius && fraction(seed, 77) < street.pedestrian_chance)
        this.homes.set(seed, p)
    }

    // Chain the sorted waypoints, routing around anything in between.
    path.sort((a, b) => along(a) - along(b))
    for (let i = 1; i < path.length; i++) {
      let a = path[i - 1]
      const b = path[i]
      const around = this.field ? this.field.detour(a, b) : []
      if (!around) continue
      for (const p of around) {
        const q = this.node(p.x, p.z, true)
        if (!q.edges.some((e) => e.to === a)) connect(a, q)
        a = q
      }
      if (!a.edges.some((e) => e.to === b)) connect(a, b)
    }
    return path
  }

  /**
   * Add queue slots beside each platform, reached from the same pavement
   * only. Slot 0 is reserved for alighting so an arriving passenger never
   * displaces a waiting one.
   */
  addPlatformQueues(platforms: StreetStop[]) {
    const { eye, radius, field } = this
    const queues = new Map<string, Waypoint[]>()
    const access = [...this.points.values()].filter((p) => !p.visit && p.edges.length)
    for (const platform of platforms) {
      const {
        kerb,
        lane: { X, Z },
      } = platform
      if (distance(eye, kerb) > radius + chunkSize) continue
      const slots: Waypoint[] = []
      const candidates = access.filter(
        (p) =>
          Math.abs((p.x - kerb.x) * Z - (p.z - kerb.z) * X) < roads.sidewalk_width / 2 &&
          distance(p, kerb) < street.pavement_spacing_m,
      )
      for (let i = 0; i <= cityLife.queue_slots; i++) {
        // Stay on the kerb side of the bench, rear glass and posts at ±2.2 m.
        const along =
          i === 0
            ? platform.line !== 'A02' && platform.line !== 'taxi'
              ? 4.8
              : -1.55
            : 0.6 + i * 0.85
        const x = kerb.x + X * along + Z * 0.09,
          z = kerb.z + Z * along - X * 0.09
        if (this.points.has(pointKey(x, z)) || (field && !field.clear(x, z, spotClearance)))
          continue
        const target = { x, z }
        const door =
          platform.line !== 'A02' && platform.line !== 'taxi'
            ? busDoorAlong
            : platform.line === 'taxi'
              ? taxiDoorAlong
              : 0
        const doorway = {
          x: kerb.x + X * door + Z * roadTraffic.platform_inset,
          z: kerb.z + Z * door - X * roadTraffic.platform_inset,
        }
        if (field?.hit(target, doorway, spurClearance)) continue
        const entry = candidates
          .sort((a, b) => distance(a, target) - distance(b, target))
          .find((p) => !field?.hit(p, target, spurClearance))
        if (!entry) continue
        const stop = this.node(x, z, true)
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
    return queues
  }
}

/** Link two waypoints both ways unless they coincide, already link, or the link crosses water. */
function connect(a: Waypoint, b: Waypoint, cross?: KerbCrossing) {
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

/**
 * Viaduct piers, shelters and kiosks in every chunk within `reach` metres.
 * Footway detours use the same plots as the rendered shelters and kiosks.
 */
function collectFixtures(eye: Vector3, reach: number) {
  const fixtures: Fixture[] = []
  const firstI = Math.floor((eye.x - reach) / chunkSize),
    lastI = Math.floor((eye.x + reach) / chunkSize)
  const firstJ = Math.floor((eye.z - reach) / chunkSize),
    lastJ = Math.floor((eye.z + reach) / chunkSize)
  for (let i = firstI; i <= lastI; i++) {
    for (const x of supports(i))
      for (const sign of [-1, 1])
        fixtures.push({
          runsAlongX: true,
          line: sign * pierOffset,
          at: x,
          half: 1.65,
          detourLine: sign * (roads.major_width / 2 + 0.44),
        })
    for (let j = firstJ; j <= lastJ; j++) {
      const seed = hash(worldgen.seed, i, j)
      for (const col of spans(i))
        for (const row of spans(j)) {
          const lot = dryLot(col.min, row.min, col.max, row.max)
          if (!lot) continue
          const minX = col.min,
            minZ = lot.min,
            maxX = col.max,
            maxZ = lot.max
          const shelter = shelterAt(minX, minZ, maxX, maxZ, seed)
          if (shelter)
            fixtures.push({
              runsAlongX: false,
              visit: 'shelter',
              line: shelter.x,
              at: shelter.z,
              half: 2.25,
              detourLine: minX + 0.4,
            })
          const kiosk = kioskAt(minX, minZ, maxX, maxZ, seed)
          if (kiosk)
            fixtures.push({
              runsAlongX: true,
              visit: 'kiosk',
              line: kiosk.z,
              at: kiosk.x,
              half: 0.85,
              detourLine: minZ + 2.22,
            })
        }
    }
  }
  return fixtures
}
