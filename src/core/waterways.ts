import { worldgen, physics } from './config.ts'
import { hash, Rng } from './seed.ts'
import { chunkSize } from './roads.ts'
const w = worldgen.waterways
const road = worldgen.roads
export const crossingHalf = road.major_width / 2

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
    c.wading_depth < 0 ||
    c.wading_depth >= physics.body.head_offset ||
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
export function channelAt(z: number) {
  return Math.floor((z - w.first_center) / w.spacing + 0.5)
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
export function bankSample(id: number, knot: number) {
  const x = knot * w.sample_step
  const [min, max] = widthRange(id)
  const center =
    w.first_center +
    id * w.spacing +
    w.bend * (1.6 * wave(id, x, w.bend_scale, 1) + 0.4 * wave(id, x, w.bend_scale * 0.38, 2) - 1)
  const half = (min + (max - min) * wave(id, x, w.width_scale, 3)) / 2
  return { low: center - half, high: center + half }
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
// Positive inside open water. The existing north-south arterial roads
// continue across each channel as dry decks.
export function waterDepth(x: number, z: number) {
  const { low, high } = banksAt(channelAt(z), x)
  return Math.max(0, Math.min(z - low, high - z, bridgeDistance(x), w.wading_depth))
}
// Exact extrema of the piecewise linear banks across a plot or route.
function overlap(x: number, z: number, X: number, Z: number, pad: number) {
  const first = channelAt(z - pad),
    last = channelAt(Z + pad)
  for (let id = first; id <= last; id++) {
    const axis = w.first_center + id * w.spacing
    const extent = w.bend + widthRange(id)[1] / 2
    if (z - pad > axis + extent || Z + pad < axis - extent) continue
    const a = banksAt(id, x),
      b = banksAt(id, X)
    let low = Math.min(a.low, b.low),
      high = Math.max(a.high, b.high)
    for (let k = Math.floor(x / w.sample_step) + 1; k * w.sample_step < X; k++) {
      const point = bankSample(id, k)
      low = Math.min(low, point.low)
      high = Math.max(high, point.high)
    }
    if (z - pad <= high && Z + pad >= low) return { low: low - pad, high: high + pad }
  }
  return undefined
}
export function touchesChannel(x: number, z: number, X = x, Z = z, pad = w.quay_width) {
  return !!overlap(x, z, X, Z, pad)
}
// A rectangular lot can be retained up to the most inland point along its
// frontage. For a narrow canal bisecting a plot keep the larger dry side.
export function dryLot(x: number, z: number, X: number, Z: number) {
  const banks = overlap(x, z, X, Z, w.quay_width)
  if (!banks) return { min: z, max: Z }
  const dry =
    banks.low - z > Z - banks.high ? { min: z, max: banks.low } : { min: banks.high, max: Z }
  return dry.max - dry.min >= 2 * road.sidewalk_width + 4 ? dry : undefined
}
export function bankDistance(x: number, z: number) {
  const { low, high } = banksAt(channelAt(z), x)
  return Math.max(0, low - z, z - high)
}
