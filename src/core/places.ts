// Named places: seeded city quarters, public space kinds, skyline crown styles and the river
// monuments built on the largest islands.

import { worldgen } from './config.ts'
import { boulevardSpacing, lineAt } from './rail.ts'
import { hash, Rng } from './seed.ts'
import { landform } from './terrain.ts'
import { bankDistance, pairAt } from './waterways.ts'

/** River monuments, indexed by `Monument.kind` and `foundations`. */
export const monuments = [
  'Tidewheel',
  'Meridian Observatory',
  'Floodlight Stadium',
  'Glasswater Twins',
] as const

/** City quarters, indexed by the value `quarter` returns. */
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

/** Public space kinds, indexed by the value `publicSpace` returns. */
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

/** Tower crown styles, indexed by `skylineStyle`. */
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

const placeSettings = worldgen.places

/**
 * Indices used by placement rules: into `quarters` for Foundry, Northline Central and Marina,
 * into `spaces` for the rest.
 */
const FOUNDRY = 2
const LANTERN_MARKET = 4
const NORTHLINE_CENTRAL = 5
const CRANE_YARD = 6
const MARINA = 7
const COMPASS_PLAZA = 1
const QUAY_PROMENADE = 7

/** Most quarter centres kept in the memo. */
const CENTRE_CACHE_SIZE = 256

/** Throws when landmark regions or quarter sizes would break placement. */
export function validatePlaces(settings = placeSettings) {
  if (
    !Number.isInteger(settings.spans_per_region) ||
    settings.spans_per_region < 3 ||
    settings.spans_per_region > 8 ||
    !Number.isFinite(settings.quarter_m) ||
    settings.quarter_m < boulevardSpacing ||
    settings.quarter_m > 8 * boulevardSpacing ||
    [settings.waterfront_fraction, settings.station_fraction, settings.promenade_fraction].some(
      (value) => !Number.isFinite(value) || value < 0 || value > 1,
    )
  )
    throw RangeError('Invalid landmark region or quarter size')
}

validatePlaces()

// Repeated frontage and traffic lookups share the same few centres. The bounded memo contains
// no state from the plot or vehicle random streams.
const centres = new Map<string, { x: number; z: number; kind: number }>()

/**
 * The jittered centre and quarter kind of quarter tile (i, j). Waterfront tiles become Foundry
 * or Marina, tiles on the rail line Northline Central, others one of the remaining quarters.
 */
function centre(i: number, j: number) {
  const key = i + ',' + j
  const known = centres.get(key)
  if (known) return known
  const rng = new Rng(hash(worldgen.seed, i, j, 813))
  const x = (i + rng.range(0.25, 0.75)) * placeSettings.quarter_m,
    z = (j + rng.range(0.25, 0.75)) * placeSettings.quarter_m
  const roll = rng.int()
  const kind =
    bankDistance(x, z) < boulevardSpacing * placeSettings.waterfront_fraction
      ? roll % 3 === 0
        ? FOUNDRY
        : MARINA
      : Math.abs(x - lineAt(x)) < boulevardSpacing * placeSettings.station_fraction
        ? NORTHLINE_CENTRAL
        : [0, 1, 4, 3, 6][roll % 5]
  const site = { x, z, kind }
  if (centres.size >= CENTRE_CACHE_SIZE) centres.delete(centres.keys().next().value!)
  centres.set(key, site)
  return site
}

/**
 * Nearest quarter seed in world metres. Jittered sites stay
 * inside the middle half of each tile, so the nearest site can only be in this tile or one of
 * its eight neighbours.
 */
export function quarterSite(x: number, z: number) {
  const size = placeSettings.quarter_m,
    i = Math.floor(x / size),
    j = Math.floor(z / size)
  let distanceSq = Infinity,
    nearest = centre(i, j)
  for (let u = i - 1; u <= i + 1; u++)
    for (let v = j - 1; v <= j + 1; v++) {
      const site = centre(u, v)
      const candidateSq = (x - site.x) ** 2 + (z - site.z) ** 2
      if (candidateSq >= distanceSq) continue
      distanceSq = candidateSq
      nearest = site
    }
  return nearest
}

