// The road lane graph: junction nodes, directed lanes between neighbouring
// junctions, traffic signal aspects and Bézier turns through junctions.

import { Vector3, MathUtils } from 'three'

import { roadTraffic, worldgen } from './config.ts'
import { nextRoad, type Road } from './roads.ts'
import { hash } from './seed.ts'
import {
  junction,
  bend,
  laneShape,
  approachClearance,
  laneHalf,
  laneWidth,
  passingCenter,
  outsideCenter,
  east,
  south,
  west,
  north,
} from './street-plan.ts'
import { deckAt } from './terrain.ts'

const roads = worldgen.roads

/**
 * Junction mask bit for each direction index 0-3, clockwise in map space
 * from east. In a lane's local frame +Z is forward and -X is the kerb side.
 */
export const directions = [east, south, west, north]

/** World step per direction index. */
const stepX = [1, 0, -1, 0],
  stepZ = [0, 1, 0, -1]

/** Bézier samples in a turn's arc length table. */
const turnSegments = 32

/** The road through `position`, major on every arterial spacing. */
function roadAt(position: number): Road {
  return {
    position,
    half: (position % roads.major_spacing === 0 ? roads.major_width : roads.minor_width) / 2,
  }
}

/** A junction of two road centrelines at (x, z). */
export class Node {
  col: Road
  row: Road
  /** Open approaches as a bit mask of `west | east | north | south`. */
  mask: number
  key: string
  /** True at signalled crossings of two arterials. */
  signal: boolean
  seed: number
  x: number
  z: number

  constructor(x: number, z: number) {
    this.x = x
    this.z = z
    this.key = x + ',' + z
    this.col = roadAt(x)
    this.row = roadAt(z)
    this.mask = junction(this.col, this.row)
    // Bits 0-1 are the east-west approaches, bits 2-3 north-south.
    this.signal = !!(
      this.mask & 3 &&
      this.mask & 12 &&
      !(x % roads.major_spacing) &&
      !(z % roads.major_spacing)
    )
    this.seed = hash(worldgen.seed, x, z)
  }
}

/**
 * Signal aspect at `node` for traffic travelling in direction index `d`
 * at `t` seconds. Unsignalled junctions are always green.
 */
export function signalAspect(node: Pick<Node, 'x' | 'z' | 'signal'>, d: number, t: number) {
  if (!node.signal) return 'green'
  const half = roadTraffic.green_seconds + roadTraffic.amber_seconds + roadTraffic.clear_seconds
  const cycle = 2 * half
  // Delay each signal by the travel time from the origin at `speed_mps` for a green wave.
  const offset = (node.x + node.z) / roadTraffic.speed_mps
  const phase = (((t - offset + ((d + 1) % 2) * half) % cycle) + cycle) % cycle
  return phase < roadTraffic.green_seconds
    ? 'green'
    : phase < roadTraffic.green_seconds + roadTraffic.amber_seconds
      ? 'amber'
      : 'red'
}

/** A directed lane from junction `a` to the next junction `b` in direction index `d`. */
export class Lane {
  /** Through coach line on this directed link, including links without a stop. */
  corridor?: 'M05' | 'X09'
  /** Coach stop reserved on this kerb. */
  coach?: import('./crosstown.ts').Coach
  key: string
  /** Drivable length between the two stop lines, in metres. */
  length: number
  /** Distance from `a` to the start of the lane, in metres. */
  start: number
  /** Signed span of an angled link, or 0 for a straight street. */
  span: number
  major: boolean
  /** Half-width available to this direction, in metres. */
  width: number
  /** Unit direction of travel. */
  X: number
  Z: number
  seed: number
  a: Node
  b: Node
  direction: number

  constructor(a: Node, b: Node, d: number) {
    this.a = a
    this.b = b
    this.direction = d
    this.key = a.key + '/' + d
    this.seed = hash(a.seed, d, 732)
    this.X = stepX[d]
    this.Z = stepZ[d]
    const alongX = d % 2 === 0
    const street = alongX ? a.row : a.col
    this.major = street.half === roads.major_width / 2
    this.width = !alongX && this.major ? laneHalf : street.half
    this.start = (alongX ? a.col : a.row).half + approachClearance
    this.length =
      Math.abs(b.x - a.x) +
      Math.abs(b.z - a.z) -
      this.start -
      (alongX ? b.col : b.row).half -
      approachClearance
    this.span = bend(a.col, a.row, directions[d])
  }

  /** Minor approach to an unsignalled crossroads. */
  get stopSign() {
    return !this.b.signal && !this.major && !!(this.b.mask & 3 && this.b.mask & 12)
  }

