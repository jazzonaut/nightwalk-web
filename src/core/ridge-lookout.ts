// Cross-street overlooks, their viewing scopes and gravity-fed hillside gardens.
import { Box3, Vector3 } from 'three'
import { gameplay, physics, worldgen } from './config.ts'
import { roadsBetween } from './roads.ts'
import { streetElevation } from './street-elevation.ts'
import { upland, type Upland } from './uplands.ts'

const { roads, uplands } = worldgen
/** Optical magnification, shared by look sensitivity and camera projection. */
export const magnification = gameplay.on_foot.lookout_magnification
if (!(magnification >= 1 && magnification <= 8)) throw RangeError('Invalid lookout magnification')
const span = roads.major_spacing
const lip = roads.minor_width / 2 + 1.5 * roads.sidewalk_width
const width = roads.minor_width * 0.48
const throat = width / 2
const landing = lip - roads.sidewalk_width
const scopeDistance = lip - 0.82
const channel = width * 0.66
const poolHalf = 0.65
const start = 0.75
const cache = new WeakMap<Upland, Lookout | null>()

/** Local street metres. Positive distance along the deck points toward the valley. */
export type Lookout = {
  x: number
  z: number
  side: number
  y: number
  seat: Vector3
  drop: number
  parts: { box: Box3; grade: boolean; kind: 'walk' | 'rail' | 'pool' | 'scope' }[]
}

/** Choose the best open downhill corridor and keep the cable's full sweep clear. */
export function ridgeLookout(land: Upland): Lookout | null {
  const cached = cache.get(land)
  if (cached !== undefined) return cached
  const summit = land.trail.reduce((a, b) => (a.y > b.y ? a : b))
  const z = land.pathZ
  let best: Lookout | null = null,
    score = -Infinity
  for (const { position: x, half } of roadsBetween(land.hill.min.x, land.hill.max.x)) {
    if (x - half < land.hill.min.x || x + half > land.hill.max.x) continue
    for (const side of [-1, 1]) {
      if (side > 0 && x - half <= summit.x) continue
      const end = z + side * lip
      if (
        land.cuts.some(
          (c) =>
            c.right > x - half &&
            c.left < x + half &&
            c.back > Math.min(z, end) &&
            c.front < Math.max(z, end),
        )
      )
        continue
      const drop = streetElevation(x, z) - streetElevation(x, z + side * span)
      if (drop <= 0) continue
      const height = land.height(x, z)
      const value = height + drop * 0.25
      if (value <= score) continue
      const plan = layout(land, x, z, side, drop)
      if (plan) {
        best = plan
        score = value
      }
    }
  }
  cache.set(land, best)
  return best
}

function layout(
  land: Upland,
  x: number,
  z: number,
  side: number,
  drop: number,
): Lookout | undefined {
  const parts: Lookout['parts'] = []
  function add(
    kind: Lookout['parts'][number]['kind'],
    dx: number,
    d: number,
    top: number,
    w: number,
    h: number,
    depth: number,
  ) {
    const px = x + dx,
      pz = z + side * d
    parts.push({
      kind,
      grade: kind === 'walk',
      box: new Box3(
        new Vector3(px - w / 2, top - h, pz - depth / 2),
        new Vector3(px + w / 2, top, pz + depth / 2),
      ),
    })
  }
  // The approach is a stepped timber path. Sample the full width of each tread.
  const run = (landing - start) / 8
  let y = land.height(x, z + side * (start - physics.body.radius))
  const elevations: number[] = []
  for (let k = 0; k < 8; k++) {
    let top = y
    for (const u of [-0.5, 0, 0.5])
      for (const v of [0, 0.5, 1]) {
        top = Math.max(top, land.height(x + u * throat, z + side * (start + (k + v) * run)) + 0.08)
      }
    elevations.push(top)
    y = top
  }
  // Distribute any sudden rise towards the trail without making an impassable first step.
  for (let k = 6; k >= 0; k--)
    elevations[k] = Math.max(elevations[k], elevations[k + 1] - physics.body.radius * 0.65)
  if (
    elevations[0] - land.height(x, z + side * (start - physics.body.radius)) >
    physics.body.radius
  )
    return
  for (let k = 0; k < 8; k++) {
    const d = start + (k + 0.5) * run
    add('walk', 0, d, elevations[k], throat, 0.34, run)
    if (k >= 2)
      for (const edge of [-1, 1])
        add('rail', (edge * throat) / 2, d, elevations[k] + 1.04, 0.1, 1.04, run)
  }
  add('walk', 0, (landing + lip) / 2, y, width, 0.38, lip - landing)
  for (const edge of [-1, 1]) {
    add('rail', (edge * width) / 2, (landing + lip) / 2, y + 1.04, 0.1, 1.04, lip - landing)
    add('rail', (edge * (width + throat)) / 4, landing, y + 1.04, (width - throat) / 2, 1.04, 0.1)
  }
  add('rail', 0, lip, y + 1.04, width, 1.04, 0.1)
  add('scope', 0, scopeDistance, y + 1.53, 0.39, 1.53, 0.44)

  // The channel runs beside the deck. Work uphill from the last pool so
  // every spillway descends even where a ledge interrupts the slope.
  const depth = roads.sidewalk_width / 5
  let level = uplands.clearance_m
  for (let k = 4; k >= 0; k--) {
    const distance = 2.6 + (k + 0.5) * depth
    let bottom = Infinity,
      top = -Infinity
    for (const u of [-poolHalf, 0, poolHalf])
      for (const v of [-0.5, 0, 0.5]) {
        const px = x + channel + u,
          pz = z + side * (distance + v * depth)
        if (!land.contains(px, pz)) return
        const h = land.height(px, pz)
        bottom = Math.min(bottom, h)
        top = Math.max(top, h)
      }
    // Even the steepest permitted street must drain toward the lower pool.
    level = Math.max(top + 0.16, level + depth * worldgen.relief.max_grade + 0.035)
    add('pool', channel, distance, level, 2 * poolHalf, level - bottom + 0.15, depth)
  }
  return { x, z, side, y, drop, parts, seat: new Vector3(x, y, z + side * (lip + 0.12)) }
}

/** Keep foliage clear of the boardwalk, stepped pools and viewing platform. */
export function plantedOut(lookout: Lookout, p: Vector3, radius: number) {
  const d = (p.z - lookout.z) * lookout.side
  return (
    d >= start - radius &&
    p.x >= lookout.x - (d >= landing ? width : throat) / 2 - radius &&
    p.x <= lookout.x + channel + poolHalf + radius
  )
}

/** Available from the deck only. The optical eye is beyond the front rail. */
export function scopeAt(p: Vector3) {
  if (p.y < uplands.clearance_m) return
  const land = upland(Math.floor(p.x / span), Math.floor(p.z / span))
  const deck = land && ridgeLookout(land)
  if (!deck) return
  const reach = gameplay.on_foot.seat_reach_m
  if (Math.hypot(p.x - deck.x, p.y - deck.y, p.z - (deck.z + deck.side * scopeDistance)) > reach)
    return
  return { seat: deck.seat, yaw: deck.side < 0 ? 0 : Math.PI, side: deck.side, lookout: deck }
}
