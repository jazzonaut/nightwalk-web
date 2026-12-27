// Hillside cable lift. The track is the upper hull of a terrain section.
import { MathUtils, Vector3 } from 'three'
import { gameplay, worldgen } from './config.ts'
import { streetElevation } from './street-elevation.ts'
import { upland, type Upland } from './uplands.ts'

const { roads, uplands: cfg } = worldgen

/** Guideway points in metres at cabin floor height and cumulative distances in metres. */
export type Incline = { points: Vector3[]; distances: number[]; length: number }

/** Rigid carriage footprint and floor thickness in metres. */
export const cabinDeck = { width: 1.95, depth: 1.88, thickness: 0.22 }

const lines = new WeakMap<Upland, Incline>()

/** Follow the open street corridor from the pavement to the highest point on the trail. */
export function incline(land: Upland): Incline {
  const cached = lines.get(land)
  if (cached) return cached
  const west = land.bounds.min.x
  const z = land.pathZ
  const platform = roads.minor_width / 2 + roads.sidewalk_width / 2
  const bottom = new Vector3(
    west - roads.sidewalk_width,
    roads.curb_height + roads.road_height,
    z + platform,
  )
  // Rest the underside on the uphill edge. The passenger, hanger and guide
  // all use this same stop height, including at a change in street grade.
  const base = streetElevation(bottom.x, bottom.z)
  let rise = 0
  for (const a of [-0.5, 0, 0.5])
    for (const b of [-0.5, 0, 0.5])
      rise = Math.max(
        rise,
        streetElevation(bottom.x + a * cabinDeck.width, bottom.z + b * cabinDeck.depth) - base,
      )
  bottom.y += cabinDeck.thickness + rise
  // The rising car clears the tunnel lip before swinging over the road. Keep the
  // last span beside the lanterns and include room for the cabin footprint.
  const trackZ = z + 1.6
  const summit = land.trail.reduce((a, b) => (a.y > b.y ? a : b))
  const points = [bottom, new Vector3(bottom.x, cfg.clearance_m + 3, trackZ)]
  for (const p of land.trail) {
    const y = Math.max(
      ...[-1, 0, 1].flatMap((dx) => [-1, 1].map((dz) => land.height(p.x + dx, trackZ + dz))),
    )
    const next = new Vector3(p.x, y + 0.6, trackZ)
    while (points.length > 2) {
      const a = points.at(-2)!,
        b = points.at(-1)!
      if ((b.y - a.y) * (next.x - a.x) > (next.y - a.y) * (b.x - a.x)) break
      points.pop()
    }
    points.push(next)
    if (p === summit) break
  }
  let length = 0
  const distances = points.map((p, i) => (i ? (length += p.distanceTo(points[i - 1])) : 0))
  const line = { length, distances, points }
  lines.set(land, line)
  return line
}

/** Write the cabin floor in metres at simulation time in seconds. Return true while stopped. */
export function cabinAt(line: Incline, time: number, out: Vector3) {
  const duration = line.length / cfg.lift_speed_mps
  const half = duration + cfg.dwell_s
  const phase = time % (2 * half)
  const elapsed = phase % half
  const travel = MathUtils.smoothstep(elapsed, cfg.dwell_s, half)
  const distance = (phase < half ? travel : 1 - travel) * line.length
  let k = 1
  while (k < line.points.length - 1 && line.distances[k] < distance) k++
  out.lerpVectors(
    line.points[k - 1],
    line.points[k],
    (distance - line.distances[k - 1]) / (line.distances[k] - line.distances[k - 1]),
  )
  return elapsed <= cfg.dwell_s
}

const floor = new Vector3()

/** Sit at either terminus only while the cabin is stopped. */
export function inclineSeat(p: Vector3, time: number) {
  const land = upland(Math.floor(p.x / roads.major_spacing), Math.floor(p.z / roads.major_spacing))
  if (!land) return
  const line = incline(land)
  if (!cabinAt(line, time, floor)) return
  const reach = gameplay.on_foot.seat_reach_m
  if (
    Math.hypot(p.x - floor.x, p.z - floor.z) > reach ||
    (Math.abs(p.y - land.height(floor.x, floor.z)) > reach && Math.abs(p.y - floor.y) > reach)
  )
    return
  if (floor.y < cfg.clearance_m && p.y > reach) return
  return { line, seat: floor.clone(), yaw: Math.PI / 2, side: 1 }
}
