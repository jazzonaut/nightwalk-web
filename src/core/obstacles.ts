// Pavement obstacles for pedestrians and cyclists: seeded kerb props, renovation hoardings and
// collection stops, plus a spatial hash answering segment, point and detour queries.

import { MathUtils } from 'three'

import type { Block } from './buildings.ts'
import { scenery, worldgen } from './config.ts'
import { clearKioskAt, clearShelterAt } from './reservations.ts'
import { sidewalkTop } from './crosswalks.ts'
import { planter } from './public-spaces.ts'
import { localLinks } from './street-plan.ts'
import { hall } from './skywalks.ts'
import { chunkSize } from './roads.ts'
import { frontage } from './frontage.ts'
import { fraction, hash } from './seed.ts'
import { pierOffset, supports } from './viaduct.ts'
import type { World } from './world.ts'

/** Whether a tall ground-level building is wrapped in renovation scaffolding. */
export function renovating(block: Block) {
  const { seed, box, roof } = block
  const { min, max } = box
  return (
    !roof &&
    min.y === 0 &&
    max.x - min.x >= 14 &&
    max.z - min.z >= 14 &&
    max.y > 35 &&
    fraction(seed, 818) < worldgen.buildings.renovation_chance &&
    !!(frontage(block).streetMask & (1 << 3))
  )
}

/** Whether a wide building facing a major road has a refuse collection stop in front. */
export function collectionStop(block: Block) {
  const { min, max } = block.box
  const road = worldgen.roads
  const frontage = min.z - road.major_width / 2 - road.sidewalk_width
  return (
    !min.y &&
    max.x - min.x >= 18 &&
    block.seed % 7 === 3 &&
    Math.abs(frontage % road.major_spacing) < 0.01 &&
    !renovating(block)
  )
}

/** Collection worker offset from the building centre (x) and front face (z), in metres. */
export const workerX = 2.5,
  workerZ = -1.88

/** Distance in metres the cleaner steps sideways to clear a viaduct pier. */
const PIER_SIDESTEP_M = 3.4

/** The cleaner's x for a building centred on `center`, stepping aside from viaduct piers. */
export function cleanerX(center: number, z: number) {
  const x = center + workerX
  return Math.abs(z - pierOffset) < 2 &&
    supports(Math.floor(x / chunkSize)).some((support) => Math.abs(support - x) < 2)
    ? x + PIER_SIDESTEP_M
    : x
}

type Prop = 'vending' | 'cabinet' | 'bin' | 'sacks' | 'parcels'

/**
 * Calls `put` for each kerbside prop of a building, with position in metres and facing in
 * radians. Keep the central doors, corner cabinets and vending spots clear. Independent hashes
 * preserve the layout as the density changes.
 */
export function kerbProps(
  block: Block,
  put: (kind: Prop, x: number, y: number, z: number, angle: number) => void,
) {
  const {
    seed,
    box: { min, max },
  } = block
  // Leave inner passage walls clear. Rendering and pedestrian obstacles share these placements.
  const mask = min.y === 0 ? frontage(block).streetMask : 15
  const westFace = mask & (1 << 1),
    northFace = mask & (1 << 3),
    eastFace = mask & 1
  const width = max.x - min.x,
    depth = max.z - min.z
  if (min.y === 0) {
    const present = (purpose: number) =>
      hash(seed, purpose) % 100 < scenery.street.clutter_chance * 100
    if (westFace && depth >= 14 && present(2718))
      put('bin', min.x - 0.62, sidewalkTop, min.z + depth * 0.31, -Math.PI / 2)
    if (northFace && width >= 14 && present(1102))
      put('parcels', max.x - 4.25, sidewalkTop, min.z - 0.59, Math.PI - 0.12)
    if (eastFace && depth >= 12 && present(178))
      put('sacks', max.x + 0.57, sidewalkTop, max.z - 3.6, Math.PI / 2)
  }
  if (northFace && min.y === 0 && width >= 10 && seed % 2 === 1)
    put('cabinet', max.x - 1.65, sidewalkTop, min.z - 0.79, Math.PI)
  if (min.y === 0 && seed % 3 !== 0) {
    // Place against a wall near its end, clear of the central doors.
    const west = !!(seed & 1)
    if (west ? westFace && depth >= 9 : northFace && width >= 9) {
      const x = west ? min.x - 0.77 : min.x + 1.65
      const z = west ? min.z + 1.65 : min.z - 0.77
      put('vending', x, sidewalkTop, z, west ? -Math.PI / 2 : Math.PI)
    }
  }
}

