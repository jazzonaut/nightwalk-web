// Coach routes, dry kerb pairs and local circuits on the avenue grid.
import { access } from './neighbourhoods.ts'
import { lineAt, trainSpacing } from './rail.ts'
import { railLanding, stationCenter } from './night-lines.ts'
import { roadTraffic, worldgen } from './config.ts'
import type { Lane, Network } from './lanes.ts'
import { channelKind, touchesChannel } from './waterways.ts'

const block = worldgen.roads.major_spacing

/** Bus routes in order on the fleet's destination board. */
export const coaches = ['N07', 'M05', 'X09', 'C01'] as const

/** A single route remains attached to the vehicle across turns. */
export type Coach = (typeof coaches)[number]

// An express can skip alternate spans only on a continuous cross-city road.
// Bound the southernmost canal bank and the northernmost river or branch bank,
// including the possible flare at canal junctions.
function expressRow(z: number) {
  const w = worldgen.waterways
  const row = Math.floor((z - w.first_center) / w.spacing)
  if (row % 2 === 0) return false
  const offset = z - (w.first_center + row * w.spacing)
  const buffer = w.bend + w.quay_width + worldgen.roads.major_width / 2
  const width = channelKind(row + 1) === 'river' ? w.river_width : w.branch_width
  return (
    offset > buffer + w.canal_width[1] / 2 + w.junction_flare &&
    w.spacing - offset > buffer + width[1] / 2
  )
}

type Pair = { east: Lane; west: Lane }
type Span = { links: Pair[]; bays: Pair[] }

// A stop needs two usable kerbs on the same road segment and an unbroken
// road to both major junctions. Parking and taxi allocation happen later.
function survey(
  network: Network,
  x: number,
  z: number,
  reserved?: (lane: Lane) => boolean,
): Span | undefined {
  const links: Pair[] = [],
    bays: Pair[] = []
  let node = network.node(x, z)
  while (node.x < x + block) {
    const east = network.lane(node, 0)
    if (!east) return
    const west = network.lane(east.b, 2)
    if (!west) return
    const pair = { east, west }
    links.push(pair)
    node = east.b
    if (east.length < roadTraffic.minimum_bay_length || reserved?.(east) || reserved?.(west))
      continue
    if (
      [east, west].every((l) => {
        const p = l.point(l.length / 2)
        return !touchesChannel(p.x - l.width, p.z - l.width, p.x + l.width, p.z + l.width)
      })
    )
      bays.push(pair)
  }
  return { links, bays }
}

// Walk from the bay to either junction, then to a square or a real entrance
// along the avenue. Avoid scoring a station through an intervening channel.
function walkCost(lane: Lane) {
  const mid = lane.point(lane.length / 2)
  let best = Infinity
  for (const n of [lane.a, lane.b]) {
    const approach = Math.hypot(n.x - mid.x, n.z - mid.z)
    const civic = access(n.x, n.z)
    if (civic) best = Math.min(best, approach + civic.distance)
    if (!lane.X || lineAt(n.x) !== n.x) continue
    const i = Math.round((n.z - stationCenter(n.x, 0)) / trainSpacing())
    const door = railLanding(n.x, stationCenter(n.x, i))?.p
    if (door && !touchesChannel(door.x, Math.min(n.z, door.z), door.x, Math.max(n.z, door.z)))
      best = Math.min(best, approach + Math.abs(n.z - door.z))
  }
  return best
}

/** Choose a dry pair on a north-south avenue, preferring short transfers to rail.
 * Keep the stop poles clear of the lift entrance. Distances are in metres.
 */
export function reserveAvenue(
  network: Network,
  x: number,
  z: number,
  reserved?: (lane: Lane) => boolean,
) {
  const i = Math.round((z + block / 2 - stationCenter(x, 0)) / trainSpacing())
  const door = lineAt(x) === x ? railLanding(x, stationCenter(x, i))?.p : undefined
  let node = network.node(x, z)
  let best: [Lane, Lane] | undefined,
    score = Infinity
  while (node.z < z + block) {
    const south = network.lane(node, 1)
    if (!south) return
    node = south.b
    const north = network.lane(node, 3)
    if (
      !north ||
      south.length < roadTraffic.minimum_bay_length ||
      reserved?.(north) ||
      reserved?.(south)
    )
      continue
    const mid = south.point(south.length / 2)
    if (
      [north, south].some((l) => {
        const p = l.point(l.length / 2)
        return touchesChannel(p.x - l.width, p.z - l.width, p.x + l.width, p.z + l.width)
      })
    )
      continue
    const transfer = door ? Math.abs(door.z - mid.z) : Infinity
    if (transfer < worldgen.roads.sidewalk_width) continue
    const cost = transfer <= block ? transfer - block : walkCost(south)
    if (!best || cost < score) {
      score = cost
      best = [south, north]
    }
  }
  if (best) best[0].coach = best[1].coach = 'N07'
}

/** Reserve a two-way feeder or limited-stop corridor for a signed avenue span in metres. */
export function reserveRegional(
  network: Network,
  x: number,
  z: number,
  reserved?: (lane: Lane) => boolean,
) {
  const span = survey(network, x, z, reserved)
  if (!span) return
  const express = expressRow(z)
  if (
    !express &&
    !survey(network, x - block, z, reserved)?.bays.length &&
    !survey(network, x + block, z, reserved)?.bays.length
  ) {
    // An isolated span is only useful as a loop with two distinct boarding points.
    if (
      span.bays.length >= 2 &&
      !touchesChannel(x, z - block, x + block, z) &&
      survey(network, x, z - block)
    ) {
      span.bays[0].west.coach = 'C01'
      span.bays.at(-1)!.west.coach = 'C01'
    }
    return
  }
  if (!express && !span.bays.length) return
  const line = express ? 'X09' : 'M05'
  for (const { east, west } of span.links) east.corridor = west.corridor = line
  // Keep the express stop on the east side of each rail avenue.
  if (express && lineAt(x) !== x) return
  let best: Pair | undefined,
    score = Infinity
  for (const pair of span.bays) {
    const cost = walkCost(pair.east)
    if (!best || cost < score) {
      best = pair
      score = cost
    }
  }
  if (best) best.east.coach = best.west.coach = line
}

/** Clockwise distance along a complete one-block loop, in metres from its NW corner. */
export function loopDistance(x: number, z: number, direction: number, west: number, north: number) {
  return [x - west, block + z - north, 3 * block - (x - west), 4 * block - (z - north)][direction]
}
