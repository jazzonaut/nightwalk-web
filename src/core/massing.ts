// Reshapes generated towers into believable massing: shared courts behind street walls,
// cornice heights proportional to the lot, and podium setbacks. Only ever cuts the drawn
// envelope, so seeded layouts, sites and beam clearances stay valid.

import type { Block } from './buildings.ts'
import { worldgen } from './config.ts'
import { district, lineAt } from './rail.ts'
import { roadsBetween } from './roads.ts'
import { fraction, hash } from './seed.ts'

/** Balcony slab depth and centre offset from the wall in metres. */
export const balconySlab = { depth: 1.62, centre: 0.78 }
/** Projection of the guard and slab from a residential facade in metres. */
export const balconyReach = balconySlab.centre + balconySlab.depth / 2

const massingSettings = worldgen.buildings.massing
const { ground_floor_height: groundFloorHeight, floor_height: floorHeight } = worldgen.facades

/** Cap on the span that supports mid-rise and slab height, as a multiple of the short side. */
const MAX_SUPPORT_ASPECT = 1.75

/** Fraction of the remaining height above the podium at which the upper setback sits. */
const UPPER_SETBACK_FRACTION = 0.58

/** Throws on building proportions that would produce invalid or degenerate massing. */
export function validateMassing(settings = massingSettings) {
  if (
    ![
      settings.gallery_chance,
      settings.rail_gallery_chance,
      settings.highrise_height,
      settings.slab_min_aspect,
      settings.slab_max_height,
      settings.midrise_ratio,
      settings.tower_ratio,
      settings.tower_min_span,
      settings.min_wing_span,
      settings.terrace_fraction,
      settings.court_fraction,
    ].every(Number.isFinite) ||
    settings.gallery_chance < 0 ||
    settings.gallery_chance > 1 ||
    settings.rail_gallery_chance < 0 ||
    settings.rail_gallery_chance > 1 ||
    settings.slab_min_aspect <= 1 ||
    settings.highrise_height < worldgen.buildings.min_height ||
    settings.slab_max_height < settings.highrise_height ||
    settings.midrise_ratio <= 0 ||
    settings.tower_ratio < settings.midrise_ratio ||
    settings.tower_min_span < settings.min_wing_span ||
    settings.min_wing_span < 4 ||
    !Number.isSafeInteger(settings.podium_floors) ||
    settings.podium_floors < 2 ||
    settings.terrace_fraction <= 0 ||
    settings.terrace_fraction >= 0.5 ||
    settings.court_fraction < 0 ||
    settings.court_fraction >= 0.5
  )
    throw new RangeError('Invalid building proportions in worldgen.json')
}

validateMassing()

/**
 * Shapes the tower whose sections start at `blocks[first]`, editing and appending sections in
 * place. Apply only cuts to the already drawn envelope: a beam that cleared the original
 * building still clears it, even across unloaded chunk boundaries. Returns the height
 * allowance in metres so rooftop rooms respect the same proportions.
 */
