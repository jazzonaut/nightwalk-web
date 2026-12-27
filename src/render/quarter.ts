// Street-quarter fittings built from the street kit: the terrace pavilion
// around each refuge booth, and rooftop water tanks, fire escapes and
// utility risers on building service faces.

import { Color, Vector3 as V } from 'three'

import type { Block } from '../core/buildings.ts'
import { scenery, worldgen } from '../core/config.ts'
import { streetElevation } from '../core/street-elevation.ts'
import { sidewalkTop } from '../core/crosswalks.ts'
import { booth, type Refuge } from '../core/refuges.ts'
import { fraction } from '../core/seed.ts'
import { district } from './districts.ts'
import { type StreetKit, amber, iron, wood } from './street-kit.ts'

const brass = new Color(0.63, 0.27, 0.075)
const copper = new Color('#99573b'),
  zinc = new Color('#64747e'),
  cable = new Color('#191928')

/** Curtain fabric per district. */
const fabrics = [new Color('#9c3e39'), new Color('#326774'), new Color('#64517f')]

/** Emissive paper for the pavilion lanterns (values above 1 bloom). */
const paper = new Color(1.45, 0.51, 0.14)

// Street kit detail kinds. Posters use `posterDetail + variant` for variants 0-3.
const posterDetail = 7,
  curtainDetail = 11,
  beaconDetail = 12

/**
 * Timber pavilion around a refuge booth: deck, back and end screens,
 * posters, curtains, paper lanterns and a gutter with runoff. The middle bay
 * stays open; the lowered side screens frame the street from the benches
 * and keep the approach to the centre aisle clear.
 */
export function pavilion(kit: StreetKit, site: Refuge) {
  const {
    center: { x, y, z },
    roof,
    seed,
  } = site
  const area = district(x, z),
    fabric = fabrics[area]
  const front = z + booth.halfDepth
  const back = z - booth.halfDepth + 0.06
  kit.box(x, y + 0.018, z, 8.35, 0.036, 2.68, wood)

  for (const side of [-1, 1]) {
    const bayCenter = x + side * booth.table
    // Keep the outer edges fixed and end the ground screens at the inner seats.
    const inset = roof ? 0 : (3.76 / 2 - booth.seat - 0.23) / 2
    const panel = bayCenter + side * inset

    // Back screen, poster and rail.
    kit.box(panel, y + 1.56, back, 3.76 - 2 * inset, 3.08, 0.095, wood)
    const posterVariant = side < 0 ? area : seed % 10 === 4 ? 3 : 2
    kit.box(bayCenter, y + 1.79, back + 0.061, 1.55, 1.55, 0.02, iron, posterDetail + posterVariant)
    kit.box(panel, y + 1.02, back + 0.16, 3.56 - 2 * inset, 0.09, 0.25, copper)
    for (const edge of [-1, 1]) {
      kit.box(bayCenter + edge * 1.03, y + 1.65, back + 0.07, 0.08, 3.3, 0.1, iron)
      kit.box(bayCenter + edge * 1.24, y + 2.93, front, 0.8, 0.65, 0.035, fabric, curtainDetail)
    }

    // Slatted end screen and corner post.
    kit.box(x + side * 3.99, y + 1.47, z, 0.12, 2.94, 2.64, wood)
    for (let j = 0; j < 7; j++)
      kit.box(x + side * 3.9, y + 2.12, z - 0.99 + j * 0.33, 0.08, 1.89, 0.049, copper)
    kit.box(x + side * 3.95, y + 1.24, front - 0.05, 0.19, 2.48, 0.18, iron)

    // Low front screen and header beam.
    kit.box(panel, y + 0.32, front - 0.12, 3.67 - 2 * inset, 0.64, 0.13, wood)
    kit.box(panel, y + 0.68, front - 0.12, 3.67 - 2 * inset, 0.09, 0.22, copper)
    kit.box(bayCenter, y + 2.49, front - 0.14, 3.68, 0.09, 0.12, wood)

    // Three hanging paper lanterns per bay.
    for (let j = -1; j <= 1; j++) {
      const lanternX = bayCenter + j * 0.73
      kit.cylinder(lanternX, y + 2.98, z, 0.037, 0.56, cable)
      kit.cylinder(lanternX, y + 2.47, z, 0.38, 0.52, paper)
      for (const h of [2.29, 2.65]) kit.cylinder(lanternX, y + h, z, 0.39, 0.023, copper)
      for (const h of [2.19, 2.75]) kit.cylinder(lanternX, y + h, z, 0.31, 0.065, iron)
    }

    const drain = x + side * 3.82
    kit.cylinder(drain, y + 3.11, front + 0.122, 0.104, 0.17, copper)
    kit.spout(drain, y + 3.03, front + 0.122, y)
  }

  kit.box(x, y + 3.16, front, 8.42, 0.15, 0.19, iron)
  if (roof) kit.box(x, y + 1.54, back, 1.12, 3.08, 0.09, wood)
}

