// Regional civic sites, land use and street roles. All addresses are signed world metres.
import { worldgen, roadTraffic } from './config.ts'
import { ceiling, motorwayCell } from './motorways.ts'
import { railLanding, stationCenter } from './night-lines.ts'
import { quarter, quarterSite, quarters, spaces } from './places.ts'
import { lineAt, trainSpacing } from './rail.ts'
import { chunkSize, roadsBetween, nearestRoad, nextRoad, type Road } from './roads.ts'
import { dryJunction, junction, east, west, north, south } from './street-plan.ts'
import { touchesChannel, bankDistance } from './waterways.ts'
import type { Lane } from './lanes.ts'

const { planner, roads, buildings } = worldgen
const avenue = roads.major_spacing

/** One square per eligible search tile. Keep the search and its neighbouring halo bounded. */
export function validateNeighbourhoods(settings = planner) {
  const { centre_spacing_avenues: n, centre_reach_m: reach, main_street_m: main } = settings
  if (
    !Number.isInteger(n) ||
    n < 2 ||
    settings.region_m % (avenue * n) !== 0 ||
    !(main > 0 && main < reach && reach <= avenue * n - avenue) ||
    ![settings.local_speed_fraction, settings.local_density_fraction].every((f) => f > 0 && f <= 1)
  )
    throw new RangeError('Invalid neighbourhood spacing, walking distance or street fractions')
}
validateNeighbourhoods()

/** Search tile width in metres. Major streets delimit every tile. */
export const neighbourhoodSize = planner.centre_spacing_avenues * avenue
/** Reserved square and its four bounding road centrelines in metres. */
export type Centre = {
  id: string
  x: number
  z: number
  left: number
  right: number
  top: number
  bottom: number
  station: boolean
  quarter: number
}
/** Dominant use of a whole street block. Mixed blocks include homes above retail. */
export type LandUse = 'square' | 'mixed' | 'housing' | 'employment' | 'workshops' | 'waterfront'
/** Shared assignment for the buildings and entrances around a block. */
export type BlockUse = { use: LandUse; centre?: Centre; distance?: number; quarter: number }
/** Movement and frontage roles, independent of carriageway width. */
export type StreetRole = 'arterial' | 'main' | 'collector' | 'local' | 'pedestrian'

type Catchment = { centre: Centre; distance: Map<string, number> }
const tiles = new Map<string, Catchment | undefined>()
const key = (x: number, z: number) => x + ',' + z
// Freeze the geography at startup. Live changes to train animation must not move buildings.
const period = trainSpacing()

function besideStation(left: number, top: number, bottom: number) {
  if (lineAt(left) !== left) return false
  const first = stationCenter(left, 0)
  const index = Math.round(((top + bottom) / 2 - first) / period)
  const p = railLanding(left, first + index * period, period)?.p
  return !!p && p.z >= top && p.z <= bottom
}

function clearSite(x: number, z: number, X: number, Z: number) {
  if (touchesChannel(x, z, X, Z)) return false
  for (let i = Math.floor(x / chunkSize); i <= Math.floor(X / chunkSize); i++)
    for (let j = Math.floor(z / chunkSize); j <= Math.floor(Z / chunkSize); j++)
      if (Number.isFinite(ceiling(motorwayCell(i, j), x, z, X, Z))) return false
  return true
}

// Prefer a real station entrance, then a block near the existing quarter seed.
// Require a full dry perimeter with a through avenue for the approach.
function chooseCentre(i: number, j: number) {
  const size = neighbourhoodSize
  const midX = (i + 0.5) * size,
    midZ = (j + 0.5) * size
  const focus = quarterSite(midX, midZ)
  const cols = roadsBetween(i * size, (i + 1) * size),
    rows = roadsBetween(j * size, (j + 1) * size)
  let best: Centre | undefined,
    score = Infinity
  for (let u = 1; u < cols.length; u++)
    for (let v = 1; v < rows.length; v++) {
      const a = cols[u - 1],
        b = cols[u],
        c = rows[v - 1],
        d = rows[v]
      if (![a, b, c, d].some((r) => r.position % avenue === 0)) continue
      const left = a.position,
        right = b.position,
        top = c.position,
        bottom = d.position
      const x0 = left + a.half,
        x1 = right - b.half,
        z0 = top + c.half,
        z1 = bottom - d.half
      if (Math.min(x1 - x0, z1 - z0) < buildings.square_min_span) continue
      const x = (x0 + x1) / 2,
        z = (z0 + z1) / 2
      const station = besideStation(left, top, bottom)
      const rank = Math.hypot(x - (midX + focus.x) / 2, z - (midZ + focus.z) / 2)
      if (best && (station === best.station ? rank >= score : !station)) continue
      if (
        (dryJunction(a, c) & (east | south)) !== (east | south) ||
        (dryJunction(b, d) & (west | north)) !== (west | north) ||
        !clearSite(x0, z0, x1, z1)
      )
        continue
      best = { id: key(left, top), x, z, left, right, top, bottom, station, quarter: quarter(x, z) }
      score = rank
    }
  return best
}

