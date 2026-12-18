// Street layout rules: which junction approaches exist, which minor links
// are closed or angled, the lane cross-section and curb extensions, and
// raised crossings on bridge approaches.

import { worldgen } from './config.ts'
import { roadsBetween, nextRoad, nearestRoad, type Road } from './roads.ts'
import { hash, fraction } from './seed.ts'
import { bankExtent, crossingHalf, touchesChannel, pairAt } from './waterways.ts'

const roads = worldgen.roads

/** Carriageway half-width left on a bridge after footways of `width` metres. */
export function carriageway(width: number) {
  if (!(width > 0 && crossingHalf - width >= roads.minor_width / 2))
    throw new RangeError('Bridge footways must leave room for a two-way street')
  return crossingHalf - width
}

/** Arterial carriageway half-width, in metres. */
export const laneHalf = carriageway(roads.bridge_footway_width)

// Two equal lanes per direction on arterials. Minor streets use one
// lane and give the remaining margin to the gutter and curb extensions.
export const laneWidth = laneHalf / 2
export const passingCenter = laneWidth / 2
export const outsideCenter = laneWidth + passingCenter

/** Junction approach bits. Bits 0-1 run east-west, bits 2-3 north-south. */
export const west = 1,
  east = 2,
  north = 4,
  south = 8

/** Bounded cache of dry junction masks by world key. */
const dryMasks = new Map<string, number>()

/**
 * Approaches at the junction of `col` and `row` that stay out of the water.
 * Reserve the full junction at each end, including the riverside walk.
 * Testing the whole rectangle catches bends between two dry endpoints.
 * Arterial columns always keep their north and south approaches as bridges.
 */
export function dryJunction(col: Road, row: Road) {
  const x = col.position,
    z = row.position,
    key = x + ',' + z
  const saved = dryMasks.get(key)
  if (saved !== undefined) return saved
  const arterial = col.half === crossingHalf
  let mask = arterial ? north | south : 0
  if (!touchesChannel(x - col.half, z - row.half, x + col.half, z + row.half)) {
    for (const sign of [-1, 1]) {
      const nextX = nextRoad(x, sign),
        nextZ = nextRoad(z, sign)
      const nextHalfX = nextX % roads.major_spacing === 0 ? crossingHalf : roads.minor_width / 2
      const nextHalfZ = nextZ % roads.major_spacing === 0 ? crossingHalf : roads.minor_width / 2
      if (
        !touchesChannel(
          Math.min(x - col.half, nextX - nextHalfX),
          z - row.half,
          Math.max(x + col.half, nextX + nextHalfX),
          z + row.half,
        )
      )
        mask |= sign < 0 ? west : east
      if (
        !arterial &&
        !touchesChannel(
          x - col.half,
          Math.min(z - row.half, nextZ - nextHalfZ),
          x + col.half,
          Math.max(z + row.half, nextZ + nextHalfZ),
        )
      )
        mask |= sign < 0 ? north : south
    }
  }
  if (dryMasks.size >= 4096) dryMasks.clear()
  dryMasks.set(key, mask)
  return mask
}

/** Throw a RangeError unless the local street proportions are usable. */
export function validateStreets(settings = roads) {
  if (
    ![settings.pedestrian_link_chance, settings.angled_link_chance].every(
      (v) => v >= 0 && v <= 1,
    ) ||
    !(settings.curb_extension > 0 && settings.curb_extension < settings.minor_width / 2)
  )
    throw new RangeError('Invalid local street proportions')
}

validateStreets()

/** Bounded cache of closed approaches per district, keyed by junction. */
const districtClosures = new Map<string, Map<string, number>>()

/**
 * Closed approaches for the major-road rectangle containing (x, z). A
 * rectangle owns all of its interior links. Greedily close minor links in
 * seeded order, retaining a dry detour for every closure.
 */
function closedLinks(x: number, z: number) {
  const spacing = roads.major_spacing
  const left = Math.floor(x / spacing) * spacing,
    top = Math.floor(z / spacing) * spacing
  const key = left + ',' + top
  const saved = districtClosures.get(key)
  if (saved) return saved
  const cols = roadsBetween(left, left + spacing),
    rows = roadsBetween(top, top + spacing)
  const width = cols.length
  const neighbours = Array.from({ length: width * rows.length }, () => new Set<number>())
  const choices: { a: number; b: number; rank: number }[] = []
  const closed = new Map<string, number>()
  const junctionKey = (id: number) =>
    cols[id % width].position + ',' + rows[Math.floor(id / width)].position

  // Collect the dry links and the seeded candidates for closure.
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
        if (rank < roads.pedestrian_link_chance) choices.push({ a, b, rank })
      }
    }

  // Close a link only if both ends have at least three links (two remain) and a detour exists.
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
    closed.set(junctionKey(a), (closed.get(junctionKey(a)) ?? 0) | (b === a + 1 ? east : south))
    closed.set(junctionKey(b), (closed.get(junctionKey(b)) ?? 0) | (b === a + 1 ? west : north))
  }
  if (districtClosures.size >= 256) districtClosures.clear()
  districtClosures.set(key, closed)
  return closed
}

/** Open approaches at a junction: dry, and not closed as a pedestrian link. */
export function junction(col: Road, row: Road) {
  const x = col.position,
    z = row.position,
    key = x + ',' + z
  let mask = dryJunction(col, row)
  // Boundary nodes can have approaches from two districts. Arterials
  // themselves are never candidates, including the roads over bridges.
  if (col.half === crossingHalf && row.half === crossingHalf) return mask
  mask &= ~(closedLinks(x, z).get(key) ?? 0)
  if (col.half === crossingHalf) mask &= ~(closedLinks(x - 1, z).get(key) ?? 0)
  if (row.half === crossingHalf) mask &= ~(closedLinks(x, z - 1).get(key) ?? 0)
  return mask
}

