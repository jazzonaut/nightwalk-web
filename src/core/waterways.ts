// Rivers, branches and canals crossing the city in Z bands. Bank positions
// are sampled on a fixed X grid from seeded waves, so any chunk can query
// the shoreline without generating its neighbours.

import { worldgen } from './config.ts'
import { eyeHeight } from './player-camera.ts'
import { chunkSize } from './roads.ts'
import { hash, Rng } from './seed.ts'

const waterways = worldgen.waterways
const roads = worldgen.roads

/** Half-width of an arterial and of every bridge, in metres. */
export const crossingHalf = roads.major_width / 2

/** Water surface height, in metres. */
export const waterY = roads.road_height - waterways.water_drop_m

/** Throw a RangeError unless the channels fit between the roads without overlapping. */
export function validateWaterways(c = waterways) {
  const widths = [c.river_width, c.canal_width, c.branch_width]
  if (
    c.spawn.length !== 4 ||
    widths.some((pair) => pair.length !== 2) ||
    !Object.values(c).flat().every(Number.isFinite) ||
    !Number.isInteger(c.sample_step) ||
    c.sample_step < 1 ||
    c.sample_step > roads.major_width ||
    chunkSize % c.sample_step !== 0 ||
    c.bend_scale <= 0 ||
    c.width_scale <= 0 ||
    c.bend < 0 ||
    c.quay_width <= 0 ||
    widths.some(
      ([lo, hi]) =>
        lo <= 0 || hi < lo || hi / 2 + c.bend + c.quay_width + crossingHalf >= c.spacing / 2,
    ) ||
    !Number.isInteger(c.junction_interval_roads) ||
    c.junction_half_length < c.sample_step ||
    c.junction_approach <= c.junction_half_length ||
    !Number.isInteger(c.junction_jitter_roads) ||
    c.junction_jitter_roads < 0 ||
    c.junction_approach * 2 >=
      (c.junction_interval_roads - 2 * c.junction_jitter_roads) * roads.major_spacing ||
    c.junction_flare < 0 ||
    c.junction_flare > c.canal_width[1] ||
    c.junction_overlap <= 0 ||
    c.junction_overlap >= c.canal_width[0] ||
    [c.island_chance, c.headland_chance, c.island_tree_chance, c.headland_height_fraction].some(
      (v) => v < 0 || v > 1,
    ) ||
    [c.island_width_fraction, c.island_height].some(
      ([lo, hi, ...extra]) => !(lo > 0 && hi >= lo) || extra.length,
    ) ||
    c.island_width_fraction[1] >= 1 ||
    c.island_clearance < c.sample_step ||
    2 * (c.island_clearance + crossingHalf + c.sample_step) >= roads.major_spacing ||
    c.deck_thickness <= 0 ||
    c.deck_rise <= c.deck_thickness ||
    c.deck_grade <= 0 ||
    c.deck_grade > 1 ||
    !(c.water_drop_m > 0 && c.water_drop_m < eyeHeight) ||
    c.wading_depth < 0 ||
    c.wading_depth >= eyeHeight ||
    c.wading_speed_fraction <= 0 ||
    c.wading_speed_fraction > 1
  )
    throw new RangeError('Invalid waterway dimensions or overlapping channel corridors')
}

validateWaterways()

/**
 * Smooth value noise in [0, 1] along X with knots every `scale` metres,
 * independent per channel `id` and `stream`. Sampled in absolute
 * coordinates. Signed knots make generation independent of which end of a
 * reach streams in first.
 */
function wave(id: number, x: number, scale: number, stream: number) {
  const t = x / scale,
    n = Math.floor(t),
    f = t - n
  const draw = (i: number) => new Rng(hash(worldgen.seed, id, stream, i)).double()
  const a = draw(n)
  return a + (draw(n + 1) - a) * f * f * (3 - 2 * f)
}

/** Channel `id` is a river every fourth band, a branch between rivers and a canal otherwise. */
export function channelKind(id: number) {
  if (id % 4 === 0) return 'river'
  if (Math.abs(id % 4) === 2) return 'branch'
  return 'canal'
}

