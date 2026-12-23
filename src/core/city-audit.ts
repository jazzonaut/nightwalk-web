// Offline city diagnostics. Compare individual building sections, including upper storeys.
import type { Block } from './buildings.ts'
import { worldgen } from './config.ts'
import { chunkSize } from './roads.ts'

/** One witness per distinct pair and rule. Position and shared extents are in metres. */
export type WallFinding = {
  rule: 'overlap' | 'chunk-gap'
  ids: string[]
  x: number
  y: number
  z: number
  extent: number[]
}

/** Reject unbounded scans and invalid facing-wall dimensions before generating chunks. */
export function validateAudit(radius: number, settings = worldgen.audit) {
  if (
    !Number.isSafeInteger(settings.max_radius_chunks) ||
    !Number.isSafeInteger(radius) ||
    radius < 1 ||
    radius > settings.max_radius_chunks ||
    ![settings.facing_width_m, settings.facing_height_m].every((v) => Number.isFinite(v) && v > 0)
  )
    throw new RangeError('Invalid audit radius or wall dimensions')
}

/** Sweep X without modifying generator order. Touching walls and stacked floors are legal.
 * Negative extent on one horizontal axis denotes a gap across a streaming boundary.
 */
export function wallFindings(sections: readonly Pick<Block, 'box' | 'id'>[]) {
  const { facing_width_m, facing_height_m } = worldgen.audit
  const gap = worldgen.planner.alley_m
  const result = new Map<string, WallFinding>()
  const sorted = [...sections].sort((a, b) => a.box.min.x - b.box.min.x || a.id.localeCompare(b.id))

  for (const [i, a] of sorted.entries()) {
    const { min, max } = a.box
    for (let j = i + 1; j < sorted.length; j++) {
      const b = sorted[j],
        low = b.box.min,
        high = b.box.max
      if (low.x > max.x + gap) break
      if (a.id === b.id) continue
      const bottom = Math.max(min.y, low.y),
        dy = Math.min(max.y, high.y) - bottom
      if (dy <= 0) continue
      const left = Math.max(min.x, low.x),
        front = Math.max(min.z, low.z)
      const dx = Math.min(max.x, high.x) - left,
        dz = Math.min(max.z, high.z) - front
      const x = left + dx / 2,
        z = front + dz / 2
      const overlap = dx > 0 && dz > 0
      if (
        !overlap &&
        !(
          gap > 0 &&
          dy >= facing_height_m &&
          Math.max(dx, dz) >= facing_width_m &&
          Math.min(dx, dz) === -gap &&
          (dx < 0 ? x : z) % chunkSize === 0
        )
      )
        continue

      const rule = overlap ? 'overlap' : 'chunk-gap'
      const ids = [a.id, b.id].sort()
      const key = [rule, ...ids].join(':')
      if (!result.has(key))
        result.set(key, { rule, ids, x, y: bottom + dy / 2, z, extent: [dx, dy, dz] })
    }
  }
  return [...result.values()]
}