// Relax actual walking links from the four plaza corners. Closed car streets
// remain walkable. A canal can only be crossed on a surviving bridge.
function spread(centre: Centre) {
  const reach = planner.centre_reach_m
  const cols = roadsBetween(centre.left - reach, centre.right + reach)
  const rows = roadsBetween(centre.top - reach, centre.bottom + reach)
  const distance = new Map<string, number>()
  const queue: { u: number; v: number; cost: number }[] = []
  function offer(u: number, v: number, cost: number) {
    const id = key(cols[u].position, rows[v].position)
    if (cost > reach || cost >= (distance.get(id) ?? Infinity)) return
    distance.set(id, cost)
    queue.push({ u, v, cost })
  }
  for (const x of [centre.left, centre.right])
    for (const z of [centre.top, centre.bottom])
      offer(
        cols.findIndex((r) => r.position === x),
        rows.findIndex((r) => r.position === z),
        0,
      )
  for (const { u, v, cost } of queue) {
    const x = cols[u],
      z = rows[v]
    const mask = dryJunction(x, z)
    if (mask & east && cols[u + 1]) offer(u + 1, v, cost + cols[u + 1].position - x.position)
    if (mask & west && cols[u - 1]) offer(u - 1, v, cost + x.position - cols[u - 1].position)
    if (mask & south && rows[v + 1]) offer(u, v + 1, cost + rows[v + 1].position - z.position)
    if (mask & north && rows[v - 1]) offer(u, v - 1, cost + z.position - rows[v - 1].position)
  }
  return { centre, distance }
}

function catchment(i: number, j: number) {
  const id = key(i, j)
  if (!tiles.has(id)) {
    const centre = chooseCentre(i, j)
    if (tiles.size >= 256) tiles.delete(tiles.keys().next().value!)
    tiles.set(id, centre && spread(centre))
  }
  return tiles.get(id)
}

/** The chosen civic square for signed neighbourhood tile (i,j), if a dry site exists. */
export function centreAt(i: number, j: number) {
  return catchment(i, j)?.centre
}

/** Public space index shared by the plaza mesh, market contacts and diagnostic map. */
export function centreSpace(centre: Centre, marketFits: boolean) {
  const kind = quarters[centre.quarter]
  if (centre.station) return spaces.indexOf('Compass plaza')
  if (
    kind === 'Marina' &&
    bankDistance(centre.x, centre.z) < avenue * worldgen.places.waterfront_fraction
  )
    return spaces.indexOf('Quay promenade')
  if (kind === 'Museum Quarter') return spaces.indexOf('Sculpture walk')
  if (kind === 'West Gardens' || kind === 'Marina') return spaces.indexOf('Winter garden')
  if (kind === 'Foundry') return spaces.indexOf('Crane yard')
  if (kind === 'Exchange') return spaces.indexOf('Cascade fountain')
  return spaces.indexOf(marketFits ? 'Lantern market' : 'Compass plaza')
}

type Access = { centre: Centre; distance: number }
const accessCache = new Map<string, Access | undefined>()
/** Nearest civic square by walking distance at an exact road junction in metres. */
export function access(x: number, z: number) {
  const id = key(x, z)
  if (accessCache.has(id)) return accessCache.get(id)
  const reach = planner.centre_reach_m
  let best: Access | undefined
  for (
    let i = Math.ceil((x - reach) / neighbourhoodSize) - 1;
    i <= Math.floor((x + reach) / neighbourhoodSize);
    i++
  )
    for (
      let j = Math.ceil((z - reach) / neighbourhoodSize) - 1;
      j <= Math.floor((z + reach) / neighbourhoodSize);
      j++
    ) {
      const area = catchment(i, j)
      const distance = area?.distance.get(id)
      if (area && distance !== undefined && distance < (best?.distance ?? Infinity))
        best = { centre: area.centre, distance }
    }
  if (accessCache.size >= 16384) accessCache.clear()
  accessCache.set(id, best)
  return best
}

