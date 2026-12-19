// City demand and schedules: the day-night clock, district activity levels,
// train surges, shop and home addresses along the pavement, and the seeded
// destination search that drives vehicles through the lane graph.

import { trainProgress } from './rail.ts'
import { cityLife, scenery, worldgen, roadTraffic } from './config.ts'
import { frontage } from './frontage.ts'
import type { Lane, Network } from './lanes.ts'
import type { Kind } from './motor.ts'
import { quarter } from './places.ts'
import { district, boulevardSpacing, lineAt, linePhase } from './rail.ts'
import { booth, refuges, boothFront } from './refuges.ts'
import { chunkSize } from './roads.ts'
import { fraction, hash } from './seed.ts'
import { touchesChannel } from './waterways.ts'
import type { World } from './world.ts'

/** Throw a RangeError unless the city life settings are consistent. */
export function validateLife(settings = cityLife) {
  const { activity, ...numbers } = settings
  if (
    !Object.values(numbers).every((n) => Number.isFinite(n) && n >= 0) ||
    settings.start_hour >= 24 ||
    !(
      settings.office_close < settings.shift_start &&
      settings.shift_start < settings.shift_end &&
      settings.shift_end < 1
    ) ||
    !settings.night_hours ||
    settings.night_hours > 24 ||
    ![settings.pair_fraction, settings.incident_fraction, settings.driver_variation].every(
      (n) => n < 1,
    ) ||
    ![
      settings.memory_size,
      settings.route_budget,
      settings.queue_slots,
      settings.bus_capacity,
      settings.shuttle_capacity,
    ].every((n) => Number.isInteger(n) && n >= 1 && n <= 4096) ||
    settings.queue_slots > Math.floor(roadTraffic.platform_radius) ||
    settings.obstruction_seconds < roadTraffic.headway_seconds ||
    settings.cycle_pass_m < 1 ||
    settings.cycle_pass_m > worldgen.roads.sidewalk_width / 2 ||
    settings.route_budget < 3 ||
    !settings.exchange_seconds ||
    settings.exchange_seconds * 2 + 2 * scenery.fleet.door_seconds > roadTraffic.dwell_seconds ||
    !settings.patience_intervals ||
    !settings.companion_gap_m ||
    !settings.parking_seconds ||
    !settings.visit_seconds ||
    !settings.delivery_seconds ||
    !settings.conversation_seconds ||
    settings.conversation_fraction > 1 ||
    settings.driver_walk_m < worldgen.roads.sidewalk_width ||
    settings.driver_walk_m > worldgen.roads.minor_spacing ||
    !settings.incident_seconds ||
    // Each area needs six activity levels through the day, in (0, 2].
    !Object.keys(cityLife.activity).every((key) => {
      const values = activity[key as Area]
      return values?.length === 6 && values.every((n) => n > 0 && n <= 2)
    })
  )
    throw RangeError('Invalid city activity, capacity or journey settings')
}

validateLife()

/** A kind of neighbourhood with its own daily activity curve. */
export type Area = keyof typeof cityLife.activity

/** Fraction of the day-night cycle at `time` seconds, in [0, 1). */
export const dayPhase = (time: number) => (time / scenery.blocks.night_cycle_seconds) % 1

// Quarter order matches places.ts. Waterside access and stations still
// take priority over local destinations on their own streets.
const quarterDemand: Area[] = [
  'office',
  'market',
  'depot',
  'court',
  'clubs',
  'rail',
  'office',
  'quay',
]

/** The area whose activity curve governs footfall at (x, z). */
export function pedestrianArea(x: number, z: number): Area {
  const zone = district(x, z)
  const demand = quarterDemand[quarter(x, z)]
  if (touchesChannel(x, z, x, z, roadTraffic.quay_range_m))
    return demand === 'depot' ? 'depot' : 'quay'
  if (zone === 1) return 'rail'
  if (zone === 0 || demand === 'clubs' || demand === 'depot') return demand
  return 'court'
}

/** The area that governs vehicle demand at (x, z). Kept independent of changes to footfall. */
export function neighbourhood(x: number, z: number): Area {
  const zone = district(x, z)
  const group =
    hash(worldgen.seed, Math.floor(x / boulevardSpacing), Math.floor(z / boulevardSpacing), 823) % 3
  if (touchesChannel(x, z, x, z, roadTraffic.quay_range_m)) return group === 1 ? 'depot' : 'quay'
  if (zone === 1) return 'rail'
  if (zone === 0) return group === 0 ? 'clubs' : group === 1 ? 'office' : 'market'
  return 'court'
}

