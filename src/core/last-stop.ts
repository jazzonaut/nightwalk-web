// The hand-dressed Last Stop corner and its shelter seat in the starting neighbourhood.

import { Vector3 } from 'three'
import { gameplay, worldgen } from './config.ts'
import { clearShelterAt, type Cell } from './reservations.ts'
import type { World } from './world.ts'
import { sidewalkTop } from './crosswalks.ts'
import { shopCode, shopBay } from './city-life.ts'
import { frontage } from './frontage.ts'

const address = worldgen.last_stop

/** Local metres from the north-west wall corner. The delivery van backs onto the shelter. */
export const van = { x: -1.14, z: 17.65, width: 1.56, length: 3.48, height: 1.95 }

function locate(cell: Cell) {
  const block = cell.blocks.find((b) => b.id === address.parcel && b.box.min.y === 0)
  if (!block || block.seed !== address.parcel_seed) return
  const { min, max } = block.box
  // Only the authored parcel fits the models, including its two particular shop bays.
  if (max.x - min.x !== 30 || max.z - min.z !== 24.5) return
  const plan = frontage(block)
  const records = shopBay(shopCode(block.seed, 1), 0, plan, 1)
  if (records.tile !== 2 || shopBay(shopCode(block.seed, 3), 0, plan, 3).tile !== 0) return
  const plot = cell.plots.find(([x, z, X, Z]) => x < min.x && X > min.x && z < min.z && Z > min.z)
  if (!plot) return
  const shelter = clearShelterAt(plot[0], plot[1], plot[2], plot[3], cell)
  if (!shelter) return
  const origin = new Vector3(min.x, sidewalkTop, min.z)
  return {
    origin,
    shelter,
    closure: records.closure,
    vending: new Vector3(1.65, 1.1, -0.77).add(origin),
    radio: new Vector3(-0.48, 6.26, 6.14).add(origin),
    counter: new Vector3(2.6, 1.3, -1.8).add(origin),
  }
}

const key = address.chunk.join(',')
const sites = new WeakMap<Cell, ReturnType<typeof locate>>()

/** Resolve the single authored site once per streamed owner cell, never consuming world RNG. */
export function lastStopIn(cell: Cell) {
  if (cell.i !== address.chunk[0] || cell.j !== address.chunk[1]) return
  if (!sites.has(cell)) sites.set(cell, locate(cell))
  return sites.get(cell)
}

/** The corner while its owner is loaded, independent of the current camera chunk. */
export function lastStop(world: World) {
  const cell = world.cells.get(key)
  return cell && lastStopIn(cell)
}

/** The north end of the shelter bench, facing west. The seat anchor is at pavement height. */
export function lastStopSeat(world: World, p: Vector3) {
  const site = lastStop(world)
  if (!site) return
  const { x, y, z } = site.shelter
  const dx = x + 0.43 - p.x,
    dz = z - 0.38 - p.z
  if (dx * dx + dz * dz + (p.y - y) ** 2 <= gameplay.on_foot.seat_reach_m ** 2)
    return { seat: new Vector3(x + 0.43, y, z - 0.38), side: 1, yaw: Math.PI / 2 }
}