export function shapeTower(blocks: Block[], first: number) {
  const base = blocks[first],
    { min, max } = base.box
  const x = (min.x + max.x) / 2,
    z = (min.z + max.z) / 2

  // The same street block can straddle several streaming cells. Use real intersections as
  // its key, independent of load order or cell neighbours.
  const spacing = worldgen.roads.major_spacing
  const roadsX = roadsBetween(x - spacing, x + spacing),
    roadsZ = roadsBetween(z - spacing, z + spacing)
  const west = roadsX.findLast((road) => road.position < x)!,
    north = roadsZ.findLast((road) => road.position < z)!
  const streetBlockSeed = hash(worldgen.seed, west.position, north.position)
  const blockRoll = fraction(streetBlockSeed, 0x5741)
  const longAxis = max.x - min.x >= max.z - min.z ? 'x' : 'z'
  const shortAxis = longAxis === 'x' ? 'z' : 'x'
  const span = max[longAxis] - min[longAxis]
  const depth = max[shortAxis] - min[shortAxis]
  /** 0 plain shaft, 1-3 podium setback variants. */
  const form = hash(streetBlockSeed, base.seed) % 4
  const wing = massingSettings.min_wing_span

  // Pull rear lot lines back toward the street to open shared courts and wider passages
  // inside the block. Hold the street edge for shop entrances.
  const low = longAxis === 'x' ? west : north
  const high =
    longAxis === 'x'
      ? roadsX.find((road) => road.position > x)!
      : roadsZ.find((road) => road.position > z)!
  const lowGap = min[longAxis] - low.position - low.half
  const highGap = high.position - max[longAxis] - high.half
  const nearMin = lowGap <= highGap
  const inset = nearMin ? 'max' : 'min'
  const direction = nearMin ? -1 : 1
  if (
    span >= 2 * wing &&
    Math.max(lowGap, highGap) > worldgen.roads.sidewalk_width + 0.001 &&
    blockRoll < 0.5
  ) {
    const gap = Math.min(span * massingSettings.court_fraction, span - wing)
    const courtLimit = base.box[inset][longAxis] + direction * gap
    for (let k = first; k < blocks.length; k++) {
      const box = blocks[k].box
      if (inset === 'max')
        box.max[longAxis] = Math.min(
          box.max[longAxis],
          Math.max(courtLimit, box.min[longAxis] + wing),
        )
      else
        box.min[longAxis] = Math.max(
          box.min[longAxis],
          Math.min(courtLimit, box.max[longAxis] - wing),
        )
    }
  }

  // Narrow lots share a mid-rise cornice. Reserve the skyline for sites broad enough to
  // support a tower, with occasional lower perimeter blocks.
  const short = Math.min(max.x - min.x, max.z - min.z)
  const tower =
    short >= massingSettings.tower_min_span &&
    (form !== 0 || blockRoll > 0.5 || blocks.length > first + 1)
  const ratio = tower
    ? massingSettings.tower_ratio
    : massingSettings.midrise_ratio * (0.82 + 0.36 * blockRoll)
  const long = Math.max(max.x - min.x, max.z - min.z)
  const maxSupport = short * MAX_SUPPORT_ASPECT
  const support = tower ? short : Math.min(maxSupport, Math.sqrt(short * long))
  // Give a long frontage credit for its full length up to the slab ceiling. Square lots get
  // no bonus. Cap the effective span at the same 1.75x used above so a long wall cannot turn
  // into a very tall, thin blade.
  const slab =
    long >= short * massingSettings.slab_min_aspect
      ? Math.min(
          long * massingSettings.midrise_ratio,
          maxSupport * massingSettings.tower_ratio,
          massingSettings.slab_max_height,
        )
      : 0

  // Preserve high-rise sites within one storey of the target. Let narrow slabs use their long
  // side when the short side alone cannot support it.
  const target = massingSettings.highrise_height
  const original = blocks.at(-1)!.box.max.y
  const highrise = original >= target - floorHeight
  let limit = short * massingSettings.tower_ratio
  if (highrise && limit < target) {
    if (long >= wing) limit = Math.min(long * massingSettings.tower_ratio, Math.max(target, slab))
    // Only the tallest original shafts get a spire on a compact lot.
    else if (original >= 2 * massingSettings.slab_max_height) limit = target
  }
  const variation = tower ? 0 : ((base.seed % 3) - 1) * floorHeight
  const heightLimit = Math.min(
    limit,
    Math.max(highrise ? target : 0, slab, support * ratio + variation),
  )

  // Cut the sections at a whole storey, dropping any sliver above it.
  const storeys = Math.max(
    Math.ceil((worldgen.buildings.min_height - groundFloorHeight) / floorHeight),
    Math.floor((heightLimit - groundFloorHeight) / floorHeight),
  )
  const cap = groundFloorHeight + storeys * floorHeight
  for (let k = first; k < blocks.length; k++) {
    const box = blocks[k].box
    if (box.max.y >= cap) {
      if (k > first && cap - box.min.y < floorHeight) blocks.length = k
      else {
        box.max.y = cap
        blocks.length = k + 1
      }
      break
    }
  }

  // Split an uninterrupted shaft into a street wall and offset wings. Original stepped towers
  // already have distinct upper sections.
  if (blocks.length !== first + 1 || form === 0) return limit
  const height = max.y
  const shoulder = groundFloorHeight + massingSettings.podium_floors * floorHeight
  if (height < shoulder + 2 * floorHeight) return limit
  const run = max[longAxis] - min[longAxis]
  const core = tower ? massingSettings.tower_min_span : wing
  const terrace = Math.min(run * massingSettings.terrace_fraction, run - core)
  if (terrace < worldgen.facades.window_spacing) return limit

  /** Ends the top section at `level` and stacks a copy above it, cut back by `amount`. */
  function retreat(level: number, axis: 'x' | 'z', amount: number, fromMax: boolean) {
    const lower = blocks[blocks.length - 1]
    const box = lower.box.clone()
    lower.box.max.y = box.min.y = level
    if (fromMax) box.max[axis] -= amount
    else box.min[axis] += amount
    blocks.push({ ...base, box })
  }

  retreat(shoulder, longAxis, terrace, form === 1 ? nearMin : !nearMin)
  const upper =
    shoulder +
    Math.floor(((height - shoulder) / floorHeight) * UPPER_SETBACK_FRACTION) * floorHeight
  if (upper - shoulder < 2 * floorHeight || height - upper < 2 * floorHeight) return limit
  if (form === 2 && run - 2 * terrace >= core) retreat(upper, longAxis, terrace, !nearMin)
  const cross = Math.min(depth * massingSettings.terrace_fraction, depth - core)
  if (form === 3 && cross >= worldgen.facades.window_spacing)
    retreat(upper, shortAxis, cross, (base.seed & 1) === 1)
  return limit
}

