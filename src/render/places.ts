// Seeded sites for the night shift props: bus shelters, rooftop gardens, pedestrian walks and
// delivery routes between facing frontages. Selection reads existing plots, road markings and
// roof bounds and never advances a world generator.

import { MathUtils, Vector3 as V } from 'three'

import { scenery, worldgen } from '../core/config.ts'
import { localLinks } from '../core/street-plan.ts'
import { chunkSize, roadsBetween } from '../core/roads.ts'
import { hash, fraction } from '../core/seed.ts'
import type { World } from '../core/world.ts'
import type { Block } from '../core/buildings.ts'
import { ceiling } from '../core/motorways.ts'
import { crossings, shelterAt as baseShelterAt, type Walk } from '../core/crosswalks.ts'
import { footways, clear, type Cell } from '../core/reservations.ts'
import { district } from './districts.ts'

export { walkAt, type Walk } from '../core/crosswalks.ts'

const { roads } = worldgen

/** Minimum facing frontage overlap in metres before a delivery route is considered. */
const minDeliveryOverlap = 9

/** Metres between each frontage and the courier's turning point on its landing. */
const landingInset = 2.55

/** Smallest roof footprint side in metres for a rooftop garden. */
const minGardenSide = 14

/** Minimum clearance in metres between a shelter and any motorway deck overhead. */
const shelterHeadroom = 4

/**
 * A courier route across a secondary road between two facing frontages. `left` and `right`
 * are the landing x coordinates, `y` the landing height and `z` the route line, all in metres.
 * `offset` in [0, 1) staggers the delivery cycle.
 */
export type Route = { left: number; right: number; y: number; z: number; offset: number }

/** Night shift sites near the eye, gathered by `places`. */
export type Places = { gardens: V[]; shelters: V[]; waiting: V[]; walks: Walk[]; routes: Route[] }

/**
 * Bus shelter position for plot `[x, z, X, Z]` in metres, or undefined when the plot has none.
 * Extends core `shelterAt` (which only checks the plot and seed and is shared with navigation)
 * with render-only checks: the shelter footprint must clear reserved footways and any
 * motorway deck overhead must leave at least 4 m of headroom.
 */
export function clearShelterAt(x: number, z: number, X: number, Z: number, cell: Cell) {
  const shelter = baseShelterAt(x, z, X, Z, cell.chunkSeed)
  return shelter &&
    clear(
      footways(cell),
      shelter.x,
      shelter.z,
      0.64 * scenery.model_scale.shelter,
      0.89 * scenery.model_scale.shelter,
    ) &&
    ceiling(cell.corridor, x, z, x + 4, Z) > shelterHeadroom
    ? shelter
    : undefined
}

/** True when a panel (sign, mural) on `block` blocks a delivery landing at height `y`, line `z`. */
function panelNear(block: Block, y: number, z: number) {
  return block.panels?.some(
    (panel) => Math.abs(panel.z - z) < panel.w / 2 + 2 && Math.abs(panel.y - y) < panel.h / 2 + 3,
  )
}

// Only match the first solid frontage on either side of a secondary road.
// Clipping the search to the road setback rules out recessed internal walls.
function deliveryRoutes(blocks: Block[], x: number, half: number) {
  const setback = half + roads.sidewalk_width
  const left = blocks.filter((block) => Math.abs(block.box.max.x - (x - setback)) < 0.05)
  const right = blocks.filter((block) => Math.abs(block.box.min.x - (x + setback)) < 0.05)
  const routes: Route[] = []
  const { ground_floor_height, floor_height } = worldgen.facades
  const lowest = ground_floor_height + floor_height * 3

  for (const west of left)
    for (const east of right) {
      const front = Math.max(west.box.min.z, east.box.min.z)
      const back = Math.min(west.box.max.z, east.box.max.z)
      if (back - front < minDeliveryOverlap) continue
      const seed = hash(west.seed, east.seed, 711)
      if (fraction(seed, 29) >= scenery.blocks.delivery_chance) continue

      const z = (front + back) * 0.5
      const height = Math.min(west.box.max.y, east.box.max.y)
      // Prefer the original floor. A new setback or sign can leave a lower
      // pair of windows clear even when the preferred landing no longer fits.
      let y = ground_floor_height + floor_height * (3 + (seed % 4))
      while (y >= lowest && (height < y + 4 || panelNear(west, y, z) || panelNear(east, y, z)))
        y -= floor_height
      if (y < lowest) continue

      routes.push({
        left: west.box.max.x + landingInset,
        right: east.box.min.x - landingInset,
        y,
        z,
        offset: fraction(seed, 460),
      })
    }
  return routes
}