/** Minimum and maximum width of channel `id`, in metres. */
function widthRange(id: number) {
  const kind = channelKind(id)
  return kind === 'river'
    ? waterways.river_width
    : kind === 'branch'
      ? waterways.branch_width
      : waterways.canal_width
}

/**
 * Land width (metres along z) between the shore of channel `id` on the `inner`
 * side (+1 or -1) and the facing shore of its paired channel.
 */
export function bankGap(id: number, inner: number, knot: number, bank = bankSample(id, knot)) {
  return inner > 0
    ? bankSample(id + 1, knot).low - bank.high
    : bank.low - bankSample(id - 1, knot).high
}

/** Bank Z bounds at sample `knot` before shaping the junction with the channel to the north. */
function naturalBanks(id: number, knot: number) {
  const x = knot * waterways.sample_step
  const [min, max] = widthRange(id)
  const center =
    waterways.first_center +
    id * waterways.spacing +
    waterways.bend *
      (1.6 * wave(id, x, waterways.bend_scale, 1) +
        0.4 * wave(id, x, waterways.bend_scale * 0.38, 2) -
        1)
  const half = (min + (max - min) * wave(id, x, waterways.width_scale, 3)) / 2
  return { low: center - half, high: center + half }
}

/**
 * The even channel ID of the pair nearest `z`. Each even channel owns the
 * canal to its south. Between junctions the two original river courses
 * enclose a district. The overlap is intentional: both the CPU and the
 * ground shader take the union at the mouth.
 */
export function pairAt(z: number) {
  return 2 * Math.floor(((z - waterways.first_center) / waterways.spacing + 0.5) / 2)
}

/** Seeded road slot of the first junction on channel `id`, in major road spacings. */
function junctionSlot(id: number) {
  return (hash(worldgen.seed, id, 3) % waterways.junction_interval_roads) + 0.5
}

/** X of the `index`th junction where the canal south of channel `id` meets it, in metres. */
export function junctionOffset(id: number, index = 0) {
  const jitter = waterways.junction_jitter_roads
  const slot = junctionSlot(id)
  const shift = new Rng(hash(worldgen.seed, index, id, 11)).int(2 * jitter + 1) - jitter
  return (slot + index * waterways.junction_interval_roads + shift) * roads.major_spacing
}

// A bounded direct-mapped cache. 16 rows of 512 knots fit the ground
// mesh and its neighbours at default spacing. Collisions only cause
// recomputation. World generation settings are fixed at load.
const rowSize = 512,
  rowCount = 16
const samples: { id: number; knot: number; banks: Readonly<{ low: number; high: number }> }[] = []

/** Bank Z bounds of channel `id` at sample `knot`, in metres. Cached. */
export function bankSample(id: number, knot: number) {
  const slot = (id & (rowCount - 1)) * rowSize + (knot & (rowSize - 1))
  const cached = samples[slot]
  if (cached && cached.id === id && cached.knot === knot) return cached.banks
  const banks = computeBanks(id, knot)
  samples[slot] = { id, knot, banks }
  return banks
}

/**
 * Banks of channel `id` at `knot`. A canal (odd ID) bends north near each
 * junction until it overlaps the channel above, flaring at the mouth.
 */
function computeBanks(id: number, knot: number) {
  const banks = naturalBanks(id, knot)
  if (id % 2 === 0) return banks
  const period = waterways.junction_interval_roads * roads.major_spacing
  const x = knot * waterways.sample_step
  const origin = junctionSlot(id - 1) * roads.major_spacing
  const index = Math.round((x - origin) / period)
  const d = Math.abs(x - junctionOffset(id - 1, index))
  if (d >= waterways.junction_approach) return banks
  const t = Math.min(
    1,
    (waterways.junction_approach - d) /
      (waterways.junction_approach - waterways.junction_half_length),
  )
  const blend = t * t * (3 - 2 * t)
  const shift = (banks.low - naturalBanks(id - 1, knot).high + waterways.junction_overlap) * blend
  return {
    low: banks.low - shift,
    high: banks.high - shift + waterways.junction_flare * blend * blend,
  }
}

