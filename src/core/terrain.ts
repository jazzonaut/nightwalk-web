import { Box3, Ray, Triangle, Vector3 as V } from 'three'
import { worldgen } from './config.ts'
import { hash, Rng } from './seed.ts'
import {
  banksAt,
  bankExtent,
  bankSample,
  crossingHalf,
  pairAt,
  shoreDistance,
  bridgeDistance,
} from './waterways.ts'

const w = worldgen.waterways
const spacing = worldgen.roads.major_spacing
// Only alternate arterial roads on wide rivers lift above the water.
function raisedCrossing(id: number, n: number) {
  return id % 4 === 0 && n % 2 !== 0
}
export function deckProfile(id: number, n: number) {
  if (!raisedCrossing(id, n)) return
  const x = n * spacing
  const { low, high } = bankExtent(id, x - crossingHalf, x + crossingHalf)
  const ramp = Math.min(w.deck_rise / w.deck_grade, (high - low) / 3)
  const rise = ramp * w.deck_grade
  return {
    low,
    high,
    rise,
    knots: [low, low + ramp, high - ramp, high],
    height: (z: number) =>
      Math.max(0, Math.min(rise, (z - low) * w.deck_grade, (high - z) * w.deck_grade)),
  }
}
export type Deck = ReturnType<typeof deckProfile>
export type Landform = {
  bounds: Box3
  hill: Box3
  faces: Triangle[]
  deckFaces: number
  trees: V[]
  trail: V[]
  deck: Deck
}
function build(id: number, n: number): Landform {
  const faces: Triangle[] = [],
    trees: V[] = [],
    trail: V[] = [],
    bounds = new Box3()
  const deck = deckProfile(id, n)
  const x = n * spacing
  const strip = (a: V[], b: V[]) => {
    for (const p of a) bounds.expandByPoint(p)
    for (const p of b) bounds.expandByPoint(p)
    for (let i = 1; i < a.length; i++) {
      faces.push(new Triangle(a[i - 1], a[i], b[i - 1]), new Triangle(b[i - 1], a[i], b[i]))
    }
  }
  if (deck) {
    // Cross sections run from right to left, keeping the top faces upward.
    const sections = deck.knots.map((z) => {
      const y = deck.height(z),
        r = x + crossingHalf,
        l = x - crossingHalf
      return [
        new V(r, y, z),
        new V(l, y, z),
        new V(l, y - w.deck_thickness, z),
        new V(r, y - w.deck_thickness, z),
        new V(r, y, z),
      ]
    })
    for (let i = 1; i < sections.length; i++) strip(sections[i - 1], sections[i])
  }
  const hill = new Box3()
  const deckFaces = faces.length
  const rng = new Rng(hash(worldgen.seed, n, id, 45))
  const headland = id % 4 !== 0
  if (rng.double() < (headland ? w.headland_chance : w.island_chance)) {
    const height =
      rng.range(w.island_height[0], w.island_height[1]) *
      (headland ? w.headland_height_fraction : 1)
    const width = rng.range(w.island_width_fraction[0], w.island_width_fraction[1])
    const bias = (rng.double() - 0.5) * (1 - width) * 0.55
    const phase = rng.double() * Math.PI * 2
    const margin = crossingHalf + w.island_clearance
    const first = Math.ceil((x + margin) / w.sample_step),
      last = Math.floor((x + spacing - margin) / w.sample_step)
    let previous: V[] = []
    // Every section follows a bank knot. Convex interpolation keeps the entire
    // triangulation inside the channel, even through the sharpest bends.
    const slices = 16
    const trailIndex = headland && bias > 0 ? 2 : slices - 2
    for (let k = first; k <= last; k++) {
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
      const row: V[] = []
      for (let j = 0; j <= slices; j++) {
        const u = (j * 2) / slices - 1
        const ridge = 1 - (Math.abs(u - crest) / (1 - Math.sign(u - crest) * crest)) ** 1.2
        const rock = 0.76 + 0.16 * Math.cos(9 * t + phase + u * 2) + 0.08 * Math.sin(23 * t + u * 4)
        const y = height * envelope * ridge * rock * rng.range(0.93, 1.07)
        const p = new V(
          k * w.sample_step,
          j === 0 || j === slices || !envelope ? -w.water_drop_m : Math.max(0, y),
          low + (high - low) * (center + radius * u),
        )
        hill.expandByPoint(p)
        row.push(p)
        if (j === trailIndex && y > 0.35) trail.push(p)
        if (y > 1 && Math.abs(j - trailIndex) > 1 && rng.double() < w.island_tree_chance)
          trees.push(p)
      }
      if (previous.length) strip(previous, row)
      previous = row
    }
  }
  return { bounds, hill, faces, trees, trail, deck, deckFaces }
}
// Bounded reuse for streamed tiles and remote beam queries. No gameplay
// state depends on residency or traversal order.
const cache = new Map<string, Landform>()
export function landform(id: number, n: number) {
  const key = id + ',' + n
  let land = cache.get(key)
  if (!land) {
    if (cache.size >= 128) cache.delete(cache.keys().next().value!)
    land = build(id, n)
    cache.set(key, land)
  }
  return land
}
// Close the two inner banks exactly where the linear bank segments intersect.
export function retainingWalls(
  id: number,
  lo: number,
  hi: number,
  wall: (x: number, z: number, X: number, Z: number) => void,
) {
  let k = Math.floor(lo / w.sample_step)
  let a = bankSample(id, k),
    b = bankSample(id + 1, k)
  for (; k <= Math.floor(hi / w.sample_step); k++) {
    const x = k * w.sample_step,
      X = x + w.sample_step
    const c = bankSample(id, k + 1),
      d = bankSample(id + 1, k + 1)
    wall(x, a.low, X, c.low)
    wall(x, b.high, X, d.high)
    const left = b.low - a.high,
      right = d.low - c.high
    if (left > 0 && right > 0) {
      wall(x, a.high, X, c.high)
      wall(x, b.low, X, d.low)
    } else if (left > 0 || right > 0) {
      const t = left / (left - right),
        u = x + t * w.sample_step,
        v = a.high + t * (c.high - a.high)
      if (left > 0) {
        wall(x, a.high, u, v)
        wall(x, b.low, u, v)
      } else {
        wall(u, v, X, c.high)
        wall(u, v, X, d.low)
      }
    }
    a = c
    b = d
  }
  // Flat crossings are solid down to the water. Keep raised spans open.
  for (let n = Math.ceil((lo - crossingHalf) / spacing); n * spacing <= hi + crossingHalf; n++) {
    const raised = raisedCrossing(id, n)
    for (const side of [-1, 1]) {
      const x = n * spacing + side * crossingHalf
      const river = banksAt(id, x),
        canal = banksAt(id + 1, x)
      if (!raised) wall(x, river.low, x, river.high)
      wall(x, Math.max(canal.low, river.high), x, canal.high)
    }
  }
}

