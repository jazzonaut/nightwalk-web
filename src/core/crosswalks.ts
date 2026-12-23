// Pedestrian crossings and kerbside furniture plots: which junctions get
// a zebra and in which direction, raised crossings on bridge approaches,
// shelter and kiosk positions, and the looping ambient crossing walk.

import { MathUtils, Vector3 } from 'three'

import { scenery, worldgen } from './config.ts'
import { type Road, roadsBetween, chunkSize } from './roads.ts'
import { hash, fraction, systemRandom } from './seed.ts'
import {
  landings,
  laneHalf,
  junction,
  north,
  south,
  east,
  west,
  crossingDepth,
} from './street-plan.ts'
import { touchesChannel, pairAt, crossingHalf } from './waterways.ts'

const { roads, road_markings: paint } = worldgen

/**
 * A marked crossing centred at (x, z). `alongX` crossings are walked along
 * X across a north-south road. `half` is half the carriageway width and
 * `offset` a seeded phase in [0, 1). `raised` marks a table on a bridge approach.
 */
export type Walk = {
  x: number
  z: number
  alongX: boolean
  half: number
  offset: number
  raised?: boolean
  /** Fallback for previews without a simulated pavement graph. */
  shopping?: boolean
}

/** Pavement surface height, in metres. */
export const sidewalkTop = roads.road_height + roads.curb_height

/** Distance from the kerb to the pavement walking line and crossing ends, in metres. */
export const kerbSetback = 1.4

/**
 * Bus shelter position on the west pavement of the plot from (x, z) to
 * (X, Z), if the plot is large enough and its seed selects one.
 */
export function shelterAt(x: number, z: number, X: number, Z: number, seed: number) {
  return x % chunkSize !== 0 && X - x >= 10 && Z - z >= 18 && seed % 3 === 2
    ? new Vector3(x + 1.9, sidewalkTop, (z + Z) / 2)
    : undefined
}

/** Kiosk position on the north pavement of the plot from (x, z) to (X, Z), if any. */
export function kioskAt(x: number, z: number, X: number, Z: number, seed: number) {
  return z % chunkSize !== 0 && Z - z >= 10 && X - x >= 16 && seed % 4 < 2
    ? new Vector3(x + (X - x) * 0.71, sidewalkTop, z + 1.15)
    : undefined
}

/**
 * Zebra direction at a junction: 0 for none, 1 along X, 2 along Z. A
 * T-junction always gets one across its through road. A crossroads draws
 * from a per-junction generator.
 */
export function crosswalkDirection(col: Road, row: Road) {
  const mask = junction(col, row)
  if (!(mask & 3) || !(mask & 12)) return 0
  if ((mask & 3) !== 3) return 1
  if ((mask & 12) !== 12) return 2
  const x = col.position,
    z = row.position
  const grid = roads.minor_spacing
  const rng = systemRandom(Math.round(x / grid) + 10000 * Math.round(z / grid))
  return rng() < paint.crosswalk_chance ? (rng() > 0.5 ? 1 : 2) : 0
}

/**
 * Crossings within `radius` metres of `eye` that host a pedestrian with
 * probability `chance`: raised tables on arterial bridge approaches, then
 * zebras beside each junction on a seeded side.
 */
export function crossings(eye: Vector3, radius: number, chance = scenery.street.pedestrian_chance) {
  const walks: Walk[] = []
  if (!paint.enabled) return walks
  const cols = roadsBetween(eye.x - radius, eye.x + radius),
    rows = roadsBetween(eye.z - radius, eye.z + radius)
  for (const col of cols) {
    if (col.half === crossingHalf) {
      for (let id = pairAt(eye.z - radius); id <= pairAt(eye.z + radius) + 1; id++) {
        for (const z of landings(col, id)) {
          const seed = hash(col.position, Math.round(z), 920)
          if (Math.abs(z - eye.z) > radius || fraction(seed, 308) >= chance) continue
          walks.push({
            x: col.position,
            z,
            alongX: true,
            half: laneHalf,
            offset: fraction(seed, 481),
            raised: true,
          })
        }
      }
    }
    for (const row of rows) {
      const direction = crosswalkDirection(col, row)
      if (!direction) continue
      const seed = hash(col.position, row.position, 920)
      if (fraction(seed, 308) >= chance) continue
      const alongX = direction === 1
      const roadHalf = col.half === roads.major_width / 2 ? laneHalf : col.half
      const half = alongX ? roadHalf : row.half
      // Place the zebra on a seeded side of the junction, on an open approach.
      const sign = seed % 2 ? 1 : -1
      if (!(junction(col, row) & (alongX ? (sign > 0 ? south : north) : sign > 0 ? east : west)))
        continue
      const shift = ((alongX ? row.half : roadHalf) + 0.25 + crossingDepth / 2) * sign
      const reach = half + Math.abs(shift) + 2
      if (
        touchesChannel(
          col.position - reach,
          row.position - reach,
          col.position + reach,
          row.position + reach,
        )
      )
        continue
      walks.push({
        x: col.position + (alongX ? 0 : shift),
        z: row.position + (alongX ? shift : 0),
        alongX,
        half,
        offset: fraction(seed, 481),
      })
    }
  }
  return walks
}

/**
 * Pose at `time` seconds of the pedestrian who loops back and forth over
 * `w`, pausing at each kerb. Render-only foot offsets are written to `feet`
 * when given, so the traffic lookahead only evaluates the path.
 */
export function walkAt(w: Walk, time: number, feet?: { reach: number; lift: number }) {
  const span = 2 * (w.half + kerbSetback)
  // Offset zero is the reference-speed crossing. Keep the same clock
  // for the driver's lookahead and the rendered shoes.
  const tempo = Math.sin(2 * Math.PI * w.offset)
  const duration =
    span / (scenery.street.walking_speed * (1 + scenery.street.pace_variation * tempo))
  const leg = duration + scenery.street.curb_wait_seconds
  const clock = (time + 2 * leg * w.offset) % (2 * leg)
  const phase = clock % leg
  const travel = Math.min(phase / duration, 1)
  const forward = clock < leg ? 1 : -1
  const offset = (travel - 0.5) * span * forward
  const y = w.raised
    ? sidewalkTop
    : MathUtils.lerp(
        worldgen.roads.road_height,
        sidewalkTop,
        MathUtils.smoothstep(Math.abs(offset) - w.half, -0.14, 0.14),
      )
  // Turn round during the last second of each kerb wait.
  const turn = MathUtils.smoothstep(phase, leg - 1, leg)
  const yaw = (w.alongX ? Math.PI / 2 : 0) + (forward === 1 ? 0 : Math.PI) + turn * Math.PI
  // Whole stride cycles of about 1.44 m.
  const cycles = Math.round(span / 1.44)
  const gait = travel * 2 * Math.PI * cycles
  const stride = Math.sin(gait)
  if (feet) {
    // A planted shoe moves back exactly as fast as the body moves forward.
    // Round to whole cycles so the feet come together at both kerbs.
    const cycle = span / Math.max(1, cycles)
    feet.reach = (Math.asin(stride) * cycle) / (2 * Math.PI)
    feet.lift =
      Math.cos(gait) * MathUtils.smoothstep(Math.min(travel, 1 - travel) * span, 0, cycle / 4)
  }
  return { x: w.x + (w.alongX ? offset : 0), y, z: w.z + (w.alongX ? 0 : offset), yaw, stride }
}
