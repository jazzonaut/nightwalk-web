// Streams generated city chunks around the player,  and answers raycasts against streets, water, buildings, fixtures and terrain.

import { type Box3, Ray, Vector3 } from 'three'

import { streetStep, streetElevation } from './street-elevation.ts'
import { lastStopIn, van } from './last-stop.ts'
import type { Room } from './interior.ts'
import { generate, type Block, type Site } from './buildings.ts'
import { gameplay, scenery, worldgen } from './config.ts'
import { waysNear, type WayBlock } from './skyway-network.ts'
import { skyLinksNear, type SkyLink } from './sky-links.ts'
import { courtsNear, type Court } from './sky-courts.ts'
import { portsNear, type Port } from './moonport.ts'
import { motorwayContacts, foundingDeckEnd } from './motorways.ts'
import { trainSpacing } from './rail.ts'
import { chunkSize } from './roads.ts'
import { firstOwner, lastOwner } from './regional-plan.ts'
import { planSkywalks, type Station } from './skywalks.ts'
import { deckAt, terrainHit } from './terrain.ts'
import { lakeFor, lakeFloor, bankEnd, type Lake } from './lakes.ts'
import { ridgeLookout } from './ridge-lookout.ts'
import { tunnelContacts } from './underpasses.ts'
import { galleryHalf, pierAxis, pierWidth, upland, uplandAt } from './uplands.ts'
import { passages, caseSize, canopyHeight } from './passages.ts'
import { marketFloor, type Market } from './market-terrace.ts'
import { markets, boxContact, fixtures, spans, type Contact } from './viaduct.ts'
import { bridgeDistance, shoreDistance } from './waterways.ts'

export { generate, type Site } from './buildings.ts'

