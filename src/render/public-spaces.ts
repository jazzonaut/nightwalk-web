// Merged Metalwork models for the civic public spaces listed in core/places.ts `spaces`.
// Each design is built once per side of the court's centre line (x = 0); most halves mirror.

import { furnitureAxis } from '../core/public-spaces.ts'
import { basket } from '../core/streetball.ts'
import {
  Metalwork,
  type Point,
  tau,
  sides,
  slate,
  steel,
  brass,
  porcelain,
  copper,
  warm,
  ice,
  red,
} from './metalwork.ts'

const { sin, cos } = Math

// Negative paint indices select optical finishes in the river shader (see metalwork.ts).
const water = -8,
  court = -9

/** Distance in metres from the court centre line to each half's furniture axis. */
const halfOffset = furnitureAxis

/** Indices into core/places.ts `spaces`. Kind 1 (Compass plaza) uses the instanced arcade. */
const Space = {
  WinterGarden: 0,
  CascadeFountain: 2,
  StreetballCourt: 3,
  LanternMarket: 4,
  SculptureWalk: 5,
  CraneYard: 6,
  QuayPromenade: 7,
} as const

/** Glasshouse arches with a slate planting bed and copper-stemmed foliage. */
function winterGarden(m: Metalwork, x: number) {
  m.box([x, 0.33, 0], [2.48, 0.58, 11.48], slate)
  for (const s of sides) m.box([x + s * 1.22, 0.64, 0], [0.065, 0.093, 11.56], brass)
  for (let i = -3; i <= 3; i++) {
    const z = i * 1.62
    for (let j = 0; j < 13; j++) {
      const angle = (tau * j) / 13 + i,
        radius = 0.54 + 0.23 * cos(j * 4)
      const leafAt: Point = [
        x + radius * cos(angle),
        1.53 + 0.61 * sin(j * 7 + i),
        z + radius * sin(angle),
      ]
      m.rod([x, 0.62, z], leafAt, 0.023, copper)
      m.box(leafAt, [0.16, 0.049, 0.52], j % 3 ? 0x499969 : 0x70b689, -0.62, -angle + 0.5)
      if (j % 4 === 0) m.orb(leafAt, [0.071, 0.12, 0.071], warm)
    }
    for (let j = 0; j < 16; j++) {
      const arch = (k: number): Point => [
        x + 1.52 * cos((k * Math.PI) / 16),
        2.62 + 1.48 * sin((k * Math.PI) / 16),
        z,
      ]
      m.rod(arch(j), arch(j + 1), 0.061, brass)
    }
    for (const s of sides) m.rod([x + 1.52 * s, 0, z], [x + 1.52 * s, 2.62, z], 0.065, steel)
  }
  m.rod([x, 4.1, -5], [x, 4.1, 5], 0.093, brass)
}

/** Two tiered basins per side with a ring of parabolic water jets. */
function cascadeFountain(m: Metalwork, x: number) {
  for (const s of sides) {
    const z = s * 3.74
    m.drum([x, 0.26, z], 1.68, 0.46, slate, 1.85)
    m.ring([x, 0.51, z], 1.8, 0.102, brass, true)
    m.drum([x, 0.51, z], 1.74, 0.05, water)
    m.drum([x, 1.05, z], 0.51, 1.13, copper, 0.17)
    m.drum([x, 1.75, z], 0.2, 0.41, brass, 0.87)
    m.ring([x, 1.96, z], 0.87, 0.062, ice, true)
    for (let i = 0; i < 12; i++) {
      const angle = (i * tau) / 12
      const jet = (t: number): Point => [
        x + (1.52 - t * 1.46) * cos(angle),
        0.52 + t * 1.49 + 5.5 * t * (1 - t),
        z + (1.52 - t * 1.46) * sin(angle),
      ]
      for (let j = 0; j < 12; j++) m.rod(jet(j / 12), jet((j + 1) / 12), 0.026, water)
    }
  }
}

