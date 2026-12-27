// After-hours street seating: the café booth furnished inside each refuge,
// its canopy sign and festoon lights, and covered lanes between shop rows.

import { footing } from './footing.ts'
import { streetElevation, streetStep } from '../core/street-elevation.ts'
import { Color, Vector3 as V } from 'three'

import { canopyHeight, type Passage } from '../core/passages.ts'
import { sidewalkTop } from '../core/crosswalks.ts'
import { booth, type Refuge } from '../core/refuges.ts'
import { cafeIndex } from './lettering.ts'
import { pavilion } from './quarter.ts'
import { StreetKit, amber, cafeTags, iron, teal, wood } from './street-kit.ts'

/** Canopy underside height, thickness and café sign height, in metres. */
const canopyY = booth.height,
  canopyThickness = 0.18,
  signHeight = 1.14

const brass = new Color('#d59752')
const skylight = new Color('#344357')
const wine = new Color('#762e35'),
  leaf = new Color('#40594a'),
  honey = new Color(0.93, 0.29, 0.066)

/** Segments in a festoon cable. */
const festoonSegments = 6

/** Sag in metres at the middle of a festoon cable. */
const festoonSag = 0.42

/**
 * A sagging cable from `start` to `end` with a lamp at each inner joint:
 * paper lanterns on every other joint when `lantern`, otherwise small bulbs.
 */
function festoon(kit: StreetKit, start: V, end: V, lantern: boolean) {
  let previous = start
  for (let i = 1; i <= festoonSegments; i++) {
    const point = start.clone().lerp(end, i / festoonSegments)
    point.y -= festoonSag * Math.sin((i * Math.PI) / festoonSegments)
    kit.bar(previous, point, 0.033, iron)
    previous = point
    if (i === festoonSegments) break
    if (lantern) {
      if (i % 2 === 0) continue
      kit.cylinder(point.x, point.y - 0.31, point.z, 0.4, 0.55, honey)
      for (const h of [0.04, 0.59]) kit.cylinder(point.x, point.y - h, point.z, 0.32, 0.085, wine)
    } else kit.box(point.x, point.y - 0.07, point.z, 0.116, 0.16, 0.116, amber)
  }
}

/** One café table in a booth bay with its benches, place setting and candle. */
function cafeTable(kit: StreetKit, table: number, y: number, z: number) {
  kit.box(table, y + 0.8, z, 1.08, 0.095, 1.14, wood)
  kit.cylinder(table, y + 0.38, z, 0.125, 0.76, iron)
  kit.cylinder(table, y + 0.04, z, 0.54, 0.078, iron)
  kit.cylinder(table, y + 0.864, z, 0.29, 0.032, skylight)
  kit.cylinder(table, y + 0.885, z, 0.235, 0.015, wine)
  kit.box(table + 0.29, y + 0.858, z - 0.23, 0.23, 0.018, 0.34, skylight)
  // Folded paper menu with a gilt border and a red house seal.
  kit.box(table + 0.29, y + 0.87, z - 0.23, 0.214, 0.008, 0.323, wood, 148)
  // Two glazed cups, saucers and lacquer chopsticks beside the candle.
  for (const s of [-1, 1]) {
    const x = table + s * 0.303,
      edge = z + s * 0.24
    kit.cylinder(x, y + 0.857, edge, 0.203, 0.018, skylight)
    kit.cylinder(x, y + 0.871, edge, 0.156, 0.015, wine)
    kit.cylinder(x, y + 0.937, edge, 0.113, 0.126, teal, 'y', 140)
    kit.cylinder(x, y + 0.997, edge, 0.121, 0.011, brass)
    kit.cylinder(x, y + 0.895, edge, 0.115, 0.008, brass)
    for (const level of [0.91, 0.978])
      kit.box(x + s * 0.072, y + level, edge, 0.052, 0.014, 0.014, skylight)
    kit.box(x + s * 0.098, y + 0.944, edge, 0.014, 0.081, 0.014, skylight)
    kit.cylinder(x, y + 1.008, edge, 0.104, 0.006, iron)
    for (const offset of [-0.016, 0.016])
      kit.box(x, y + 0.873, edge + s * (0.158 + offset), 0.315, 0.014, 0.012, wood)
    kit.box(x + 0.095, y + 0.855, edge + s * 0.158, 0.032, 0.018, 0.078, wine)
    kit.box(table + s * 0.51, y + 0.794, z, 0.012, 0.026, 1.14, honey)
  }
  for (const bench of [-1, 1]) {
    for (const edge of [-1, 1]) {
      kit.box(table + bench * booth.seat, y + 0.26, z + edge * 0.48, 0.39, 0.52, 0.07, iron)
      kit.cylinder(table + bench * 1.05, y + 0.74, z + edge * 0.48, 0.05, 0.61, skylight)
    }
    for (let i = 0; i < 3; i++)
      kit.box(table + bench * 1.05, y + 0.72 + i * 0.13, z, 0.066, 0.105, 1.2, wood)
    kit.box(table + bench * booth.seat, y + 0.55, z, 0.46, 0.11, 1.21, wine)
  }
  kit.cylinder(table, y + 0.973, z, 0.145, 0.17, amber, 'y', 35)
  for (const edge of [-1, 1]) kit.cylinder(table, y + 0.973 + edge * 0.082, z, 0.151, 0.018, wine)
  kit.cylinder(table, y + 1.059, z, 0.118, 0.006, wood)
}