/** A timber water tank on an iron stand at the minimum x and z corner of the roof. */
function waterTank(kit: StreetKit, { min, max }: Block['box']) {
  const x = min.x + 3.1,
    z = min.z + 3.1,
    y = max.y
  for (const s of [-1, 1]) {
    for (const r of [-1, 1]) kit.box(x + s * 1.24, y + 1, z + r * 1.24, 0.18, 2, 0.18, iron)
    kit.bar(
      new V(x - 1.2, y + 0.1, z + s * 1.24),
      new V(x + 1.2, y + 1.92, z + s * 1.24),
      0.11,
      zinc,
    )
  }
  kit.cylinder(x, y + 3.66, z, 3.62, 3.6, wood)
  for (let i = 0; i < 12; i++) {
    const angle = (i * Math.PI) / 6
    kit.box(
      x + 1.8 * Math.sin(angle),
      y + 3.63,
      z + 1.8 * Math.cos(angle),
      0.06,
      3.51,
      0.06,
      copper,
    )
  }

  // Access ladder, hoops, conical lid, beacon and overflow pipe.
  for (const s of [-1, 1]) kit.box(x + 0.37 * s, y + 3, z + 2, 0.052, 6, 0.052, zinc)
  for (let j = 0; j < 14; j++) kit.box(x, y + 0.32 + j * 0.41, z + 2, 0.77, 0.05, 0.06, zinc)
  for (const h of [1.9, 2.36, 3.65, 4.93, 5.42]) kit.cylinder(x, y + h, z, 3.71, 0.104, iron)
  kit.cylinder(x, y + 5.54, z, 3.88, 0.21, zinc)
  kit.cylinder(x, y + 5.74, z, 1.54, 0.21, iron)
  kit.cylinder(x, y + 6.05, z, 0.18, 0.41, amber, 'y')
  kit.cylinder(x + 1.96, y + 1.68, z, 0.16, 3.36, copper)
  kit.cylinder(x + 1.84, y + 3.32, z, 0.17, 0.39, copper, 'x')
}

/**
 * A zigzag iron stair with narrow landings on the service face, up to four
 * floors. These sit outside the structural envelope like the existing balconies.
 */
