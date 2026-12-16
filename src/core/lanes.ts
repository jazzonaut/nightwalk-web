import { Vector3 as V, MathUtils } from 'three'
import { roadTraffic as cfg, worldgen } from './config.ts'
import { nextRoad, type Road } from './roads.ts'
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
} from './streetPlan.ts'
import { deckAt } from './terrain.ts'
import { hash } from './seed.ts'

const r = worldgen.roads
// Clockwise in map space. Local +Z is forward, -X is the kerb side.
export const directions = [east, south, west, north]
const dx = [1, 0, -1, 0],
  dz = [0, 1, 0, -1]
function road(position: number): Road {
  return { position, half: (position % r.major_spacing === 0 ? r.major_width : r.minor_width) / 2 }
}
export class Node {
  col: Road
  row: Road
  mask: number
  key: string
  signal: boolean
  seed: number
  x: number
  z: number
  constructor(x: number, z: number) {
    this.x = x
    this.z = z
    this.key = x + ',' + z
    this.col = road(x)
    this.row = road(z)
    this.mask = junction(this.col, this.row)
    this.signal = !!(
      this.mask & 3 &&
      this.mask & 12 &&
      !(x % r.major_spacing) &&
      !(z % r.major_spacing)
    )
    this.seed = hash(worldgen.seed, x, z)
  }
}
export function aspect(node: Node, d: number, t: number) {
  if (!node.signal) return 'green'
  const half = cfg.green_seconds + cfg.amber_seconds + cfg.clear_seconds
  // Stagger arterial signals by one dry block of travel for a green wave.
  const cycle = 2 * half
  const offset = (node.x + node.z) / cfg.speed_mps
  const phase = (((t - offset + ((d + 1) % 2) * half) % cycle) + cycle) % cycle
  return phase < cfg.green_seconds
    ? 'green'
    : phase < cfg.green_seconds + cfg.amber_seconds
      ? 'amber'
      : 'red'
}
export class Lane {
  key: string
  length: number
  start: number
  span: number
  major: boolean
  width: number
  X: number
  Z: number
  seed: number
  a: Node
  b: Node
  d: number
  constructor(a: Node, b: Node, d: number) {
    this.a = a
    this.b = b
    this.d = d
    this.key = a.key + '/' + d
    this.seed = hash(a.seed, d, 732)
    this.X = dx[d]
    this.Z = dz[d]
    const alongX = d % 2 === 0
    const street = alongX ? a.row : a.col
    this.major = street.half === r.major_width / 2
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

  get stopSign() {
    return !this.b.signal && !this.major && !!(this.b.mask & 3 && this.b.mask & 12)
  }
  point(s: number, out = new V(), pull = 0, inner = +!this.X) {
    const wing = laneShape(this.span, s)
    const side = MathUtils.lerp(
      this.major
        ? MathUtils.lerp(outsideCenter, passingCenter, inner)
        : Math.min(laneWidth, this.width - wing.inset) *
            MathUtils.lerp(
              cfg.through_lane_fraction,
              cfg.bend_lane_fraction,
              wing.inset / (r.curb_extension / 2),
            ),
      this.width - cfg.parking_clearance,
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
// Cache the local graph only. A vehicle can keep a lane across cache eviction,
// so queue and reservation keys use world coordinates, never object identity.
export class Network {
  nodes = new Map<string, Node>()
  lanes = new Map<string, Lane>()
  node(x: number, z: number) {
    const key = x + ',' + z
    let n = this.nodes.get(key)
    if (!n) {
      n = new Node(x, z)
      this.nodes.set(key, n)
    }
    return n
  }
  lane(a: Node, d: number) {
    if (!(a.mask & directions[d])) return
    const key = a.key + '/' + d
    let l = this.lanes.get(key)
    if (!l) {
      const b = this.node(dx[d] ? nextRoad(a.x, dx[d]) : a.x, dz[d] ? nextRoad(a.z, dz[d]) : a.z)
      if (!(b.mask & directions[(d + 2) % 4])) return
      l = new Lane(a, b, d)
      this.lanes.set(key, l)
    }
    return l
  }
  exits(l: Lane, heavy = false): Lane[] {
    const next: Lane[] = []
    for (const turn of [0, 1, 3]) {
      const edge = this.lane(l.b, (l.d + turn) % 4)
      if (edge && (!heavy || edge.major) && edge.b.mask & ~directions[(edge.d + 2) % 4])
        next.push(edge)
    }
    if (!next.length && heavy && !l.major) return this.exits(l, false)
    if (!next.length) next.push(this.lane(l.b, (l.d + 2) % 4)!)
    return next
  }
}
const segments = 32
export class Turn {
  points: V[] = []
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
    const a = from.point(from.length, new V(), 0, fromInner),
      b = to.point(0, new V(), 0, toInner)
    const span = a.distanceTo(b)
    const reach =
      (from.d + 2) % 4 === to.d ? span : span * ((from.d + 1) % 4 === to.d ? 0.57 : 0.39)
    const c = a.clone().add(new V(from.X * reach, 0, from.Z * reach))
    const d = b.clone().sub(new V(to.X * reach, 0, to.Z * reach))
    // Arc length table keeps speed independent of curve parameter.
    for (let i = 0; i <= segments; i++) {
      const t = i / segments,
        u = 1 - t
      const p = a
        .clone()
        .multiplyScalar(u ** 3)
        .addScaledVector(c, 3 * t * u * u)
        .addScaledVector(d, 3 * t * t * u)
        .addScaledVector(b, t ** 3)
      if (i) {
        this.length += p.distanceTo(this.points[i - 1])
        this.distances.push(this.length)
      }
      this.points.push(p)
    }
  }
  point(s: number, out: V) {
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
export function roadHeight(p: V) {
  return r.road_height + (deckAt(p.x, p.z)?.height(p.z) ?? 0)
}
