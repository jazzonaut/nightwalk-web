import { Vector3 as V } from 'three'
import { scenery, gameplay } from './config.ts'
import { sidewalkTop } from './crosswalks.ts'
import { chunkSize } from './roads.ts'
import { fraction } from './seed.ts'
import { clear, footways, type Cell } from './reservations.ts'
import { rise, type Station } from './skywalks.ts'
import type { World } from './world.ts'

export const booth = { halfWidth: 4.21, halfDepth: 1.35, height: 3.33, table: 2.1, seat: 0.84 }
export function boothFront(width: number, seed: number) {
  return width >= 18 && (seed % 10 === 5 || seed % 10 === 4)
}
export type Refuge = { center: V; roof: boolean; seed: number }
let chance = scenery.blocks.terrace_chance
let inventory = new WeakMap<Cell, Refuge[]>()
export function refuges(cell: Cell) {
  if (chance !== scenery.blocks.terrace_chance) {
    inventory = new WeakMap()
    chance = scenery.blocks.terrace_chance
  }
  const saved = inventory.get(cell)
  if (saved) return saved
  const list: Refuge[] = []
  for (const [i, b] of cell.blocks.entries()) {
    const { min, max } = b.box,
      w = max.x - min.x,
      x = (min.x + max.x) / 2
    if (
      cell.blocks[i + 1]?.id !== b.id &&
      !b.roof &&
      w >= 15 &&
      max.z - min.z >= 15 &&
      fraction(b.seed, 6192) < scenery.blocks.terrace_chance
    )
      list.push({ center: new V(x, max.y, max.z - 2), roof: true, seed: b.seed })
    if (min.y === 0 && boothFront(w, b.seed) && clear(footways(cell), x, max.z + 1.42, 4.5, 1.5))
      list.push({ center: new V(x, sidewalkTop, max.z + 1.42), roof: false, seed: b.seed })
  }
  inventory.set(cell, list)
  return list
}
export function marketBooth(s: Station): Refuge {
  return { center: new V(s.x, rise, s.z - 9.5), roof: true, seed: s.seed }
}
export function nearestRefuge(world: World, p: V) {
  let best: Refuge | undefined,
    d = Infinity
  const cx = Math.floor(p.x / chunkSize),
    cz = Math.floor(p.z / chunkSize)
  for (let i = cx - 1; i <= cx + 1; i++)
    for (let j = cz - 1; j <= cz + 1; j++) {
      const cell = world.cells.get(i + ',' + j)
      if (!cell) continue
      for (const site of refuges(cell)) {
        const dist = site.center.distanceToSquared(p)
        if (dist < d) {
          best = site
          d = dist
        }
      }
    }
  for (const s of world.skywalks) {
    const distance = (p.x - s.x) ** 2 + (p.y - rise) ** 2 + (p.z - s.z + 9.5) ** 2
    if (distance < d) {
      best = marketBooth(s)
      d = distance
    }
  }
  return best
}
export function covered(site: Refuge | undefined, p: V) {
  if (!site) return false
  const { x, y, z } = site.center
  return (
    Math.abs(x - p.x) < booth.halfWidth &&
    Math.abs(z - p.z) < booth.halfDepth &&
    p.y >= (site.roof ? y - 0.05 : 0) &&
    p.y < y + booth.height
  )
}
export function seatAt(site: Refuge | undefined, p: V) {
  if (!site || !covered(site, p)) return
  const { x, y, z } = site.center
  const side = p.x < x ? -1 : 1
  const seat = new V(x + side * (booth.table - booth.seat), y, z)
  if (seat.distanceTo(p) <= gameplay.on_foot.seat_reach_m) return { seat, side }
}
