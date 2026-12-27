// River terrain between the banks: raised bridge decks, seeded islands and headlands, quay
// retaining walls, and the ground height and raycast queries that collide with them.

import { Box3, Ray, Triangle, Vector3 } from 'three'

import { streetElevation } from './street-elevation.ts'
import { worldgen } from './config.ts'
import { uplandAt, uplandHit } from './uplands.ts'
import { hash, Rng } from './seed.ts'
import {
  bankExtent,
  banksAt,
  bankSample,
  bridgeDistance,
  crossingHalf,
  pairAt,
  shoreDistance,
} from './waterways.ts'

const waterways = worldgen.waterways

/** Major road spacing in metres; one landform tile spans one road span along x. */
const spacing = worldgen.roads.major_spacing

/** Cross-section samples per island slice (an even count keeps a centre vertex). */
const ISLAND_SLICES = 16

/** Island heights in metres above which a vertex can carry the trail or a tree. */
const TRAIL_MIN_HEIGHT_M = 0.35
const TREE_MIN_HEIGHT_M = 1

/** Most landform tiles kept in the cache. */
const LANDFORM_CACHE_SIZE = 128

/** Only alternate arterial roads on wide rivers lift above the water. */
function raisedCrossing(id: number, n: number) {
  return id % 4 === 0 && n % 2 !== 0
}

/**
 * The raised deck of crossing `n` over river `id`, or undefined when the crossing is flat.
 * The deck ramps up at the configured grade from each bank to `deck_rise`, lowered on short
 * crossings so each ramp spans at most a third of the deck. `low`, `high`
 * and `knots` are z positions in metres; `height(z)` is the deck top above the street.
 */
export function deckProfile(id: number, n: number) {
  if (!raisedCrossing(id, n)) return
  const x = n * spacing
  const { low, high } = bankExtent(id, x - crossingHalf, x + crossingHalf)
  const ramp = Math.min(waterways.deck_rise / waterways.deck_grade, (high - low) / 3)
  const rise = ramp * waterways.deck_grade
  return {
    low,
    high,
    rise,
    knots: [low, low + ramp, high - ramp, high],
    height: (z: number) =>
      Math.max(
        0,
        Math.min(rise, (z - low) * waterways.deck_grade, (high - z) * waterways.deck_grade),
      ),
  }
}

export type Deck = ReturnType<typeof deckProfile>

/**
 * Terrain of one river tile. `faces` holds the deck triangles first (`deckFaces` of them),
 * then the island. `hill` bounds the island alone, `bounds` everything. `trees` and `trail`
 * are island surface points.
 */
export type Landform = {
  bounds: Box3
  hill: Box3
  faces: Triangle[]
  deckFaces: number
  trees: Vector3[]
  trail: Vector3[]
  deck: Deck
}

