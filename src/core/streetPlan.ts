import { worldgen } from './config.ts'
import { roadsBetween, nextRoad, nearestRoad, type Road } from './roads.ts'
import { bankExtent, crossingHalf, touchesChannel, pairAt } from './waterways.ts'

const r = worldgen.roads
export function carriageway(width: number) {
  if (!(width > 0 && crossingHalf - width >= r.minor_width / 2))
    throw new RangeError('Bridge footways must leave room for a two-way street')
  return crossingHalf - width
}
export const laneHalf = carriageway(r.bridge_footway_width)
export const west = 1,
  east = 2,
  north = 4,
  south = 8
const cache = new Map<string, number>()

// Reserve the full junction at each end, including the riverside walk.
// Testing the whole rectangle catches bends between two dry endpoints.
export function junction(col: Road, row: Road) {
  const x = col.position,
    z = row.position,
    key = x + ',' + z
  const saved = cache.get(key)
  if (saved !== undefined) return saved
  const arterial = col.half === crossingHalf
  let mask = arterial ? north | south : 0
  if (!touchesChannel(x - col.half, z - row.half, x + col.half, z + row.half)) {
    for (const sign of [-1, 1]) {
      const X = nextRoad(x, sign),
        Z = nextRoad(z, sign)
      const dx = X % r.major_spacing === 0 ? crossingHalf : r.minor_width / 2
      const dz = Z % r.major_spacing === 0 ? crossingHalf : r.minor_width / 2
      if (
        !touchesChannel(
          Math.min(x - col.half, X - dx),
          z - row.half,
          Math.max(x + col.half, X + dx),
          z + row.half,
        )
      )
        mask |= sign < 0 ? west : east
      if (
        !arterial &&
        !touchesChannel(
          x - col.half,
          Math.min(z - row.half, Z - dz),
          x + col.half,
          Math.max(z + row.half, Z + dz),
        )
      )
        mask |= sign < 0 ? north : south
    }
  }
  if (cache.size >= 4096) cache.clear()
  cache.set(key, mask)
  return mask
}
export function onStreet(x: number, z: number) {
  const col = nearestRoad(x),
    row = nearestRoad(z),
    mask = junction(col, row)
  const X = x - col.position,
    Z = z - row.position
  const vertical = Math.abs(X) < (col.half === crossingHalf ? laneHalf : col.half)
  const horizontal = Math.abs(Z) < row.half
  if (vertical && horizontal) return (mask & (mask - 1)) !== 0
  return vertical
    ? !!(mask & (Z < 0 ? north : south))
    : horizontal && !!(mask & (X < 0 ? west : east))
}

const paint = worldgen.road_markings
export const crossingDepth =
  paint.crosswalk_stripe_count * (paint.crosswalk_stripe_width + paint.crosswalk_stripe_gap) -
  paint.crosswalk_stripe_gap
export const ramp = r.crossing_ramp_length
if (!(ramp > 0 && crossingDepth > 0 && Number.isFinite(ramp + crossingDepth)))
  throw RangeError('Invalid crossing dimensions')

// A raised table must fit beyond the highest bank on BOTH sides, including
// its ramps. Leave room for the next intersection's own zebra markings.
export function landings(col: Road, id: number) {
  const x = col.position
  const { low, high } = bankExtent(id, x - col.half, x + col.half)
  const span = ramp + crossingDepth / 2
  const result: number[] = []
  for (const side of [-1, 1]) {
    const z = side < 0 ? low - span : high + span
    if (
      touchesChannel(
        x - col.half,
        z - span + 0.001 + (side < 0 ? -2 * span : 0),
        x + col.half,
        z + span - 0.001 + (side > 0 ? 2 * span : 0),
        0,
      )
    )
      continue
    const clearance = span + crossingDepth + 0.25
    if (
      roadsBetween(z - clearance - r.major_width, z + clearance + r.major_width).some(
        (row) => Math.abs(row.position - z) < row.half + clearance && junction(col, row) & 3,
      )
    )
      continue
    result.push(z)
  }
  return result
}

// Avoid placing utility covers or landing a cab on a raised crossing.
export function onTable(x: number, z: number) {
  if (!paint.enabled) return false
  const axis = Math.round(x / r.major_spacing) * r.major_spacing
  if (Math.abs(x - axis) > laneHalf) return false
  const id = pairAt(z),
    col = { position: axis, half: crossingHalf }
  return [id, id + 1].some((i) =>
    landings(col, i).some((center) => Math.abs(z - center) < crossingDepth / 2 + ramp),
  )
}