/** An axis-aligned footprint: centre (`x`, `z`) and half extents `w` and `d`, in metres. */
type Footprint = { x: number; z: number; w: number; d: number }

type Position = { x: number; z: number }

/** Spatial hash tile size in metres. */
const tile = 8

/** Packs the tile containing (x, z) into one integer key. */
const index = (x: number, z: number) => Math.floor(x / tile) * 65536 + Math.floor(z / tile)

/** Footprint padding in metres when binning, so one lookup serves walkers and cyclists. */
const BIN_PADDING_M = 1

/** Contacts between these heights above the pavement block walkers, in metres. */
const MIN_BLOCKING_HEIGHT_M = 0.05
const MAX_BLOCKING_HEIGHT_M = 1.9

/** Segment sample spacing in metres, shorter than any body radius. */
const SAMPLE_SPACING_M = 0.25

/** Detour clearances in metres: the obstacle test radius, path radius and corner margin. */
const DETOUR_HIT_RADIUS_M = 0.38
const DETOUR_PATH_RADIUS_M = 0.34
const DETOUR_CORNER_MARGIN_M = 0.62

/** Longest extra distance in metres a detour may add. */
const DETOUR_MAX_EXTRA_M = 4

/** Street-level obstacles near the player, binned into 8 m tiles. */
export class Obstacles {
  private bins = new Map<number, Footprint[]>()

  /** Adds a footprint to every tile it touches, padded so a single lookup suffices. */
  add(x: number, z: number, w: number, d: number) {
    const box = { x, z, w, d }
    for (
      let i = Math.floor((x - w - BIN_PADDING_M) / tile);
      i <= Math.floor((x + w + BIN_PADDING_M) / tile);
      i++
    )
      for (
        let j = Math.floor((z - d - BIN_PADDING_M) / tile);
        j <= Math.floor((z + d + BIN_PADDING_M) / tile);
        j++
      ) {
        const key = index(i * tile, j * tile)
        if (!this.bins.has(key)) this.bins.set(key, [])
        this.bins.get(key)!.push(box)
      }
  }

  private cells?: World['cells']

