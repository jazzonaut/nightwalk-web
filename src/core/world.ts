// Streams generated city chunks around the player, keeps beacon frequencies consistent across
// chunks, and answers raycasts against streets, water, buildings, fixtures and terrain.

import { type Box3, Ray, Vector3 } from 'three'

import type { Room } from './interior.ts'
import { generate, type Block, type Site } from './buildings.ts'
import { beacons, gameplay, scenery, worldgen } from './config.ts'
import { waysNear, type WayBlock } from './skyway-network.ts'
import { skyLinksNear, type SkyLink } from './sky-links.ts'
import { courtsNear, type Court } from './sky-courts.ts'
import { portsNear, type Port } from './moonport.ts'
import { motorwayContacts, foundingDeckEnd } from './motorways.ts'
import { trainSpacing } from './rail.ts'
import { chunkSize } from './roads.ts'
import { planSkywalks, type Station } from './skywalks.ts'
import { deckAt, terrainHit } from './terrain.ts'
import { passages, caseSize, canopyHeight } from './passages.ts'
import { boxContact, fixtures, spans, type Contact } from './viaduct.ts'
import { bridgeDistance, shoreDistance } from './waterways.ts'

export { generate, type Site } from './buildings.ts'

/** A generated chunk. */
type Cell = ReturnType<typeof generate>

/** Map key of chunk (i, j). */
const cellKey = (i: number, j: number) => i + ',' + j

/**
 * Seeded generator for one integer grid cell, returning floats in [0, 1). Hashes the cell into
 * a 32-bit state, then steps a mulberry32-style mixer. Draw order defines the seeded layout.
 */