/** Builds the deck and seeded island of tile `n` on river `id`. */
function build(id: number, n: number): Landform {
  const faces: Triangle[] = [],
    trees: Vector3[] = [],
    trail: Vector3[] = [],
    bounds = new Box3()
  const deck = deckProfile(id, n)
  const x = n * spacing

  /** Triangulates the band between two matching polylines. */
  const strip = (a: Vector3[], b: Vector3[]) => {
    for (const p of a) bounds.expandByPoint(p)
    for (const p of b) bounds.expandByPoint(p)
    for (let i = 1; i < a.length; i++) {
      faces.push(new Triangle(a[i - 1], a[i], b[i - 1]), new Triangle(b[i - 1], a[i], b[i]))
    }
  }

  if (deck) {
    // Closed box cross sections at each knot. They run from right to left, keeping the top
    // faces upward.
    const sections = deck.knots.map((z) => {
      const y = deck.height(z),
        right = x + crossingHalf,
        left = x - crossingHalf
      return [
        new Vector3(right, y, z),
        new Vector3(left, y, z),
        new Vector3(left, y - waterways.deck_thickness, z),
        new Vector3(right, y - waterways.deck_thickness, z),
        new Vector3(right, y, z),
      ]
    })
    for (let i = 1; i < sections.length; i++) strip(sections[i - 1], sections[i])
  }

  const hill = new Box3()
  const deckFaces = faces.length
  const rng = new Rng(hash(worldgen.seed, n, id, 45))
  // Narrow canals get headlands against one bank; wide rivers get mid-channel islands.
  const headland = id % 4 !== 0
  if (rng.double() < (headland ? waterways.headland_chance : waterways.island_chance)) {
    const height =
      rng.range(waterways.island_height[0], waterways.island_height[1]) *
      (headland ? waterways.headland_height_fraction : 1)
    const width = rng.range(waterways.island_width_fraction[0], waterways.island_width_fraction[1])
    const bias = (rng.double() - 0.5) * (1 - width) * 0.55
    const phase = rng.double() * Math.PI * 2
    const margin = crossingHalf + waterways.island_clearance
    const first = Math.ceil((x + margin) / waterways.sample_step),
      last = Math.floor((x + spacing - margin) / waterways.sample_step)
    let previous: Vector3[] = []
    // Every section follows a bank knot. Convex interpolation keeps the entire triangulation
    // inside the channel, even through the sharpest bends.
    const slices = ISLAND_SLICES
    const trailIndex = headland && bias > 0 ? 2 : slices - 2
    for (let k = first; k <= last; k++) {
      // Slice k across the channel: a ridged, noisy profile under a sine envelope.
      const { low, high } = bankSample(id, k)
      const t = (k - first) / (last - first)
      const crest = 0.32 * Math.sin(phase + 5 * t)
      const envelope = k === last ? 0 : Math.sin(Math.PI * t)
      const radius =
        width *
        0.5 *
        Math.sqrt(envelope) *
        (0.78 + 0.14 * Math.cos(phase + 9 * t) + 0.08 * Math.sin(17 * t))
      const center = headland
        ? bias < 0
          ? radius
          : 1 - radius
        : 0.5 + bias + 0.12 * (1 - width) * Math.sin(phase + 6 * t)
      const row: Vector3[] = []
      for (let j = 0; j <= slices; j++) {
        const u = (j * 2) / slices - 1
        const ridge = 1 - (Math.abs(u - crest) / (1 - Math.sign(u - crest) * crest)) ** 1.2
        const rock = 0.76 + 0.16 * Math.cos(9 * t + phase + u * 2) + 0.08 * Math.sin(23 * t + u * 4)
        const y = height * envelope * ridge * rock * rng.range(0.93, 1.07)
        const p = new Vector3(
          k * waterways.sample_step,
          j === 0 || j === slices || !envelope ? -waterways.water_drop_m : Math.max(0, y),
          low + (high - low) * (center + radius * u),
        )
        hill.expandByPoint(p)
        row.push(p)
        if (j === trailIndex && y > TRAIL_MIN_HEIGHT_M) trail.push(p)
        if (
          y > TREE_MIN_HEIGHT_M &&
          Math.abs(j - trailIndex) > 1 &&
          rng.double() < waterways.island_tree_chance
        )
          trees.push(p)
      }
      if (previous.length) strip(previous, row)
      previous = row
    }
  }
  return { bounds, hill, faces, trees, trail, deck, deckFaces }
}

// Bounded reuse for streamed tiles and remote beam queries. No gameplay state depends on
// residency or traversal order.
const cache = new Map<string, Landform>()

/** The cached landform of tile `n` (x / major spacing) on river or canal `id`. */
export function landform(id: number, n: number) {
  const key = id + ',' + n
  let land = cache.get(key)
  if (!land) {
    if (cache.size >= LANDFORM_CACHE_SIZE) cache.delete(cache.keys().next().value!)
    land = build(id, n)
    cache.set(key, land)
  }
  return land
}

/**
 * Calls `wall` with each retaining wall segment (x1, z1)-(x2, z2) of river `id` and its paired
 * canal `id + 1` between x = `lo` and `hi`. Close the two inner banks exactly where the linear
 * bank segments intersect.
 */
export function retainingWalls(
  id: number,
  lo: number,
  hi: number,
  wall: (x1: number, z1: number, x2: number, z2: number) => void,
) {
  const step = waterways.sample_step
  let k = Math.floor(lo / step)
  let river = bankSample(id, k),
    canal = bankSample(id + 1, k)
  for (; k <= Math.floor(hi / step); k++) {
    const x = k * step,
      nextX = x + step
    const nextRiver = bankSample(id, k + 1),
      nextCanal = bankSample(id + 1, k + 1)
    // Outer banks.
    wall(x, river.low, nextX, nextRiver.low)
    wall(x, canal.high, nextX, nextCanal.high)
    // Inner banks, closed where the land between them pinches out.
    const left = canal.low - river.high,
      right = nextCanal.low - nextRiver.high
    if (left > 0 && right > 0) {
      wall(x, river.high, nextX, nextRiver.high)
      wall(x, canal.low, nextX, nextCanal.low)
    } else if (left > 0 || right > 0) {
      const t = left / (left - right),
        meetX = x + t * step,
        meetZ = river.high + t * (nextRiver.high - river.high)
      if (left > 0) {
        wall(x, river.high, meetX, meetZ)
        wall(x, canal.low, meetX, meetZ)
      } else {
        wall(meetX, meetZ, nextX, nextRiver.high)
        wall(meetX, meetZ, nextX, nextCanal.low)
      }
    }
    river = nextRiver
    canal = nextCanal
  }

  // Flat crossings are solid down to the water. Keep raised spans open.
  for (let n = Math.ceil((lo - crossingHalf) / spacing); n * spacing <= hi + crossingHalf; n++) {
    const raised = raisedCrossing(id, n)
    for (const side of [-1, 1]) {
      const x = n * spacing + side * crossingHalf
      const riverBanks = banksAt(id, x),
        canalBanks = banksAt(id + 1, x)
      if (!raised) wall(x, riverBanks.low, x, riverBanks.high)
      wall(x, Math.max(canalBanks.low, riverBanks.high), x, canalBanks.high)
    }
  }
}

