// Seeded skycraft points of interest per chunk (rooftop pads, road landings and air waypoints),
// ported from SkycraftPoiRegistry, plus the streamed pool vehicles pick destinations from.

import { Vector3 } from 'three'

import type { generate } from './buildings.ts'
import { skycraft, worldgen } from './config.ts'
import { upland } from './uplands.ts'
import { ceiling } from './motorways.ts'
import { chunkSize } from './roads.ts'
import { firstOwner, lastOwner } from './regional-plan.ts'
import { hash, systemRandom } from './seed.ts'
import { chunkRoads } from './street.ts'
import { onStreet, onTable, streetOffset } from './street-plan.ts'
import { touchesChannel } from './waterways.ts'
import type { World } from './world.ts'

type Cell = ReturnType<typeof generate>

/** Hash tag separating the POI stream from other uses of the chunk seed. */
const POI_SEED_TAG = 0x5a4f70f1

/**
 * Radius of the commuter's turning envelope in units of its base scale. The commuter is
 * 5.7 m long.
 */
const COMMUTER_ENVELOPE_LENGTHS = 3.6

/** Rooftop pads must sit this many metres below the commuter cruising floor. */
const ROOF_PAD_ALTITUDE_MARGIN_M = 5

/** Random draws at or above this send a commuter to a rooftop pad (a 40% chance). */
const COMMUTER_ROOF_THRESHOLD = 0.6

export type Profile = 'express' | 'commuter' | 'drifter'

/** A target `point` in world metres; `landing` marks pads and road stops. */
export type Destination = { point: Vector3; landing: boolean }

/**
 * Seeded points of interest for one chunk. Draw order follows SkycraftPoiRegistry: rooftops,
 * east-west roads, north-south roads, express then commuter waypoints. Rooftops and roads are
 * filtered afterwards so the waypoint draws never shift.
 */
export function destinations(cell: Cell) {
  const random = systemRandom(hash(cell.chunkSeed, POI_SEED_TAG))
  const { i, j, blocks } = cell,
    rule = skycraft.poi
  const x = i * chunkSize,
    z = j * chunkSize
  const rooftops: Destination[] = [],
    roads: Destination[] = []

  // Large ground-level blocks get a pad on top of their highest section.
  for (let k = 0; k < blocks.length; k++) {
    const base = blocks[k]
    if (base.box.min.y !== 0) continue
    const { min, max } = base.box
    if (
      (max.x - min.x) * (max.z - min.z) < rule.min_rooftop_area ||
      random() > rule.rooftop_mark_chance
    )
      continue
    while (blocks[k + 1]?.id === base.id && !blocks[k + 1].roof) k++
    const box = blocks[k].box
    const point = box.getCenter(new Vector3())
    point.y = box.max.y
    rooftops.push({ point, landing: true })
  }

  // Road landings along each carriageway.
  const { ew, ns } = chunkRoads(i, j)
  for (const row of ew)
    if (random() <= rule.road_mark_chance)
      roads.push({ point: new Vector3(x + random() * chunkSize, 0, row.position), landing: true })
  const horizontalCount = roads.length
  for (const column of ns)
    if (random() <= rule.road_mark_chance)
      roads.push({
        point: new Vector3(column.position, 0, z + random() * chunkSize),
        landing: true,
      })

  const waypoints = (profile: 'express' | 'commuter', count: number) =>
    Array.from({ length: count }, () => {
      const tier = skycraft[profile],
        px = x + random() * chunkSize,
        pz = z + random() * chunkSize
      return {
        point: new Vector3(
          px,
          tier.altitude_min + random() * (tier.altitude_max - tier.altitude_min),
          pz,
        ),
        landing: false,
      }
    })

  // Follow the local carriageway through curb extensions. Air corridors above the buildings
  // and the independent waypoint draws stay unchanged.
  for (const [index, { point }] of roads.entries()) {
    const across = index < horizontalCount
    const { offset } = streetOffset(point.x, point.z, across)
    if (across) point.z += offset
    else point.x += offset
  }

  const corridor = cell.corridor
  // A pad needs a clear descent column, including the cabin and treeline.
  const clear = (p: Vector3) => {
    const span = worldgen.roads.major_spacing
    const h = upland(Math.floor(p.x / span), Math.floor(p.z / span))
    if (
      h &&
      Math.max(Math.abs(p.x - h.x), Math.abs(p.z - h.z)) <
        worldgen.uplands.radius_m + worldgen.waterways.island_clearance
    )
      return false
    return ceiling(corridor, p.x, p.z, p.x, p.z) === Infinity
  }
  return {
    rooftops: rooftops.filter(({ point }) => clear(point)),
    roads: roads.filter(
      ({ point }) =>
        clear(point) &&
        !touchesChannel(point.x, point.z) &&
        onStreet(point.x, point.z) &&
        !onTable(point.x, point.z),
    ),
    express: waypoints('express', rule.express_waypoints_per_chunk),
    commuter: waypoints('commuter', rule.commuter_waypoints_per_chunk),
  }
}