/** Half extents and top of the lakeside seat canopy, in metres above the seat datum. */
export const lakeRoof = { halfWidth: 1.07, halfDepth: 1.93, height: 2.7 }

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
  /** Loaded chunks by `cellKey`. */
  cells = new Map<string, Cell>()

  /** Terraced market rows close enough for walking collisions. */
  marketRows: Market[] = []

  /** Height of a landing or stair tread above the street, in metres. */
  marketGround(x: number, z: number) {
    let height = 0
    for (const row of this.marketRows) height = Math.max(height, marketFloor(row, x, z))
    return height
  }

  /** Park lakes in streamed plot order. */
  lakes: Lake[] = []

  /** Local walking surface in metres, including the shallow lake beds. */
  lakeGround(x: number, z: number) {
    for (const l of this.lakes)
      if (
        Math.abs(x - l.x) <= l.rx + bankEnd &&
        Math.abs(z - l.z) <= l.rz + worldgen.lakes.shore_setback_m
      )
        return lakeFloor(l, x, z)
    return -Infinity
  }

  /** Rain mask under a glazed passage in metres, as centre X/Z, half extents and height. */
  passageCover(p: Vector3) {
    for (const l of this.lakes)
      for (const seat of l.seats)
        if (
          Math.abs(p.x - seat.x) < lakeRoof.halfWidth &&
          Math.abs(p.z - seat.z) < lakeRoof.halfDepth &&
          p.y < seat.y + lakeRoof.height
        )
          return [seat.x, seat.z, lakeRoof.halfWidth, lakeRoof.halfDepth, seat.y + lakeRoof.height]
    if (p.y < worldgen.uplands.clearance_m) {
      const ridge = uplandAt(p.x, p.z)
      if (ridge)
        return [
          (ridge.hill.min.x + ridge.hill.max.x) / 2,
          ridge.pathZ,
          (ridge.hill.max.x - ridge.hill.min.x) / 2,
          galleryHalf,
          worldgen.uplands.clearance_m,
        ]
    }
    for (let i = firstOwner(p.x); i <= lastOwner(p.x); i++)
      for (let j = firstOwner(p.z); j <= lastOwner(p.z); j++) {
        const cell = this.cells.get(cellKey(i, j))
        if (!cell) continue
        for (const lane of passages(cell.blocks)) {
          const { covered, line, width, start, end } = lane
          if (covered && Math.abs(p.x - line) <= width / 2 && p.z >= start && p.z <= end) {
            const height = canopyHeight + (streetElevation(line, p.z) - streetElevation(p.x, p.z))
            if (p.y < height) return [line, (start + end) / 2, width / 2, (end - start) / 2, height]
          }
        }
      }
  }

  /** Player-built facade extensions persist across streaming, separate from seeded contacts. */
  readonly ledges: (Contact & { normal: Vector3; start: number })[] = []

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
      const site = lastStopIn(cell)
      if (site) {
        const { x, y, z } = site.origin
        found.push(
          boxContact(x + van.x, y + van.height / 2, z + van.z, van.width, van.height, van.length),
        )
      }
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
      const span = worldgen.roads.major_spacing
      const ceiling = worldgen.uplands.clearance_m
      for (let i = Math.floor(x / span); i * span < x + chunkSize; i++)
        for (let j = Math.floor(z / span); j * span < z + chunkSize; j++) {
          const land = upland(i, j)
          if (!land) continue
          const deck = ridgeLookout(land)
          if (deck)
            for (const part of deck.parts) {
              const { min, max } = part.box
              if (min.x <= x + chunkSize && max.x >= x && min.z <= z + chunkSize && max.z >= z)
                found.push(part)
            }
          for (const contact of tunnelContacts(land)) {
            const { min, max } = contact.box
            if (min.x <= x + chunkSize && max.x >= x && min.z <= z + chunkSize && max.z >= z)
              found.push(contact)
          }
          for (const px of land.portals) {
            if (px + pierWidth / 2 < x || px - pierWidth / 2 > x + chunkSize) continue
            for (const side of [-1, 1]) {
              const pz = land.pathZ + side * pierAxis
              if (pz + pierWidth / 2 < z || pz - pierWidth / 2 > z + chunkSize) continue
              found.push(boxContact(px, ceiling / 2, pz, pierWidth, ceiling, pierWidth))
            }
          }
        }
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
    const next = new Map<string, Cell>()
    this.sites = []
    this.marketRows = []
    this.lakes = []
    this.near = []
    this.obstacles = []
    const radius = worldgen.chunks.load_radius
    for (let i = x - radius; i <= x + radius; i++)
      for (let j = z - radius; j <= z + radius; j++) {
        const key = cellKey(i, j),
          cell = this.cells.get(key) ?? generate(i, j, true)
        next.set(key, cell)
        this.sites.push(...cell.sites)
        for (const n of cell.empty) {
          const lake = lakeFor(cell, cell.plots[n])
          if (lake) this.lakes.push(lake)
        }
        if (Math.abs(i - x) <= 1 && Math.abs(j - z) <= 1) {
          for (const row of markets(cell)) if (row.stepped) this.marketRows.push(row)
          this.near.push(...cell.blocks)
          this.obstacles.push(...this.contacts(cell))
        }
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
   * Trace a physical sight line through the sloping city, returning local coordinates.
   * Each triangle is affine. Only grid lines and the X+Z diagonal change the ray slope.
   * Cable clearance already uses local endpoints and goes directly through hit().
   */
  sight(origin: Vector3, dir: Vector3, range: number, normal: Vector3, room?: Room) {
    const from = origin.clone(),
      to = new Vector3(),
      ray = new Vector3()
    normal.setScalar(0)
    const datum = streetElevation(origin.x, origin.z)
    const boundary = (p: number, d: number) =>
      d === 0
        ? Infinity
        : ((d > 0 ? Math.floor(p / streetStep) + 1 : Math.ceil(p / streetStep) - 1) * streetStep -
            p) /
          d
    let x = boundary(origin.x, dir.x),
      z = boundary(origin.z, dir.z)
    const diagonal = dir.x + dir.z
    let sum = boundary(origin.x + origin.z, diagonal)
    for (let distance = 0; distance < range;) {
      const end = Math.min(range, x, z, sum)
      if (x === end) x += streetStep / Math.abs(dir.x)
      if (z === end) z += streetStep / Math.abs(dir.z)
      if (sum === end) sum += streetStep / Math.abs(diagonal)
      if (end <= distance) continue
      to.copy(origin).addScaledVector(dir, end)
      to.y += datum - streetElevation(to.x, to.z)
      const length = ray.subVectors(to, from).length()
      if (length) {
        const point = this.hit(from, ray.divideScalar(length), length, normal, room)
        if (normal.lengthSq() || point.distanceToSquared(to) > 1e-10) return point
      }
      distance = end
      from.copy(to)
    }
    return from
  }

  /**
   * First surface hit within `range` metres along a unit direction, including open rooms.
   * Returns the hit point or ray end. Writes the outward face normal to `normal`, or zero
   * when nothing was hit or the ray began inside cover.
   */
  hit(
    origin: Vector3,
    dir: Vector3,
    range: number,
    normal?: Vector3,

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
    for (const { box } of shell?.contacts ?? []) {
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

    for (const { box } of this.ledges) {
      if (!ray.intersectBox(box, point)) continue
      const hit = point.distanceTo(origin)
      if (hit >= distance) continue
      distance = hit
      if (normal) boxNormal(box, point, normal)
    }

    // Reconstruct cells beyond the streaming radius for long sight lines.
    const end = ray.at(distance, new Vector3())
    const minX = firstOwner(Math.min(origin.x, end.x))
    const minZ = firstOwner(Math.min(origin.z, end.z))
    const maxX = lastOwner(Math.max(origin.x, end.x))
    const maxZ = lastOwner(Math.max(origin.z, end.z))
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
