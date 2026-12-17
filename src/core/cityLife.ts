import { cityLife as cfg, scenery, worldgen, roadTraffic } from './config.ts'
import { district, boulevard, lineAt, linePhase } from './rail.ts'
import { fraction, hash } from './seed.ts'
import { touchesChannel } from './waterways.ts'
import { chunkSize } from './roads.ts'
import { booth, refuges, boothFront } from './refuges.ts'
import { frontage } from './frontage.ts'
import type { World } from './world.ts'
import type { Lane, Network } from './lanes.ts'
import type { Kind } from './motor.ts'

export function validateLife(c = cfg) {
  const { activity, ...numbers } = c
  if (
    !Object.values(numbers).every((n) => Number.isFinite(n) && n >= 0) ||
    c.start_hour >= 24 ||
    !(c.office_close < c.shift_start && c.shift_start < c.shift_end && c.shift_end < 1) ||
    !c.night_hours ||
    c.night_hours > 24 ||
    ![c.pair_fraction, c.incident_fraction, c.driver_variation].every((n) => n < 1) ||
    ![c.memory_size, c.route_budget, c.queue_slots, c.bus_capacity, c.shuttle_capacity].every(
      (n) => Number.isInteger(n) && n >= 1 && n <= 4096,
    ) ||
    c.queue_slots > Math.floor(roadTraffic.platform_radius) ||
    c.obstruction_seconds < roadTraffic.headway_seconds ||
    c.cycle_pass_m < 1 ||
    c.cycle_pass_m > worldgen.roads.sidewalk_width / 2 ||
    c.route_budget < 3 ||
    !c.exchange_seconds ||
    c.exchange_seconds * 2 + 2 * scenery.fleet.door_seconds > roadTraffic.dwell_seconds ||
    !c.patience_intervals ||
    !c.companion_gap_m ||
    !c.parking_seconds ||
    !c.visit_seconds ||
    !c.delivery_seconds ||
    !c.conversation_seconds ||
    c.conversation_fraction > 1 ||
    c.driver_walk_m < worldgen.roads.sidewalk_width ||
    c.driver_walk_m > worldgen.roads.minor_spacing ||
    !c.incident_seconds ||
    !Object.keys(cfg.activity).every((key) => {
      const values = activity[key as Area]
      return values?.length === 6 && values.every((n) => n > 0 && n <= 2)
    })
  )
    throw RangeError('Invalid city activity, capacity or journey settings')
}
validateLife()
export type Area = keyof typeof cfg.activity
export const night = (time: number) => (time / scenery.blocks.night_cycle_seconds) % 1
export function neighbourhood(x: number, z: number): Area {
  const d = district(x, z)
  const group = hash(worldgen.seed, Math.floor(x / boulevard), Math.floor(z / boulevard), 823) % 3
  if (touchesChannel(x, z, x, z, roadTraffic.quay_range_m)) return group === 1 ? 'depot' : 'quay'
  if (d === 1) return 'rail'
  if (d === 0) return group === 0 ? 'clubs' : group === 1 ? 'office' : 'market'
  return 'court'
}
// District demand is evaluated on demand even beyond the streamed graph.
export function activity(area: Area, time: number) {
  const a = cfg.activity[area],
    f = night(time) * a.length,
    i = Math.floor(f)
  return a[i] + (a[(i + 1) % a.length] - a[i]) * (f - i)
}
export function trainPulse(x: number, z: number, time: number) {
  const { train_speed: s, train_interval: t } = scenery.blocks
  const period = s * t
  const along = (((time * s + lineAt(x) * linePhase - z) % period) + period) % period
  return Math.max(0, 1 - along / (period / 3))
}
export type Venue = 'home' | 'shop' | 'work' | 'street'
export function address(
  world: World | undefined,
  x: number,
  z: number,
  face: number,
): { venue: Venue; closure?: number; approachX?: number; door?: { x: number; z: number } } {
  const { sidewalk_width: reach } = worldgen.roads
  const X = x + Math.sin(face) * reach,
    Z = z + Math.cos(face) * reach
  const side = Math.abs(Math.sin(face)) > 0.5
  const sign = (side ? X > x : Z > z) ? -1 : 1
  const index = (side ? 0 : 2) + Number(sign < 0)
  const cell = world?.cells.get(Math.floor(X / chunkSize) + ',' + Math.floor(Z / chunkSize))
  if (!cell) return { venue: 'street' }
  for (const b of cell.blocks) {
    const { min, max } = b.box
    if (min.y || X < min.x || X > max.x || Z < min.z || Z > max.z) continue
    const plan = frontage(b)
    if (index === plan.service) return { venue: 'street' }
    const width = side ? max.z - min.z : max.x - min.x
    const bays = Math.max(1, Math.round(width / scenery.shops.bay_width))
    const u = (side ? z - min.z : x - min.x) / width
    const k = Math.min(bays - 1, Math.floor((sign * (side ? -1 : 1) > 0 ? u : 1 - u) * bays))
    const { tile, closure } = shopBay(shopCode(b.seed, index), k)
    const retail = width >= scenery.shops.min_retail_width && b.seed % 5 !== 0 && width / bays >= 5
    // Keep the portal between the bay dividers, on the actual ground wall.
    const low = (side ? min.z : min.x) + (Math.min(bays - 1, Math.floor(u * bays)) * width) / bays
    // Approach the door through the aisle between the two café tables.
    const center = (min.x + max.x) / 2
    const aisle =
      index === 2 &&
      boothFront(width, b.seed) &&
      Math.abs(x - center) < booth.halfWidth + 1.2 &&
      refuges(cell).some((r) => !r.roof && r.seed === b.seed && r.center.x === center)
    const along = aisle
      ? center
      : Math.max(low + 1.2, Math.min(low + width / bays - 1.2, side ? z : x))
    const door =
      width / bays < 3
        ? undefined
        : side
          ? { x: sign < 0 ? min.x : max.x, z: along }
          : { x: along, z: sign < 0 ? min.z : max.z }
    const approachX = aisle ? center : undefined
    if (plan.apartments) return { venue: 'home', door, approachX }
    return retail && (tile <= 2 || tile === 4)
      ? { venue: 'shop', closure, door, approachX }
      : { venue: 'work', door, approachX }
  }
  return { venue: 'street' }
}
export const shopCode = (seed: number, face: number) =>
  ((seed >>> 6) ^ Math.imul(face, 2654435761)) >>> 0