  /** Rebuilds the bins from the loaded chunks near the player whenever the world streams. */
  update(world: World) {
    if (this.cells === world.cells) return
    this.cells = world.cells
    this.bins.clear()
    const reach =
      Math.ceil(worldgen.roads.major_spacing / chunkSize) +
      Math.ceil(scenery.visibility.model_end / chunkSize) +
      1
    // Lift shafts and stairs occupy the side pavements of Night Arcade streets.
    for (const { x, z } of world.skywalks) {
      this.add(x + hall.lift, z + hall.front + hall.car, hall.car + 0.06, hall.car + 0.06)
      this.add(x + hall.stair, z + hall.front + hall.flight / 2, hall.lane, hall.flight / 2)
    }
    for (const link of localLinks(
      world.center.x * chunkSize,
      world.center.z * chunkSize,
      reach * chunkSize,
    )) {
      if (link.span) continue
      const { axis, across } = link
      for (const side of [-1, 1]) {
        const seat = planter(link, side)
        if (!seat) continue
        // Include the projecting slats on the path side of the planted tub.
        const lateral = axis + seat.v - side * 0.26
        this.add(
          across ? seat.u : lateral,
          across ? lateral : seat.u,
          across ? 1.87 : 0.83,
          across ? 0.83 : 1.87,
        )
      }
    }
    for (const cell of world.cells.values()) {
      if (Math.max(Math.abs(cell.i - world.center.x), Math.abs(cell.j - world.center.z)) > reach)
        continue

      // Street fixtures at body height.
      for (const {
        box: { min, max },
      } of world.contacts(cell)) {
        if (
          min.y >= sidewalkTop + MAX_BLOCKING_HEIGHT_M ||
          max.y <= sidewalkTop + MIN_BLOCKING_HEIGHT_M
        )
          continue
        this.add((min.x + max.x) / 2, (min.z + max.z) / 2, (max.x - min.x) / 2, (max.z - min.z) / 2)
      }

      // Bus shelters (roof post, bin and bench) and kiosks on plots.
      for (const [x, z, plotX, plotZ] of cell.plots) {
        const shelter = clearShelterAt(x, z, plotX, plotZ, cell),
          kiosk = clearKioskAt(x, z, plotX, plotZ, cell)
        if (shelter) {
          this.add(shelter.x, shelter.z, 0.54, 1.45)
          this.add(shelter.x - 0.69, shelter.z + 1.81, 0.24, 0.24)
          this.add(shelter.x - 0.46, shelter.z + 0.81, 0.28, 0.28)
        }
        if (kiosk) this.add(kiosk.x, kiosk.z, 0.6, 0.53)
      }

      // Ground-floor buildings with their cleaners, scaffolding and kerb props.
      for (const block of cell.blocks) {
        if (block.box.min.y !== 0) continue
        const { min, max } = block.box
        this.add((min.x + max.x) / 2, (min.z + max.z) / 2, (max.x - min.x) / 2, (max.z - min.z) / 2)
        if (collectionStop(block)) {
          const z = min.z + workerZ
          this.add(cleanerX((min.x + max.x) / 2, z), z - 0.22, 0.6, 0.63)
        }
        if (renovating(block)) {
          // Scaffold poles every ~3.4 m and a hoarding at one end.
          const width = max.x - min.x - 2,
            bays = Math.ceil(width / 3.4)
          for (let i = 0; i <= bays; i++)
            this.add(min.x + 1 + (width * i) / bays, min.z - 1.55, 0.05, 0.05)
          this.add(min.x + 2, min.z - 2.55, 0.64, 0.11)
        }
        kerbProps(block, (name, x, _, z, angle) => {
          const width = scenery.model_scale[name] * 0.52,
            depth = width * 0.76
          const west = Math.abs(Math.sin(angle)) > 0.5
          this.add(x, z, west ? depth : width, west ? width : depth)
        })
      }
    }
  }

