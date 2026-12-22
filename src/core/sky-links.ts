// Through service follows the empty air column above a non-rail boulevard.
import { scenery, worldgen } from './config.ts'
import { courtAt, courtKit, type Court } from './sky-courts.ts'
import { hash } from './seed.ts'
import type { PortLine } from './port-transit.ts'
import { boxContact, type Contact } from './viaduct.ts'
import { chunkSize } from './roads.ts'
const { sky_courts: cfg, roads, moonport } = worldgen
const span = roads.major_spacing
/** A north-south shuttle with two open ends on the garden level. */
export type SkyLink = {
  name: string
  seed: number
  z: number
  lines: [PortLine]
  north: Court
  south: Court
}

/** Garden berth faces outward at each end. Its centre is measured in world metres. */
export function berth(c: Court, side: number) {
  return c.z + side * (c.reach + courtKit.half)
}
const cache = new WeakMap<Court, WeakMap<Court, SkyLink>>()
function connect(north: Court, south: Court) {
  let routes = cache.get(north)
  if (!routes) {
    routes = new WeakMap()
    cache.set(north, routes)
  }
  const known = routes.get(south)
  if (known) return known
  const seed = hash(north.seed, south.seed, 310)
  const length = 2 * moonport.car_length_m
  const z = berth(north, 1) + length / 2
  const run = berth(south, -1) - length / 2 - z
  const rise = south.upper - north.upper
  // The derivative of the cubic timetable peaks at 1.5. Bound both
  // cruise speed and climb rate when neighbours choose different storeys.
  const ride = Math.ceil(
    Math.max(
      moonport.ride_s,
      (1.5 * run) / cfg.liner_speed_mps,
      (1.5 * Math.abs(rise)) / cfg.liner_climb_mps,
    ),
  )
  const line: PortLine = {
    kind: 'Sky liner',
    x: north.x + courtKit.walk,
    y: north.upper,
    z,
    run,
    rise,
    width: courtKit.lane,
    length,
    ride,
    phase: seed % (ride + moonport.dwell_s),
    from: north.name + ' North',
    to: south.name + ' South',
  }
  const link: SkyLink = {
    name: 'S30',
    seed,
    z: z + run / 2,
    lines: [line],
    north,
    south,
  }
  routes.set(south, link)
  return link
}

/** Include the entire swept path, even if neither stop is streamed.
 * Search only the adjacent pairs on this column. The scan extends by the
 * maximum link length at each end and cannot join across an intermediate stop.
 */
export function skyLinksNear(x: number, z: number) {
  const links: SkyLink[] = []
  if (!cfg.enabled) return links
  const range = scenery.visibility.facade_end + chunkSize + courtKit.edge
  const first = Math.floor((z - range) / span),
    last = Math.floor((z + range) / span)
  for (
    let i = Math.ceil((x - range) / (2 * span));
    i <= Math.floor((x + range) / (2 * span));
    i++
  ) {
    let north: Court | undefined
    let index = first
    for (let j = first - 1; j >= first - cfg.liner_spans; j--) {
      north = courtAt(i, j)
      if (north) {
        index = j
        break
      }
    }
    for (let j = first; j <= last + cfg.liner_spans; j++) {
      const south = courtAt(i, j)
      if (!south) continue
      if (north && j - index <= cfg.liner_spans) links.push(connect(north, south))
      if (j > last) break
      north = south
      index = j
    }
  }
  return links
}

/** A terminal with no reachable neighbour keeps its safety rail. */
export function connection(links: readonly SkyLink[], c: Court, side: number) {
  for (const link of links) {
    const stop = side < 0 ? link.south : link.north
    if (stop.x === c.x && stop.z === c.z) return link
  }
}

/** Solid end stop where no regular flight is possible. Coordinates are in metres. */
export function berthRails(
  courts: readonly Court[],
  links: readonly SkyLink[],
  p: { x: number; y: number; z: number },
  close: Contact[],
) {
  for (const c of courts) {
    if (Math.abs(p.x - c.x - courtKit.walk) > courtKit.lane || Math.abs(p.y - c.upper) > 4) continue
    const side = p.z < c.z ? -1 : 1
    const z = berth(c, side)
    if (Math.abs(p.z - z) < 2 && !connection(links, c, side))
      close.push(boxContact(c.x + courtKit.walk, c.upper + 0.58, z, courtKit.lane, 1.16, 0.13))
  }
}
