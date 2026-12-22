// Seeded street furniture per chunk: lamp posts at junction corners and
// manhole covers in the carriageway, plus the lamp arm orientation.

import { worldgen } from './config.ts'
import { underSlip } from './skyway-layout.ts'
import { sidewalkTop } from './crosswalks.ts'
import { roadsBetween, nearestRoad, chunkSize } from './roads.ts'
import { hash, fraction } from './seed.ts'
import { onStreet, onTable } from './street-plan.ts'

type Point = { x: number; z: number }

/**
 * Roads crossing chunk (i, j), widest first: east-west rows (`ew`) and
 * north-south columns (`ns`). Generation order is shared by manholes,
 * traffic destinations and road trails.
 */
export function chunkRoads(i: number, j: number) {
  const lines = (start: number) =>
    roadsBetween(start, start + chunkSize).sort((a, b) => b.half - a.half)
  return { ew: lines(j * chunkSize), ns: lines(i * chunkSize) }
}

/**
 * Lamp posts and manhole covers inside chunk (i, j). Lamps sit on two
 * diagonally opposite corners of each junction. Covers have a height `y`
 * on the road or pavement and may emit steam.
 */
export function streetFurniture(i: number, j: number) {
  const lamps: Point[] = [],
    covers: (Point & { y: number; smoke: boolean })[] = []
  const x0 = i * chunkSize,
    z0 = j * chunkSize
  const inside = (x: number, z: number) =>
    x >= x0 && z >= z0 && x <= x0 + chunkSize && z <= z0 + chunkSize
  const { ew, ns } = chunkRoads(i, j)
  const { street_lights: lights, manholes, roads } = worldgen

  // Lamps stand back from the kerb, 30% into the pavement.
  const kerbOffset = roads.curb_width + roads.sidewalk_width * 0.3
  if (lights.enabled)
    for (const row of ew)
      for (const col of ns) {
        // Alternate the diagonal from junction to junction.
        const diagonal =
          Math.trunc((col.position - x0) * 100 + (row.position - z0) * 10000) % 2 === 0 ? 1 : -1
        for (const side of [-1, 1]) {
          const x = col.position + side * diagonal * (col.half + kerbOffset),
            z = row.position + side * (row.half + kerbOffset)
          if (inside(x, z) && lamps.length < lights.max_per_chunk) lamps.push({ x, z })
        }
      }

  const seed = hash(x0 * 10, z0 * 10, 7003)
  const count = Math.min(
    manholes.max_per_chunk,
    manholes.min_per_chunk +
      Math.floor(fraction(seed, 0) * (manholes.max_per_chunk - manholes.min_per_chunk + 1)),
  )
  const chunkLines = ew.concat(ns)
  if (manholes.enabled && chunkLines.length)
    for (let k = 0; k < count; k++) {
      const coverSeed = hash(seed, k),
        index = Math.min(
          chunkLines.length - 1,
          Math.floor(fraction(coverSeed, 1) * chunkLines.length),
        )
      // Within 70% of the carriageway half-width either side of the centreline.
      const road = chunkLines[index],
        along = fraction(coverSeed, 2) * chunkSize,
        across = road.position + (fraction(coverSeed, 3) * 2 - 1) * road.half * 0.7
      const x = index < ew.length ? x0 + along : across,
        z = index < ew.length ? across : z0 + along
      if (inside(x, z) && !onTable(x, z))
        covers.push({
          x,
          z,
          y: onStreet(x, z) ? roads.road_height : sidewalkTop,
          smoke: manholes.smoke_enabled && fraction(coverSeed, 7004) < manholes.smoke_chance,
        })
    }
  return { lamps, covers }
}

/**
 * Lamp arm yaw in radians and head position for a post at (x, z). Aim the
 * cantilever over the wider street. The light grid uses the same transform.
 */
export function lampHead(x: number, z: number) {
  const reach = worldgen.street_lights.arm_reach
  const col = nearestRoad(x),
    row = nearestRoad(z)
  const angle =
    col.half >= row.half || underSlip(x, row.position)
      ? x > col.position
        ? Math.PI
        : 0
      : (Math.sign(z - row.position) * Math.PI) / 2
  return { angle, x: x + Math.cos(angle) * reach, z: z - Math.sin(angle) * reach }
}
