import { hash, fraction } from './seed.ts'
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
// Two equal lanes per direction on arterials. Minor streets use one
// lane and give the remaining margin to the gutter and curb extensions.
export const laneWidth = laneHalf / 2
export const passingCenter = laneWidth / 2
export const outsideCenter = laneWidth + passingCenter
export const west = 1,
  east = 2,
  north = 4,
  south = 8
const cache = new Map<string, number>()

// Reserve the full junction at each end, including the riverside walk.
// Testing the whole rectangle catches bends between two dry endpoints.
export function dryJunction(col: Road, row: Road) {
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

export function validateStreets(settings = r) {
  if (
    ![settings.pedestrian_link_chance, settings.angled_link_chance].every(
      (v) => v >= 0 && v <= 1,
    ) ||
    !(settings.curb_extension > 0 && settings.curb_extension < settings.minor_width / 2)
  )
    throw new RangeError('Invalid local street proportions')
}
validateStreets()

// A major-road rectangle owns all of its interior links. Greedily filter
// minor streets in seeded order, retaining a dry detour for every closure.
const districts = new Map<string, Map<string, number>>()
function district(x: number, z: number) {
  const d = r.major_spacing
  const left = Math.floor(x / d) * d,
    top = Math.floor(z / d) * d
  const key = left + ',' + top
  const saved = districts.get(key)
  if (saved) return saved
  const cols = roadsBetween(left, left + d),
    rows = roadsBetween(top, top + d)
  const width = cols.length
  const neighbours = Array.from({ length: width * rows.length }, () => new Set<number>())
  const choices: { a: number; b: number; rank: number }[] = []
  const closed = new Map<string, number>()
  const name = (id: number) =>
    cols[id % width].position + ',' + rows[Math.floor(id / width)].position
  for (const [j, row] of rows.entries())
    for (const [i, col] of cols.entries()) {
      const mask = dryJunction(col, row),
        a = j * width + i
      for (const dir of [east, south]) {
        const across = dir === east
        if (!(mask & dir) || (across ? i + 1 === width : j + 1 === rows.length)) continue
        const b = a + (across ? 1 : width)
        neighbours[a].add(b)
        neighbours[b].add(a)
        if ((across ? row : col).half === crossingHalf) continue
        const rank = fraction(hash(worldgen.seed, col.position, row.position, dir), 0x514b)
        if (rank < r.pedestrian_link_chance) choices.push({ a, b, rank })
      }
    }
  for (const { a, b } of choices.sort((a, b) => a.rank - b.rank)) {
    if (neighbours[a].size <= 2 || neighbours[b].size <= 2) continue
    const seen = new Set([a])
    for (const node of seen) {
      for (const other of neighbours[node]) if (node !== a || other !== b) seen.add(other)
      if (seen.has(b)) break
    }
    if (!seen.has(b)) continue
    neighbours[a].delete(b)
    neighbours[b].delete(a)
    closed.set(name(a), (closed.get(name(a)) ?? 0) | (b === a + 1 ? east : south))
    closed.set(name(b), (closed.get(name(b)) ?? 0) | (b === a + 1 ? west : north))
  }
  if (districts.size >= 256) districts.clear()
  districts.set(key, closed)
  return closed
}
export function junction(col: Road, row: Road) {
  const x = col.position,
    z = row.position,
    key = x + ',' + z
  let mask = dryJunction(col, row)
  // Boundary nodes can have approaches from two districts. Arterials
  // themselves are never candidates, including the roads over bridges.
  if (col.half === crossingHalf && row.half === crossingHalf) return mask
  mask &= ~(district(x, z).get(key) ?? 0)
  if (col.half === crossingHalf) mask &= ~(district(x - 1, z).get(key) ?? 0)
  if (row.half === crossingHalf) mask &= ~(district(x, z - 1).get(key) ?? 0)
  return mask
}

// Each approach describes the same diagonal from its own end. Its sign
// indicates which curb extends first, its magnitude is the usable length.
export const approachClearance =
  worldgen.road_markings.crosswalk_stripe_count *
  (worldgen.road_markings.crosswalk_stripe_width + worldgen.road_markings.crosswalk_stripe_gap)
const bends = new Map<string, number>()
export function bend(col: Road, row: Road, dir: number) {
  const across = dir === east || dir === west
  const axis = across ? col : row,
    street = across ? row : col
  if (street.half === crossingHalf) return 0
  const key = col.position + ',' + row.position + ',' + dir
  const saved = bends.get(key)
  if (saved !== undefined) return saved
  const sign = dir === east || dir === south ? 1 : -1
  const end = nextRoad(axis.position, sign)
  const half = end % r.major_spacing === 0 ? crossingHalf : r.minor_width / 2
  const span = Math.abs(end - axis.position) - half - axis.half - 2 * approachClearance
  let result = 0
  if (span >= 2 * r.minor_width && junction(col, row) & dir) {
    const start = Math.min(axis.position, end)
    const seed = hash(worldgen.seed, street.position, start, across ? 1 : 2)
    if (fraction(seed, 0x4331) < r.angled_link_chance)
      result = span * sign * (fraction(seed, 0x5721) < 0.5 ? -1 : 1)
  }
  if (bends.size >= 16384) bends.clear()
  bends.set(key, result)
  return result
}

// The two curb extensions peak at opposite quarter points. Sample each
// smoothstep at the mesh knots for the same edge in road queries.
export const wingSteps = 16
export function wingProfile(t: number) {
  const u = Math.max(0, Math.min(4 * t, 1.5 - 2 * t))
  return u * u * (3 - 2 * u)
}
function wingAt(t: number) {
  const start = Math.floor(t * wingSteps) / wingSteps
  const a = wingProfile(start)
  return a + (wingProfile(start + 1 / wingSteps) - a) * ((t - start) * wingSteps)
}
// offset is measured in the positive world axis across the street.
export function laneShape(span: number, distance: number) {
  if (distance <= 0 || distance >= Math.abs(span)) return { offset: 0, inset: 0 }
  const t = distance / Math.abs(span)
  const near = wingAt(t),
    far = wingAt(1 - t)
  return {
    offset: (Math.sign(span) * (near - far) * r.curb_extension) / 2,
    inset: ((near + far) * r.curb_extension) / 2,
  }
}

// Yield each changed link once, including links crossing the search bounds.
export function* localLinks(x: number, z: number, radius: number) {
  const reach = radius + r.major_spacing
  const cols = roadsBetween(x - reach, x + reach),
    rows = roadsBetween(z - reach, z + reach)
  for (const [i, col] of cols.entries())
    for (const [j, row] of rows.entries()) {
      const closed = dryJunction(col, row) & ~junction(col, row)
      for (const dir of [east, south]) {
        const across = dir === east
        const next = across ? cols[i + 1] : rows[j + 1]
        const span = bend(col, row, dir)
        if (!next || (!span && !(closed & dir))) continue
        const a = across ? col : row,
          b = across ? row : col
        const start = a.position + a.half,
          end = next.position - next.half
        const along = across ? x : z
        if (
          start > along + radius ||
          end < along - radius ||
          Math.abs(b.position - (across ? z : x)) > radius + b.half
        )
          continue
        yield { across, span, start, end, axis: b.position }
      }
    }
}

export function streetOffset(x: number, z: number, across: boolean) {
  const col = nearestRoad(x),
    row = nearestRoad(z)
  const delta = across ? x - col.position : z - row.position
  const dir = across ? (delta < 0 ? west : east) : delta < 0 ? north : south
  return laneShape(
    bend(col, row, dir),
    Math.abs(delta) - (across ? col : row).half - approachClearance,
  )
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
  if (!vertical && !horizontal) return false
  const dir = vertical ? (Z < 0 ? north : south) : X < 0 ? west : east
  if (!(mask & dir)) return false
  const { offset, inset } = laneShape(
    bend(col, row, dir),
    (vertical ? Math.abs(Z) - row.half : Math.abs(X) - col.half) - approachClearance,
  )
  return Math.abs((vertical ? X : Z) - offset) < (vertical ? col : row).half - inset
}

const paint = worldgen.road_markings
export const crossingDepth = approachClearance - paint.crosswalk_stripe_gap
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
