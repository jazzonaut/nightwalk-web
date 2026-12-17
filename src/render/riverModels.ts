import { foundations } from '../core/places.ts'
import { worldgen } from '../core/config.ts'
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
export const hub = 37
function wheel(m: Metalwork) {
  for (const s of sides) {
    for (const t of sides) {
      m.rod([s * 16, 0, t * 8], [0, hub, t * 3], 1.06, porcelain)
      m.rod([s * 16, 0, t * 9], [0, hub, t * 4], 0.099, ice)
      m.drum([s * 16, 1, t * 8], 2, 2, steel, 1.55)
    }
    m.rod([-12, 9, s * 7], [12, 9, s * 7], 0.46, steel)
    m.drum([0, hub, s * 4], 3, 1.2, brass, 3, Math.PI / 2)
    m.ring([0, hub, s * 4.65], 2.4, 0.17, warm)
    m.orb([0, hub, s * 4.7], [1.75, 1.75, 0.55], glass)
  }
  m.rod([0, hub, -5], [0, hub, 5], 1.1, steel)
  m.pivot = [100, 0]
  const point = (a: number, r: number, z: number): Point => [r * cos(a), hub + r * sin(a), z]
  for (const s of sides) {
    for (const r of [28, 30]) m.ring([0, hub, s * 1.56], r, 0.23, porcelain)
    m.ring([0, hub, s * 1.8], 30, 0.086, ice)
    m.ring([0, hub, s * 1.8], 28, 0.075, warm)
    for (let i = 0; i < 72; i++) {
      const a = (i * tau) / 72,
        b = ((i + 1) * tau) / 72
      m.rod(point(a, 28, 1.56 * s), point(b, 30, 1.56 * s), 0.13, steel)
      m.rod(point(a, 30, 1.56 * s), point(b, 30, -1.56 * s), 0.083, steel)
      m.rod(point(a, 3, 2.5 * s), point(a + 0.082 * s, 28, 1.56 * s), 0.056, porcelain)
      m.orb(point(a, 29, 1.62 * s), [0.2, 0.2, 0.2], bulb)
    }
  }
  for (let i = 0; i < 24; i++) {
    const a = (i * tau) / 24,
      x = 30 * cos(a),
      y = hub + 30 * sin(a)
    m.pivot = [x, y - hub]
    m.rod([x, y, -1.8], [x, y, 1.8], 0.25, brass)
    for (const s of sides) {
      m.rod([x, y, s * 1.64], [x, y - 1.42, s * 1.28], 0.108, steel)
      m.drum([x, y - 2.55 + s * 1.04, 0], 1.48, 0.31, copper, 1.48 + s * 0.14)
      m.drum([x, y - 2.55 + s * 0.84, 0], 1.44, 0.105, i % 3 ? warm : ice)
    }
    m.drum([x, y - 2.55, 0], 1.36, 1.9, glass)
    for (let j = 0; j < 8; j++)
      m.box(
        [x + 1.36 * cos((j * tau) / 8), y - 2.55, 1.36 * sin((j * tau) / 8)],
        [0.11, 1.84, 0.11],
        brass,
      )
  }
}
function observatory(m: Metalwork) {
  m.drum([0, 35, 0], 6, 70, slate, 2.6)
  for (let j = 0; j < 12; j++) {
    const a = (j * tau) / 12
    const p = (r: number, h: number): Point => [r * cos(a), h, r * sin(a)]
    m.rod(p(12, 0), p(4, 32), 0.62, porcelain)
    m.rod(p(4, 32), p(3, 66), 0.62, porcelain)
    m.rod(p(4.75, 32), p(3.75, 66), 0.09, ice)
    m.rod(p(3, 55), p(14, 68), 0.42, brass)
  }
  for (const h of [32, 54, 57]) m.drum([0, h, 0], h === 32 ? 5 : 4, 0.5, warm)
  m.drum([0, 64, 0], 5, 9, steel, 16)
  for (let j = 0; j < 2; j++) {
    const y = 69 + j * 5,
      r = 16 - j * 2
    m.drum([0, y + 2, 0], r, 4, glass, r - 0.7)
    m.drum([0, y, 0], r + 1, 0.85, brass)
    m.ring([0, y + 0.48, 0], r + 0.78, 0.13, warm, true)
    for (let i = 0; i < 48; i++) {
      const a = (i * tau) / 48
      m.rod(
        [r * cos(a), y, r * sin(a)],
        [(r - 0.7) * cos(a), y + 4, (r - 0.7) * sin(a)],
        0.106,
        porcelain,
      )
    }
  }
  m.drum([0, 80, 0], 15, 3, copper, 8)
  m.ring([0, 78.5, 0], 15, 0.21, ice, true)
  m.orb([0, 81, 0], [8, 4, 8], steel)
  m.drum([0, 94, 0], 1.42, 23, porcelain, 0.18)
  for (let i = 0; i < 6; i++) m.drum([0, 86 + i * 2, 0], 2 - i * 0.23, 0.39, i % 2 ? red : slate)
  m.orb([0, 106, 0], [0.48, 0.68, 0.48], red)
}
function stadium(m: Metalwork) {
  const p = (i: number, r: number, h: number): Point => [
    r * cos((i * tau) / 64),
    h,
    0.65 * r * sin((i * tau) / 64),
  ]
  m.box([0, 0.21, 0], [38, 0.3, 21], pitch)
  for (let j = 0; j < 9; j++) {
    const r = 24 + j * 1.06
    m.ring([0, 1 + j * 0.85, 0], r, 0.74, j % 3 === 0 ? copper : steel, true, 0.65)
  }
  for (let i = 0; i < 64; i++) {
    const h = 14 + 3 * cos((i * tau) / 32)
    m.rod(p(i, 32, 0), p(i + 2, 38, h), 0.42, porcelain)
    m.rod(p(i, 32, 0), p(i - 2, 38, h), 0.25, brass)
    m.rod(p(i, 38, h), p(i, 24, 13), 0.19, steel)
    m.rod(p(i, 38, h), p(i + 1, 38, 14 + 3 * cos(((i + 1) * tau) / 32)), 0.31, ice)
    m.rod(p(i, 32, 2), p(i + 1, 32, 2), 0.9, slate)
    if (i % 2 === 0) m.rod(p(i, 30, 7), p(i + 1, 30, 7), 0.23, warm)
  }
  for (const s of sides) {
    for (const t of sides) m.rod([s * 18, 0.38, t * 2.3], [s * 18, 2.39, t * 2.3], 0.089, porcelain)
    m.rod([s * 18, 2.39, -2.3], [s * 18, 2.39, 2.3], 0.094, porcelain)
    for (let j = -5; j <= 5; j++)
      m.rod([s * 18, 2.39, j * 0.45], [s * 19, 0.28, j * 0.45], 0.026, steel)
  }
  m.ring([0, 13, 0], 24, 0.48, porcelain, true, 0.65)
  m.ring([0, 12.7, 0], 24, 0.21, warm, true, 0.65)
  for (const s of sides)
    for (const t of sides) {
      const x = s * 22,
        z = t * 15
      m.rod([x, 0, z], [x, 25, z], 0.5, slate)
      m.box([x, 25, z], [6.4, 3.15, 0.66], steel)
      for (let i = -3; i <= 3; i++)
        for (let j = -1; j <= 1; j++)
          m.orb([x + i * 0.84, 25 + j * 0.84, z - t * 0.38], [0.36, 0.36, 0.18], bulb)
    }
}
function twins(m: Metalwork) {
  for (const s of sides) {
    const x = 14 * s
    m.drum([x, 48, 0], 10, 96, glass, 7)
    for (let i = 0; i < 24; i++) {
      const a = (i * tau) / 24
      m.rod(
        [x + 10 * cos(a), 0, 10 * sin(a)],
        [x + 7 * cos(a), 96, 7 * sin(a)],
        0.155,
        i % 6 ? steel : ice,
      )
    }
    for (let i = 1; i <= 24; i++) m.drum([x, i * 4, 0], 10.28 - i / 8, 0.49, i % 6 ? steel : warm)
    // Faceted parapet with a raked, illuminated edge and inset plant room.
    m.drum([x, 97, 0], 5.62, 2.4, slate)
    m.ring([x, 98.23, 0], 5.59, 0.12, ice, true)
    for (let i = 0; i < 36; i++) {
      const a = (i * tau) / 36,
        h = 6 + 4.6 * s * cos(a)
      m.box(
        [x + 6.86 * cos(a), 96 + h / 2, 6.86 * sin(a)],
        [0.19, h, 1.08],
        i % 3 ? copper : steel,
        0,
        -a,
      )
      m.box([x + 6.97 * cos(a), 96 + h, 6.97 * sin(a)], [0.16, 0.28, 1.21], ice, 0, -a)
      if (i % 3 === 0)
        m.rod([x + 7 * cos(a), 96, 7 * sin(a)], [x + 7 * cos(a), 96 + h, 7 * sin(a)], 0.083, brass)
    }
    for (let i = -2; i <= 2; i++) {
      const h = 15 - 4 * Math.abs(i)
      m.rod([x + i, 97, 0], [x + i, 97 + h, 0], 0.25, porcelain)
      m.orb([x + i, 97 + h, 0], [0.26, 0.4, 0.26], red)
    }
  }
  for (const y of [40, 76]) {
    m.box([0, y, 0], [20, 4, 5], glass)
    for (const s of sides) {
      m.box([0, y + s * 2, 0], [20, 0.41, 5.6], brass)
      m.box([0, y - 2.25, s * 2.68], [19, 0.13, 0.14], warm)
      for (let j = -4; j < 4; j++)
        m.rod(
          [j * 2, y + 2 * (j % 2 ? 1 : -1), s * 2.56],
          [(j + 1) * 2, y - 2 * (j % 2 ? 1 : -1), s * 2.56],
          0.16,
          porcelain,
        )
    }
  }
}
const designs = [wheel, observatory, stadium, twins]
export function riverModel(kind: number) {
  const m = new Metalwork()
  const [r, halfDepth] = foundations[kind]
  const depth = halfDepth / r
  const height =
    worldgen.waterways.island_height[1] +
    worldgen.waterways.water_drop_m +
    worldgen.waterways.wading_depth
  // A recessed retaining wall meets the slope. The promenade projects
  // beyond it, with a safety rail and low lights on alternating posts.
  m.deck(r, depth, height)
  const rim = (a: number, h: number): Point => [r * cos(a), h, halfDepth * sin(a)]
  for (let i = 0; i < 64; i++) {
    const a = (i * tau) / 64
    m.rod(rim(a, 0), rim(a, 1.14), 0.065, steel)
    if (i % 4 === 0) m.orb(rim(a, 1.21), [0.115, 0.14, 0.115], warm)
    if (i % 2 === 0) {
      const x = (r - 1.15) * cos(a),
        z = (halfDepth - 1.15 * depth) * sin(a)
      m.rod([x, -height, z], [x, -0.7, z], 0.32, steel)
    }
  }
  for (const y of [0.54, 1.12]) m.ring([0, y, 0], r, 0.065, steel, true, depth)
  m.ring([0, -0.34, 0], r, 0.12, brass, true, depth)
  m.ring([0, -0.6, 0], r, 0.045, warm, true, depth)
  designs[kind](m)
  return m.build()
}