/** Bank Z bounds of channel `id` at `x`, linear between samples, in metres. */
export function banksAt(id: number, x: number) {
  const u = x / waterways.sample_step,
    n = Math.floor(u),
    f = u - n
  const a = bankSample(id, n),
    b = bankSample(id, n + 1)
  return { low: a.low + (b.low - a.low) * f, high: a.high + (b.high - a.high) * f }
}

/** Distance in X from the nearest bridge edge, in metres. Negative on a bridge. */
export function bridgeDistance(x: number) {
  return Math.abs(x - Math.round(x / roads.major_spacing) * roads.major_spacing) - crossingHalf
}

/**
 * Signed distance in Z to the water of the nearest channel pair, in metres:
 * positive on land, negative in the water. Takes the union of the pair,
 * including the submerged seam at a junction.
 */
export function shoreDistance(x: number, z: number) {
  const id = pairAt(z),
    a = banksAt(id, x),
    b = banksAt(id + 1, x)
  const outer = Math.max(a.low - z, z - b.high)
  return b.low <= a.high ? outer : Math.max(outer, Math.min(z - a.high, b.low - z))
}

/** Distance to the water on land, clamped to 0 in the water, in metres. */
export function bankDistance(x: number, z: number) {
  return Math.max(0, shoreDistance(x, z))
}

/** Lowest and highest bank Z of channel `id` from `x` to `X`, exact over the linear segments. */
export function bankExtent(id: number, x: number, X: number) {
  const a = banksAt(id, x),
    b = banksAt(id, X)
  let low = Math.min(a.low, b.low),
    high = Math.max(a.high, b.high)
  for (let k = Math.floor(x / waterways.sample_step) + 1; k * waterways.sample_step < X; k++) {
    const p = bankSample(id, k)
    low = Math.min(low, p.low)
    high = Math.max(high, p.high)
  }
  return { low, high }
}

/**
 * Z intervals of water, padded by `pad` metres, that overlap the rectangle
 * from (x, z) to (X, Z), in channel order.
 */
function floodZones(x: number, z: number, X: number, Z: number, pad: number) {
  const zones = []
  for (let id = pairAt(z - pad); id <= pairAt(Z + pad) + 1; id++) {
    // Cheap Z bound for the channel before sampling its banks. A canal
    // can reach north as far as the channel above at a junction.
    const axis = waterways.first_center + id * waterways.spacing
    const south = axis + waterways.bend + widthRange(id)[1] / 2
    const north =
      id % 2 === 0
        ? axis - waterways.bend - widthRange(id)[1] / 2
        : axis - waterways.spacing - waterways.bend
    if (z - pad > south || Z + pad < north) continue
    const { low, high } = bankExtent(id, x, X)
    if (z - pad <= high && Z + pad >= low) zones.push({ low: low - pad, high: high + pad })
  }
  return zones
}

/** Whether the rectangle from (x, z) to (X, Z) comes within `pad` metres of water. */
export function touchesChannel(x: number, z: number, X = x, Z = z, pad = waterways.quay_width) {
  return floodZones(x, z, X, Z, pad).length > 0
}

/**
 * The widest dry Z interval of the plot from (x, z) to (X, Z), or undefined
 * if it is too narrow to build on. A plot near a fork may touch both
 * branches. Keep its widest contiguous buildable interval without
 * consuming any extra tower generation draws.
 */
export function dryLot(x: number, z: number, X: number, Z: number) {
  const zones = floodZones(x, z, X, Z, waterways.quay_width)
  if (!zones.length) return { min: z, max: Z }
  let start = z,
    best = { min: z, max: z }
  for (const zone of zones) {
    if (zone.low - start > best.max - best.min) best = { min: start, max: zone.low }
    start = Math.max(start, zone.high)
  }
  if (Z - start > best.max - best.min) best = { min: start, max: Z }
  return best.max - best.min >= 2 * roads.sidewalk_width + 4 ? best : undefined
}
