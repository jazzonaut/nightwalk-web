import { quarter } from './places.ts'
import type { Block } from './buildings.ts'
import { worldgen, scenery } from './config.ts'
import { touchesChannel } from './waterways.ts'
import { nearestRoad } from './roads.ts'
import { fraction } from './seed.ts'
import { district } from './rail.ts'

// Same face indices as shopfront(): +X, -X, +Z, -Z. A tower's upper
// setbacks inherit the use and street orientation of the ground parcel.
export type Frontage = {
  quarter: number
  area: number
  front: number
  service: number
  streetMask: number
  apartments: boolean
}
const plans = new WeakMap<Block, Frontage>()
export function frontage(ground: Block): Frontage {
  const cached = plans.get(ground)
  if (cached) return cached
  const { min, max } = ground.box
  const area = district((min.x + max.x) / 2, (min.z + max.z) / 2)
  const edges = [max.x, min.x, max.z, min.z]
  const widths = [max.z - min.z, max.x - min.x]
  let front = 0,
    streetMask = 0,
    best = -Infinity
  for (const [index, edge] of edges.entries()) {
    const road = nearestRoad(edge)
    const outward = (road.position - edge) * (index % 2 ? -1 : 1)
    const street = outward > 0 && outward <= road.half + worldgen.roads.sidewalk_width + 0.001
    // Lots on a river are cut back from the bank independently of the roads.
    // Test the full elevation so a bend at either corner still protects the quay.
    const quay =
      index >= 2 &&
      touchesChannel(
        min.x,
        edge,
        max.x,
        edge,
        worldgen.waterways.quay_width + worldgen.roads.sidewalk_width + 0.001,
      )
    if (street || quay) streetMask |= 1 << index
    // Prefer the larger street at a corner, then the wider elevation.
    const width = widths[index >> 1]
    const score =
      (quay ? worldgen.waterways.quay_width : street ? road.half : 0) + width / (width + 1)
    if (score > best) {
      front = index
      best = score
    }
  }
  // Prefer the back lane. Never put exposed plant on a public corner.
  const service = [front ^ 1, front ^ 2, front ^ 3].find((i) => !(streetMask & (1 << i))) ?? -1
  const roll = fraction(ground.seed, 0x42b1)
  const plan = {
    quarter: quarter((min.x + max.x) / 2, (min.z + max.z) / 2),
    area,
    front,
    service,
    streetMask,
    get apartments() {
      const f = scenery.facades
      return roll < (area === 0 ? f.market_housing : area === 1 ? f.rail_housing : f.court_housing)
    },
  }
  plans.set(ground, plan)
  return plan
}
