import { onStreet, onTable } from './streetPlan.ts'
import { worldgen as cfg } from './config.ts'
import { roadsBetween, nearestRoad, chunkSize as size } from './roads.ts'
import { hash, fraction } from './seed.ts'

type Point = { x: number; z: number }
// Generation order is shared by manholes, traffic destinations and road trails.
export function chunkRoads(i: number, j: number) {
  const lines = (start: number) => roadsBetween(start, start + size).sort((a, b) => b.half - a.half)
  return { ew: lines(j * size), ns: lines(i * size) }
}
export function streetFurniture(i: number, j: number) {
  const lamps: Point[] = [],
    covers: (Point & { y: number; smoke: boolean })[] = []
  const x0 = i * size,
    z0 = j * size
  const inside = (x: number, z: number) => x >= x0 && z >= z0 && x <= x0 + size && z <= z0 + size
  const { ew, ns } = chunkRoads(i, j)
  const curb = cfg.roads.curb_width + cfg.roads.sidewalk_width * 0.3
  if (cfg.street_lights.enabled)
    for (const row of ew)
      for (const col of ns) {
        const diagonal =
          Math.trunc((col.position - x0) * 100 + (row.position - z0) * 10000) % 2 === 0 ? 1 : -1
        for (const side of [-1, 1]) {
          const x = col.position + side * diagonal * (col.half + curb),
            z = row.position + side * (row.half + curb)
          if (inside(x, z) && lamps.length < cfg.street_lights.max_per_chunk) lamps.push({ x, z })
        }
      }
  const c = cfg.manholes
  const seed = hash(x0 * 10, z0 * 10, 7003)
  const count = Math.min(
    c.max_per_chunk,
    c.min_per_chunk + Math.floor(fraction(seed, 0) * (c.max_per_chunk - c.min_per_chunk + 1)),
  )
  const roads = ew.concat(ns)
  if (c.enabled && roads.length)
    for (let k = 0; k < count; k++) {
      const s = hash(seed, k),
        index = Math.min(roads.length - 1, Math.floor(fraction(s, 1) * roads.length))
      const road = roads[index],
        along = fraction(s, 2) * size,
        across = road.position + (fraction(s, 3) * 2 - 1) * road.half * 0.7
      const x = index < ew.length ? x0 + along : across,
        z = index < ew.length ? across : z0 + along
      if (inside(x, z) && !onTable(x, z))
        covers.push({
          x,
          z,
          y: onStreet(x, z)
            ? cfg.roads.road_height
            : cfg.roads.sidewalk_height + cfg.roads.curb_height,
          smoke: c.smoke_enabled && fraction(s, 7004) < c.smoke_chance,
        })
    }
  return { lamps, covers }
}

// Aim the cantilever over the wider street. The light grid uses the same transform.
export function lampHead(x: number, z: number) {
  const reach = cfg.street_lights.arm_reach
  const col = nearestRoad(x),
    row = nearestRoad(z)
  const angle =
    col.half >= row.half
      ? x > col.position
        ? Math.PI
        : 0
      : (Math.sign(z - row.position) * Math.PI) / 2
  return { angle, x: x + Math.cos(angle) * reach, z: z - Math.sin(angle) * reach }
}