/**
 * Gather shelters, rooftop gardens, pedestrian walks and delivery routes within `radius`
 * metres of `eye` from the streamed cells. Order follows cell iteration and is stable.
 */
export function places(world: World, eye: V, radius: number): Places {
  const out: Places = { gardens: [], shelters: [], waiting: [], walks: [], routes: [] }
  const groundBlocks: Block[] = []

  for (const cell of world.cells.values()) {
    if (
      Math.abs(cell.i * chunkSize - eye.x) > radius + chunkSize ||
      Math.abs(cell.j * chunkSize - eye.z) > radius + chunkSize
    )
      continue
    for (const [x, z, X, Z] of cell.plots) {
      const shelter = clearShelterAt(x, z, X, Z, cell)
      if (shelter) {
        out.shelters.push(shelter)
        if (fraction(hash(x, z), 356) < scenery.street.pedestrian_chance) out.waiting.push(shelter)
      }
    }
    for (const [i, block] of cell.blocks.entries()) {
      const { min, max } = block.box
      if (min.y === 0) groundBlocks.push(block)
      // Only the top section of a stacked building owns the roof.
      if (
        cell.blocks[i + 1]?.id === block.id ||
        max.x - min.x < minGardenSide ||
        max.z - min.z < minGardenSide
      )
        continue
      const x = (min.x + max.x) / 2,
        z = min.z + 2.15
      // District 2 is residential.
      if (district(x, z) === 2 && fraction(block.seed, 6021) < scenery.blocks.garden_chance)
        out.gardens.push(new V(x, max.y, z))
    }
  }

  // Stagger walkers on opposite sides of the pedestrian spine. Keep
  // the turning points on the raised paving, clear of both carriageways.
  for (const { across, axis, start, end, span } of localLinks(eye.x, eye.z, radius)) {
    if (span) continue
    const mid = (start + end) / 2,
      half = (end - start) / 2 - 3
    if (half <= 0) continue
    for (const side of [-1, 1]) {
      const seed = hash(start * 2, axis, side, worldgen.seed)
      if (fraction(seed, 308) >= scenery.street.pedestrian_chance) continue
      const line = axis + side * 1.67
      out.walks.push({
        x: across ? mid : line,
        z: across ? line : mid,
        half,
        alongX: across,
        raised: true,
        offset: fraction(seed, 481),
      })
    }
  }

  for (const road of roadsBetween(eye.x - radius, eye.x + radius)) {
    if (road.half === roads.minor_width / 2)
      out.routes.push(...deliveryRoutes(groundBlocks, road.position, road.half))
  }
  out.walks.push(...crossings(eye, radius))
  return out
}

/**
 * Courier pose on `route` at `time` seconds. The cycle lasts `delivery_seconds`: lift the load,
 * carry it across, set it down and return empty. Returns position in metres, `yaw` in radians,
 * and `load` / `lift` blend weights in [0, 1].
 */
export function courierAt(route: Route, time: number) {
  const duration = scenery.blocks.delivery_seconds
  if (!(duration > 0)) throw new RangeError('Delivery duration must be positive')
  const phase = (time / duration + route.offset) % 1
  const ramp = (a: number, b: number) => MathUtils.smoothstep(phase, a, b)
  const travel = ramp(0.125, 0.39) - ramp(0.625, 0.89)
  const lift = ramp(0.075, 0.18) - ramp(0.35, 0.445) + ramp(0.575, 0.68) - ramp(0.85, 0.945)
  const load = ramp(0.015, 0.065) - ramp(0.455, 0.505)
  return {
    x: MathUtils.lerp(route.left, route.right, travel),
    y: route.y + 0.665 + lift * (2.24 + 0.064 * Math.sin(time * 3)),
    z: route.z,
    yaw: Math.PI * (0.5 + ramp(0.46, 0.57) - ramp(0.95, 1)),
    load,
    lift,
  }
}