  /**
   * The first footprint within `radius` metres of the segment from `a` to `b`, if any. The
   * sample interval is shorter than a body radius, even for a narrow post.
   */
  hit(a: Position, b: Position, radius: number) {
    // Most pavement segments are clear. Reject their entire bounding box before sampling,
    // keeping the original sample order for possible hits.
    const left = Math.min(a.x, b.x),
      right = Math.max(a.x, b.x)
    const top = Math.min(a.z, b.z),
      bottom = Math.max(a.z, b.z)
    // Long pavement edges also occupy just a strip of bins. Avoid a
    // quadratic scan of the bounding rectangle for long diagonals.
    if (right - left <= tile || bottom - top <= tile) {
      let possible = false
      scan: for (let i = Math.floor(left / tile); i <= Math.floor(right / tile); i++)
        for (let j = Math.floor(top / tile); j <= Math.floor(bottom / tile); j++) {
          const list = this.bins.get(i * 65536 + j)
          if (!list) continue
          for (const footprint of list)
            if (
              left - footprint.x <= footprint.w + radius &&
              footprint.x - right <= footprint.w + radius &&
              top - footprint.z <= footprint.d + radius &&
              footprint.z - bottom <= footprint.d + radius
            ) {
              possible = true
              break scan
            }
        }
      if (!possible) return
    }

    const count = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / SAMPLE_SPACING_M)
    for (let i = 0; i <= count; i++) {
      const t = i / Math.max(1, count)
      const x = a.x + (b.x - a.x) * t,
        z = a.z + (b.z - a.z) * t
      const list = this.bins.get(index(x, z))
      if (list)
        for (const footprint of list)
          if (
            Math.abs(x - footprint.x) < footprint.w + radius &&
            Math.abs(z - footprint.z) < footprint.d + radius
          )
            return footprint
    }
  }

  /**
   * Waypoints around the first obstacle between `a` and `b`: an empty list when clear, one or
   * two corners of the obstacle, or undefined when no short detour exists. Tests both ways
   * round each side and leaves room for a rounded turn.
   */
  detour(a: Position, b: Position) {
    const hit = this.hit(a, b, DETOUR_HIT_RADIUS_M)
    if (!hit) return []
    const dx = hit.w + DETOUR_CORNER_MARGIN_M,
      dz = hit.d + DETOUR_CORNER_MARGIN_M
    const corners = [
      [-dx, -dz],
      [dx, -dz],
      [dx, dz],
      [-dx, dz],
    ].map(([x, z]) => ({ x: hit.x + x, z: hit.z + z }))
    const distance = (from: Position, to: Position) => Math.hypot(to.x - from.x, to.z - from.z)
    let best = Infinity,
      result: Position[] | undefined
    const limit = distance(a, b) + DETOUR_MAX_EXTRA_M
    for (const first of corners) {
      if (this.hit(a, first, DETOUR_PATH_RADIUS_M)) continue
      const approach = distance(a, first)
      for (const second of corners) {
        const length = approach + distance(first, second) + distance(second, b)
        if (
          length >= best ||
          length > limit ||
          this.hit(second, b, DETOUR_PATH_RADIUS_M) ||
          this.hit(first, second, DETOUR_PATH_RADIUS_M)
        )
          continue
        best = length
        result = first === second ? [first] : [first, second]
      }
    }
    return result
  }

  /** Whether a circle of `radius` metres at (x, z) is free of footprints. */
  clear(x: number, z: number, radius: number) {
    const list = this.bins.get(index(x, z))
    if (list)
      for (const footprint of list)
        if (
          Math.abs(x - footprint.x) < footprint.w + radius &&
          Math.abs(z - footprint.z) < footprint.d + radius
        )
          return false
    return true
  }

  /**
   * Pushes `p` in place to the nearest free side of each overlapping footprint expanded by
   * `radius`. The inset bounds keep the routed path on its own pavement.
   */
  project(
    p: Position,
    radius: number,
    minX = -Infinity,
    maxX = Infinity,
    minZ = -Infinity,
    maxZ = Infinity,
  ) {
    const list = this.bins.get(index(p.x, p.z))
    if (!list) return
    for (const footprint of list) {
      const dx = p.x - footprint.x,
        dz = p.z - footprint.z
      const overlapX = footprint.w + radius - Math.abs(dx),
        overlapZ = footprint.d + radius - Math.abs(dz)
      if (overlapX <= 0 || overlapZ <= 0) continue
      const x = p.x + (dx < 0 ? -overlapX : overlapX),
        z = p.z + (dz < 0 ? -overlapZ : overlapZ)
      if (x >= minX && x <= maxX && (overlapX < overlapZ || z < minZ || z > maxZ)) p.x = x
      else if (z >= minZ && z <= maxZ) p.z = z
      else if (Math.abs(dx) < Math.abs(dz))
        p.x = MathUtils.clamp(footprint.x - Math.sign(dx || 1) * (footprint.w + radius), minX, maxX)
      else
        p.z = MathUtils.clamp(footprint.z - Math.sign(dz || 1) * (footprint.d + radius), minZ, maxZ)
    }
  }
}
