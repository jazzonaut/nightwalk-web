// Street-bounded blocks and their parcels. Chunks own whole plans by dry block centre.
import { influence } from './clusters.ts'
import { worldgen } from './config.ts'
import { blockUse, type BlockUse } from './neighbourhoods.ts'
import { quarter, quarters } from './places.ts'
import { district } from './rail.ts'
import { chunkSize, roadsBetween } from './roads.ts'
import { fraction, hash } from './seed.ts'
import { dryLot } from './waterways.ts'

const { planner, roads, buildings } = worldgen
type Span = { min: number; max: number; from: number; to: number }

/** A parcel in metres, inside the dry block and outside its reserved pedestrian strips. */
export type Parcel = { left: number; front: number; right: number; back: number }

/** A whole dry block with pavement setbacks and deterministic ownership. */
export type PlotPlan = {
  x: Span
  z: Span
  land: NonNullable<ReturnType<typeof dryLot>>
  regional: { address: string; seed: number; parcels: Parcel[]; landUse: BlockUse }
}

/** Validate complete road periods, bounded work per region and a single neighbour ring for queries. */
export function validatePlanner(settings = planner) {
  const { region_m, minimum_parcel_m, alley_m, passage_m, court_m, split_jitter_fraction } =
    settings
  if (
    !Number.isSafeInteger(region_m) ||
    region_m <= 0 ||
    ![chunkSize, roads.major_spacing, roads.minor_spacing].every(
      (n) => n > 0 && region_m % n === 0,
    ) ||
    region_m / Math.min(roads.major_spacing, roads.minor_spacing, chunkSize) > 128 ||
    ![minimum_parcel_m, alley_m, passage_m, court_m].every(Number.isFinite) ||
    minimum_parcel_m < buildings.massing.min_wing_span ||
    alley_m < 3 ||
    passage_m < alley_m ||
    court_m < passage_m ||
    !(split_jitter_fraction >= 0 && split_jitter_fraction <= 1)
  )
    throw new RangeError('Invalid regional parcel settings')
  const edges = roadsBetween(0, region_m)
  let longest = 0
  for (let k = 1; k < edges.length; k++) {
    const a = edges[k - 1],
      b = edges[k]
    longest = Math.max(longest, b.position - b.half - a.position - a.half)
  }
  if (
    longest > 2 * chunkSize ||
    longest < 2 * roads.sidewalk_width + minimum_parcel_m ||
    2 * minimum_parcel_m + court_m > longest - 2 * roads.sidewalk_width
  )
    throw new RangeError('Block extent exceeds owner reach or cannot fit a shared court')
  return longest / 2
}

const halfBlock = validatePlanner()

/** Extra horizontal search distance in metres to reach the centre owner of a whole block. */
export function ownerPadding() {
  return halfBlock
}

/** First possible owner chunk of a query starting at this X or Z coordinate in metres. */
export function firstOwner(low: number) {
  return Math.floor((low - ownerPadding()) / chunkSize)
}

/** Last possible owner chunk of a query ending at this X or Z coordinate in metres. */
export function lastOwner(high: number) {
  return Math.floor((high + ownerPadding()) / chunkSize)
}

/** Loaded owner of a point on a dry plot, including its pavement, in world metres. */
export function plotCellAt<T extends { plots: number[][] }>(
  cells: ReadonlyMap<string, T>,
  x: number,
  z: number,
) {
  for (let i = firstOwner(x); i <= lastOwner(x); i++)
    for (let j = firstOwner(z); j <= lastOwner(z); j++) {
      const cell = cells.get(i + ',' + j)
      if (
        cell?.plots.some(
          ([left, front, right, back]) => x >= left && x <= right && z >= front && z <= back,
        )
      )
        return cell
    }
}

function intervals(start: number) {
  const edges = roadsBetween(start, start + planner.region_m)
  return edges.slice(1).map((b, k) => {
    const a = edges[k],
      min = a.position + a.half,
      max = b.position - b.half
    return {
      street: a.position,
      next: b.position,
      min,
      max,
      from: min + roads.sidewalk_width,
      to: max - roads.sidewalk_width,
    }
  })
}

