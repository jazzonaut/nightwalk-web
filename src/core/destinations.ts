import { onStreet, onTable, streetOffset } from './streetPlan.ts'
import { Vector3 as V } from 'three'
import { skycraft as cfg } from './config.ts'
import { touchesChannel } from './waterways.ts'
import { chunkSize } from './roads.ts'
import { chunkRoads } from './street.ts'
import { hash, systemRandom } from './seed.ts'
import type { generate } from './buildings.ts'
import type { World } from './world.ts'

type Cell = ReturnType<typeof generate>
export type Profile = 'express' | 'commuter' | 'drifter'
export type Destination = { point: V; landing: boolean }

export function destinations(cell: Cell) {
  const random = systemRandom(hash(cell.chunkSeed, 0x5a4f70f1))
  const { i, j, blocks } = cell,
    rule = cfg.poi
  const x = i * chunkSize,
    z = j * chunkSize
  const rooftops: Destination[] = [],
    roads: Destination[] = []
  for (let k = 0; k < blocks.length; k++) {
    const base = blocks[k]
    if (base.box.min.y !== 0) continue
    const { min, max } = base.box
    if (
      (max.x - min.x) * (max.z - min.z) < rule.min_rooftop_area ||
      random() > rule.rooftop_mark_chance
    )
      continue
    while (blocks[k + 1]?.id === base.id && !blocks[k + 1].roof) k++
    const box = blocks[k].box
    const point = box.getCenter(new V())
    point.y = box.max.y
    rooftops.push({ point, landing: true })
  }
  const { ew, ns } = chunkRoads(i, j)
  for (const row of ew)
    if (random() <= rule.road_mark_chance)
      roads.push({ point: new V(x + random() * chunkSize, 0, row.position), landing: true })
  const horizontalCount = roads.length
  for (const col of ns)
    if (random() <= rule.road_mark_chance)
      roads.push({ point: new V(col.position, 0, z + random() * chunkSize), landing: true })
  const waypoints = (profile: 'express' | 'commuter', count: number) =>
    Array.from({ length: count }, () => {
      const tier = cfg[profile],
        px = x + random() * chunkSize,
        pz = z + random() * chunkSize
      return {
        point: new V(
          px,
          tier.altitude_min + random() * (tier.altitude_max - tier.altitude_min),
          pz,
        ),
        landing: false,
      }
    })
  // Follow the local carriageway through curb extensions. Air corridors
  // above the buildings and the independent waypoint draws stay unchanged.
  for (const [index, { point }] of roads.entries()) {
    const across = index < horizontalCount
    const { offset } = streetOffset(point.x, point.z, across)
    if (across) point.z += offset
    else point.x += offset
  }
  return {
    rooftops,
    roads: roads.filter(
      ({ point }) =>
        !touchesChannel(point.x, point.z) &&
        onStreet(point.x, point.z) &&
        !onTable(point.x, point.z),
    ),
    express: waypoints('express', rule.express_waypoints_per_chunk),
    commuter: waypoints('commuter', rule.commuter_waypoints_per_chunk),
  }
}

export class Destinations {
  private cache = new WeakMap<Cell, ReturnType<typeof destinations>>()
  private last?: World['cells']
  private points: Record<Profile | 'roof', Destination[]> = {
    express: [],
    commuter: [],
    drifter: [],
    roof: [],
  }
  private center = new V()
  update(world: World, center?: V) {
    if (center) this.center.copy(center).setY(0)
    if (world.cells === this.last) return
    this.last = world.cells
    for (const list of Object.values(this.points)) list.length = 0
    for (const cell of world.cells.values()) {
      let d = this.cache.get(cell)
      if (!d) {
        d = destinations(cell)
        this.cache.set(cell, d)
      }
      this.points.express.push(...d.express)
      this.points.commuter.push(...d.commuter)
      this.points.drifter.push(...d.roads)
      for (const roof of d.rooftops)
        if (roof.point.y < cfg.commuter.altitude_min - 5) this.points.roof.push(roof)
    }
  }
  pick(profile: Profile, r: () => number, local = false) {
    if (local) {
      const nearby = this.points.drifter.filter(
        (d) => d.point.distanceToSquared(this.center) <= cfg.drifter.local_radius ** 2,
      )
      if (nearby.length) return nearby[Math.floor(r() * nearby.length)]
    }
    const list =
      profile === 'commuter' && r() >= 0.6 && this.points.roof.length
        ? this.points.roof
        : this.points[profile]
    return list[Math.floor(r() * list.length)]
  }
}