/** Basketball hoop facing the court centre. `side` is -1 or 1. */
function streetballHoop(m: Metalwork, x: number, side: number) {
  m.rod([x + side, 0, 0], [x + side, 3.74, 0], 0.115, steel)
  m.rod([x + side, 3, 0], [x, 3.65, 0], 0.086, steel)
  m.box([x, 3.53, 0], [0.13, 1.19, 1.93], slate)
  for (const s of sides) {
    m.box([x - side * 0.078, 3.53, s * 0.91], [0.035, 1.16, 0.047], porcelain)
    m.box([x - side * 0.078, 3.53 + s * 0.54, 0], [0.035, 0.045, 1.84], porcelain)
  }
  const rimX = x - side * basket.rimInset
  m.ring([rimX, basket.height, 0], 0.27, 0.025, 0xff5920, true)
  m.rod([x, basket.height, 0], [rimX, basket.height, 0], 0.03, brass)
  // Net: twelve pairs of crossed cords from the rim to a narrower base.
  for (let j = 0; j < 12; j++)
    for (const s of sides) {
      const top = (j * tau) / 12,
        bottom = top + s * 0.84
      m.rod(
        [rimX + 0.27 * cos(top), basket.height, 0.27 * sin(top)],
        [rimX + 0.18 * cos(bottom), 2.63, 0.18 * sin(bottom)],
        0.008,
        porcelain,
      )
    }
}

/** Curved strings of silk lanterns above the working market. */
function lanternMarket(m: Metalwork, x: number) {
  const step = 1 / 6
  for (let j = -1; j <= 1; j++) {
    const z = j * 5
    m.rod([x, 0, z], [x, 6.12, z], 0.065, brass)
    for (let i = 0; i < 6; i++) {
      const u = i / 6,
        y = 5.37 + 0.75 * u * u
      m.rod([x * u, y, z], [x * (u + step), 5.37 + 0.75 * (u + step) ** 2, z], 0.027, slate)
      if (!i) continue
      m.orb([x * u, y - 0.35, z], [0.205, 0.31, 0.205], i % 2 ? warm : ice)
      for (const s of sides) m.drum([x * u, y - 0.35 + s * 0.28, z], 0.14, 0.088, brass)
    }
  }
}

/** Plinths carrying a fan of seven upright rings, one in ice. */
function sculptureWalk(m: Metalwork, x: number) {
  for (const s of sides) {
    const z = 3.6 * s
    m.drum([x, 0.41, z], 1.42, 0.76, slate, 1.18)
    m.ring([x, 0.81, z], 1.12, 0.058, warm, true)
    for (let j = 0; j < 7; j++) {
      const yaw = j * 0.44
      const loop = (t: number): Point => [
        x + 1.22 * cos(t) * cos(yaw),
        2.59 + 1.78 * sin(t),
        z + 1.22 * cos(t) * sin(yaw),
      ]
      for (let i = 0; i < 32; i++)
        m.rod(loop((i * tau) / 32), loop(((i + 1) * tau) / 32), 0.049, j === 3 ? ice : brass)
    }
  }
}

