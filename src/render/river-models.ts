// Procedural river landmark monuments: the Tidewheel, Meridian Observatory, Floodlight
// Stadium and Glasswater Twins, each standing on an elliptical promenade deck. Models are
// baked by Metalwork into one indexed mesh per design. Units are metres, origin at deck level.

import { worldgen } from '../core/config.ts'
import { foundations } from '../core/places.ts'
import {
  Metalwork,
  type Point,
  tau,
  sides,
  steel,
  brass,
  slate,
  porcelain,
  copper,
  glass,
  warm,
  ice,
  red,
  bulb,
  pitch,
} from './metalwork.ts'

const { sin, cos } = Math

/** Height in metres of the Tidewheel axle above the deck; the vertex shader turns the rim here. */
export const wheelHubHeight = 37

/**
 * The Tidewheel: an A-frame on four splayed legs carries a twin rim of 28 m and 30 m radius
 * with 24 glass cabins. Rim parts use the rotating-rim sentinel pivot (x = 100); each cabin
 * stores its own pivot offset from the hub so it swings round while hanging level.
 */
function wheel(metal: Metalwork) {
  for (const s of sides) {
    // Splayed A-frame legs with their footings.
    for (const t of sides) {
      metal.rod([s * 16, 0, t * 8], [0, wheelHubHeight, t * 3], 1.06, porcelain)
      metal.rod([s * 16, 0, t * 9], [0, wheelHubHeight, t * 4], 0.099, ice)
      metal.drum([s * 16, 1, t * 8], 2, 2, steel, 1.55)
    }
    metal.rod([-12, 9, s * 7], [12, 9, s * 7], 0.46, steel)
    metal.drum([0, wheelHubHeight, s * 4], 3, 1.2, brass, 3, Math.PI / 2)
    metal.ring([0, wheelHubHeight, s * 4.65], 2.4, 0.17, warm)
    metal.orb([0, wheelHubHeight, s * 4.7], [1.75, 1.75, 0.55], glass)
  }
  metal.rod([0, wheelHubHeight, -5], [0, wheelHubHeight, 5], 1.1, steel)

  // Rotating rim: lattice between the two rings, spokes and bulbs.
  metal.pivot = [100, 0]
  /** Point on the rim plane at `angle` radians and `radius` metres from the hub, at depth `z`. */
  const point = (angle: number, radius: number, z: number): Point => [
    radius * cos(angle),
    wheelHubHeight + radius * sin(angle),
    z,
  ]
  for (const s of sides) {
    for (const radius of [28, 30])
      metal.ring([0, wheelHubHeight, s * 1.56], radius, 0.23, porcelain)
    metal.ring([0, wheelHubHeight, s * 1.8], 30, 0.086, ice)
    metal.ring([0, wheelHubHeight, s * 1.8], 28, 0.075, warm)
    for (let i = 0; i < 72; i++) {
      const angle = (i * tau) / 72
      const nextAngle = ((i + 1) * tau) / 72
      metal.rod(point(angle, 28, 1.56 * s), point(nextAngle, 30, 1.56 * s), 0.13, steel)
      metal.rod(point(angle, 30, 1.56 * s), point(nextAngle, 30, -1.56 * s), 0.083, steel)
      metal.rod(point(angle, 3, 2.5 * s), point(angle + 0.082 * s, 28, 1.56 * s), 0.056, porcelain)
      metal.orb(point(angle, 29, 1.62 * s), [0.2, 0.2, 0.2], bulb)
    }
  }

  // Cabins hanging below each of 24 rim points.
  for (let i = 0; i < 24; i++) {
    const angle = (i * tau) / 24
    const x = 30 * cos(angle)
    const y = wheelHubHeight + 30 * sin(angle)
    metal.pivot = [x, y - wheelHubHeight]
    metal.rod([x, y, -1.8], [x, y, 1.8], 0.25, brass)
    for (const s of sides) {
      metal.rod([x, y, s * 1.64], [x, y - 1.42, s * 1.28], 0.108, steel)
      metal.drum([x, y - 2.55 + s * 1.04, 0], 1.48, 0.31, copper, 1.48 + s * 0.14)
      metal.drum([x, y - 2.55 + s * 0.84, 0], 1.44, 0.105, i % 3 ? warm : ice)
    }
    metal.drum([x, y - 2.55, 0], 1.36, 1.9, glass)
    for (let j = 0; j < 8; j++)
      metal.box(
        [x + 1.36 * cos((j * tau) / 8), y - 2.55, 1.36 * sin((j * tau) / 8)],
        [0.11, 1.84, 0.11],
        brass,
      )
  }
}

/**
 * The Meridian Observatory: a 70 m core braced by twelve leaning legs, topped by two
 * stacked glass galleries, a copper dome and a striped mast with a red beacon.
 */