export function random(x: number, z: number, seed = worldgen.seed) {
  let state = Math.imul(x, 374761393) ^ Math.imul(z, 668265263) ^ seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Where a collectible floats above its site. Empty plots float at their own height. */
export function pickup(site: Site) {
  return site.p
    .clone()
    .add(
      new Vector3(
        0,
        site.p.y
          ? gameplay.collectibles.float_height
          : gameplay.collectibles.empty_plot_float_height,
        0,
      ),
    )
}

/** The streamed city around the player. Chunk coordinates are `floor(world / chunkSize)`. */
export class World {
  // Resolve frequency conflicts against already generated neighbours. Retain the assignments
  // when buildings stream out, including remote sync targets.
  private beaconCache = new Map<string, Site[]>()

  /**
   * Beacons of chunk (i, j) with final frequencies. The first call for a chunk assigns each
   * beacon the first channel, counting up from its own, unused by any cached neighbour within
   * the minimum same-frequency distance. When `sites` is given, they are updated in place.
   */
  private beaconsIn(i: number, j: number, sites?: Site[]) {
    const key = cellKey(i, j)
    const known = this.beaconCache.get(key)
    if (known) {
      if (sites)
        for (const site of sites)
          if (site.frequency >= 0)
            site.frequency = known.find((cached) => cached.id === site.id)?.frequency ?? -1
      return known
    }

    const result: Site[] = []
    const minimum = beacons.beacon.min_same_frequency_distance
    const reach = Math.ceil(minimum / chunkSize)
    const channelCount = beacons.beacon.frequencies.length
    this.beaconCache.set(key, result)
    for (const site of sites ?? generate(i, j, false).sites) {
      if (site.frequency < 0) continue
      const used = new Set<number>()
      for (let x = i - reach; x <= i + reach; x++)
        for (let z = j - reach; z <= j + reach; z++) {
          const neighbours = this.beaconCache.get(cellKey(x, z))
          if (neighbours)
            for (const other of neighbours)
              if ((site.p.x - other.p.x) ** 2 + (site.p.z - other.p.z) ** 2 < minimum ** 2)
                used.add(other.frequency)
        }
      // Godot keeps the initial frequency when every channel is in use.
      for (let offset = 0; offset < channelCount; offset++) {
        const candidate = (site.frequency + offset) % channelCount
        if (!used.has(candidate)) {
          site.frequency = candidate
          break
        }
      }
      result.push(site)
    }
    return result
  }

  /** Beacons outside the loaded chunks that share the active frequency, for the HUD. */
  markers: Site[] = []

  /** Frequency `markers` was built for; -2 forces a rebuild after streaming. */
  markerFrequency = -1

  /** Rebuilds `markers` for `frequency` (negative clears them). Cheap when unchanged. */
  updateMarkers(frequency: number) {
    if (frequency === this.markerFrequency) return
    this.markerFrequency = frequency
    this.markers = []
    if (frequency < 0) return
    const radius = Math.ceil(beacons.interaction.active_frequency_despawn_distance / chunkSize) + 1
    const { x, z } = this.center
    for (let i = x - radius; i <= x + radius; i++)
      for (let j = z - radius; j <= z + radius; j++) {
        if (this.cells.has(cellKey(i, j)) || Math.hypot(x - i, z - j) > radius) continue
        for (const site of this.beaconsIn(i, j))
          if (site.frequency === frequency) this.markers.push(site)
      }
  }

  /** Loaded chunks by `cellKey`. */
  cells = new Map<string, Cell>()

  /** Rain mask under a glazed passage in metres, as centre X/Z, half extents and height. */
  passageCover(p: Vector3) {
    if (p.y >= canopyHeight) return
    const cell = this.cells.get(cellKey(Math.floor(p.x / chunkSize), Math.floor(p.z / chunkSize)))
    if (!cell) return
    for (const lane of passages(cell.blocks)) {
      const { covered, line, width, start, end } = lane
      if (covered && Math.abs(p.x - line) <= width / 2 && p.z >= start && p.z <= end)
        return [line, (start + end) / 2, width / 2, (end - start) / 2, canopyHeight]
    }
  }

  /** Every site in the loaded chunks. */
  sites: Site[] = []

  /** Building blocks in the 3x3 chunks around the player. */
  near: Block[] = []

  /** Rail height the cached fixtures were built for; a change invalidates them. */
  private railPeriod = trainSpacing()
  private railHeight = scenery.blocks.rail_height

  private furniture = new WeakMap<Cell, Contact[]>()

  /** Street fixtures, motorway and viaduct contacts of a chunk, built once and cached. */
  contacts(cell: Cell) {
    let found = this.furniture.get(cell)
    if (!found) {
      found = fixtures(cell)
      for (const { across, line, width, display } of passages(cell.blocks)) {
        if (display === undefined) continue
        const { length, depth, height } = caseSize
        const side = line - (width - depth) / 2
        found.push(
          boxContact(
            across ? display : side,
            height / 2,
            across ? side : display,
            across ? length : depth,
            height,
            across ? depth : length,
          ),
        )
      }
      if (cell.corridor?.length) found.push(...motorwayContacts(cell.corridor))
      // The old viaduct crosses z = 0, so split its spans between the two bordering rows.
      if (Math.abs((cell.i + 0.5) * chunkSize) < foundingDeckEnd && (cell.j === 0 || cell.j === -1))
        found.push(
          ...spans(cell.i).filter(({ box }) => (cell.j === 0 ? box.max.z >= 0 : box.min.z <= 0)),
        )
      const x = cell.i * chunkSize,
        z = cell.j * chunkSize
      for (const port of [
        ...portsNear(x + chunkSize / 2, z + chunkSize / 2, chunkSize / 2),
        ...courtsNear(x + chunkSize / 2, z + chunkSize / 2, chunkSize / 2),
      ])
        for (const contact of port.contacts) {
          const { min, max } = contact.box
          if (min.x <= x + chunkSize && max.x >= x && min.z <= z + chunkSize && max.z >= z)
            found.push(contact)
        }
      this.furniture.set(cell, found)
    }
    return found
  }

  skyLinks: SkyLink[] = []
  ways: WayBlock[] = []
  courts: Court[] = []
  ports: Port[] = []
  skywalks: Station[] = []

  /** Fixture contacts in the 3x3 chunks around the player. */
  obstacles: Contact[] = []

  /** Chunk coordinates of the player in x and z; y is unused. */
  center = new Vector3(Infinity, 0, Infinity)

  /**
   * Streams chunks around `p` when it enters a new chunk or the rail height changes. Returns
   * whether anything was rebuilt.
   */
  update(p: Vector3) {
    const x = Math.floor(p.x / chunkSize),
      z = Math.floor(p.z / chunkSize)
    if (this.railHeight !== scenery.blocks.rail_height || this.railPeriod !== trainSpacing()) {
      this.railPeriod = trainSpacing()
      this.railHeight = scenery.blocks.rail_height
      this.furniture = new WeakMap()
    } else if (this.center.x === x && this.center.z === z) return false

    this.center.set(x, 0, z)
    this.markerFrequency = -2
    const next = new Map<string, Cell>()
    this.sites = []
    this.near = []
    this.obstacles = []
    const radius = worldgen.chunks.load_radius
    for (let i = x - radius; i <= x + radius; i++)
      for (let j = z - radius; j <= z + radius; j++) {
        const key = cellKey(i, j),
          cell = this.cells.get(key) ?? generate(i, j, true)
        next.set(key, cell)
        this.sites.push(...cell.sites)
        if (Math.abs(i - x) <= 1 && Math.abs(j - z) <= 1) {
          this.near.push(...cell.blocks)
          this.obstacles.push(...this.contacts(cell))
        }
      }

    // Assign the nearest chunks first, independently of rendering traversal.
    for (let ring = 0; ring <= radius; ring++)
      for (let dx = -ring; dx <= ring; dx++)
        for (let dz = -ring; dz <= ring; dz++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue
          const i = x + dx,
            j = z + dz,
            key = cellKey(i, j)
          if (!this.cells.has(key)) this.beaconsIn(i, j, next.get(key)!.sites)
        }

    this.ways = waysNear((x + 0.5) * chunkSize, (z + 0.5) * chunkSize, radius * chunkSize)
    for (const way of this.ways)
      for (const contact of way.contacts) {
        const { min, max } = contact.box
        if (
          min.x <= (x + 2) * chunkSize &&
          max.x >= (x - 1) * chunkSize &&
          min.z <= (z + 2) * chunkSize &&
          max.z >= (z - 1) * chunkSize
        )
          this.obstacles.push(contact)
      }
    this.skyLinks = skyLinksNear((x + 0.5) * chunkSize, (z + 0.5) * chunkSize)
    this.courts = courtsNear((x + 0.5) * chunkSize, (z + 0.5) * chunkSize, radius * chunkSize)
    this.ports = portsNear((x + 0.5) * chunkSize, (z + 0.5) * chunkSize, radius * chunkSize)
    this.cells = next
    this.skywalks = planSkywalks(next, (x + 0.5) * chunkSize, (z + 0.5) * chunkSize, this.skywalks)
    return true
  }

  /**
   * First surface hit within `range` metres along a unit direction, including optional cover.
   * Returns the hit point or ray end. Writes the outward face normal to `normal`, or zero
   * when nothing was hit or the ray began inside cover.
   */
  hit(
    origin: Vector3,
    dir: Vector3,
    range: number,
    normal?: Vector3,
    cover?: readonly Box3[],
    room?: Room,
  ) {
    const ray = new Ray(origin, dir),
      point = new Vector3()
    let distance = range

    // Street level (y = 0) outside the water and off bridges, and the water surface.
    if (dir.y < 0) {
      const street = -origin.y / dir.y
      const water = (-worldgen.waterways.water_drop_m - origin.y) / dir.y
      if (street >= 0 && street < range) {
        const { x, z } = ray.at(street, point)
        if (shoreDistance(x, z) >= 0 || (bridgeDistance(x) <= 0 && !deckAt(x, z))) distance = street
      }
      if (water >= 0) distance = Math.min(distance, water)
    }
    normal?.set(0, distance < range ? 1 : 0, 0)

    // An open doorway replaces just its ground-floor block for combat rays.
    const shell = room?.passable ? room : undefined
    const coverCount = cover?.length ?? 0
    const count = coverCount + (shell?.contacts.length ?? 0)
    for (let i = 0; i < count; i++) {
      const box = i < coverCount ? cover![i] : shell!.contacts[i - coverCount].box
      if (box.containsPoint(origin)) {
        normal?.setScalar(0)
        return point.copy(origin)
      }
      if (!ray.intersectBox(box, point)) continue
      const hit = point.distanceTo(origin)
      if (hit >= distance) continue
      distance = hit
      if (normal) boxNormal(box, point, normal)
    }

    // A 150 m beam crosses only a few cells. Reconstruct distant geometry for older links when
    // a prism camera moves beyond the streaming window.
    const end = ray.at(distance, new Vector3())
    const minX = Math.floor(Math.min(origin.x, end.x) / chunkSize)
    const minZ = Math.floor(Math.min(origin.z, end.z) / chunkSize)
    const maxX = Math.floor(Math.max(origin.x, end.x) / chunkSize)
    const maxZ = Math.floor(Math.max(origin.z, end.z) / chunkSize)
    for (let x = minX; x <= maxX; x++)
      for (let z = minZ; z <= maxZ; z++) {
        const cell = this.cells.get(cellKey(x, z)) ?? generate(x, z, true)
        for (const group of [cell.blocks, this.contacts(cell)])
          for (const { box } of group)
            if (box !== shell?.block.box && ray.intersectBox(box, point)) {
              const boxDistance = point.distanceTo(origin)
              if (boxDistance >= distance) continue
              distance = boxDistance
              if (normal) boxNormal(box, point, normal)
            }
      }
    return ray.at(terrainHit(ray, distance, normal), point)
  }
}

function boxNormal(box: Box3, point: Vector3, normal: Vector3) {
  // The face nearest the hit point gives the normal: index / 2 is the axis and
  // odd indices face the positive direction.
  const { min, max } = box
  const sides = [
    point.x - min.x,
    max.x - point.x,
    point.y - min.y,
    max.y - point.y,
    point.z - min.z,
    max.z - point.z,
  ]
  const face = sides.indexOf(Math.min(...sides))
  normal.setScalar(0).setComponent(Math.floor(face / 2), face % 2 ? 1 : -1)
}