/**
 * Distance along `ray` to the first retaining wall, deck or island within `range` metres, or
 * `range` when nothing is hit. Writes the surface normal to `normal` on a hit.
 */
export function terrainHit(ray: Ray, range: number, normal?: Vector3) {
  range = uplandHit(ray, range, normal)
  const end = ray.at(range, new Vector3())
  if (Math.min(ray.origin.y, end.y) > Math.max(waterways.deck_rise, waterways.island_height[1]))
    return range
  const lo = Math.min(ray.origin.x, end.x),
    hi = Math.max(ray.origin.x, end.x)
  const first = pairAt(Math.min(ray.origin.z, end.z)),
    last = pairAt(Math.max(ray.origin.z, end.z))
  const p = new Vector3()
  for (let id = first; id <= last; id += 2) {
    // Intersect the horizontal ray with each wall segment, then test its height.
    if (
      Math.min(ray.origin.y, end.y) <= 0 &&
      Math.max(ray.origin.y, end.y) >= -waterways.water_drop_m
    ) {
      retainingWalls(id, lo, hi, (x1, z1, x2, z2) => {
        const dx = x2 - x1,
          dz = z2 - z1
        const det = ray.direction.x * dz - ray.direction.z * dx
        if (!det) return
        const t = ((x1 - ray.origin.x) * dz - (z1 - ray.origin.z) * dx) / det
        if (t < 0 || t >= range) return
        ray.at(t, p)
        const along = (p.x - x1) * dx + (p.z - z1) * dz
        if (along < 0 || along > dx * dx + dz * dz || p.y > 0 || p.y < -waterways.water_drop_m)
          return
        range = t
        normal?.set(dz, 0, -dx).normalize().multiplyScalar(-Math.sign(det))
      })
    }
    for (let n = Math.floor(lo / spacing); n <= Math.floor((hi + crossingHalf) / spacing); n++) {
      const { bounds, faces } = landform(id, n)
      if (bounds.isEmpty() || !ray.intersectsBox(bounds)) continue
      for (const face of faces) {
        if (!ray.intersectTriangle(face.a, face.b, face.c, false, p)) continue
        const distance = ray.origin.distanceTo(p)
        if (distance >= range) continue
        range = distance
        if (normal) face.getNormal(normal)
      }
    }
  }
  return range
}

/** The raised deck under (x, z), if any. */
export function deckAt(x: number, z: number) {
  if (bridgeDistance(x) > 0) return
  const id = pairAt(z)
  if (id % 4 !== 0) return
  const deck = landform(id, Math.round(x / spacing)).deck
  if (deck && z >= deck.low && z <= deck.high) return deck
}

/** Scratch downward ray for island height queries. */
const down = new Ray(new Vector3(), new Vector3(0, -1, 0))

/**
 * Walkable ground height at (x, z) in metres: street level, a deck, an island, or the wading
 * riverbed below the water line. In `flight` water counts as street level; `below` ignores
 * decks for a player underneath one. Pass the previous elevation in metres to select the
 * hillside above a street gallery. The default keeps pedestrians on the street.
 */
export function localFloor(x: number, z: number, flight = false, below = false, elevation = 0) {
  // Streets pass beneath the hills. Only bodies above the vault use the ridge.
  if (elevation >= worldgen.uplands.clearance_m) {
    const hill = uplandAt(x, z)
    if (hill) return hill.height(x, z)
  }
  const id = pairAt(z)
  const edge = shoreDistance(x, z)
  const road = bridgeDistance(x)
  if (below)
    return flight || edge >= 0
      ? 0
      : -waterways.water_drop_m - Math.min(-edge, waterways.wading_depth)
  if (road <= 0) return deckAt(x, z)?.height(z) ?? 0
  if (edge <= 0) {
    const { faces, hill: bounds } = landform(id, Math.floor(x / spacing))
    if (x >= bounds.min.x && x <= bounds.max.x && z >= bounds.min.z && z <= bounds.max.z) {
      down.origin.set(x, bounds.max.y + 1, z)
      const hit = new Vector3()
      for (const face of faces)
        if (down.intersectTriangle(face.a, face.b, face.c, true, hit)) return hit.y
    }
  }
  return flight || edge >= 0
    ? 0
    : -waterways.water_drop_m - Math.min(-edge, road, waterways.wading_depth)
}

/** Surface elevation above the river datum, in metres. Optional altitude selects the upper trail. */
export function groundHeight(x: number, z: number, flight = false, below = false, altitude = 0) {
  const datum = streetElevation(x, z)
  return datum + localFloor(x, z, flight, below, altitude - datum)
}

/** Water depth in metres at (x, z), 0 on land. */
export function waterDepth(x: number, z: number) {
  return Math.max(0, -waterways.water_drop_m - localFloor(x, z))
}