/**
 * Activity multiplier for `area` at `time` seconds, linearly interpolated
 * around the daily cycle. Evaluated on demand, even beyond the streamed graph.
 */
export function activity(area: Area, time: number) {
  const levels = cityLife.activity[area],
    position = dayPhase(time) * levels.length,
    index = Math.floor(position)
  return levels[index] + (levels[(index + 1) % levels.length] - levels[index]) * (position - index)
}

/**
 * Surge of passengers near the elevated line at (x, z) and `time` seconds.
 * Peaks at 1 as a train passes and decays to 0 over a third of the headway.
 */
export function trainPulse(x: number, z: number, time: number) {
  const { train_speed: speed, train_interval: interval } = scenery.blocks
  const period = speed * interval
  const along = (((trainProgress(time) + lineAt(x) * linePhase - z) % period) + period) % period
  return Math.max(0, 1 - along / (period / 3))
}

// Rows of shops.webp in the same order as shopfront(). Non-retail
// shutters, vending banks and loading gates retain the parcel's use.
const tenants = [
  'ramen',
  'repair',
  'records',
  undefined,
  'pharmacy',
  undefined,
  'hotel',
  undefined,
] as const

/**
 * A ground-floor door, in world metres. `bay` gives the shop's extent along
 * its own local X axis, which runs opposite to the lettering outside.
 */
export type Entrance = {
  x: number
  z: number
  tenant?: (typeof tenants)[number]
  bay?: { left: number; right: number }
}

/** What lies behind a stretch of pavement. */
export type Venue = 'home' | 'shop' | 'work' | 'street'

/**
 * Find the building frontage facing a pavement spot at (x, z) whose visitor
 * faces `face` radians. Returns the venue, its shop closing code, a door if
 * the bay is wide enough, and an optional approach X for a café aisle.
 */
export function address(
  world: World | undefined,
  x: number,
  z: number,
  face: number,
): { venue: Venue; closure?: number; approachX?: number; door?: Entrance } {
  const { sidewalk_width: reach } = worldgen.roads
  const probeX = x + Math.sin(face) * reach,
    probeZ = z + Math.cos(face) * reach
  // `facesX` is true for an east or west wall. `sign` is -1 for the low side.
  const facesX = Math.abs(Math.sin(face)) > 0.5
  const sign = (facesX ? probeX > x : probeZ > z) ? -1 : 1
  // Wall index in frontage() order: east, west, south, north.
  const wall = (facesX ? 0 : 2) + Number(sign < 0)
  const cell = world?.cells.get(
    Math.floor(probeX / chunkSize) + ',' + Math.floor(probeZ / chunkSize),
  )
  if (!cell) return { venue: 'street' }
  for (const block of cell.blocks) {
    const { min, max } = block.box
    if (min.y || probeX < min.x || probeX > max.x || probeZ < min.z || probeZ > max.z) continue
    const plan = frontage(block)
    if (wall === plan.service) return { venue: 'street' }
    const width = facesX ? max.z - min.z : max.x - min.x
    const bays = Math.max(1, Math.round(width / scenery.shops.bay_width))
    const u = (facesX ? z - min.z : x - min.x) / width
    // Keep the portal between the bay dividers, on the actual ground wall.
    const low = (facesX ? min.z : min.x) + (Math.min(bays - 1, Math.floor(u * bays)) * width) / bays
    // Approach the door through the aisle between the two café tables.
    const center = (min.x + max.x) / 2
    const aisle =
      wall === 2 &&
      boothFront(width, block.seed) &&
      Math.abs(x - center) < booth.halfWidth + 1.2 &&
      refuges(cell).some((r) => !r.roof && r.seed === block.seed && r.center.x === center)
    const along = aisle
      ? center
      : Math.max(low + 1.2, Math.min(low + width / bays - 1.2, facesX ? z : x))
    // Read the final door position, including the shift to a café aisle.
    // Upper-floor apartments can sit over any of the ground-floor tenants.
    const offset = along - (facesX ? min.z : min.x)
    const oriented = sign * (facesX ? -1 : 1) > 0 ? offset : width - offset
    const bayIndex = Math.min(bays - 1, Math.floor((oriented * bays) / width))
    const { tile, closure } = shopBay(shopCode(block.seed, wall), bayIndex)
    const tenant =
      width >= scenery.shops.min_retail_width && block.seed % 5 !== 0 ? tenants[tile] : undefined
    // Local room X runs opposite to the lettering on the outside glass.
    const bay = tenant
      ? {
          left: oriented - ((bayIndex + 1) * width) / bays,
          right: oriented - (bayIndex * width) / bays,
        }
      : undefined
    const door =
      width / bays < 3
        ? undefined
        : facesX
          ? { x: sign < 0 ? min.x : max.x, z: along, tenant, bay }
          : { x: along, z: sign < 0 ? min.z : max.z, tenant, bay }
    const approachX = aisle ? center : undefined
    if (tenant)
      return { venue: 'shop', closure: tenant === 'hotel' ? -1 : closure, door, approachX }
    return { venue: plan.apartments ? 'home' : 'work', door, approachX }
  }
  return { venue: 'street' }
}

