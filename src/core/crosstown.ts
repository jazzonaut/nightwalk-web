// Westbound night coaches and clockwise local circuits on the avenue grid.
import { roadTraffic, worldgen } from './config.ts'
import type { Lane, Network } from './lanes.ts'
import { touchesChannel } from './waterways.ts'
import { hash, Rng } from './seed.ts'

const block = worldgen.roads.major_spacing

/** Bus routes in order on the fleet's destination board. */
export const coaches = ['N07', 'M05', 'X09', 'C01'] as const

/** A single route remains attached to the vehicle across turns. */
export type Coach = (typeof coaches)[number]

/** The market local, limited-stop express and clockwise loop repeat every three avenues. */
export function westLine(z: number) {
  return coaches[1 + ((((z / block) % 3) + 3) % 3)]
}

/** Reserve independent dry kerbs. A loop must have two stops within its block. */
export function reserveWest(
  network: Network,
  x: number,
  z: number,
  reserved?: (lane: Lane) => boolean,
) {
  const line = westLine(z)
  if (line === 'X09' && x % (2 * block) !== 0) return
  const candidates: Lane[] = []
  let node = network.node(x + block, z)
  while (node.x > x) {
    const lane = network.lane(node, 2)
    if (!lane) return
    if (
      lane.length >= roadTraffic.minimum_bay_length &&
      !reserved?.(lane) &&
      new Rng(hash(lane.seed, 528)).double() > roadTraffic.parking_chance &&
      new Rng(hash(lane.seed, 141)).double() >= roadTraffic.service_chance
    ) {
      const p = lane.point(lane.length / 2)
      if (!touchesChannel(p.x - lane.width, p.z - lane.width, p.x + lane.width, p.z + lane.width))
        candidates.push(lane)
    }
    node = lane.b
  }
  if (line === 'C01') {
    if (candidates.length < 2 || touchesChannel(x, z - block, x + block, z)) return
    candidates.at(-1)!.coach = line
  }
  if (candidates.length) candidates[0].coach = line
}

/** Clockwise distance along a complete one-block loop, in metres from its NW corner. */
export function loopDistance(x: number, z: number, direction: number, west: number, north: number) {
  return [x - west, block + z - north, 3 * block - (x - west), 4 * block - (z - north)][direction]
}