export function terrainHit(ray: Ray, range: number, normal?: V) {
  const end = ray.at(range, new V())
  if (Math.min(ray.origin.y, end.y) > Math.max(w.deck_rise, w.island_height[1])) return range
  const lo = Math.min(ray.origin.x, end.x),
    hi = Math.max(ray.origin.x, end.x)
  const first = pairAt(Math.min(ray.origin.z, end.z)),
    last = pairAt(Math.max(ray.origin.z, end.z))
  const p = new V()
  for (let id = first; id <= last; id += 2) {
    // Intersect the horizontal ray with each wall segment, then test its height.
    if (Math.min(ray.origin.y, end.y) <= 0 && Math.max(ray.origin.y, end.y) >= -w.water_drop_m) {
      retainingWalls(id, lo, hi, (x, z, X, Z) => {
        const dx = X - x,
          dz = Z - z
        const det = ray.direction.x * dz - ray.direction.z * dx
        if (!det) return
        const t = ((x - ray.origin.x) * dz - (z - ray.origin.z) * dx) / det
        if (t < 0 || t >= range) return
        ray.at(t, p)
        const along = (p.x - x) * dx + (p.z - z) * dz
        if (along < 0 || along > dx * dx + dz * dz || p.y > 0 || p.y < -w.water_drop_m) return
        range = t
        normal?.set(dz, 0, -dx).normalize().multiplyScalar(-Math.sign(det))
      })
    }
    for (let n = Math.floor(lo / spacing); n <= Math.floor((hi + crossingHalf) / spacing); n++) {
      const { bounds, faces } = landform(id, n)
      if (bounds.isEmpty() || !ray.intersectsBox(bounds)) continue
      for (const face of faces) {
        if (!ray.intersectTriangle(face.a, face.b, face.c, false, p)) continue
        const d = ray.origin.distanceTo(p)
        if (d >= range) continue
        range = d
        if (normal) face.getNormal(normal)
      }
    }
  }
  return range
}
export function deckAt(x: number, z: number) {
  if (bridgeDistance(x) > 0) return
  const id = pairAt(z)
  if (id % 4 !== 0) return
  const deck = landform(id, Math.round(x / spacing)).deck
  if (deck && z >= deck.low && z <= deck.high) return deck
}
const down = new Ray(new V(), new V(0, -1, 0))
export function groundHeight(x: number, z: number, flight = false, below = false) {
  const id = pairAt(z)
  const edge = shoreDistance(x, z)
  const road = bridgeDistance(x)
  if (below) return flight || edge >= 0 ? 0 : -w.water_drop_m - Math.min(-edge, w.wading_depth)
  if (road <= 0) return deckAt(x, z)?.height(z) ?? 0
  if (edge <= 0) {
    const { faces, hill: bounds } = landform(id, Math.floor(x / spacing))
    if (x >= bounds.min.x && x <= bounds.max.x && z >= bounds.min.z && z <= bounds.max.z) {
      down.origin.set(x, bounds.max.y + 1, z)
      const hit = new V()
      for (const face of faces)
        if (down.intersectTriangle(face.a, face.b, face.c, true, hit)) return hit.y
    }
  }
  return flight || edge >= 0 ? 0 : -w.water_drop_m - Math.min(-edge, road, w.wading_depth)
}
export function waterDepth(x: number, z: number) {
  return Math.max(0, -w.water_drop_m - groundHeight(x, z))
}
