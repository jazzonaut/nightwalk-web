// Clearance constraints where the local grid crosses the regional motorway.
import { worldgen } from './config.ts'
import { expresswaySection } from './viaduct.ts'
import { motorwayCell, foundingDeckEnd, type Chord } from './motorways.ts'
import { chunkSize } from './roads.ts'
const level = worldgen.motorway.height_m,
  edge = 3.5
/** Motorway spans which constrain the local deck in world metres. */
// Reserve a vehicle envelope under the sampled motorway, including its
// beams. Use both sides of each block boundary so adjacent grades coincide.
export function overhead(x: number, lo: number, hi: number) {
  const limit: { a: number; b: number; y: number }[] = []
  const seen = new Set<Chord>()
  if (Math.abs(x) < foundingDeckEnd) {
    const q = expresswaySection(x)
    limit.push({ a: q.z - q.half - 1, b: q.z + q.half + 1, y: q.y - 6.1 })
  }
  for (let j = Math.floor((lo - 104) / chunkSize); j <= Math.floor((hi + 104) / chunkSize); j++) {
    for (const c of motorwayCell(Math.floor(x / chunkSize), j)) {
      if (seen.has(c)) continue
      seen.add(c)
      const { a, b } = c
      const reach = Math.max(a.half, b.half)
      if (Math.min(a.p.x, b.p.x) > x + reach + edge || Math.max(a.p.x, b.p.x) < x - reach - edge)
        continue
      const y = Math.min(a.p.y, b.p.y)
      if (y < 36 || y > level + 8) continue
      const width = Math.max(Math.abs(a.normal.z), Math.abs(b.normal.z)) * reach + 1
      limit.push({
        a: Math.min(a.p.z, b.p.z) - width,
        b: Math.max(a.p.z, b.p.z) + width,
        y: y - 6.2,
      })
    }
  }
  return limit
}

/** Steepest descent in metres per horizontal metre along a constrained approach. */
export const approachGrade = 0.22

/** Upper bound for the deck. Approach the low point at a maximum 22% grade. */
export function gradeLimit(constraints: ReturnType<typeof overhead>, z: number) {
  let y = level
  for (const h of constraints) y = Math.min(y, h.y + approachGrade * Math.max(0, h.a - z, z - h.b))
  return y
}