function observatory(metal: Metalwork) {
  metal.drum([0, 35, 0], 6, 70, slate, 2.6)
  for (let j = 0; j < 12; j++) {
    const angle = (j * tau) / 12
    /** Point at `radius` metres from the axis along this leg's bearing, at `height` metres. */
    const leg = (radius: number, height: number): Point => [
      radius * cos(angle),
      height,
      radius * sin(angle),
    ]
    metal.rod(leg(12, 0), leg(4, 32), 0.62, porcelain)
    metal.rod(leg(4, 32), leg(3, 66), 0.62, porcelain)
    metal.rod(leg(4.75, 32), leg(3.75, 66), 0.09, ice)
    metal.rod(leg(3, 55), leg(14, 68), 0.42, brass)
  }
  for (const height of [32, 54, 57]) metal.drum([0, height, 0], height === 32 ? 5 : 4, 0.5, warm)
  metal.drum([0, 64, 0], 5, 9, steel, 16)

  // Two stacked glass galleries, each with a mullioned, outward-leaning screen.
  for (let j = 0; j < 2; j++) {
    const y = 69 + j * 5
    const radius = 16 - j * 2
    metal.drum([0, y + 2, 0], radius, 4, glass, radius - 0.7)
    metal.drum([0, y, 0], radius + 1, 0.85, brass)
    metal.ring([0, y + 0.48, 0], radius + 0.78, 0.13, warm, true)
    for (let i = 0; i < 48; i++) {
      const angle = (i * tau) / 48
      metal.rod(
        [radius * cos(angle), y, radius * sin(angle)],
        [(radius - 0.7) * cos(angle), y + 4, (radius - 0.7) * sin(angle)],
        0.106,
        porcelain,
      )
    }
  }

  // Dome, mast and beacon.
  metal.drum([0, 80, 0], 15, 3, copper, 8)
  metal.ring([0, 78.5, 0], 15, 0.21, ice, true)
  metal.orb([0, 81, 0], [8, 4, 8], steel)
  metal.drum([0, 94, 0], 1.42, 23, porcelain, 0.18)
  for (let i = 0; i < 6; i++)
    metal.drum([0, 86 + i * 2, 0], 2 - i * 0.23, 0.39, i % 2 ? red : slate)
  metal.orb([0, 106, 0], [0.48, 0.68, 0.48], red)
}

/**
 * The Floodlight Stadium: an elliptical bowl (minor axis 0.65 of major) of stepped tiers
 * around a pitch, with a wavy diagonal roof truss, two goals and four floodlight towers.
 */
function stadium(metal: Metalwork) {
  /** Point on the ellipse at step `i` of 64 around, major radius `radius`, height `height`. */
  const bowl = (i: number, radius: number, height: number): Point => [
    radius * cos((i * tau) / 64),
    height,
    0.65 * radius * sin((i * tau) / 64),
  ]
  metal.box([0, 0.21, 0], [38, 0.3, 21], pitch)
  for (let j = 0; j < 9; j++) {
    const radius = 24 + j * 1.06
    metal.ring([0, 1 + j * 0.85, 0], radius, 0.74, j % 3 === 0 ? copper : steel, true, 0.65)
  }

  // Roof truss: crossing diagonals rising to a crest that waves twice around the bowl.
  for (let i = 0; i < 64; i++) {
    const crest = 14 + 3 * cos((i * tau) / 32)
    metal.rod(bowl(i, 32, 0), bowl(i + 2, 38, crest), 0.42, porcelain)
    metal.rod(bowl(i, 32, 0), bowl(i - 2, 38, crest), 0.25, brass)
    metal.rod(bowl(i, 38, crest), bowl(i, 24, 13), 0.19, steel)
    metal.rod(bowl(i, 38, crest), bowl(i + 1, 38, 14 + 3 * cos(((i + 1) * tau) / 32)), 0.31, ice)
    metal.rod(bowl(i, 32, 2), bowl(i + 1, 32, 2), 0.9, slate)
    if (i % 2 === 0) metal.rod(bowl(i, 30, 7), bowl(i + 1, 30, 7), 0.23, warm)
  }

  // Goals: posts, crossbar and net struts at each end of the pitch.
  for (const s of sides) {
    for (const t of sides)
      metal.rod([s * 18, 0.38, t * 2.3], [s * 18, 2.39, t * 2.3], 0.089, porcelain)
    metal.rod([s * 18, 2.39, -2.3], [s * 18, 2.39, 2.3], 0.094, porcelain)
    for (let j = -5; j <= 5; j++)
      metal.rod([s * 18, 2.39, j * 0.45], [s * 19, 0.28, j * 0.45], 0.026, steel)
  }
  metal.ring([0, 13, 0], 24, 0.48, porcelain, true, 0.65)
  metal.ring([0, 12.7, 0], 24, 0.21, warm, true, 0.65)

  // Four corner floodlight towers with a 7 x 3 grid of lamps.
  for (const s of sides)
    for (const t of sides) {
      const x = s * 22
      const z = t * 15
      metal.rod([x, 0, z], [x, 25, z], 0.5, slate)
      metal.box([x, 25, z], [6.4, 3.15, 0.66], steel)
      for (let i = -3; i <= 3; i++)
        for (let j = -1; j <= 1; j++)
          metal.orb([x + i * 0.84, 25 + j * 0.84, z - t * 0.38], [0.36, 0.36, 0.18], bulb)
    }
}