/** A lattice tower crane on the negative side and a stack of steel pipes on the positive side. */
function craneYard(m: Metalwork, x: number, side: number) {
  const paint = 0xe39b34
  if (side >= 0) {
    for (let i = 0; i < 7; i++)
      m.rod(
        [x + 0.46 * (i % 3), 0.25 + 0.43 * Math.floor(i / 3), -4],
        [x + 0.46 * (i % 3), 0.25 + 0.43 * Math.floor(i / 3), 4],
        0.21,
        steel,
      )
    return
  }

  // Mast: four chords with zigzag bracing every 1.5 m.
  for (const s of sides)
    for (const t of sides)
      m.rod([x + s * 0.68, 0, t * 0.68], [x + s * 0.68, 21, t * 0.68], 0.086, paint)
  for (let i = 0; i < 14; i++)
    for (const s of sides) {
      const brace = i % 2 ? 0.68 : -0.68,
        y = i * 1.5
      m.rod([x + brace, y, s * 0.68], [x - brace, y + 1.5, s * 0.68], 0.064, paint)
      m.rod([x + s * 0.68, y, brace], [x + s * 0.68, y + 1.5, -brace], 0.064, paint)
      m.rod([x - 0.68, y, s * 0.68], [x + 0.68, y, s * 0.68], 0.058, steel)
    }

  // Jib with its stays, then cab, beacon and hook.
  for (const s of sides) {
    m.rod([x - 1.5, 18, s * 0.44], [7, 18, s * 0.44], 0.097, paint)
    m.rod([x, 21, s * 0.44], [5, 18, s * 0.44], 0.039, steel)
  }
  m.rod([x - 1.5, 19, 0], [7, 19, 0], 0.09, paint)
  for (let i = -7; i < 7; i++)
    for (const s of sides) m.rod([i, 18, s * 0.44], [i + 0.5, 19, 0], 0.067, paint)
  m.box([x, 17, 1], [1.42, 1.55, 1.24], steel)
  m.box([x, 17.28, 1.64], [1.21, 0.82, 0.05], warm)
  m.orb([x, 21, 0], [0.17, 0.22, 0.17], red)
  m.rod([4.5, 18, 0], [4.5, 7, 0], 0.036, steel)
  m.ring([4.5, 6.78, 0], 0.22, 0.056, paint)
}

/** Timber boardwalk with lamp bollards, swagged chains, life rings and benches. */
function quayPromenade(m: Metalwork, x: number, side: number) {
  for (let j = -8; j <= 8; j++) m.box([x, 0.067, j * 0.72], [3, 0.063, 0.698], 0x87513a)
  for (let i = -3; i <= 3; i++) {
    const z = i * 1.84
    m.drum([x + side, 0.64, z], 0.18, 1.21, steel)
    m.drum([x + side, 1.25, z], 0.22, 0.12, brass)
    m.drum([x + side, 1.37, z], 0.12, 0.18, warm)
    if (i === 3) continue
    const chain = (t: number): Point => [x + side, 1.13 - 0.32 * sin(t * Math.PI), z + t * 1.84]
    for (let j = 0; j < 8; j++) m.rod(chain(j / 8), chain((j + 1) / 8), 0.031, brass)
  }
  for (const s of sides) {
    m.ring([x + side * 0.78, 0.73, s * 3.68], 0.41, 0.113, 0xff631f)
    m.box([x, 0.44, s * 3.68], [0.6, 0.15, 2.13], brass)
    for (const t of sides) m.box([x, 0.28, s * 3.68 + t * 0.84], [0.39, 0.37, 0.13], slate)
  }
}

/**
 * Build the merged geometry for public space `kind` (an index into core/places.ts `spaces`),
 * centred on the origin at pavement level. The smallest civic site has 16 m between pavement
 * edges; all furniture fits inside this footprint with the pickup and both approaches clear.
 */
export function courtModel(kind: number) {
  const m = new Metalwork()
  if (kind === Space.StreetballCourt) m.box([0, basket.surface - 0.009, 0], [14, 0.018, 12], court)
  for (const side of sides) {
    const x = side * halfOffset
    if (kind === Space.WinterGarden) winterGarden(m, x)
    else if (kind === Space.CascadeFountain) cascadeFountain(m, x)
    else if (kind === Space.StreetballCourt) streetballHoop(m, x, side)
    else if (kind === Space.LanternMarket) lanternMarket(m, x)
    else if (kind === Space.SculptureWalk) sculptureWalk(m, x)
    else if (kind === Space.CraneYard) craneYard(m, x, side)
    else if (kind === Space.QuayPromenade) quayPromenade(m, x, side)
  }
  return m.build()
}