export function shopBay(code: number, k: number) {
  const tile = ((code >>> 8) + k * (3 + 2 * (code % 2))) % 8
  return { tile, closure: tile === 1 ? -1 : (code % 97) + 97 * k }
}

// Search forward through legal links. Score only reachable destinations,
// retaining world keys so a graph rebuild cannot invalidate a journey.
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
    rank = -1,
    dispatched = false
  for (let i = 0; i < frontier.length && i < cfg.route_budget; i++) {
    const lane = frontier[i]
    if (lane !== start && lane.key === bypass?.destination) {
      best = lane
      break
    }
    const requested = (kind === 'taxi' || kind === 'rescue') && lane !== start && stop(lane)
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
          ((kind === 'taxi' || kind === 'rescue' ? requested : stop(lane))
            ? kind === 'taxi'
              ? 4 + rain * 4
              : 3
            : 1)) /
        (1 + delays[i])
      // A confirmed fare or incident outranks speculative district demand.
      if ((requested && !dispatched) || (requested === dispatched && score > rank)) {
        dispatched = requested
        best = lane
        rank = score
      }
    }
    const exits = net.exits(lane, kind === 'freight')
    for (const next of exits) {
      if (bypass && (next.key === bypass.blocked || (lane === start && queue(next) > 0))) continue
      // On short approaches a turning queue can block both intersections.
      if (
        !bypass &&
        lane.major &&
        lane.length < roadTraffic.fleet.bus[0] + roadTraffic.gap &&
        next.d !== lane.d &&
        exits[0].d === lane.d
      )
        continue
      if (next.key === start.key || parent.has(next.key)) continue
      parent.set(next.key, lane)
      delays.push(delays[i] + queue(next) + (next.d === lane.d ? 0 : 1 - roadTraffic.turn_chance))
      frontier.push(next)
      depth.push(depth[i] + 1)
    }
  }
  const path: string[] = []
  for (let p = best; p !== start; p = parent.get(p.key)!) path.push(p.key)
  return path
}
