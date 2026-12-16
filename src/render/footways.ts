import { laneHalf } from '../core/streetPlan.ts'
import { worldgen, roadTraffic } from '../core/config.ts'
import { chunkSize, roadsBetween } from '../core/roads.ts'
import { bayCentre, pierOffset, pierBase, stopHalf, supports } from '../core/viaduct.ts'
import { oldEnd } from '../core/motorways.ts'
import { lineAt, railSpan } from '../core/rail.ts'
import type { generate } from '../core/buildings.ts'

export type Cell = ReturnType<typeof generate>
type Rect = { x: number; z: number; w: number; d: number }
const reserved = new WeakMap<Cell, Rect[]>()
const r = worldgen.roads
// Reserve whole pavement sections, including the walking space behind a post
// or shelter. Work from world coordinates, even when the stop is not streamed.
export function footways(cell: Cell) {
  const cached = reserved.get(cell)
  if (cached) return cached
  const areas: Rect[] = []
  const x0 = cell.i * chunkSize,
    z0 = cell.j * chunkSize
  const add = (x: number, z: number, w: number, d: number) => areas.push({ x, z, w, d })
  for (const { x, z } of cell.street?.lamps ?? []) add(x, z, 0.4, 0.4)
  const width = r.sidewalk_width
  const half = r.major_width / 2
  for (const across of [true, false]) {
    const u = across ? x0 : z0,
      v = across ? z0 : x0
    const margin = half + width
    for (const road of roadsBetween(v - margin, v + chunkSize + margin)) {
      if (road.half !== half) continue
      const axis = road.position
      const along = roadsBetween(u - r.major_spacing, u + chunkSize + r.major_spacing)
      for (let i = 1; i < along.length; i++) {
        const mid = bayCentre(along[i - 1], along[i])
        if (mid < u - stopHalf || mid > u + chunkSize + stopHalf) continue
        if (across) add(mid, axis + half + width / 2, stopHalf, width / 2)
        else {
          // North–south buses pull up to the edge of the bridge-width
          // lanes. Their 1.85 m roof extends 1.55 m behind the platform.
          const centre = laneHalf + roadTraffic.platform_inset
          for (const side of [-1, 1]) add(axis + side * centre, mid, 1.55, stopHalf)
        }
      }
      if (!across && lineAt(axis) === axis)
        for (let z = Math.floor(u / railSpan) * railSpan; z <= u + chunkSize; z += railSpan)
          for (const side of [-1, 1]) add(axis + side * (half + 0.45), z, 0.33, 0.5)
    }
  }
  // Reserve the wider base and a clear line past it to the shopfront.
  const post = (x: number, z: number, across: boolean) =>
    add(x, z, across ? pierBase : width, across ? width : pierBase)
  if (Math.abs(z0 + chunkSize / 2) < chunkSize)
    for (let i = cell.i - 1; i <= cell.i + 1; i++) {
      if (Math.abs((i + 0.5) * chunkSize) >= oldEnd) continue
      for (const x of supports(i)) for (const sign of [-1, 1]) post(x, sign * pierOffset, true)
    }
  for (const { a, b, pier, portal } of cell.corridor) {
    if (!pier) continue
    const x = (a.p.x + b.p.x) / 2,
      z = (a.p.z + b.p.z) / 2
    if (portal)
      for (const sign of [-1, 1])
        post(
          x + sign * a.normal.x * pierOffset,
          z + sign * a.normal.z * pierOffset,
          Math.abs(a.normal.z) > 0.99,
        )
    else add(x, z, pierBase, pierBase)
  }
  reserved.set(cell, areas)
  return areas
}
export function clear(areas: Rect[], x: number, z: number, w: number, d: number) {
  return !areas.some(
    (p) => Math.abs(x - p.x) < w + p.w + r.curb_width && Math.abs(z - p.z) < d + p.d + r.curb_width,
  )
}