// A single split keeps every parcel on at least two edges. Offset only inside surplus land.
function divide(axis: Span, split: boolean, gap: number, roll: number) {
  const { from, to } = axis
  const slack = to - from - 2 * planner.minimum_parcel_m - gap
  if (!split || slack < 0) return [[from, to]]
  const cut = (from + to) / 2 + (roll - 0.5) * slack * planner.split_jitter_fraction
  return [
    [from, cut - gap / 2],
    [cut + gap / 2, to],
  ]
}

function subdivide(x: Span, z: Span, seed: number) {
  const w = x.to - x.from,
    d = z.to - z.from
  // A narrow existing street block can support one wing even when too small to subdivide.
  if (Math.min(w, d) < buildings.massing.min_wing_span) return []
  if (Math.min(w, d) < planner.minimum_parcel_m)
    return [{ left: x.from, front: z.from, right: x.to, back: z.to }]
  const cx = (x.min + x.max) / 2,
    cz = (z.min + z.max) / 2
  const kind = quarters[quarter(cx, cz)]
  const fine = kind === 'Lantern Row' || kind === 'Theatre Mile'
  const court =
    kind === 'West Gardens' ||
    kind === 'Marina' ||
    (!fine && kind !== 'Foundry' && district(cx, cz) === 2)
  const gap = court ? planner.court_m : fine ? planner.alley_m : planner.passage_m
  // The long side takes priority. Retain broader industrial floor plates, and
  // subdivide both axes where small shop frontages are characteristic.
  const split =
    fine ||
    court ||
    Math.max(w, d) >= 2 * buildings.massing.tower_min_span + gap ||
    fraction(seed, 1) < buildings.two_building_chance
  const cross = fine || (kind !== 'Foundry' && fraction(seed, 2) < buildings.two_building_chance)
  // A narrower cross lane links the main court or passage to the other two streets.
  const columns = divide(
    x,
    split && (w >= d || cross),
    w >= d ? gap : planner.alley_m,
    fraction(seed, 3),
  )
  const rows = divide(
    z,
    split && (d > w || cross),
    d > w ? gap : planner.alley_m,
    fraction(seed, 4),
  )
  const parcels: Parcel[] = []
  for (const [left, right] of columns)
    for (const [front, back] of rows) parcels.push({ left, front, right, back })
  return parcels
}

/** Resolve the first plot draw once so ridge excavation and tower generation
 * reserve identical park space without advancing the tower stream. */
export function parkPlot(x: number, z: number, roll: number) {
  const { scale, originWeight } = influence(x, z)
  return (
    roll <
    Math.fround(
      buildings.empty_plot_chance *
        (scale + originWeight * (buildings.clusters.origin.empty_plot_chance_multiplier - 1)),
    )
  )
}

type Region = Map<string, PlotPlan[]>
const regions = new Map<string, Region>()

function planRegion(i: number, j: number) {
  const key = [worldgen.seed, i, j].join('/')
  const known = regions.get(key)
  if (known) return known
  const result: Region = new Map()
  const columns = intervals(i * planner.region_m),
    rows = intervals(j * planner.region_m)
  for (const x of columns)
    for (const row of rows) {
      const land = dryLot(x.min, row.min, x.max, row.max)
      if (!land) continue
      const z = {
        ...land,
        from: land.min + roads.sidewalk_width,
        to: land.max - roads.sidewalk_width,
      }
      const owner =
        Math.floor((x.min + x.max) / (2 * chunkSize)) +
        ',' +
        Math.floor((z.min + z.max) / (2 * chunkSize))
      const seed = hash(worldgen.seed, x.street, row.street, 2)
      const address = 'r2/' + x.street + '/' + row.street
      const plots = result.get(owner) ?? []
      const landUse = blockUse(
        x.street,
        row.street,
        x.next,
        row.next,
        (x.min + x.max) / 2,
        (z.min + z.max) / 2,
      )
      const parcels = landUse.use === 'square' ? [] : subdivide(x, z, seed)
      plots.push({ x, z, land, regional: { address, seed, parcels, landUse } })
      result.set(owner, plots)
    }
  // Bound memory during long flights. Eviction never changes a block address or seed.
  if (regions.size >= 16) regions.delete(regions.keys().next().value!)
  regions.set(key, result)
  return result
}

/** Plans owned by signed chunk (i,j), in stable west-to-east then north-to-south order. */
export function plotPlans(i: number, j: number): readonly PlotPlan[] {
  const n = planner.region_m / chunkSize
  return planRegion(Math.floor(i / n), Math.floor(j / n)).get(i + ',' + j) ?? []
}
