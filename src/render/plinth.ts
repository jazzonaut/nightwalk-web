// Horizontal foundation courses between shop thresholds on a sloping pavement.
import type { Block } from '../core/buildings.ts'
import type { Waypoint } from '../core/foot-traffic-graph.ts'
import { scenery } from '../core/config.ts'
import { sidewalkTop } from '../core/crosswalks.ts'
import { footing } from './footing.ts'

/** Outside half-width of the sliding entrance frame, in metres. */
export const frameHalfWidth = 0.81
/** Projection of the protective stone cap from the wall in metres. */
export const copingDepth = 0.13
/** Material codes reserved in the architectural box batch. */
export const masonry = 8,
  coping = 9

/** Lay out a bay in world metres. Each run clears the highest paving under
 * its cap and extends below the lowest point on the exposed face. */
export function plinthRuns(
  side: boolean,
  wall: number,
  sign: number,
  start: number,
  end: number,
  floor: number,
  doors: readonly number[],
  put: (center: number, width: number, bottom: number, top: number) => void,
) {
  const outer = wall + (sign * copingDepth) / 2
  function section(a: number, b: number) {
    const w = b - a
    if (w < 0.035) return
    const u = (a + b) / 2
    const { low, high } = footing(
      side ? outer : u,
      side ? u : outer,
      side ? copingDepth : w,
      side ? w : copingDepth,
    )
    // Keep the coping parallel to the shop floor on the exposed downhill
    // side. Subdivide only where the uphill paving would swallow a course.
    if (w > 1.8 && high - Math.max(low, floor) > scenery.facades.plinth_step_m) {
      section(a, u)
      section(u, b)
      return
    }
    put(
      u,
      w,
      sidewalkTop + low - 0.065,
      sidewalkTop + Math.max(high, floor) + scenery.facades.plinth_height_m,
    )
  }
  let cursor = start
  for (const door of doors) {
    if (door + frameHalfWidth <= cursor) continue
    if (door - frameHalfWidth >= end) break
    section(cursor, door - frameHalfWidth)
    cursor = Math.max(cursor, door + frameHalfWidth)
  }
  section(cursor, end)
}

/** Index sliding door centres in world metres by wall plane, in frontage order. */
export function indexDoors(entrances: readonly Waypoint[]) {
  const walls = Array.from({ length: 4 }, () => new Map<number, number[]>())
  for (const stop of entrances) {
    if (!stop.door || stop.face === undefined) continue
    const { x, z } = stop.door
    const dx = Math.sin(stop.face),
      dz = Math.cos(stop.face)
    const side = Math.abs(dx) > 0.5
    const map = walls[side ? (dx < 0 ? 0 : 1) : dz < 0 ? 2 : 3]
    const wall = side ? x : z
    let list = map.get(wall)
    if (!list) {
      list = []
      map.set(wall, list)
    }
    list.push(side ? z : x)
  }
  for (const map of walls) for (const list of map.values()) list.sort((a, b) => a - b)
  return ({ box: { min, max } }: Block) =>
    walls.map((map, face) => {
      const plane = [max.x, min.x, max.z, min.z][face]
      const axis = face < 2 ? 'z' : 'x'
      return map.get(plane)?.filter((u) => u >= min[axis] && u <= max[axis]) ?? []
    })
}

/** Check whether a cached facade still has the same threshold openings. */
export function sameDoors(a: number[][], b: number[][]) {
  return (
    a === b ||
    (a.length === b.length &&
      a.every((row, i) => row.length === b[i].length && row.every((u, j) => u === b[i][j])))
  )
}