/**
 * The booth frame: four posts with brackets, planters at each end, two
 * tables and the canopy. Street-level cup positions are appended to `cups`.
 */
function shelter(kit: StreetKit, x: number, y: number, z: number, roof: boolean, cups: V[]) {
  for (const side of [-1, 1]) {
    const postX = x + side * 3.8
    for (const end of [-1, 1]) {
      const postZ = z + end * 1.06
      kit.cylinder(postX, y + 1.65, postZ, 0.123, 3.3, iron)
      for (const h of [0.19, 2.62, 3.14]) kit.cylinder(postX, y + h, postZ, 0.161, 0.062, honey)
      kit.tube(
        new V(postX, y + 2.65, postZ),
        new V(postX - side * 0.68, y + 3.28, postZ),
        0.074,
        iron,
      )
    }

    // Planter with five leafy stems.
    kit.box(postX, y + 0.28, z, 0.68, 0.56, 1.47, wood)
    for (let i = -2; i <= 2; i++)
      kit.tube(
        new V(postX, y + 0.52, z),
        new V(postX + i * 0.14, y + 1.1 + 0.32 * Math.cos(i), z + i * 0.26),
        0.23,
        leaf,
      )

    const table = x + side * booth.table
    cafeTable(kit, table, y, z)
    if (!roof) cups.push(new V(table, y + 1.02, z))
  }
  kit.box(
    x,
    y + canopyY,
    z,
    booth.halfWidth * 2,
    canopyThickness,
    booth.halfDepth * 2,
    roof ? iron : wine,
  )
  kit.box(x, y + 3.2, z, 7.68, 0.065, 0.14, honey)
  if (roof)
    festoon(kit, new V(x - 3.8, y + 3.18, z + 1.06), new V(x + 3.8, y + 3.18, z + 1.06), false)
}

/**
 * Furnishes a refuge with a booth and pavilion. Street-level booths also get
 * a café sign on the canopy; its light position is appended to `lights`.
 */
export function furnishRefuge(kit: StreetKit, site: Refuge, cups: V[], lights: V[]) {
  const {
    center: { x, y: floor, z },
    roof,
  } = site
  if (!roof) {
    kit.datum = streetElevation(x, z)
    const depth = kit.datum - footing(x, z, booth.halfWidth * 2, booth.halfDepth * 2).low
    if (depth > 0.01)
      kit.box(x, floor - depth / 2, z, booth.halfWidth * 2, depth, booth.halfDepth * 2, iron)
  }
  shelter(kit, x, floor, z, roof, cups)
  pavilion(kit, site)
  if (roof) return
  // Seat the panel on the canopy. Overlap puts the two front faces at
  // exactly the same depth and hides the lower border as the camera moves.
  const y = sidewalkTop + canopyY + (canopyThickness + signHeight) / 2
  const branch = cafeIndex(x, z)
  const tint = branch > 1 && branch % 2 ? teal : amber
  kit.box(x, y, z + 1.26, 4.2, signHeight, 0.18, tint, cafeTags[branch])
  lights.push(new V(x, y - 0.2, z + 1.43))
  kit.datum = -1
}

/**
 * Covers a 3-6 m lane between `block` and a parallel ground-level block to
 * its east with awnings, a clerestory and lantern festoons every 6 m. Only
 * even-seeded ground blocks qualify; lamp positions go to `lights`.
 */
export function coveredLane(kit: StreetKit, lane: Passage, lights: V[]) {
  const { start, end, width: gap, line: mid } = lane
  const previous = kit.datum
  // Pitch the roof along the passage. Both eaves share the centreline
  // height so the transverse beams and lantern strings stay level.
  let a = start,
    left = streetElevation(mid, start)
  while (a < end) {
    const b = Math.min(end, (Math.floor(a / streetStep) + 1) * streetStep)
    const right = streetElevation(mid, b)
    kit.datum = (left + right) / 2
    const z = (a + b) / 2,
      rise = right - left
    for (const side of [-1, 1]) {
      kit.box(mid + side * gap * 0.31, canopyHeight, z, gap * 0.38, 0.13, b - a, iron, 0, rise)
      kit.box(mid + side * gap * 0.12, 5.79, z, 0.086, 0.26, b - a, wood, 0, rise)
    }
    kit.box(mid, 5.94, z, gap * 0.27, 0.07, b - a, skylight, 0, rise)
    a = b
    left = right
  }
  for (let z = start + 2; z < end - 1; z += 6) {
    kit.datum = streetElevation(mid, z)
    kit.box(mid, 5.51, z, gap, 0.2, 0.14, wood)
    festoon(kit, new V(mid - gap / 2, 5.4, z), new V(mid + gap / 2, 5.4, z), true)
    lights.push(new V(mid, 4.4, z))
  }
  kit.datum = previous
}