/** Depth of the zebra markings kept clear at each lane end, in metres. */
export const approachClearance =
  worldgen.road_markings.crosswalk_stripe_count *
  (worldgen.road_markings.crosswalk_stripe_width + worldgen.road_markings.crosswalk_stripe_gap)

/** Bounded cache of angled-link spans by junction and direction. */
const bends = new Map<string, number>()

/**
 * Signed span of the angled link leaving the junction of `col` and `row` in
 * direction `dir`, or 0 for a straight one. Each approach describes the same
 * diagonal from its own end. Its sign indicates which curb extends first,
 * its magnitude is the usable length in metres.
 */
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
  const half = end % roads.major_spacing === 0 ? crossingHalf : roads.minor_width / 2
  const span = Math.abs(end - axis.position) - half - axis.half - 2 * approachClearance
  let result = 0
  if (span >= 2 * roads.minor_width && junction(col, row) & dir) {
    // Seed from the western or northern end so both approaches agree.
    const start = Math.min(axis.position, end)
    const seed = hash(worldgen.seed, street.position, start, across ? 1 : 2)
    if (fraction(seed, 0x4331) < roads.angled_link_chance)
      result = span * sign * (fraction(seed, 0x5721) < 0.5 ? -1 : 1)
  }
  if (bends.size >= 16384) bends.clear()
  bends.set(key, result)
  return result
}

// The two curb extensions peak at opposite quarter points. Sample each
// smoothstep at the mesh knots for the same edge in road queries.
export const wingSteps = 16

/** Curb extension profile at `t` in [0, 1] along a link, peaking at 1 near t = 0.25. */
export function wingProfile(t: number) {
  const u = Math.max(0, Math.min(4 * t, 1.5 - 2 * t))
  return u * u * (3 - 2 * u)
}

/** `wingProfile` linearly interpolated between the mesh knots. */
function sampledWing(t: number) {
  const start = Math.floor(t * wingSteps) / wingSteps
  const a = wingProfile(start)
  return a + (wingProfile(start + 1 / wingSteps) - a) * ((t - start) * wingSteps)
}

/**
 * Sideways shift and narrowing of a lane at `distance` metres along an
 * angled link of signed `span`. `offset` is measured in the positive world
 * axis across the street, `inset` is the total width lost to curb extensions.
 */
export function laneShape(span: number, distance: number) {
  if (distance <= 0 || distance >= Math.abs(span)) return { offset: 0, inset: 0 }
  const t = distance / Math.abs(span)
  const near = sampledWing(t),
    far = sampledWing(1 - t)
  return {
    offset: (Math.sign(span) * (near - far) * roads.curb_extension) / 2,
    inset: ((near + far) * roads.curb_extension) / 2,
  }
}

/**
 * Yield each angled or closed link once within `radius` metres of (x, z),
 * including links crossing the search bounds. `axis` is the street
 * centreline, `start` and `end` the link ends between the junction kerbs.
 */
export function* localLinks(x: number, z: number, radius: number) {
  const reach = radius + roads.major_spacing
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

/** Lane shape at (x, z) on the east-west link when `across`, else on the north-south link. */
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

/** Whether (x, z) lies on an open carriageway, including junction boxes and angled links. */
export function onStreet(x: number, z: number) {
  const col = nearestRoad(x),
    row = nearestRoad(z),
    mask = junction(col, row)
  const dx = x - col.position,
    dz = z - row.position
  const inColumn = Math.abs(dx) < (col.half === crossingHalf ? laneHalf : col.half)
  const inRow = Math.abs(dz) < row.half
  // A junction box exists when at least two approaches are open.
  if (inColumn && inRow) return (mask & (mask - 1)) !== 0
  if (!inColumn && !inRow) return false
  const dir = inColumn ? (dz < 0 ? north : south) : dx < 0 ? west : east
  if (!(mask & dir)) return false
  const { offset, inset } = laneShape(
    bend(col, row, dir),
    (inColumn ? Math.abs(dz) - row.half : Math.abs(dx) - col.half) - approachClearance,
  )
  return Math.abs((inColumn ? dx : dz) - offset) < (inColumn ? col : row).half - inset
}

const paint = worldgen.road_markings

/** Depth of a raised crossing table, in metres. */
export const crossingDepth = approachClearance - paint.crosswalk_stripe_gap

/** Length of each ramp up to a raised crossing, in metres. */
export const ramp = roads.crossing_ramp_length
if (!(ramp > 0 && crossingDepth > 0 && Number.isFinite(ramp + crossingDepth)))
  throw RangeError('Invalid crossing dimensions')

/**
 * Z centres of the raised crossings on arterial `col` either side of
 * channel `id`. Each side keeps its table only if the table and its ramps
 * clear the water and leave room for the next junction's own zebra.
 */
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
      roadsBetween(z - clearance - roads.major_width, z + clearance + roads.major_width).some(
        (row) => Math.abs(row.position - z) < row.half + clearance && junction(col, row) & 3,
      )
    )
      continue
    result.push(z)
  }
  return result
}

/** Whether (x, z) is on a raised crossing. Keeps utility covers and landing cabs off them. */
export function onTable(x: number, z: number) {
  if (!paint.enabled) return false
  const axis = Math.round(x / roads.major_spacing) * roads.major_spacing
  if (Math.abs(x - axis) > laneHalf) return false
  const id = pairAt(z),
    col = { position: axis, half: crossingHalf }
  return [id, id + 1].some((i) =>
    landings(col, i).some((center) => Math.abs(z - center) < crossingDepth / 2 + ramp),
  )
}
