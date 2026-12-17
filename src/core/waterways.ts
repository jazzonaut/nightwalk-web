import { eyeHeight } from './player-camera.ts'
import { worldgen } from './config.ts'
import { hash, Rng } from './seed.ts'
import { chunkSize } from './roads.ts'
const w = worldgen.waterways
const road = worldgen.roads
export const crossingHalf = road.major_width / 2
export const waterY = road.road_height - w.water_drop_m

export function validateWaterways(c = w) {
  const widths = [c.river_width, c.canal_width, c.branch_width]
  if (
    c.spawn.length !== 4 ||
    widths.some((pair) => pair.length !== 2) ||
    !Object.values(c).flat().every(Number.isFinite) ||
    !Number.isInteger(c.sample_step) ||
    c.sample_step < 1 ||
    c.sample_step > road.major_width ||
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
      (c.junction_interval_roads - 2 * c.junction_jitter_roads) * road.major_spacing ||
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
    2 * (c.island_clearance + crossingHalf + c.sample_step) >= road.major_spacing ||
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

// Sample independent long waves in absolute coordinates. Signed knots make
// generation independent of which end of a reach streams in first.
function wave(id: number, x: number, scale: number, stream: number) {
  const t = x / scale,
    n = Math.floor(t),
    f = t - n
  const draw = (i: number) => new Rng(hash(worldgen.seed, id, stream, i)).double()
  const a = draw(n)
  return a + (draw(n + 1) - a) * f * f * (3 - 2 * f)
}

export function channelKind(id: number) {
  if (id % 4 === 0) return 'river'
  if (Math.abs(id % 4) === 2) return 'branch'
  return 'canal'
}
function widthRange(id: number) {
  const kind = channelKind(id)
  return kind === 'river' ? w.river_width : kind === 'branch' ? w.branch_width : w.canal_width
}
function naturalBanks(id: number, knot: number) {
  const x = knot * w.sample_step
  const [min, max] = widthRange(id)
  const center =
    w.first_center +
    id * w.spacing +
    w.bend * (1.6 * wave(id, x, w.bend_scale, 1) + 0.4 * wave(id, x, w.bend_scale * 0.38, 2) - 1)
  const half = (min + (max - min) * wave(id, x, w.width_scale, 3)) / 2
  return { low: center - half, high: center + half }
}
// Each even channel owns the canal to its south. Between junctions the two
// original river courses enclose a district. The overlap is intentional:
// both the CPU and the ground shader take the union at the mouth.
export function pairAt(z: number) {
  return 2 * Math.floor(((z - w.first_center) / w.spacing + 0.5) / 2)
}
function junctionSlot(id: number) {
  return (hash(worldgen.seed, id, 3) % w.junction_interval_roads) + 0.5
}
export function junctionOffset(id: number, index = 0) {
  const jitter = w.junction_jitter_roads
  const slot = junctionSlot(id)
  const shift = new Rng(hash(worldgen.seed, index, id, 11)).int(2 * jitter + 1) - jitter
  return (slot + index * w.junction_interval_roads + shift) * road.major_spacing
}
// A bounded direct-mapped cache. 16 rows of 512 knots fit the ground
// mesh and its neighbours at default spacing. Collisions only cause
// recomputation. World generation settings are fixed at load.
const rowSize = 512,
  rowCount = 16
const samples: { id: number; knot: number; banks: Readonly<{ low: number; high: number }> }[] = []
export function bankSample(id: number, knot: number) {
  const slot = (id & (rowCount - 1)) * rowSize + (knot & (rowSize - 1))
  const cached = samples[slot]
  if (cached && cached.id === id && cached.knot === knot) return cached.banks
  const banks = computeBanks(id, knot)
  samples[slot] = { id, knot, banks }
  return banks
}
function computeBanks(id: number, knot: number) {
  const banks = naturalBanks(id, knot)
  if (id % 2 === 0) return banks
  const period = w.junction_interval_roads * road.major_spacing
  const x = knot * w.sample_step
  const origin = junctionSlot(id - 1) * road.major_spacing
  const index = Math.round((x - origin) / period)
  const d = Math.abs(x - junctionOffset(id - 1, index))
  if (d >= w.junction_approach) return banks
  const t = Math.min(1, (w.junction_approach - d) / (w.junction_approach - w.junction_half_length))
  const blend = t * t * (3 - 2 * t)
  const shift = (banks.low - naturalBanks(id - 1, knot).high + w.junction_overlap) * blend
  return { low: banks.low - shift, high: banks.high - shift + w.junction_flare * blend * blend }
}
export function banksAt(id: number, x: number) {
  const u = x / w.sample_step,
    n = Math.floor(u),
    f = u - n
  const a = bankSample(id, n),
    b = bankSample(id, n + 1)
  return { low: a.low + (b.low - a.low) * f, high: a.high + (b.high - a.high) * f }
}
export function bridgeDistance(x: number) {
  return Math.abs(x - Math.round(x / road.major_spacing) * road.major_spacing) - crossingHalf
}
// Signed distance across the union, including the submerged seam at a junction.
export function shoreDistance(x: number, z: number) {
  const id = pairAt(z),
    a = banksAt(id, x),
    b = banksAt(id + 1, x)
  const outer = Math.max(a.low - z, z - b.high)
  return b.low <= a.high ? outer : Math.max(outer, Math.min(z - a.high, b.low - z))
}
export function bankDistance(x: number, z: number) {
  return Math.max(0, shoreDistance(x, z))
}
// Exact extrema of the linear segments, including both endpoints of a lot.
export function bankExtent(id: number, x: number, X: number) {
  const a = banksAt(id, x),
    b = banksAt(id, X)
  let low = Math.min(a.low, b.low),
    high = Math.max(a.high, b.high)
  for (let k = Math.floor(x / w.sample_step) + 1; k * w.sample_step < X; k++) {
    const p = bankSample(id, k)
    low = Math.min(low, p.low)
    high = Math.max(high, p.high)
  }
  return { low, high }
}
function floodZones(x: number, z: number, X: number, Z: number, pad: number) {
  const zones = []
  for (let id = pairAt(z - pad); id <= pairAt(Z + pad) + 1; id++) {
    const axis = w.first_center + id * w.spacing
    const south = axis + w.bend + widthRange(id)[1] / 2
    const north = id % 2 === 0 ? axis - w.bend - widthRange(id)[1] / 2 : axis - w.spacing - w.bend
    if (z - pad > south || Z + pad < north) continue
    const { low, high } = bankExtent(id, x, X)
    if (z - pad <= high && Z + pad >= low) zones.push({ low: low - pad, high: high + pad })
  }
  return zones
}
export function touchesChannel(x: number, z: number, X = x, Z = z, pad = w.quay_width) {
  return floodZones(x, z, X, Z, pad).length > 0
}
// A plot near a fork may touch both branches. Keep its widest contiguous
// buildable interval without consuming any extra tower generation draws.
export function dryLot(x: number, z: number, X: number, Z: number) {
  const zones = floodZones(x, z, X, Z, w.quay_width)
  if (!zones.length) return { min: z, max: Z }
  let start = z,
    best = { min: z, max: z }
  for (const zone of zones) {
    if (zone.low - start > best.max - best.min) best = { min: start, max: zone.low }
    start = Math.max(start, zone.high)
  }
  if (Z - start > best.max - best.min) best = { min: start, max: Z }
  return best.max - best.min >= 2 * road.sidewalk_width + 4 ? best : undefined
}
