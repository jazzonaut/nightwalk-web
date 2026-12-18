import { MathUtils, Vector3 as V } from 'three'
import { scenery, worldgen } from '../core/config.ts'
import { localLinks } from '../core/streetPlan.ts'
import { chunkSize, roadsBetween } from '../core/roads.ts'
import { hash, fraction } from '../core/seed.ts'
import type { World } from '../core/world.ts'
import type { Block } from '../core/buildings.ts'
import { footways, clear, type Cell } from '../core/reservations.ts'
import { ceiling } from '../core/motorways.ts'
import { district } from './districts.ts'
import { crossings, sidewalkTop, type Walk } from '../core/crosswalks.ts'
export { walkAt, type Walk } from '../core/crosswalks.ts'
const { roads } = worldgen
export type Route = { left: number; right: number; y: number; z: number; offset: number }
export type Places = { gardens: V[]; shelters: V[]; waiting: V[]; walks: Walk[]; routes: Route[] }

export function shelterAt(x: number, z: number, X: number, Z: number, cell: Cell) {
  return x % chunkSize !== 0 &&
    X - x >= 10 &&
    Z - z >= 18 &&
    cell.chunkSeed % 3 === 2 &&
    clear(
      footways(cell),
      x + 1.9,
      (z + Z) / 2,
      0.64 * scenery.model_scale.shelter,
      0.89 * scenery.model_scale.shelter,
    ) &&
    ceiling(cell.corridor, x, z, x + 4, Z) > 4
    ? new V(x + 1.9, sidewalkTop, (z + Z) / 2)
    : undefined
}

// Only match the first solid frontage on either side of a secondary road.
// Clipping the search to the road setback rules out recessed internal walls.
function deliveryRoutes(blocks: Block[], x: number, half: number) {
  const setback = half + roads.sidewalk_width
  const left = blocks.filter((b) => Math.abs(b.box.max.x - (x - setback)) < 0.05)
  const right = blocks.filter((b) => Math.abs(b.box.min.x - (x + setback)) < 0.05)
  const routes: Route[] = []
  for (const a of left)
    for (const b of right) {
      const front = Math.max(a.box.min.z, b.box.min.z)
      const back = Math.min(a.box.max.z, b.box.max.z)
      if (back - front < 9) continue
      const seed = hash(a.seed, b.seed, 711)
      if (fraction(seed, 29) >= scenery.blocks.delivery_chance) continue
      const z = (front + back) * 0.5
      const height = Math.min(a.box.max.y, b.box.max.y)
      // Prefer the original floor. A new setback or sign can leave a lower
      // pair of windows clear even when the preferred landing no longer fits.
      const { ground_floor_height, floor_height } = worldgen.facades
      let y = ground_floor_height + floor_height * (3 + (seed % 4))
      const lowest = ground_floor_height + floor_height * 3
      while (
        y >= lowest &&
        (height < y + 4 ||
          [a, b].some((block) =>
            block.panels?.some(
              (p) => Math.abs(p.z - z) < p.w / 2 + 2 && Math.abs(p.y - y) < p.h / 2 + 3,
            ),
          ))
      )
        y -= floor_height
      if (y < lowest) continue
      routes.push({
        left: a.box.max.x + 2.55,
        right: b.box.min.x - 2.55,
        y,
        z,
        offset: fraction(seed, 460),
      })
    }
  return routes
}

export function places(world: World, eye: V, radius: number): Places {
  const out: Places = { gardens: [], shelters: [], waiting: [], walks: [], routes: [] }
  const blocks: Block[] = []
  for (const cell of world.cells.values()) {
    if (
      Math.abs(cell.i * chunkSize - eye.x) > radius + chunkSize ||
      Math.abs(cell.j * chunkSize - eye.z) > radius + chunkSize
    )
      continue
    for (const [x, z, X, Z] of cell.plots) {
      const shelter = shelterAt(x, z, X, Z, cell)
      if (shelter) {
        out.shelters.push(shelter)
        if (fraction(hash(x, z), 356) < scenery.street.pedestrian_chance) out.waiting.push(shelter)
      }
    }
    for (const [i, block] of cell.blocks.entries()) {
      const { min, max } = block.box
      if (min.y === 0) blocks.push(block)
      if (cell.blocks[i + 1]?.id === block.id || max.x - min.x < 14 || max.z - min.z < 14) continue
      const x = (min.x + max.x) / 2,
        z = min.z + 2.15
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
  const xs = roadsBetween(eye.x - radius, eye.x + radius)
  for (const rx of xs) {
    if (rx.half === roads.minor_width / 2)
      out.routes.push(...deliveryRoutes(blocks, rx.position, rx.half))
  }
  out.walks.push(...crossings(eye, radius))
  return out
}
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