  /**
   * World position at distance `s` along the lane, written to `out` with y = 0.
   * `pull` in [0, 1] moves towards the kerb for parking. `inner` in [0, 1]
   * selects the passing lane on arterials.
   */
  point(s: number, out = new Vector3(), pull = 0, inner = +!this.X) {
    const wing = laneShape(this.span, s)
    const side = MathUtils.lerp(
      this.major
        ? MathUtils.lerp(outsideCenter, passingCenter, inner)
        : Math.min(laneWidth, this.width - wing.inset) *
            MathUtils.lerp(
              roadTraffic.through_lane_fraction,
              roadTraffic.bend_lane_fraction,
              wing.inset / (roads.curb_extension / 2),
            ),
      this.width - roadTraffic.parking_clearance,
      pull,
    )
    const along = s + this.start
    return out.set(
      this.a.x + along * this.X - side * this.Z + Math.abs(this.Z) * wing.offset,
      0,
      this.a.z + along * this.Z + side * this.X + Math.abs(this.X) * wing.offset,
    )
  }
}

/**
 * A lazily built cache of the local lane graph. A vehicle can keep a lane
 * across cache eviction, so queue and reservation keys use world
 * coordinates, never object identity.
 */
export class Network {
  nodes = new Map<string, Node>()
  lanes = new Map<string, Lane>()

  node(x: number, z: number) {
    const key = x + ',' + z
    let node = this.nodes.get(key)
    if (!node) {
      node = new Node(x, z)
      this.nodes.set(key, node)
    }
    return node
  }

  /** The lane leaving `a` in direction index `d`, if both ends allow it. */
  lane(a: Node, d: number) {
    if (!(a.mask & directions[d])) return
    const key = a.key + '/' + d
    let lane = this.lanes.get(key)
    if (!lane) {
      const b = this.node(
        stepX[d] ? nextRoad(a.x, stepX[d]) : a.x,
        stepZ[d] ? nextRoad(a.z, stepZ[d]) : a.z,
      )
      if (!(b.mask & directions[(d + 2) % 4])) return
      lane = new Lane(a, b, d)
      this.lanes.set(key, lane)
    }
    return lane
  }

  /**
   * Legal continuations from the end of `l`: straight on and both turns,
   * excluding dead ends. `heavy` vehicles keep to major roads where they
   * can. A U-turn is the last resort.
   */
  exits(l: Lane, heavy = false): Lane[] {
    const next: Lane[] = []
    for (const turn of [0, 1, 3]) {
      const edge = this.lane(l.b, (l.direction + turn) % 4)
      if (edge && (!heavy || edge.major) && edge.b.mask & ~directions[(edge.direction + 2) % 4])
        next.push(edge)
    }
    if (!next.length && heavy && !l.major) return this.exits(l, false)
    if (!next.length) next.push(this.lane(l.b, (l.direction + 2) % 4)!)
    return next
  }
}

/**
 * A cubic Bézier path through a junction from the end of `from` to the
 * start of `to`, with an arc length table so speed is independent of the
 * curve parameter. `fromInner` and `toInner` select the lanes as in `Lane.point`.
 */
export class Turn {
  points: Vector3[] = []
  /** Cumulative arc length at each point, in metres. */
  distances = [0]
  length = 0
  from: Lane
  to: Lane
  fromInner: number
  toInner: number

  constructor(from: Lane, to: Lane, fromInner = +!from.X, toInner = +!to.X) {
    this.fromInner = fromInner
    this.toInner = toInner
    this.from = from
    this.to = to
    const start = from.point(from.length, new Vector3(), 0, fromInner),
      end = to.point(0, new Vector3(), 0, toInner)
    const span = start.distanceTo(end)
    // Control arm length: a U-turn uses the full gap, right and left turns less.
    const arm =
      (from.direction + 2) % 4 === to.direction
        ? span
        : span * ((from.direction + 1) % 4 === to.direction ? 0.57 : 0.39)
    const startControl = start.clone().add(new Vector3(from.X * arm, 0, from.Z * arm))
    const endControl = end.clone().sub(new Vector3(to.X * arm, 0, to.Z * arm))
    for (let i = 0; i <= turnSegments; i++) {
      const t = i / turnSegments,
        u = 1 - t
      const p = start
        .clone()
        .multiplyScalar(u ** 3)
        .addScaledVector(startControl, 3 * t * u * u)
        .addScaledVector(endControl, 3 * t * t * u)
        .addScaledVector(end, t ** 3)
      if (i) {
        this.length += p.distanceTo(this.points[i - 1])
        this.distances.push(this.length)
      }
      this.points.push(p)
    }
  }

  /** Position at arc length `s`, continuing onto the adjoining lanes beyond either end. */
  point(s: number, out: Vector3) {
    if (s < 0) return this.from.point(this.from.length + s, out, 0, this.fromInner)
    if (s >= this.length) return this.to.point(s - this.length, out, 0, this.toInner)
    let i = 1
    while (this.distances[i] < s) i++
    return out.lerpVectors(
      this.points[i - 1],
      this.points[i],
      (s - this.distances[i - 1]) / (this.distances[i] - this.distances[i - 1]),
    )
  }
}

/** Road surface height under `p`, including bridge decks, in metres. */
export function roadHeight(p: Vector3) {
  return roads.road_height + (deckAt(p.x, p.z)?.height(p.z) ?? 0)
}