/** Quarter kind at a world point in metres, indexed into quarters. */
export function quarter(x: number, z: number) {
  return quarterSite(x, z).kind
}

/** Index into `spaces` of the public space at (x, z), favouring kinds suited to its quarter. */
export function publicSpace(x: number, z: number, market: boolean) {
  if (market) return LANTERN_MARKET
  const quarterKind = quarter(x, z)
  if (bankDistance(x, z) < boulevardSpacing * placeSettings.promenade_fraction)
    return QUAY_PROMENADE
  const rng = new Rng(hash(worldgen.seed, x * 4, z * 4, 819))
  const kind = rng.int(2) ? [1, 5, 6, 0, 3, 6, 5, 2][quarterKind] : [0, 1, 2, 3, 5, 6][rng.int(6)]
  // Keep construction equipment in the foundry and rail districts.
  return kind === CRANE_YARD && quarterKind !== FOUNDRY && quarterKind !== NORTHLINE_CENTRAL
    ? COMPASS_PLAZA
    : kind
}

/** Index into `crowns` for a tower `seed` in quarter `quarterKind`. */
export function skylineStyle(seed: number, quarterKind: number) {
  return new Rng(hash(seed, quarterKind, 811)).int(crowns.length)
}

/**
 * Elliptical deck radii [along x, along z] in metres per monument, in `monuments` order. Site
 * selection and mesh generation share the same footprint.
 */
export const foundations = [
  [24, 14.64],
  [19, 11.59],
  [36, 24.48],
  [27, 16.47],
] as const

/** A monument site: deck centre in world metres and index into `monuments`. */
export type Monument = { x: number; y: number; z: number; kind: number }

/**
 * Monument sites within `range` metres of (x, z). Leave the last span of every region wild to
 * separate adjacent landmarks. Prefer the broadest island, with a stable tie break by span
 * index.
 */
export function riverSites(x: number, z: number, range: number) {
  const sites: Monument[] = []
  const spans = placeSettings.spans_per_region,
    width = spans * boulevardSpacing
  for (let id = pairAt(z - range); id <= pairAt(z + range); id += 2) {
    if (id % 4) continue
    // Keep two undeveloped regions per cycle. The gaps preserve the existing sites and create a
    // longer view of the natural river.
    const cycle = monuments.length + 2
    const phase = new Rng(hash(worldgen.seed, id, 830)).int(cycle)
    for (
      let region = Math.floor((x - range) / width);
      region <= Math.floor((x + range) / width);
      region++
    ) {
      const kind = (((region + phase) % cycle) + cycle) % cycle
      if (kind >= monuments.length) continue
      const [radius, halfDepth] = foundations[kind]
      let best = 0,
        site: Monument | undefined
      for (let span = region * spans; span < (region + 1) * spans - 1; span++) {
        const land = landform(id, span)
        const hill = land.hill
        if (hill.max.x - hill.min.x < 2 * radius) continue
        // Bent islands can be much narrower than their bounding boxes. Use the actual middle
        // terrain section to centre the foundation.
        const mid = (hill.min.x + hill.max.x) * 0.5
        const step = worldgen.waterways.sample_step
        const sectionX = Math.round(mid / step) * step
        let low = Infinity,
          high = -Infinity
        for (let i = land.deckFaces; i < land.faces.length; i++) {
          const { a, b, c } = land.faces[i]
          for (const p of [a, b, c])
            if (p.x === sectionX) {
              low = Math.min(low, p.z)
              high = Math.max(high, p.z)
            }
        }
        const depth = high - low
        if (depth < 2 * halfDepth || hill.max.z - hill.min.z <= best) continue
        best = hill.max.z - hill.min.z
        site = { x: sectionX, y: hill.max.y, z: (low + high) * 0.5, kind }
      }
      if (site && Math.abs(site.x - x) <= range && Math.abs(site.z - z) <= range) sites.push(site)
    }
  }
  return sites
}
