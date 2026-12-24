// Sheltered seats: rooftop terraces, street-front booths and skywalk market booths where the
// player can sit out the rain.

import { Vector3 } from 'three'

import { gameplay, scenery } from './config.ts'
import { sidewalkTop } from './crosswalks.ts'
import { clear, footways, type Cell } from './reservations.ts'
import { chunkSize } from './roads.ts'
import { fraction } from './seed.ts'
import { rise, type Station } from './skywalks.ts'
import type { World } from './world.ts'

/**
 * Booth dimensions in metres: footprint half extents, roof height, the table's offset from the
 * booth centre across its width, and the seat's offset from the table back towards the centre.
 */
export const booth = { halfWidth: 4.21, halfDepth: 1.35, height: 3.33, table: 2.1, seat: 0.84 }

/** Distance in metres from a building's front face to its street booth centre. */
export const BOOTH_SETBACK_M = 1.42

/** Distance in metres a rooftop terrace sits behind the front parapet. */
const TERRACE_SETBACK_M = 2

/** Skywalk market booths sit this far north of their station, in metres. */
const MARKET_BOOTH_OFFSET_M = 9.5

/** Smallest building width and depth in metres that carries a roof terrace. */
const TERRACE_MIN_SIZE_M = 15

/** Whether a ground-floor frontage of `width` metres has a booth in front of it. */
export function boothFront(width: number, seed: number) {
  return width >= 18 && (seed % 10 === 5 || seed % 10 === 4)
}

/** A sheltered seat. `center` is the floor centre; `roof` marks a terrace or market booth. */
export type Refuge = { center: Vector3; roof: boolean; seed: number }

/** Terrace chance the cache was built for; changing it in the editor rebuilds the cache. */
let cachedChance = scenery.blocks.terrace_chance

let inventory = new WeakMap<Cell, Refuge[]>()

/** The terraces and street booths of a chunk, cached per cell. */
export function refuges(cell: Cell) {
  if (cachedChance !== scenery.blocks.terrace_chance) {
    inventory = new WeakMap()
    cachedChance = scenery.blocks.terrace_chance
  }
  const saved = inventory.get(cell)
  if (saved) return saved
  const list: Refuge[] = []
  for (const [i, block] of cell.blocks.entries()) {
    const { min, max } = block.box,
      width = max.x - min.x,
      x = (min.x + max.x) / 2
    // A terrace on the top section of a large flat-roofed building.
    if (
      cell.blocks[i + 1]?.id !== block.id &&
      !block.roof &&
      width >= TERRACE_MIN_SIZE_M &&
      max.z - min.z >= TERRACE_MIN_SIZE_M &&
      fraction(block.seed, 6192) < scenery.blocks.terrace_chance
    )
      list.push({
        center: new Vector3(x, max.y, max.z - TERRACE_SETBACK_M),
        roof: true,
        seed: block.seed,
      })
    // A street booth where the pavement in front is clear.
    if (
      min.y === 0 &&
      boothFront(width, block.seed) &&
      clear(footways(cell), x, max.z + BOOTH_SETBACK_M, 4.5, 1.5)
    )
      list.push({
        center: new Vector3(x, sidewalkTop, max.z + BOOTH_SETBACK_M),
        roof: false,
        seed: block.seed,
      })
  }
  inventory.set(cell, list)
  return list
}

/** The covered market booth beside a skywalk station. */
export function marketBooth(station: Station): Refuge {
  return {
    center: new Vector3(station.x, rise, station.z - MARKET_BOOTH_OFFSET_M),
    roof: true,
    seed: station.seed,
  }
}

/** The refuge nearest `p` among the 3x3 surrounding chunks and the skywalk markets. */
export function nearestRefuge(world: World, p: Vector3) {
  let best: Refuge | undefined,
    bestSq = Infinity
  const chunkX = Math.floor(p.x / chunkSize),
    chunkZ = Math.floor(p.z / chunkSize)
  for (let i = chunkX - 1; i <= chunkX + 1; i++)
    for (let j = chunkZ - 1; j <= chunkZ + 1; j++) {
      const cell = world.cells.get(i + ',' + j)
      if (!cell) continue
      for (const site of refuges(cell)) {
        const distanceSq = site.center.distanceToSquared(p)
        if (distanceSq < bestSq) {
          best = site
          bestSq = distanceSq
        }
      }
    }
  for (const station of world.skywalks) {
    const distanceSq =
      (p.x - station.x) ** 2 + (p.y - rise) ** 2 + (p.z - station.z + MARKET_BOOTH_OFFSET_M) ** 2
    if (distanceSq < bestSq) {
      best = marketBooth(station)
      bestSq = distanceSq
    }
  }
  return best
}

/** Whether `p` stands under the refuge's roof. */
export function covered(site: Refuge | undefined, p: Vector3) {
  if (!site) return false
  const { x, y, z } = site.center
  return (
    Math.abs(x - p.x) < booth.halfWidth &&
    Math.abs(z - p.z) < booth.halfDepth &&
    p.y >= (site.roof ? y - 0.05 : 0) &&
    p.y < y + booth.height
  )
}

/** The seat on the player's side of the table when it is within reach, and that side (-1 or 1). */
export function seatAt(site: Refuge | undefined, p: Vector3) {
  if (!site || !covered(site, p)) return
  const { x, y, z } = site.center
  const side = p.x < x ? -1 : 1
  const seat = new Vector3(x + side * (booth.table - booth.seat), y, z)
  if (seat.distanceTo(p) <= gameplay.on_foot.seat_reach_m) return { seat, side }
}
