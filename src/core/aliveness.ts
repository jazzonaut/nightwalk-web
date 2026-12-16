import { aliveness } from './config.ts'
import { touchesChannel } from './waterways.ts'
import { chunkSize } from './roads.ts'
import { chunkRoads } from './street.ts'
import type { World } from './world.ts'

export type Trail = { x: number; z: number; half: number; axis: number }

/** A climb wakes whole road segments in every overlapping chunk. Keep
 * the segment keys for the session so streaming back restores the lanes. */
export class AliveRoads {
  private visited = new Set<string>()
  private segments = new Map<string, Trail>()
  get values() {
    return this.segments.values()
  }
  update(world: World, climbed: Set<string>) {
    if (this.visited.size === climbed.size) return
    for (const id of climbed) {
      if (this.visited.has(id)) continue
      const [x, z] = id.split('/')
      const base = world.cells.get(x + ',' + z)?.blocks.find((b) => b.id === id)
      if (!base) continue
      this.visited.add(id)
      const margin = aliveness.car_trails.adjacency_margin
      const min = base.box.min.clone().addScalar(-margin),
        max = base.box.max.clone().addScalar(margin)
      for (let i = Math.floor(min.x / chunkSize); i <= Math.floor(max.x / chunkSize); i++)
        for (let j = Math.floor(min.z / chunkSize); j <= Math.floor(max.z / chunkSize); j++) {
          if (
            world.geographyV2 &&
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
