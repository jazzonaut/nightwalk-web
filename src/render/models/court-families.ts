// S30 architectural sections in court-local X/Z and world-height metres.
import { CylinderGeometry } from 'three'
import { courtKit, winterGarden, vaultHeight, type Court } from '../../core/sky-courts.ts'
import { Metalwork, sides, warm, type Point } from '../metalwork.ts'
import { bronze, lacquer, opal, timber, teaCup, type PortShell } from './moonport-fixtures.ts'
import type { PortGarden } from './port-garden.ts'
import { hash, Rng } from '../../core/seed.ts'

const stone = -35
// Continuous curved tracery. The cap at each joint is hidden by the next section.
function rib(m: Metalwork, steps: number, r: number, paint: number, point: (t: number) => Point) {
  let a = point(0)
  for (let i = 1; i <= steps; i++) {
    const b = point(i / steps)
    m.rod(a, b, r, paint)
    a = b
  }
}

/** Fan stems spring from the existing pier and spread into the boulevard soffit. */
export function fanVault(m: Metalwork, c: Court, end: number) {
  const z = end * c.reach
  for (const s of sides) {
    const root = s * 13.87,
      foot = 5,
      top = c.market - 5.8
    for (const t of sides) {
      const v = z + t * 5.45
      // The root stays behind the pavement line until it clears the street.
      for (const offset of [-0.32, 0, 0.32]) {
        rib(m, 14, offset === 0 ? 0.34 : 0.105, offset === 0 ? stone : bronze, (f) => {
          const flare = f ** 4
          return [
            s * (13.85 - 5.48 * flare),
            foot + (top - foot) * f,
            z + end * 3.72 + (v - z - end * 3.72) * flare + offset,
          ]
        })
      }
      if (t < 0) m.box([root, foot + 0.29, z + end * 3.72], [1.12, 0.62, 1.66], bronze)
    }
    for (let j = -3; j <= 3; j++) {
      const point = (f: number): Point => {
        const x = s * 8.46 * (1 - f)
        return [x, vaultHeight(c, x) - 0.22, z + j * 1.72 * Math.sin((f * Math.PI) / 2)]
      }
      rib(m, 14, j === 0 ? 0.15 : 0.07, j === 0 ? lacquer : bronze, point)
      if (j === 0)
        rib(m, 14, 0.062, warm, (f) => {
          const [x, y, v] = point(f)
          return [x, y - 0.15, v]
        })
      const a = point(0)
      if (j === 0) {
        // A splayed capital joins the fan at its spring rather than ending at the wall.
        for (const t of sides) {
          m.rod([s * 8.37, top, z + t * 5.45], a, 0.14, bronze)
        }
        m.rod([root, top - 1, z + end * 3.72], a, 0.26, stone)
      }
    }
  }
}

/** Cantilevered shelter over the recessed ticket counter and boarding threshold. */
export function tramTerminal(m: Metalwork, c: Court, end: number) {
  const z = end * c.reach,
    y = c.market
  for (const s of sides) {
    for (const depth of [0, 1.8, 3.6]) {
      const v = z + end * (depth - 1.6)
      for (const [offset, r, paint] of [
        [0, 0.22, stone],
        [0.2, 0.06, bronze],
        [0.31, 0.04, warm],
      ]) {
        rib(m, 12, r, paint, (t) => {
          const a = (t * Math.PI) / 2
          return [
            s * (4.82 + (3.6 - offset) * Math.cos(a)),
            y + 3.46 + (2.2 - offset) * Math.sin(a),
            v,
          ]
        })
        m.rod([0, y + 5.66 - offset, v], [s * 4.82, y + 5.66 - offset, v], r, paint)
      }
    }
    // Carry the eave from the platform posts out over the boarding edge.
    const tip = z - end * 5.86
    m.box([s * 8.71, y + 4.36, z], [0.32, 0.42, 11.86], stone)
    m.box([s * 8.71, y + 4.13, z], [0.36, 0.052, 11.9], bronze)
    rib(m, 14, 0.18, stone, (t) => [
      s * (8.71 - 5.8 * t),
      y + 4.36 + 1.62 * (1 - (1 - t) ** 4),
      tip,
    ])
    rib(m, 14, 0.055, warm, (t) => [
      s * (8.71 - 5.8 * t),
      y + 4.15 + 1.62 * (1 - (1 - t) ** 4),
      tip,
    ])
    for (const dx of [0, 0.28]) {
      m.box([s * (3 + dx), y + 5.99, z - end * 3.58], [0.18, 0.18, 4.76], bronze)
    }
    m.box([s * 1.52, y + 6.05, z - end * 3.58], [3.1, 0.18, 4.76], lacquer)
    for (let i = 0; i < 5; i++) {
      const v = tip + end * (0.35 + i * 0.84)
      m.box([s * 1.63, y + 5.92, v], [2.52, 0.092, 0.13], i % 2 === 0 ? opal : bronze)
    }
    m.box([s * 8.41, y + 3.48, z + 0.2 * end], [0.44, 0.32, 4.27], lacquer)
  }
  m.box([0, y + 5.75, z + 0.2 * end], [9.8, 0.22, 4.14], stone)
  for (let j = -6; j <= 6; j++)
    m.box([j * 0.72, y + 5.61, z + 0.2 * end], [0.068, 0.12, 4.12], bronze)
}

