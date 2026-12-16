import { MathUtils, Vector3 as V } from 'three'
import { scenery, worldgen } from './config.ts'
import { touchesChannel, pairAt, crossingHalf } from './waterways.ts'
import {
  landings,
  laneHalf,
  junction,
  north,
  south,
  east,
  west,
  crossingDepth,
} from './streetPlan.ts'
import { type Road, roadsBetween, chunkSize } from './roads.ts'
import { hash, fraction, systemRandom } from './seed.ts'
const { roads, road_markings: paint } = worldgen
export type Walk = {
  x: number
  z: number
  alongX: boolean
  half: number
  offset: number
  raised?: boolean
}
export const sidewalkTop = roads.road_height + roads.curb_height
export function shelterAt(x: number, z: number, X: number, Z: number, seed: number) {
  return x % chunkSize !== 0 && X - x >= 10 && Z - z >= 18 && seed % 3 === 2
    ? new V(x + 1.9, sidewalkTop, (z + Z) / 2)
    : undefined
}

export function kioskAt(x: number, z: number, X: number, Z: number, seed: number) {
  return z % chunkSize !== 0 && Z - z >= 10 && X - x >= 16 && seed % 4 < 2
    ? new V(x + (X - x) * 0.71, sidewalkTop, z + 1.15)
    : undefined
}
const grid = roads.minor_spacing
export function crossing(col: Road, row: Road) {
  const mask = junction(col, row)
  if (!(mask & 3) || !(mask & 12)) return 0
  if ((mask & 3) !== 3) return 1
  if ((mask & 12) !== 12) return 2
  const x = col.position,
    z = row.position
  const rng = systemRandom(Math.round(x / grid) + 10000 * Math.round(z / grid))
  return rng() < paint.crosswalk_chance ? (rng() > 0.5 ? 1 : 2) : 0
}

export function crossings(eye: V, radius: number, chance = scenery.street.pedestrian_chance) {
  const out = { walks: [] as Walk[] }
  const xs = roadsBetween(eye.x - radius, eye.x + radius),
    zs = roadsBetween(eye.z - radius, eye.z + radius)
  for (const rx of xs) {
    if (!paint.enabled) continue
    if (rx.half === crossingHalf) {
      for (let id = pairAt(eye.z - radius); id <= pairAt(eye.z + radius) + 1; id++) {
        for (const z of landings(rx, id)) {
          const seed = hash(rx.position, Math.round(z), 920)
          if (Math.abs(z - eye.z) > radius || fraction(seed, 308) >= chance) continue
          out.walks.push({
            x: rx.position,
            z,
            alongX: true,
            half: laneHalf,
            offset: fraction(seed, 481),
            raised: true,
          })
        }
      }
    }
    for (const rz of zs) {
      const direction = crossing(rx, rz)
      if (!direction) continue
      const seed = hash(rx.position, rz.position, 920)
      if (fraction(seed, 308) >= chance) continue
      const alongX = direction === 1
      const roadHalf = rx.half === roads.major_width / 2 ? laneHalf : rx.half
      const half = alongX ? roadHalf : rz.half
      const sign = seed % 2 ? 1 : -1
      if (!(junction(rx, rz) & (alongX ? (sign > 0 ? south : north) : sign > 0 ? east : west)))
        continue
      const shift = ((alongX ? rz.half : roadHalf) + 0.25 + crossingDepth / 2) * sign
      const reach = half + Math.abs(shift) + 2
      if (
        touchesChannel(
          rx.position - reach,
          rz.position - reach,
          rx.position + reach,
          rz.position + reach,
        )
      )
        continue
      out.walks.push({
        x: rx.position + (alongX ? 0 : shift),
        z: rz.position + (alongX ? shift : 0),
        alongX,
        half,
        offset: fraction(seed, 481),
      })
    }
  }
  return out.walks
}

// Render-only foot offsets are optional so the traffic lookahead only evaluates the path.
export function walkAt(w: Walk, time: number, feet?: { reach: number; lift: number }) {
  const span = 2 * (w.half + 1.4)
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
  const turn = MathUtils.smoothstep(phase, leg - 1, leg)
  const yaw = (w.alongX ? Math.PI / 2 : 0) + (forward === 1 ? 0 : Math.PI) + turn * Math.PI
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