/** Use the nearest connected corner on the dry side of the block. Distances exclude the final door approach. */
export function blockUse(
  left: number,
  top: number,
  right: number,
  bottom: number,
  x: number,
  z: number,
): BlockUse {
  const ward = quarter(x, z)
  const own = centreAt(Math.floor(left / neighbourhoodSize), Math.floor(top / neighbourhoodSize))
  if (own?.left === left && own.top === top)
    return { use: 'square', centre: own, distance: 0, quarter: ward }
  let best: Access | undefined
  for (const u of [left, right])
    for (const v of [top, bottom]) {
      const site = access(u, v)
      if (!site || site.distance >= (best?.distance ?? Infinity)) continue
      if (touchesChannel(Math.min(u, x), Math.min(v, z), Math.max(u, x), Math.max(v, z))) continue
      best = site
    }
  const kind = quarters[ward]
  const major = [left, right, top, bottom].some((n) => n % avenue === 0)
  const use: LandUse =
    best && (best.distance === 0 || (major && best.distance <= planner.main_street_m))
      ? 'mixed'
      : kind === 'Foundry'
        ? 'workshops'
        : bankDistance(x, z) < avenue * worldgen.places.waterfront_fraction
          ? 'waterfront'
          : major &&
              (kind === 'Exchange' || kind === 'Northline Central' || kind === 'Museum Quarter')
            ? 'employment'
            : major && best && (kind === 'Theatre Mile' || kind === 'Lantern Row')
              ? 'mixed'
              : 'housing'
  return { use, quarter: ward, ...best }
}

/** Road hierarchy for a physical link in either direction. Only dry links may be classified. */
export function streetRole(a: Road, b: Road, across: boolean): StreetRole {
  const x = a.position,
    z = b.position
  if (!(junction(a, b) & (across ? east : south))) return 'pedestrian'
  const X = across ? nextRoad(x, 1) : x,
    Z = across ? z : nextRoad(z, 1)
  const p = access(x, z),
    q = access(X, Z)
  if (
    p &&
    q &&
    p.centre.id === q.centre.id &&
    Math.max(p.distance, q.distance) <= planner.main_street_m
  )
    return 'main'
  if ((across ? z : x) % avenue === 0) return 'arterial'
  return p && q && p.centre.id === q.centre.id && p.distance !== q.distance ? 'collector' : 'local'
}

const roles = new WeakMap<Lane, StreetRole>()
/** Role cached per directed lane. */
export function laneRole(lane: Lane) {
  const known = roles.get(lane)
  if (known) return known
  const start = lane.X + lane.Z > 0 ? lane.a : lane.b
  const role = streetRole(start.col, start.row, !!lane.X)
  roles.set(lane, role)
  return role
}

/** Dry-weather target in metres per second before vehicle style and weather. */
export function streetSpeed(lane: Lane) {
  const role = laneRole(lane)
  return role === 'arterial'
    ? roadTraffic.speed_mps
    : role === 'local'
      ? roadTraffic.local_mps * planner.local_speed_fraction
      : roadTraffic.local_mps
}

/** Vehicle destination demand at an exact junction in metres. */
export function junctionActivity(x: number, z: number) {
  const near = access(x, z)
  if (near && near.distance <= planner.main_street_m) {
    if (near.centre.station) return 'rail'
    return quarters[near.centre.quarter] === 'Theatre Mile' ? 'clubs' : 'market'
  }
  const ward = quarters[quarter(x, z)]
  if (ward === 'Foundry') return 'depot'
  if (bankDistance(x, z) < avenue * worldgen.places.waterfront_fraction) return 'quay'
  if (ward === 'Exchange' || ward === 'Museum Quarter' || ward === 'Northline Central')
    return 'office'
  return 'court'
}

/** Pavement demand at world coordinates in metres, using the nearest junction on this bank. */
export function activityArea(x: number, z: number) {
  const a = nearestRoad(x),
    b = nearestRoad(z)
  if (
    touchesChannel(
      Math.min(a.position, x),
      Math.min(b.position, z),
      Math.max(a.position, x),
      Math.max(b.position, z),
    )
  )
    return quarters[quarter(x, z)] === 'Foundry' ? 'depot' : 'quay'
  return junctionActivity(a.position, b.position)
}
