// Remembers which road segments the player has "woken up" by climbing nearby buildings, so
// render code can bring car trails to those lanes for the rest of the session.

import { aliveness } from './config.ts'
import { chunkSize } from './roads.ts'
import { chunkRoads } from './street.ts'
import { touchesChannel } from './waterways.ts'
import type { World } from './world.ts'

/**
 * A woken road segment: centre (`x`, `z`) in metres, `half` its half width, and `axis` 0 for
 * an east-west road (running along x) or 1 for a north-south road.
 */
export type Trail = { x: number; z: number; half: number; axis: number }

/**
 * A climb wakes whole road segments in every overlapping chunk. Keep the segment keys for the
 * session so streaming back restores the lanes.
 */
export class AliveRoads {
  /** Climbed block IDs already processed. */
  private visited = new Set<string>()

  /** Woken segments keyed by axis, chunk row or column and road position. */
  private segments = new Map<string, Trail>()

  get values() {
    return this.segments.values()
  }

  /** Wakes the roads around any newly climbed blocks (IDs are `i/j/...` chunk prefixed). */
  update(world: World, climbed: Set<string>) {
    if (this.visited.size === climbed.size) return
    for (const id of climbed) {
      if (this.visited.has(id)) continue
      const [x, z] = id.split('/')
      const base = world.cells.get(x + ',' + z)?.blocks.find((block) => block.id === id)
      if (!base) continue
      this.visited.add(id)

      // Roads within the adjacency margin of the climbed block, in every chunk it touches.
      const margin = aliveness.car_trails.adjacency_margin
      const min = base.box.min.clone().addScalar(-margin),
        max = base.box.max.clone().addScalar(margin)
      for (let i = Math.floor(min.x / chunkSize); i <= Math.floor(max.x / chunkSize); i++)
        for (let j = Math.floor(min.z / chunkSize); j <= Math.floor(max.z / chunkSize); j++) {
          if (
            touchesChannel(i * chunkSize, j * chunkSize, (i + 1) * chunkSize, (j + 1) * chunkSize)
          )
            continue
          const { ew, ns } = chunkRoads(i, j)
          for (const { position, half } of ew)
            if (position >= min.z && position <= max.z)
              this.segments.set('x/' + i + '/' + position, {
                x: (i + 0.5) * chunkSize,
                z: position,
                half,
                axis: 0,
              })
          for (const { position, half } of ns)
            if (position >= min.x && position <= max.x)
              this.segments.set('z/' + j + '/' + position, {
                z: (j + 0.5) * chunkSize,
                x: position,
                half,
                axis: 1,
              })
        }
    }
  }
}
