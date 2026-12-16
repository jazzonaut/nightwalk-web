import type { Block } from './buildings.ts'
import { worldgen } from './config.ts'
import { roadsBetween } from './roads.ts'
import { fraction, hash } from './seed.ts'

const cfg = worldgen.buildings.massing
const { ground_floor_height: ground, floor_height: floor } = worldgen.facades

export function validateMassing(m = cfg) {
  if (
    ![
      m.highrise_height,
      m.slab_min_aspect,
      m.slab_max_height,
      m.midrise_ratio,
      m.tower_ratio,
      m.tower_min_span,
      m.min_wing_span,
      m.terrace_fraction,
      m.court_fraction,
    ].every(Number.isFinite) ||
    m.slab_min_aspect <= 1 ||
    m.highrise_height < worldgen.buildings.min_height ||
    m.slab_max_height < m.highrise_height ||
    m.midrise_ratio <= 0 ||
    m.tower_ratio < m.midrise_ratio ||
    m.tower_min_span < m.min_wing_span ||
    m.min_wing_span < 4 ||
    !Number.isSafeInteger(m.podium_floors) ||
    m.podium_floors < 2 ||
    m.terrace_fraction <= 0 ||
    m.terrace_fraction >= 0.5 ||
    m.court_fraction < 0 ||
    m.court_fraction >= 0.5
  )
    throw new RangeError('Invalid building proportions in worldgen.json')
}
validateMassing()

// Apply only cuts to the already drawn envelope. A beam that cleared the
// original building still clears it, even across unloaded chunk boundaries.
// Return the height allowance so rooftop rooms respect the same proportions.
export function shapeTower(blocks: Block[], first: number) {
  const base = blocks[first],
    { min, max } = base.box
  const x = (min.x + max.x) / 2,
    z = (min.z + max.z) / 2
  // The same street block can straddle several streaming cells. Use real
  // intersections as its key, independent of load order or cell neighbours.
  const spacing = worldgen.roads.major_spacing
  const xs = roadsBetween(x - spacing, x + spacing),
    zs = roadsBetween(z - spacing, z + spacing)
  const west = xs.findLast((r) => r.position < x)!,
    north = zs.findLast((r) => r.position < z)!
  const block = hash(worldgen.seed, west.position, north.position)
  const blockRoll = fraction(block, 0x5741)
  const longAxis = max.x - min.x >= max.z - min.z ? 'x' : 'z'
  const shortAxis = longAxis === 'x' ? 'z' : 'x'
  const span = max[longAxis] - min[longAxis]
  const depth = max[shortAxis] - min[shortAxis]
  const form = hash(block, base.seed) % 4
  const wing = cfg.min_wing_span
  // Pull rear lot lines back toward the street to open shared courts and
  // wider passages inside the block. Hold the street edge for shop entrances.
  const low = longAxis === 'x' ? west : north
  const high = longAxis === 'x' ? xs.find((r) => r.position > x)! : zs.find((r) => r.position > z)!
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
    const gap = Math.min(span * cfg.court_fraction, span - wing)
    const limit = base.box[inset][longAxis] + direction * gap
    for (let k = first; k < blocks.length; k++) {
      const box = blocks[k].box
      if (inset === 'max')
        box.max[longAxis] = Math.min(box.max[longAxis], Math.max(limit, box.min[longAxis] + wing))
      else
        box.min[longAxis] = Math.max(box.min[longAxis], Math.min(limit, box.max[longAxis] - wing))
    }
  }
  const short = Math.min(max.x - min.x, max.z - min.z)
  // Narrow lots share a mid-rise cornice. Reserve the skyline for sites
  // broad enough to support a tower, with occasional lower perimeter blocks.
  const tower =
    short >= cfg.tower_min_span && (form !== 0 || blockRoll > 0.5 || blocks.length > first + 1)
  const ratio = tower ? cfg.tower_ratio : cfg.midrise_ratio * (0.82 + 0.36 * blockRoll)
  const long = Math.max(max.x - min.x, max.z - min.z)
  const maxSupport = short * 1.75
  const support = tower ? short : Math.min(maxSupport, Math.sqrt(short * long))
  // Give a long frontage credit for its full length up to the slab ceiling.
  // Square lots get no bonus. Cap the effective span at the same 1.75x
  // used above so a long wall cannot turn into a very tall, thin blade.
  const slab =
    long >= short * cfg.slab_min_aspect
      ? Math.min(long * cfg.midrise_ratio, maxSupport * cfg.tower_ratio, cfg.slab_max_height)
      : 0
  // Preserve high-rise sites within one storey of the target. Let narrow
  // slabs use their long side when the short side alone cannot support it.
  const target = cfg.highrise_height
  const original = blocks.at(-1)!.box.max.y
  const highrise = original >= target - floor
  let limit = short * cfg.tower_ratio
  if (highrise && limit < target) {
    if (long >= wing) limit = Math.min(long * cfg.tower_ratio, Math.max(target, slab))
    // Only the tallest original shafts get a spire on a compact lot.
    else if (original >= 2 * cfg.slab_max_height) limit = target
  }
  const variation = tower ? 0 : ((base.seed % 3) - 1) * floor
  const heightLimit = Math.min(
    limit,
    Math.max(highrise ? target : 0, slab, support * ratio + variation),
  )
  const storeys = Math.max(
    Math.ceil((worldgen.buildings.min_height - ground) / floor),
    Math.floor((heightLimit - ground) / floor),
  )
  const cap = ground + storeys * floor
  for (let k = first; k < blocks.length; k++) {
    const box = blocks[k].box
    if (box.max.y >= cap) {
      if (k > first && cap - box.min.y < floor) blocks.length = k
      else {
        box.max.y = cap
        blocks.length = k + 1
      }
      break
    }
  }
  // Split an uninterrupted shaft into a street wall and offset wings.
  // Original stepped towers already have distinct upper sections.
  if (blocks.length !== first + 1 || form === 0) return limit
  const height = max.y
  const shoulder = ground + cfg.podium_floors * floor
  if (height < shoulder + 2 * floor) return limit
  const run = max[longAxis] - min[longAxis]
  const core = tower ? cfg.tower_min_span : wing
  const terrace = Math.min(run * cfg.terrace_fraction, run - core)
  if (terrace < worldgen.facades.window_spacing) return limit
  function retreat(level: number, axis: 'x' | 'z', amount: number, fromMax: boolean) {
    const lower = blocks[blocks.length - 1]
    const box = lower.box.clone()
    lower.box.max.y = box.min.y = level
    if (fromMax) box.max[axis] -= amount
    else box.min[axis] += amount
    blocks.push({ ...base, box })
  }
  retreat(shoulder, longAxis, terrace, form === 1 ? nearMin : !nearMin)
  const upper = shoulder + Math.floor(((height - shoulder) / floor) * 0.58) * floor
  if (upper - shoulder < 2 * floor || height - upper < 2 * floor) return limit
  if (form === 2 && run - 2 * terrace >= core) retreat(upper, longAxis, terrace, !nearMin)
  const cross = Math.min(depth * cfg.terrace_fraction, depth - core)
  if (form === 3 && cross >= worldgen.facades.window_spacing)
    retreat(upper, shortAxis, cross, (base.seed & 1) === 1)
  return limit
}
