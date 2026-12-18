// Road centrelines on the world grid. Major roads repeat at
// `major_spacing`; minor roads fill in at `minor_spacing` except where
// they would crowd a major road.

import { worldgen } from './config.ts'

const { roads } = worldgen

/** Edge length of a world chunk, in metres. */
export const chunkSize = worldgen.chunks.size

/**
 * Minimum distance between a minor road and the nearest major road, in
 * metres: both half-widths, two pavements and an 8 m building strip.
 */
export const clearance = (roads.major_width + roads.minor_width) / 2 + roads.sidewalk_width * 2 + 8

/** A road centreline at `position` with carriageway half-width `half`, in metres. */
export type Road = { position: number; half: number }

/** Sorted centerlines, including roads on either boundary of a chunk. */
export function roadsBetween(min: number, max: number): Road[] {
  const result: Road[] = []
  for (const major of [true, false]) {
    const spacing = major ? roads.major_spacing : roads.minor_spacing
    const half = (major ? roads.major_width : roads.minor_width) / 2
    for (let i = Math.floor(min / spacing); i * spacing <= max; i++) {
      const position = i * spacing
      if (position < min - half) continue
      if (
        !major &&
        Math.abs(position - Math.round(position / roads.major_spacing) * roads.major_spacing) <
          clearance
      )
        continue
      result.push({ position, half })
    }
  }
  return result.sort((a, b) => a.position - b.position)
}

/** The road whose centreline is closest to `value`. */
export function nearestRoad(value: number) {
  return roadsBetween(value - roads.major_spacing, value + roads.major_spacing).reduce((a, b) =>
    Math.abs(value - a.position) < Math.abs(value - b.position) ? a : b,
  )
}

/** Position of the next road centreline after `value` in direction `sign` (±1). */
export function nextRoad(value: number, sign: number) {
  const candidates = roadsBetween(value - roads.major_spacing, value + roads.major_spacing)
  const road =
    sign > 0
      ? candidates.find((q) => q.position > value)
      : candidates.findLast((q) => q.position < value)
  return road!.position
}

/**
 * The open intervals between roads across chunk `index` along one axis.
 * `min`/`max` are the kerbs and `from`/`to` the buildable range inside
 * the pavements, or inside the edge margin where a chunk boundary cuts a block.
 */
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
        from: min + (a.half ? roads.sidewalk_width : worldgen.buildings.edge_margin),
        to: max - (b.half ? roads.sidewalk_width : worldgen.buildings.edge_margin),
      }
    })
    .filter((s) => s.min < s.max)
}
