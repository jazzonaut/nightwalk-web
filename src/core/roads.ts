import { worldgen } from './config.ts'
const { roads: r } = worldgen
export const chunkSize = worldgen.chunks.size
export const clearance = (r.major_width + r.minor_width) / 2 + r.sidewalk_width * 2 + 8
export type Road = { position: number; half: number }

/** Sorted centerlines, including roads on either boundary of a chunk. */
export function roadsBetween(min: number, max: number): Road[] {
  const result: Road[] = []
  for (const major of [true, false]) {
    const spacing = major ? r.major_spacing : r.minor_spacing
    const half = (major ? r.major_width : r.minor_width) / 2
    for (let i = Math.floor(min / spacing); i * spacing <= max; i++) {
      const position = i * spacing
      if (position < min - half) continue
      if (
        !major &&
        Math.abs(position - Math.round(position / r.major_spacing) * r.major_spacing) < clearance
      )
        continue
      result.push({ position, half })
    }
  }
  return result.sort((a, b) => a.position - b.position)
}
export function nearestRoad(value: number) {
  return roadsBetween(value - r.major_spacing, value + r.major_spacing).reduce((a, b) =>
    Math.abs(value - a.position) < Math.abs(value - b.position) ? a : b,
  )
}
export function nextRoad(value: number, sign: number) {
  const candidates = roadsBetween(value - r.major_spacing, value + r.major_spacing)
  const road =
    sign > 0
      ? candidates.find((q) => q.position > value)
      : candidates.findLast((q) => q.position < value)
  return road!.position
}
export function spans(index: number) {
  const start = index * chunkSize,
    end = start + chunkSize
  const edges = roadsBetween(start, end)
  if (!edges.length || edges[0].position > start) edges.unshift({ position: start, half: 0 })
  if (edges.at(-1)!.position < end) edges.push({ position: end, half: 0 })
  return edges
    .slice(1)
    .map((b, i) => {
      const a = edges[i],
        min = a.position + a.half,
        max = b.position - b.half
      return {
        min,
        max,
        from: min + (a.half ? r.sidewalk_width : worldgen.buildings.edge_margin),
        to: max - (b.half ? r.sidewalk_width : worldgen.buildings.edge_margin),
      }
    })
    .filter((s) => s.min < s.max)
}