/** Four floors fit a common bay casting. Keep the setback and upper wing inside
 * a single existing solid. Neither the street frontage nor the roof moves. */
export const galleryFloors = 4

/** Cut one inhabited recess in a tower, after all height limits. */
export function carveGallery(blocks: Block[], first: number) {
  const base = blocks[first],
    { min, max } = base.box
  const x = (min.x + max.x) / 2,
    z = (min.z + max.z) / 2
  const railway = district(x, z) === 1
  const chance = railway ? massingSettings.rail_gallery_chance : massingSettings.gallery_chance
  if (fraction(base.seed, 0xaced) >= chance) return
  // S30 evaluates the original ground section height to choose its lift and arch.
  const stationEdge =
    worldgen.roads.major_spacing - Math.abs(x - lineAt(x)) <=
    worldgen.roads.major_width / 2 + worldgen.roads.sidewalk_width + (max.x - min.x) / 2 + 0.01
  for (let k = blocks.length - 1; k >= first; k--) {
    if (k === first && stationEdge) continue
    const section = blocks[k],
      box = section.box
    const width = box.max.x - box.min.x,
      depth = box.max.z - box.min.z
    const along = width > depth ? 'x' : 'z'
    const span = Math.max(width, depth)
    const cut = Math.min(
      span * massingSettings.terrace_fraction,
      span - massingSettings.min_wing_span,
    )
    if (
      cut < worldgen.facades.window_spacing ||
      Math.min(width, depth) < 2 * worldgen.facades.window_spacing
    )
      continue
    const start = k === first ? groundFloorHeight : box.min.y
    const lower = k === first ? massingSettings.podium_floors : 2
    const available = Math.floor((box.max.y - start) / floorHeight) - lower - galleryFloors - 2
    if (available < 0) continue
    const level = start + (lower + (hash(base.seed, 193) % (available + 1))) * floorHeight
    const waist = box.clone(),
      crown = box.clone()
    box.max.y = waist.min.y = level
    waist.max.y = crown.min.y = level + galleryFloors * floorHeight
    // Face the nearest rail boulevard where the broad side permits, otherwise
    // alternate between a single projecting wing and a paired cantilever.
    const fractionLow =
      railway && along === 'x' ? (x > lineAt(x) ? 1 : 0) : (hash(base.seed, 157) % 3) / 2
    waist.min[along] += fractionLow * cut
    waist.max[along] -= (1 - fractionLow) * cut
    blocks.splice(k + 1, 0, { ...section, box: waist, gallery: true }, { ...section, box: crown })
    return
  }
}