/** Recessed incline mouths and continuous side stringers outside the cabin sweep. */
export function funicularTower(m: Metalwork, c: Court) {
  const l = c.lines.find((l) => l.kind === 'Incline')
  if (!l) return
  for (const s of sides) {
    const x = l.x - c.x + s * (courtKit.width / 2 + 0.54)
    for (const [h, r, paint] of [
      [-0.35, 0.22, stone],
      [-0.56, 0.075, bronze],
      [0.02, 0.054, warm],
    ]) {
      m.rod([x, l.y + h, -l.run / 2], [x, l.y + h + l.rise, l.run / 2], r, paint)
    }
    // Deep diagonal fascia returns into the landing cheeks. Keep both edges outside the car.
    const slope = Math.atan2(l.rise, l.run)
    for (const [h, w, paint] of [
      [-1.11, 1.08, stone],
      [-1.59, 0.094, bronze],
      [-0.84, 0.12, lacquer],
    ]) {
      m.box([x, l.y + l.rise / 2 + h, 0], [0.39, w, Math.hypot(l.rise, l.run)], paint, -slope)
    }
    for (const end of sides) {
      const z = (end * l.run) / 2,
        y = l.y + (end > 0 ? l.rise : 0)
      for (const [dx, r, paint] of [
        [0, 0.21, stone],
        [0.2, 0.067, bronze],
        [0.29, 0.033, warm],
      ]) {
        rib(m, 16, r, paint, (t) => [
          x + s * dx,
          y + 4.32 * (1 - t) ** 3 - (end * t * 6 * l.rise) / l.run,
          z - end * 6 * t,
        ])
      }
      for (let i = 0; i < 4; i++) {
        const v = z + end * (i * 0.83 - 0.15)
        rib(m, 9, 0.096, bronze, (t) => [
          x - s * 1.84 * (1 - Math.cos((t * Math.PI) / 2)),
          y +
            3.81 +
            (end < 0 ? (Math.max(0, courtKit.depth / 2 - (i * 0.83 - 0.15)) * l.rise) / l.run : 0) +
            0.94 * Math.sin((t * Math.PI) / 2),
          v,
        ])
        m.box([x, y + 1.93, v], [0.16, 3.86, 0.13], lacquer)
      }
      // The drop hangs outside the glazed cheek, clear of the moving cabin.
      m.box([x + s * 0.255, y + 3.8, z + end * 1.51], [0.72, 0.12, 0.19], bronze)
      m.rod([x, y + 3.44, z + end * 1.51], [x + s * 0.37, y + 3.78, z + end * 1.51], 0.037, bronze)
      m.box([x + s * 0.093, y + 2, z + end * 1.35], [0.08, 3.74, 2.88], -40)
    }
  }
}

const { x, radius, spring, rise, half, frames, tableX } = winterGarden
/** Shared transparent roof skin. Centre it at the spring line of each garden. */
export const barrelGlass = new CylinderGeometry(
  radius,
  radius,
  half * 2,
  48,
  1,
  true,
  -Math.PI / 2,
  Math.PI,
)
  .rotateX(-Math.PI / 2)
  .scale(1, rise / radius, 1)

