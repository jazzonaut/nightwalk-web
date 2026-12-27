// Small public lakes on low-gradient park parcels, with a continuous shore trail and crossing.
import { MathUtils, Vector3 } from 'three'
import { gameplay, worldgen } from './config.ts'
import { sidewalkTop } from './crosswalks.ts'
import { streetElevation, surveyElevation } from './street-elevation.ts'
import { hash, Rng } from './seed.ts'
import type { Cell } from './reservations.ts'

const cfg = worldgen.lakes

/** Bound shoreline sampling and leave space for the bank and connecting ramps. */
export function validateLakes(c = cfg) {
  if (
    ![c.walk_width_m, c.shore_setback_m, c.max_relief_m].every(Number.isFinite) ||
    c.walk_width_m < 2 ||
    c.walk_width_m > 3 ||
    c.shore_setback_m < 2 * c.walk_width_m + worldgen.roads.sidewalk_width ||
    c.shore_setback_m > 12 ||
    c.max_relief_m < 0 ||
    c.max_relief_m > 2
  )
    throw RangeError('Invalid lake path, bank or relief')
}
validateLakes()
/** Metres from shore to path centre, and outer landscaped edge. */
export const lakeWalk = cfg.walk_width_m
/** Outer landscaped distance from the waterline in metres. */
export const bankEnd = cfg.shore_setback_m - worldgen.roads.sidewalk_width * 0.75

/** Water level is absolute. Path, bridge and seat positions are relative to street grade. */
export type Lake = {
  x: number
  z: number
  rx: number
  rz: number
  seed: number
  phase: number
  level: number
  seats: Vector3[]
}

/** Seeded radius in metres at polar angle a, starting east and turning south. */
export function shoreRadius(l: Lake, a: number) {
  const ellipse = 1 / Math.hypot(Math.cos(a) / l.rx, Math.sin(a) / l.rz)
  return ellipse * (0.92 + 0.047 * Math.sin(3 * a + l.phase) + 0.033 * Math.cos(5 * a - l.phase))
}

/** Horizontal distance outside the shoreline in metres, negative in the water. */
export function shoreOffset(l: Lake, x: number, z: number) {
  const dx = x - l.x,
    dz = z - l.z
  return Math.hypot(dx, dz) - shoreRadius(l, Math.atan2(dz, dx))
}

/** Pond water in street-relative metres. Grade compensation keeps the surface horizontal. */
export function lakeLevel(l: Lake, x: number, z: number) {
  return l.level - streetElevation(x, z)
}

/** The timber crossing curves up over the water. Its centre stays on the pickup site. */
export function bridgeFloor(l: Lake, x: number, z: number) {
  return lakeLevel(l, x, z) + bridgeRise(l, z)
}

/** Deck height above water in metres, shared by collision and rigid bridge parts. */
export function bridgeRise(l: Lake, z: number) {
  const t = (z - l.z) / l.rz
  return 0.2 + 0.49 * Math.max(0, 1 - t * t) ** 2
}

/** Rail post centres in metres. Keep the two shore intersections open. */
export function lakeRails(l: Lake) {
  const north = l.z - shoreRadius(l, -Math.PI / 2),
    south = l.z + shoreRadius(l, Math.PI / 2)
  const spans = Math.ceil((south - north) / 2.45)
  return { north, south, spans, halfWidth: lakeWalk * 0.5 - 0.07 }
}

/** Walkable bank, bridge or shallow bed, in street-relative metres. */
export function lakeFloor(l: Lake, x: number, z: number) {
  const d = shoreOffset(l, x, z)
  // Allow for rounding when reconstructing the outer contour from polar coordinates.
  if (d > bankEnd + 1e-7)
    return Math.abs(x - l.x) <= lakeWalk / 2 && Math.abs(z - l.z) <= l.rz + cfg.shore_setback_m
      ? sidewalkTop
      : 0
  const level = lakeLevel(l, x, z)
  if (d <= lakeWalk && Math.abs(x - l.x) <= lakeWalk / 2) return bridgeFloor(l, x, z)
  if (d < 0) return level - Math.min(0.38, -d * 0.65)
  const top = Math.max(sidewalkTop + 0.04, level + 0.2)
  return d < lakeWalk / 2
    ? MathUtils.lerp(level, top, d / (lakeWalk / 2))
    : MathUtils.lerp(top, sidewalkTop + 0.015, MathUtils.smoothstep(d, lakeWalk * 1.5, bankEnd))
}

/** Point on a concentric shore contour at angle a in radians, in local walking metres. */
export function lakePoint(l: Lake, a: number, offset = lakeWalk) {
  const radius = shoreRadius(l, a) + offset
  const x = l.x + radius * Math.cos(a),
    z = l.z + radius * Math.sin(a)
  return new Vector3(x, lakeFloor(l, x, z), z)
}

const plans = new WeakMap<number[], Lake | null>()

// Only surplus open plots can change use. Keep the founding market, designated
// squares, narrow gardens, motorway clearances and all seeded site IDs intact.
function plan(cell: Cell, plot: Cell['plots'][number]): Lake | null {
  if (cell.civicSpaces?.has(plot) || cell.corridor?.length) return null
  const [a, b, A, B] = plot,
    x = (a + A) / 2,
    z = (b + B) / 2
  if (
    Math.hypot(x, z) < worldgen.roads.minor_spacing ||
    Math.min(A - a, B - b) <
      Math.max(worldgen.buildings.square_min_span, worldgen.motorway.market_min_m)
  )
    return null
  const seed = hash(worldgen.seed, a * 100, b * 100, 8172)
  const l: Lake = {
    x,
    z,
    rx: (A - a) / 2 - cfg.shore_setback_m,
    rz: (B - b) / 2 - cfg.shore_setback_m,
    seed,
    phase: new Rng(seed).double() * Math.PI * 2,
    level: 0,
    seats: [],
  }
  if (Math.min(l.rx, l.rz) < 2 * lakeWalk) return null
  let low = surveyElevation(x, z),
    high = low,
    rim = streetElevation(x, z)
  for (let k = 0; k < 64; k++) {
    const angle = (k * Math.PI) / 32
    const radius = shoreRadius(l, angle)
    for (const d of [radius / 2, radius, radius + lakeWalk]) {
      const u = x + d * Math.cos(angle),
        v = z + d * Math.sin(angle)
      const y = surveyElevation(u, v)
      rim = Math.max(rim, streetElevation(u, v))
      low = Math.min(low, y)
      high = Math.max(high, y)
    }
    if (high - low > cfg.max_relief_m) return null
  }
  l.level = rim + sidewalkTop + 0.12
  for (const angle of [0, Math.PI]) l.seats.push(lakePoint(l, angle, lakeWalk * 1.75))
  return l
}

/** Resolve one vacant plot, cached for its streamed lifetime. */
export function lakeFor(cell: Cell, plot: Cell['plots'][number]) {
  if (!plans.has(plot)) plans.set(plot, plan(cell, plot))
  return plans.get(plot)
}

/** Nearest covered lakeside bench in reach. Both face the water. */
export function lakeSeat(lakes: Lake[], p: Vector3) {
  for (const l of lakes)
    for (const seat of l.seats)
      if (p.distanceTo(seat) < gameplay.on_foot.seat_reach_m) {
        const side = seat.x > l.x ? 1 : -1
        return { seat, yaw: (side * Math.PI) / 2, side, lake: l }
      }
}