function escapeStair(kit: StreetKit, block: Block) {
  const { min, max } = block.box
  const x = (min.x + max.x) / 2,
    z = min.z - 1.13
  const { floor_height: rise, ground_floor_height: base } = worldgen.facades
  // Start at the first floor that clears the uphill pavement, including the brace.
  const approach = Math.max(...[-2.75, 0, 2.75].map((dx) => streetElevation(x + dx, z)))
  const threshold = sidewalkTop + approach - kit.datum + rise
  for (let i = 0; i < 4; i++) {
    const y = base + rise * (i + 1)
    if (y + 1.2 > max.y) break
    if (y < threshold) continue
    const side = i % 2 ? 1 : -1
    const landing = x + side * 2

    // Landing with posts, handrails, fascia and a diagonal brace to the wall.
    kit.box(landing, y, z, 1.45, 0.15, 2.08, iron)
    for (const dx of [-0.67, 0.67])
      kit.box(landing + dx, y + 0.52, z - 0.97, 0.064, 1.05, 0.064, zinc)
    for (const h of [0.55, 1.04]) kit.box(landing, y + h, z - 0.97, 1.42, 0.05, 0.05, copper)
    kit.box(landing, y - 0.14, z - 0.91, 1.33, 0.056, 0.13, brass)
    kit.bar(new V(landing, y - 1.34, min.z), new V(landing, y - 0.12, z - 0.89), 0.083, iron)
    if (i === 3 || y + rise + 1.2 > max.y) break

    // Flight up to the next landing on the opposite side: two rails and 14 treads.
    const line = z + side * 0.48
    for (const h of [-0.08, 1.04]) {
      kit.bar(
        new V(landing, y + h, line - 0.42),
        new V(x - side * 2, y + rise + h, line - 0.42),
        0.067,
        zinc,
      )
    }
    for (let j = 0; j < 14; j++) {
      const t = j / 14,
        treadX = landing - side * 4 * t
      kit.box(treadX, y + t * rise, line, 0.3, 0.06, 0.82, iron)
      if (j % 4 === 0) kit.box(treadX, y + t * rise + 0.51, line - 0.42, 0.04, 1.07, 0.04, zinc)
    }
  }
}

/**
 * A riser with oxidised couplings, a switched distribution box with a
 * district poster, two slack feeds to the far corner and a status light.
 */
function utilityRiser(kit: StreetKit, block: Block) {
  const { min, max } = block.box
  const x = min.x + (block.seed % 2 === 0 && block.seed % 3 !== 0 ? 3.1 : 1.2),
    z = min.z - 0.24,
    y = sidewalkTop + streetElevation(x, z) - kit.datum
  kit.cylinder(x, y + 4, z, 0.17, 8, copper)
  for (const h of [0.44, 2.18, 5.14, 7.95]) kit.cylinder(x, y + h, z, 0.23, 0.12, zinc)
  kit.box(x + 0.58, y + 1.37, z, 0.83, 1.32, 0.35, iron)
  kit.box(x + 0.58, y + 1.37, z - 0.19, 0.74, 1.21, 0.06, zinc)
  kit.box(x + 0.56, y + 1.69, z - 0.224, 0.62, 0.62, 0.014, iron, posterDetail + district(x, z))
  for (const slack of [0, 1]) {
    let previous = new V(x, y + 8, z)
    for (let j = 1; j <= 6; j++) {
      const t = j / 6
      const point = new V(
        x + (max.x - 1.2 - x) * t,
        y + 8 - (1.1 + slack * 0.48) * 4 * t * (1 - t),
        z - 0.23 * Math.sin(t * Math.PI),
      )
      kit.bar(previous, point, 0.034, cable)
      previous = point
    }
  }
  kit.box(max.x - 1.2, y + 8, z, 0.22, 0.46, 0.39, zinc)
  kit.box(x + 0.26, y + 1.03, z - 0.24, 0.08, 0.06, 0.028, amber, beaconDetail)
}

/**
 * Service-face details for `block`. `last` marks the top section of a
 * tower, which may carry a water tank. Ground-level blocks may get a fire
 * escape and a utility riser, gated by `scenery.after_dark` chances.
 */
export function serviceDetails(kit: StreetKit, block: Block, last: boolean) {
  // The generic stair is on -Z, which can be a glazed Indigo salon.
  if (block.indigo) return
  const { min, max } = block.box,
    width = max.x - min.x,
    depth = max.z - min.z
  const chances = scenery.after_dark
  if (
    last &&
    !block.roof &&
    width > 12 &&
    depth > 12 &&
    fraction(block.seed, 7241) < chances.tank_chance
  )
    waterTank(kit, block.box)
  if (min.y !== 0 || width < 12 || fraction(block.seed, 7242) >= chances.service_chance) return
  if (max.y > 24 && width >= 15 && !block.panels?.some((p) => p.z < min.z && p.y < 23))
    escapeStair(kit, block)
  utilityRiser(kit, block)
}
