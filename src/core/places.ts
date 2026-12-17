import { worldgen } from './config.ts'
import { hash, Rng } from './seed.ts'
import { boulevard, lineAt } from './rail.ts'
import { landform } from './terrain.ts'
import { bankDistance, pairAt } from './waterways.ts'

export const monuments = [
  'Tidewheel',
  'Meridian Observatory',
  'Floodlight Stadium',
  'Glasswater Twins',
] as const
export const quarters = [
  'Exchange',
  'Lantern Row',
  'Foundry',
  'West Gardens',
  'Theatre Mile',
  'Northline Central',
  'Museum Quarter',
  'Marina',
] as const
export const spaces = [
  'Winter garden',
  'Compass plaza',
  'Cascade fountain',
  'Streetball court',
  'Lantern market',
  'Sculpture walk',
  'Crane yard',
  'Quay promenade',
] as const
export const crowns = [
  'Lyre',
  'Catenary',
  'Needles',
  'Butterfly',
  'Halo',
  'Sail',
  'Diadem',
  'Setback',
  'Sawtooth',
  'Vault',
  'Helix',
  'Lantern',
] as const
const cfg = worldgen.places
export function validatePlaces(p = cfg) {
  if (
    !Number.isInteger(p.spans_per_region) ||
    p.spans_per_region < 3 ||
    p.spans_per_region > 8 ||
    !Number.isFinite(p.quarter_m) ||
    p.quarter_m < boulevard ||
    p.quarter_m > 8 * boulevard ||
    [p.waterfront_fraction, p.station_fraction, p.promenade_fraction].some(
      (f) => !Number.isFinite(f) || f < 0 || f > 1,
    )
  )
    throw RangeError('Invalid landmark region or quarter size')
}
validatePlaces()
// Repeated frontage and traffic lookups share the same few centres. The
// bounded memo contains no state from the plot or vehicle random streams.
const centres = new Map<string, { x: number; z: number; kind: number }>()
function centre(i: number, j: number) {
  const key = i + ',' + j
  const known = centres.get(key)
  if (known) return known
  const rng = new Rng(hash(worldgen.seed, i, j, 813))
  const x = (i + rng.range(0.25, 0.75)) * cfg.quarter_m,
    z = (j + rng.range(0.25, 0.75)) * cfg.quarter_m
  const roll = rng.int()
  const kind =
    bankDistance(x, z) < boulevard * cfg.waterfront_fraction
      ? roll % 3 === 0
        ? 2
        : 7
      : Math.abs(x - lineAt(x)) < boulevard * cfg.station_fraction
        ? 5
        : [0, 1, 4, 3, 6][roll % 5]
  const site = { x, z, kind }
  if (centres.size >= 256) centres.delete(centres.keys().next().value!)
  centres.set(key, site)
  return site
}
// Jittered sites stay inside the middle half of each tile. The nearest
// site can therefore only be in this tile or one of its eight neighbours.
export function quarter(x: number, z: number) {
  const size = cfg.quarter_m,
    i = Math.floor(x / size),
    j = Math.floor(z / size)
  let distance = Infinity,
    kind = 0
  for (let u = i - 1; u <= i + 1; u++)
    for (let v = j - 1; v <= j + 1; v++) {
      const site = centre(u, v)
      const d = (x - site.x) ** 2 + (z - site.z) ** 2
      if (d >= distance) continue
      distance = d
      kind = site.kind
    }
  return kind
}
export function publicSpace(x: number, z: number, market: boolean) {
  if (market) return 4
  const q = quarter(x, z)
  if (bankDistance(x, z) < boulevard * cfg.promenade_fraction) return 7
  const rng = new Rng(hash(worldgen.seed, x * 4, z * 4, 819))
  const kind = rng.int(2) ? [1, 5, 6, 0, 3, 6, 5, 2][q] : [0, 1, 2, 3, 5, 6][rng.int(6)]
  // Keep construction equipment in the foundry and rail districts.
  return kind === 6 && q !== 2 && q !== 5 ? 1 : kind
}
export function skylineStyle(seed: number, q: number) {
  return new Rng(hash(seed, q, 811)).int(crowns.length)
}
// Elliptical deck radii in metres. Site selection and mesh generation
// share the same footprint, in the order of the F2 destinations.
export const foundations = [
  [24, 14.64],
  [19, 11.59],
  [36, 24.48],
  [27, 16.47],
] as const
export type Monument = { x: number; y: number; z: number; kind: number }
// Leave the last span of every region wild to separate adjacent landmarks.
// Prefer the broadest island, with a stable tie break by span index.
export function riverSites(x: number, z: number, range: number) {
  const sites: Monument[] = []
  const spans = cfg.spans_per_region,
    width = spans * boulevard
  for (let id = pairAt(z - range); id <= pairAt(z + range); id += 2) {
    if (id % 4) continue
    // Keep two undeveloped regions per cycle. The gaps preserve the
    // existing sites and create a longer view of the natural river.
    const cycle = monuments.length + 2
    const phase = new Rng(hash(worldgen.seed, id, 830)).int(cycle)
    for (let k = Math.floor((x - range) / width); k <= Math.floor((x + range) / width); k++) {
      const kind = (((k + phase) % cycle) + cycle) % cycle
      if (kind >= monuments.length) continue
      const [radius, halfDepth] = foundations[kind]
      let best = 0,
        site: Monument | undefined
      for (let n = k * spans; n < (k + 1) * spans - 1; n++) {
        const land = landform(id, n)
        const hill = land.hill
        if (hill.max.x - hill.min.x < 2 * radius) continue
        // Bent islands can be much narrower than their bounding boxes.
        // Use the actual middle terrain section to centre the foundation.
        const mid = (hill.min.x + hill.max.x) * 0.5
        const step = worldgen.waterways.sample_step
        const x = Math.round(mid / step) * step
        let low = Infinity,
          high = -Infinity
        for (let i = land.deckFaces; i < land.faces.length; i++) {
          const { a, b, c } = land.faces[i]
          for (const p of [a, b, c])
            if (p.x === x) {
              low = Math.min(low, p.z)
              high = Math.max(high, p.z)
            }
        }
        const depth = high - low
        if (depth < 2 * halfDepth || hill.max.z - hill.min.z <= best) continue
        best = hill.max.z - hill.min.z
        site = { x, y: hill.max.y, z: (low + high) * 0.5, kind }
      }
      if (site && Math.abs(site.x - x) <= range && Math.abs(site.z - z) <= range) sites.push(site)
    }
  }
  return sites
}
