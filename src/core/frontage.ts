// Which side of a ground-floor parcel faces the street, which faces the service lane, and
// whether the building houses apartments.

import type { Block } from './buildings.ts'
import { scenery, worldgen } from './config.ts'
import { quarter } from './places.ts'
import { district } from './rail.ts'
import { nearestRoad, nextRoad } from './roads.ts'
import { fraction, hash } from './seed.ts'
import { touchesChannel } from './waterways.ts'

/**
 * Street plan of a parcel. Face indices match shopfront(): 0 +X, 1 -X, 2 +Z, 3 -Z. `front`
 * is the main face, `service` the plant face (-1 when every face is public) and `streetMask`
 * has bit n set when face n meets a street or quay. `quarter` indexes `quarters` and `area`
 * is the rail district. A tower's upper setbacks inherit the use and street orientation of
 * the ground parcel.
 */
export type Frontage = {
  /** Shared by all lots between the same intersections, even across streamed cells. */
  streetBlock: number
  /** Public faces on arterial roads, using the streetMask convention. */
  boulevardMask: number
  quarter: number
  area: number
  front: number
  service: number
  streetMask: number
  apartments: boolean
}

const plans = new WeakMap<Block, Frontage>()

/** The cached street plan of a ground-floor block. */
export function frontage(ground: Block): Frontage {
  const cached = plans.get(ground)
  if (cached) return cached
  const { min, max } = ground.box
  const area = district((min.x + max.x) / 2, (min.z + max.z) / 2)
  const edges = [max.x, min.x, max.z, min.z]
  const widths = [max.z - min.z, max.x - min.x]
  let front = 0,
    streetMask = 0,
    boulevardMask = 0,
    best = -Infinity
  for (const [index, edge] of edges.entries()) {
    const road = nearestRoad(edge)
    const outward = (road.position - edge) * (index % 2 ? -1 : 1)
    const street = outward > 0 && outward <= road.half + worldgen.roads.sidewalk_width + 0.001
    if (street && road.half === worldgen.roads.major_width / 2) boulevardMask |= 1 << index
    // Lots on a river are cut back from the bank independently of the roads. Test the full
    // elevation so a bend at either corner still protects the quay.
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
  const service =
    [front ^ 1, front ^ 2, front ^ 3].find((face) => !(streetMask & (1 << face))) ?? -1
  const roll = fraction(ground.seed, 0x42b1)
  // Match shapeTower's west/north key. Sample the quarter once at the
  // block centre so a district boundary follows streets, never a party wall.
  const x = (min.x + max.x) / 2,
    z = (min.z + max.z) / 2
  const west = nextRoad(x, -1),
    north = nextRoad(z, -1)
  const plan = {
    streetBlock: hash(worldgen.seed, west, north),
    boulevardMask,
    quarter: quarter((west + nextRoad(x, 1)) / 2, (north + nextRoad(z, 1)) / 2),
    area,
    front,
    service,
    streetMask,
    // Read live so the scenery editor's housing fractions apply immediately.
    get apartments() {
      const facades = scenery.facades
      return (
        roll <
        (area === 0
          ? facades.market_housing
          : area === 1
            ? facades.rail_housing
            : facades.court_housing)
      )
    },
  }
  plans.set(ground, plan)
  return plan
}