/** Seed for the shopfronts on wall `face` of a building with `seed`. */
export const shopCode = (seed: number, face: number) =>
  ((seed >>> 6) ^ Math.imul(face, 2654435761)) >>> 0

/**
 * Shop sign tile in [0, 8) and closing code for bay `bay` of a frontage.
 * A closure of -1 never closes.
 */
export function shopBay(code: number, bay: number) {
  const tile = ((code >>> 8) + bay * (3 + 2 * (code % 2))) % 8
  return { tile, closure: tile === 1 ? -1 : (code % 97) + 97 * bay }
}

/**
 * Choose a destination by a bounded breadth-first search through legal
 * lane exits from `start`, and return the lane keys to reach it in reverse
 * order. Only reachable lanes are scored, by district demand, `kind`
 * affinity, `stop` requests and accumulated `queue` delay. Keys are world
 * coordinates, so a graph rebuild cannot invalidate a journey. `bypass`
 * avoids a blocked lane, optionally heading for a known destination.
 */
export function drivePlan(
  net: Network,
  start: Lane,
  kind: Kind,
  seed: number,
  time: number,
  rain: number,
  stop: (l: Lane) => boolean,
  queue: (l: Lane) => number = () => 0,
  bypass?: { blocked: string; destination?: string },
) {
  const delays = [0],
    frontier = [start],
    parent = new Map<string, Lane>(),
    depth = [0]
  let best = start,
    bestScore = -1,
    dispatched = false
  const onCall = kind === 'taxi' || kind === 'rescue'
  for (let i = 0; i < frontier.length && i < cityLife.route_budget; i++) {
    const lane = frontier[i]
    if (lane !== start && lane.key === bypass?.destination) {
      best = lane
      break
    }
    const requested = onCall && lane !== start && stop(lane)
    if (depth[i] >= 2 || requested) {
      const area = neighbourhood(lane.a.x, lane.a.z)
      const freight = kind === 'freight' || kind === 'van'
      const affinity = freight
        ? area === 'depot' || area === 'quay' || area === 'market'
        : kind === 'taxi'
          ? area === 'rail' || area === 'clubs'
          : area === 'court'
      const score =
        (fraction(hash(seed, lane.seed), 374) *
          activity(area, time) *
          (affinity ? 2 : 1) *
          ((onCall ? requested : stop(lane)) ? (kind === 'taxi' ? 4 + rain * 4 : 3) : 1)) /
        (1 + delays[i])
      // A confirmed fare or incident outranks speculative district demand.
      if ((requested && !dispatched) || (requested === dispatched && score > bestScore)) {
        dispatched = requested
        best = lane
        bestScore = score
      }
    }
    const exits = net.exits(lane, kind === 'freight' || kind === 'monster')
    for (const next of exits) {
      if (bypass && (next.key === bypass.blocked || (lane === start && queue(next) > 0))) continue
      // On short approaches a turning queue can block both intersections.
      if (
        !bypass &&
        lane.major &&
        lane.length < roadTraffic.fleet.bus[0] + roadTraffic.gap &&
        next.direction !== lane.direction &&
        exits[0].direction === lane.direction
      )
        continue
      if (next.key === start.key || parent.has(next.key)) continue
      parent.set(next.key, lane)
      delays.push(
        delays[i] +
          queue(next) +
          (next.direction === lane.direction ? 0 : 1 - roadTraffic.turn_chance),
      )
      frontier.push(next)
      depth.push(depth[i] + 1)
    }
  }
  const path: string[] = []
  for (let lane = best; lane !== start; lane = parent.get(lane.key)!) path.push(lane.key)
  return path
}