/**
 * Whether a commuter can land at a rooftop point. Reserves the full turning envelope above it,
 * including roof rooms and taller neighbours across chunk seams.
 */
function openPad({ x, y, z }: Vector3, world: World) {
  const radius =
    skycraft.commuter.base_scale * COMMUTER_ENVELOPE_LENGTHS * (1 + skycraft.render.scale_jitter)
  for (let i = firstOwner(x - radius); i <= lastOwner(x + radius); i++)
    for (let j = firstOwner(z - radius); j <= lastOwner(z + radius); j++) {
      const cell = world.cells.get(i + ',' + j)
      if (
        !cell ||
        cell.blocks.some(
          ({ box: { min, max } }) =>
            max.y > y &&
            min.x < x + radius &&
            max.x > x - radius &&
            min.z < z + radius &&
            max.z > z - radius,
        )
      )
        return false
    }
  return true
}

/** Destinations from every loaded chunk, rebuilt whenever the world streams. */
export class Destinations {
  private cache = new WeakMap<Cell, ReturnType<typeof destinations>>()

  private last?: World['cells']

  private points: Record<Profile | 'roof', Destination[]> = {
    express: [],
    commuter: [],
    drifter: [],
    roof: [],
  }

  /** Ground-level centre for local drifter picks. */
  private center = new Vector3()

  /** Refreshes the pools after streaming and records the local `center`. */
  update(world: World, center?: Vector3) {
    if (center) this.center.copy(center).setY(0)
    if (world.cells === this.last) return
    this.last = world.cells
    for (const list of Object.values(this.points)) list.length = 0
    for (const cell of world.cells.values()) {
      let cellPoints = this.cache.get(cell)
      if (!cellPoints) {
        cellPoints = destinations(cell)
        this.cache.set(cell, cellPoints)
      }
      this.points.express.push(...cellPoints.express)
      this.points.commuter.push(...cellPoints.commuter)
      this.points.drifter.push(...cellPoints.roads)
      for (const roof of cellPoints.rooftops)
        if (
          roof.point.y < skycraft.commuter.altitude_min - ROOF_PAD_ALTITUDE_MARGIN_M &&
          openPad(roof.point, world)
        )
          this.points.roof.push(roof)
    }
  }

  /**
   * Picks a destination for `profile` using `random`. With `local`, prefers road stops near
   * the centre. Commuters sometimes head for a rooftop pad instead.
   */
  pick(profile: Profile, random: () => number, local = false) {
    if (local) {
      const nearby = this.points.drifter.filter(
        (destination) =>
          destination.point.distanceToSquared(this.center) <= skycraft.drifter.local_radius ** 2,
      )
      if (nearby.length) return nearby[Math.floor(random() * nearby.length)]
    }
    const list =
      profile === 'commuter' && random() >= COMMUTER_ROOF_THRESHOLD && this.points.roof.length
        ? this.points.roof
        : this.points[profile]
    return list[Math.floor(random() * list.length)]
  }
}