/** A brass winter garden over the existing orchard, with an open eastern entrance. */
export function skyConservatory(m: Metalwork, c: Court) {
  const y = c.upper
  for (const s of sides) {
    const u = x + s * radius
    for (const h of [spring - 0.18, spring + 0.05])
      m.box([u, y + h, 0], [0.32, 0.14, half * 2 + 0.24], bronze)
    for (let j = 0; j <= frames; j++) {
      const z = half * ((2 * j) / frames - 1)
      m.drum([u, y + spring / 2, z], 0.12, spring, bronze, 0.09)
      m.drum([u, y + 0.39, z], 0.19, 0.78, lacquer, 0.14)
      for (const h of [0.11, 0.72, 2.88]) m.drum([u, y + h, z], 0.15, 0.079, bronze)
      for (const t of sides) {
        if ((j === 0 && t < 0) || (j === frames && t > 0)) continue
        rib(m, 8, 0.066, bronze, (f) => [
          u,
          y + 2.88 + 1.55 * Math.sin((f * Math.PI) / 2),
          z + ((t * half) / frames) * (1 - Math.cos((f * Math.PI) / 2)),
        ])
      }
      rib(m, 20, 0.103, bronze, (f) => [
        x + s * radius * Math.cos((f * Math.PI) / 2),
        y + spring + rise * Math.sin((f * Math.PI) / 2),
        z,
      ])
      rib(m, 14, 0.054, bronze, (f) => [
        u - s * radius * 0.5 * f * f,
        y + 2.88 + f * (spring + rise * Math.sqrt(0.75) - 2.88),
        z,
      ])
      m.box([u, y + 3.46, z], [0.26, 0.59, 0.26], opal)
    }
    for (let j = 1; j <= 6; j++) {
      const a = (j * Math.PI) / 12
      if (j === 6 && s < 0) continue
      m.box(
        [x + s * radius * Math.cos(a), y + spring + rise * Math.sin(a), 0],
        [0.064, 0.084, half * 2],
        lacquer,
      )
    }
    m.box([u, y + 4.24, 0], [0.51, 0.3, half * 2], lacquer)
    m.box([u, y + 4.14, 0], [0.53, 0.042, half * 2], bronze)
    const v = s * 4.8
    // Fitted tea alcoves along the western garden rail.
    m.box([x - radius, y + 1.05, v], [0.18, 2.1, 1.92], timber)
    for (let i = -3; i <= 3; i++) {
      m.box([x - radius + 0.1, y + 1.1, v + i * 0.264], [0.067, 1.96, 0.053], bronze)
    }
    for (const h of [0.3, 1.12, 2.08])
      m.box([x - radius + 0.12, y + h, v], [0.31, 0.062, 1.97], lacquer)
    for (const t of sides) {
      rib(m, 10, 0.052, bronze, (f) => [
        x - radius + 0.04,
        y + 2.08 + Math.sin((f * Math.PI) / 2),
        v + t * 0.93 * Math.cos((f * Math.PI) / 2),
      ])
    }
    m.rod([tableX, y + 4.39, v], [tableX, y + 2.51, v], 0.035, bronze)
    m.rod([x - radius, y + 4.39, v], [tableX, y + 4.39, v], 0.063, bronze)
    m.drum([tableX, y + 2.38, v], 0.21, 0.39, opal, 0.12)
    m.drum([tableX, y + 2.6, v], 0.16, 0.06, bronze)
    m.drum([tableX, y + 0.37, v], 0.28, 0.74, bronze, 0.092)
    m.drum([tableX, y + 0.74, v], 0.52, 0.083, timber)
    m.drum([tableX, y + 0.707, v], 0.53, 0.035, bronze)
  }
}

/** Short-range hanging beds and porcelain share the permanent frame anchors. */
export function gardenRoom(m: PortShell, c: Court, garden: PortGarden) {
  const rng = new Rng(hash(c.seed, 8791))
  for (const s of sides) {
    for (let j = -15; j <= 15; j++) {
      const z = (j * half) / 16,
        u = x + s * radius
      garden.spray(
        rng.int(3),
        [u, c.upper + 4.38, z],
        [-s * 0.16, rng.range(0.45, 1.14), 0.13],
        1.22,
        1.57,
        1.16,
      )
      if (j % 3 !== 0)
        garden.spray(
          3,
          [u - s * 0.26, c.upper + 4.34, z],
          [-s * 0.13, -rng.range(0.65, 1.69), 0.15],
          0.94,
          1.57,
          1.04,
        )
    }
    for (const t of sides) teaCup(m, tableX, c.upper + 0.784, s * 4.8 + t * 0.29)
  }
}
