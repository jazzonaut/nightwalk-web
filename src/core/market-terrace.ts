// Shared stall floors, step geometry and lighting heights on inclined public squares.
import { sidewalkTop } from './crosswalks.ts'
import { Vector3 } from 'three'
import { worldgen } from './config.ts'
import { streetElevation } from './street-elevation.ts'

/** Shop row, counter and landing offsets from the aisle and booth axes in metres. */
export const marketLayout = {
  row: 7.5,
  stagger: 4.7,
  pitch: 4.6,
  counter: 2.08,
  landing: 3.98,
  counterTop: 1.575,
}
/** Pavement at the base of a stall, in road-relative metres. */
export const marketBase = sidewalkTop
const { pitch, row, landing } = marketLayout
/** Retaining depth in metres covers the grade from the aisle through the downhill wall. */
export const marketDepth = worldgen.relief.max_grade * (landing + pitch + 2) + marketBase
const cfg = worldgen.market_terraces
/** Reserve a clear two-metre centre aisle and bound stair mesh counts. */
export function validateMarketSteps(c = cfg) {
  if (
    ![c.riser_m, c.tread_m, c.stair_width_m].every(Number.isFinite) ||
    c.riser_m < 0.12 ||
    c.riser_m > 0.2 ||
    c.tread_m < 0.25 ||
    c.tread_m > 0.4 ||
    c.stair_width_m < 1.6 ||
    c.stair_width_m > pitch - 0.6
  )
    throw RangeError('Invalid market stairs')
  // Bound the descent from the opposite seating corner to either edge of the bottom tread.
  const steps = Math.floor((row - 1 - landing) / c.tread_m)
  const span = landing + steps * c.tread_m - marketLayout.counter + (pitch + c.stair_width_m) / 2
  if ((steps + 1) * c.riser_m < span * worldgen.relief.max_grade + 0.04)
    throw RangeError('Market stairs too short for street grade')
}
validateMarketSteps()
/** Whole steps fitting between landing and clear aisle. */
export const marketSteps = Math.floor((row - 1 - landing) / cfg.tread_m)

/** Booth origins in absolute metres in increasing Z order. Side points away from the aisle. */
export type Market = { x: number; z: number; side: number; levels: number[]; stepped: boolean }

/** Place each level just above the highest corner of its customer seating strip. */
export function marketRow(x: number, z: number, side: number): Market {
  let low = Infinity,
    high = -Infinity
  const levels = [-1, 0, 1].map((k) => {
    let top = -Infinity
    for (const across of [marketLayout.counter, landing])
      for (const offset of [-0.5, 0, 0.5]) {
        const y = streetElevation(x - side * across, z + (k + offset) * pitch)
        low = Math.min(low, y)
        high = Math.max(high, y)
        top = Math.max(top, y)
      }
    return top
  })
  const stepped = high - low > 0.01
  if (stepped) for (let i = 0; i < levels.length; i++) levels[i] += 0.04
  return { x, z, side, levels, stepped }
}

/** Visible landing or tread height in street-relative metres. The public aisle stays clear. */
export function marketFloor(m: Market, x: number, z: number) {
  const u = (m.x - x) * m.side,
    dz = z - m.z
  if (!m.stepped || u < marketLayout.counter || u > row + 0.01 || Math.abs(dz) >= pitch * 1.5)
    return 0
  const k = Math.round(dz / pitch)
  const step = Math.max(0, Math.ceil((u - landing) / cfg.tread_m))
  if (step > marketSteps || (step && Math.abs(dz - k * pitch) > cfg.stair_width_m / 2))
    return marketBase
  return Math.max(
    marketBase,
    m.levels[k + 1] + marketBase - step * cfg.riser_m - streetElevation(x, z),
  )
}

/** A festoon spans matching booths. Interpolate the two support elevations before sag. */
export function cord(x: number, z: number, k: number, n: number) {
  const { stagger } = marketLayout
  const a = marketRow(x, z, -1),
    b = marketRow(x + row * 2, z + stagger * 2, 1)
  return lampPoint(a, b, k, n)
}

/** Absolute point on one twelve-link festoon. */
export function lampPoint(a: Market, b: Market, k: number, n: number) {
  const t = n / 12
  return new Vector3(
    a.x + 0.42 + t * (b.x - a.x - 0.84),
    4.98 + a.levels[k + 1] * (1 - t) + b.levels[k + 1] * t - (0.095 * n * (12 - n)) / 3,
    a.z + k * 5.6 + t * (b.z - a.z),
  )
}