/**
 * The Glasswater Twins: two tapering glass towers 28 m apart, joined by two glazed sky
 * bridges, each crowned by a raked parapet and a cluster of red-tipped masts.
 */
function twins(metal: Metalwork) {
  for (const s of sides) {
    const x = 14 * s
    metal.drum([x, 48, 0], 10, 96, glass, 7)
    for (let i = 0; i < 24; i++) {
      const angle = (i * tau) / 24
      metal.rod(
        [x + 10 * cos(angle), 0, 10 * sin(angle)],
        [x + 7 * cos(angle), 96, 7 * sin(angle)],
        0.155,
        i % 6 ? steel : ice,
      )
    }
    for (let i = 1; i <= 24; i++)
      metal.drum([x, i * 4, 0], 10.28 - i / 8, 0.49, i % 6 ? steel : warm)
    // Faceted parapet with a raked, illuminated edge and inset plant room.
    metal.drum([x, 97, 0], 5.62, 2.4, slate)
    metal.ring([x, 98.23, 0], 5.59, 0.12, ice, true)
    for (let i = 0; i < 36; i++) {
      const angle = (i * tau) / 36
      // The parapet rises towards the outer side of each tower.
      const height = 6 + 4.6 * s * cos(angle)
      metal.box(
        [x + 6.86 * cos(angle), 96 + height / 2, 6.86 * sin(angle)],
        [0.19, height, 1.08],
        i % 3 ? copper : steel,
        0,
        -angle,
      )
      metal.box(
        [x + 6.97 * cos(angle), 96 + height, 6.97 * sin(angle)],
        [0.16, 0.28, 1.21],
        ice,
        0,
        -angle,
      )
      if (i % 3 === 0)
        metal.rod(
          [x + 7 * cos(angle), 96, 7 * sin(angle)],
          [x + 7 * cos(angle), 96 + height, 7 * sin(angle)],
          0.083,
          brass,
        )
    }
    for (let i = -2; i <= 2; i++) {
      const height = 15 - 4 * Math.abs(i)
      metal.rod([x + i, 97, 0], [x + i, 97 + height, 0], 0.25, porcelain)
      metal.orb([x + i, 97 + height, 0], [0.26, 0.4, 0.26], red)
    }
  }

  // Sky bridges with zig-zag truss sides.
  for (const y of [40, 76]) {
    metal.box([0, y, 0], [20, 4, 5], glass)
    for (const s of sides) {
      metal.box([0, y + s * 2, 0], [20, 0.41, 5.6], brass)
      metal.box([0, y - 2.25, s * 2.68], [19, 0.13, 0.14], warm)
      for (let j = -4; j < 4; j++)
        metal.rod(
          [j * 2, y + 2 * (j % 2 ? 1 : -1), s * 2.56],
          [(j + 1) * 2, y - 2 * (j % 2 ? 1 : -1), s * 2.56],
          0.16,
          porcelain,
        )
    }
  }
}

/** Builders indexed by monument kind, in the order of `monuments` and `foundations`. */
const designs = [wheel, observatory, stadium, twins]

/**
 * Bakes the monument of `kind` on its elliptical deck into one indexed geometry with
 * `paint` and `pivot` attributes. The deck radius along x comes from `foundations`.
 */
export function riverModel(kind: number) {
  const metal = new Metalwork()
  const [radius, halfDepth] = foundations[kind]
  // Ellipse aspect (z radius over x radius).
  const depth = halfDepth / radius
  // Wall height below deck down to the river bed.
  const height =
    worldgen.waterways.island_height[1] +
    worldgen.waterways.water_drop_m +
    worldgen.waterways.wading_depth
  // A recessed retaining wall meets the slope. The promenade projects
  // beyond it, with a safety rail and low lights on alternating posts.
  metal.deck(radius, depth, height)
  /** Point on the deck edge at `angle` radians, `y` metres above the deck. */
  const rim = (angle: number, y: number): Point => [radius * cos(angle), y, halfDepth * sin(angle)]
  for (let i = 0; i < 64; i++) {
    const angle = (i * tau) / 64
    metal.rod(rim(angle, 0), rim(angle, 1.14), 0.065, steel)
    if (i % 4 === 0) metal.orb(rim(angle, 1.21), [0.115, 0.14, 0.115], warm)
    if (i % 2 === 0) {
      const x = (radius - 1.15) * cos(angle)
      const z = (halfDepth - 1.15 * depth) * sin(angle)
      metal.rod([x, -height, z], [x, -0.7, z], 0.32, steel)
    }
  }
  for (const y of [0.54, 1.12]) metal.ring([0, y, 0], radius, 0.065, steel, true, depth)
  metal.ring([0, -0.34, 0], radius, 0.12, brass, true, depth)
  metal.ring([0, -0.6, 0], radius, 0.045, warm, true, depth)

  designs[kind](metal)
  return metal.build()
}
