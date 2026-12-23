// Pavement areas reserved for street furniture (lamps, bus stops, rail posts and piers), so
// decorative props and booths never block a footway.

import type { generate } from './buildings.ts'
import { shelterAt, kioskAt } from './crosswalks.ts'
import { roadTraffic, scenery, worldgen } from './config.ts'
import { ceiling, foundingDeckEnd } from './motorways.ts'
import { lineAt, railSpan } from './rail.ts'
import { chunkSize, roadsBetween } from './roads.ts'
import { laneHalf } from './street-plan.ts'
import { bayCentre, pierBase, pierOffset, stopHalf, supports } from './viaduct.ts'

export type Cell = ReturnType<typeof generate>

/** An axis-aligned reserved area: centre (`x`, `z`) and half extents `w` and `d`, in metres. */
type Rect = { x: number; z: number; w: number; d: number }

const reserved = new WeakMap<Cell, Rect[]>()

const roads = worldgen.roads

/** Half extent in metres of a lamp post base. */
const LAMP_HALF_M = 0.4

/** North-south bus shelter half width in metres: the 1.85 m roof extends 1.55 m behind the platform. */
const SHELTER_HALF_M = 1.55

/** Rail line catenary post: offset beyond the road edge and half extents, in metres. */
const RAIL_POST_OFFSET_M = 0.45
const RAIL_POST_HALF_X_M = 0.33
const RAIL_POST_HALF_Z_M = 0.5

/**
 * Reserved pavement areas of a chunk, cached per cell. Reserve whole pavement sections,
 * including the walking space behind a post or shelter. Work from world coordinates, even when
 * the stop is not streamed.
 */
export function footways(cell: Cell) {
  const cached = reserved.get(cell)
  if (cached) return cached
  const areas: Rect[] = []
  const chunkX = cell.i * chunkSize,
    chunkZ = cell.j * chunkSize
  const add = (x: number, z: number, w: number, d: number) => areas.push({ x, z, w, d })

  for (const { x, z } of cell.street?.lamps ?? []) add(x, z, LAMP_HALF_M, LAMP_HALF_M)

  // Bus stops on major roads, and rail posts on the rail boulevards.
  const width = roads.sidewalk_width
  const half = roads.major_width / 2
  for (const across of [true, false]) {
    const alongStart = across ? chunkX : chunkZ,
      acrossStart = across ? chunkZ : chunkX
    const margin = half + width
    for (const road of roadsBetween(acrossStart - margin, acrossStart + chunkSize + margin)) {
      if (road.half !== half) continue
      const axis = road.position
      const along = roadsBetween(
        alongStart - roads.major_spacing,
        alongStart + chunkSize + roads.major_spacing,
      )
      for (let i = 1; i < along.length; i++) {
        const mid = bayCentre(along[i - 1], along[i])
        if (mid < alongStart - stopHalf || mid > alongStart + chunkSize + stopHalf) continue
        if (across) add(mid, axis + half + width / 2, stopHalf, width / 2)
        else {
          // North-south buses pull up to the edge of the bridge-width lanes.
          const centre = laneHalf + roadTraffic.platform_inset
          for (const side of [-1, 1]) add(axis + side * centre, mid, SHELTER_HALF_M, stopHalf)
        }
      }
      if (!across && lineAt(axis) === axis)
        for (
          let z = Math.floor(alongStart / railSpan) * railSpan;
          z <= alongStart + chunkSize;
          z += railSpan
        )
          for (const side of [-1, 1])
            add(
              axis + side * (half + RAIL_POST_OFFSET_M),
              z,
              RAIL_POST_HALF_X_M,
              RAIL_POST_HALF_Z_M,
            )
    }
  }

  // Viaduct and motorway piers. Reserve the wider base and a clear line past it to the
  // shopfront.
  const post = (x: number, z: number, across: boolean) =>
    add(x, z, across ? pierBase : width, across ? width : pierBase)
  if (Math.abs(chunkZ + chunkSize / 2) < chunkSize)
    for (let i = cell.i - 1; i <= cell.i + 1; i++) {
      if (Math.abs((i + 0.5) * chunkSize) >= foundingDeckEnd) continue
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

/**
 * Whether a rectangle centred at (x, z) with half extents `w` and `d` keeps a curb width
 * clear of every reserved area.
 */
export function clear(areas: Rect[], x: number, z: number, w: number, d: number) {
  return !areas.some(
    (area) =>
      Math.abs(x - area.x) < w + area.w + roads.curb_width &&
      Math.abs(z - area.z) < d + area.d + roads.curb_width,
  )
}

/** A west-side shelter only where the roof clears street fixtures and the deck above. */
export function clearShelterAt(x: number, z: number, X: number, Z: number, cell: Cell) {
  const p = shelterAt(x, z, X, Z, cell.chunkSeed)
  const scale = scenery.model_scale.shelter
  // Rotated GLB half-extents, including roof trim. Allow 4 m overhead.
  return p &&
    clear(footways(cell), p.x, p.z, 0.64 * scale, 0.89 * scale) &&
    ceiling(cell.corridor, x, z, x + 4, Z) > 4
    ? p
    : undefined
}

/** A north-side kiosk needs clear space for both the case and the hologram. */
export function clearKioskAt(x: number, z: number, X: number, Z: number, cell: Cell) {
  const p = kioskAt(x, z, X, Z, cell.chunkSeed)
  if (!p || ceiling(cell.corridor, x, z, X, z + 3) <= 5) return
  const scale = scenery.model_scale.kiosk
  const orb = scenery.hologram.radius
  // Rounded outward from the unscaled kiosk mesh.
  if (clear(footways(cell), p.x, p.z, Math.max(orb, 0.28 * scale), Math.max(orb, 0.31 * scale)))
    return p
}
