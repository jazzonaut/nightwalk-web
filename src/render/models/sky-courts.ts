// Bake inhabited street sections from the same world boxes used by movement and rays.
import { ExtrudeGeometry, Path, Shape, TorusGeometry } from 'three'
import { quarter } from '../../core/places.ts'
import { fanElevation } from './fan-vault.ts'
import { fanVault, skyConservatory, funicularTower, tramTerminal } from './court-families.ts'
import { teaShell } from './tea-crescent.ts'
import { carX, carY } from '../../core/port-transit.ts'
import { wayShell } from './skyway.ts'
import { arcadeBay, atriumShell } from './court-atrium.ts'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import {
  bridgeSide,
  oculus,
  courtKit,
  teaBays,
  crescentAngles,
  vaultHeight,
  type Court,
} from '../../core/sky-courts.ts'
import { hash } from '../../core/seed.ts'
import { Metalwork, sides, warm, steel, slate, type Point } from '../metalwork.ts'
import { bronze, lacquer, timber, opal } from './moonport-fixtures.ts'

const stone = -11,
  facade = -30,
  deck = -20
const { width, depth, walk, half } = courtKit
/** District enamel colours, indexed by the address seed. */
export const trim = [0x235661, 0x76293b, 0x2a3658, 0x79502c]
function rounded(w: number, h: number, d: number, r: number) {
  const shape = new RoundedBoxGeometry(w, h, d, 2, r)
  shape.setIndex(Array.from({ length: shape.attributes.position.count }, (_, i) => i))
  return shape
}
const hood = rounded(width, 0.61, depth, 0.29)
const skirt = rounded(width, 0.46, depth, 0.22)
const sash = rounded(width - 0.037, 0.11, depth - 0.037, 0.052)

/** Through-car observation lift with bronze fluting, cove lights and open ends. */
export function observationCar(high: boolean, inclined = false) {
  const m = new Metalwork(),
    paint = high ? 0x17606a : 0x912f23
  // The street entrances sit beside projecting shop signs. Pull the
  // columns inboard so pedestrians can see past the waiting lift.
  const post = depth / 2 - (high ? 0.11 : 0.64)
  m.part(hood, [0, 3.31, 0], [1, 1, 1], paint)
  m.part(skirt, [0, -0.15, 0], [1, 1, 1], paint)
  for (const height of [-0.11, 3.16, 3.27])
    m.part(sash, [0, height, 0], [1, 1, 1], height === 3.16 ? warm : bronze)
  m.drum([0, -0.388, 0], 0.46, 0.059, lacquer)
  m.drum([0, -0.424, 0], 0.35, 0.034, opal)
  m.box([0, 0, 0], [width - 0.2, 0.018, depth - 0.08], timber)
  for (const s of sides) {
    if (inclined) {
      m.box([s * (width / 2 + 0.18), 2.25, 0], [0.59, 0.23, 0.33], steel)
      m.drum([s * (width / 2 + 0.34), 2.25, 0], 0.16, 0.34, bronze)
    } else {
      for (const y of [0.39, 3.14]) m.box([(s * width) / 2, y, 0], [0.13, 0.37, 0.28], steel)
    }
    const x = s * (width / 2 - 0.06)
    m.box([x, 0.45, 0], [0.12, 0.9, depth - 0.14], paint)
    for (const y of [0.12, 0.22, 0.71, 0.88, 1.1, 2.93, 3.37])
      m.box([x, y, 0], [0.18, 0.042, depth - 0.14], y === 0.22 || y === 2.93 ? warm : bronze)
    for (const t of [-1, 0, 1]) {
      const z = t * post
      m.rod([x, 0.82, z], [x, 3.26, z], 0.081, bronze)
      for (const h of [1.12, 2.84]) m.box([x, h, z], [0.19, 0.115, 0.19], lacquer)
    }
    for (const side of sides) {
      const z = side * (post - 0.06)
      m.box([s * (width / 2 - 0.19), 1.99, z], [0.14, 2.1, 0.14], lacquer, 0, Math.PI / 4)
      m.box([s * (width / 2 - 0.26), 2.02, z], [0.041, 1.71, 0.051], warm)
      m.box([s * (width / 2 - 0.73), 2.99, z], [0.62, 0.087, 0.13], bronze)
    }
    for (let j = 0; j < 16; j++) m.box([x, 0.49, (j - 7.5) * 0.2], [0.136, 0.4, 0.043], bronze)
    m.box([0, 3.16, s * 1.41], [width - 0.42, 0.08, 0.19], opal)
    m.box([0, 0.01, s * 1.68], [width - 0.11, 0.016, 0.051], warm)
    m.box([x * 0.78, 3.17, 0], [0.1, 0.07, depth - 0.2], bronze)
  }
  m.drum([0, 3.16, 0], 0.49, 0.12, bronze)
  m.drum([0, 3.09, 0], 0.41, 0.054, opal)
  return m.build()
}

/** A retracting rounded windbreak for the closed ends of the suspended tram. */
export function tramNose(w: number) {
  const m = new Metalwork()
  const bow = rounded(w - 0.08, 1.18, 0.48, 0.225)
  m.part(bow, [0, 0.49, -0.14], [1, 1, 1], lacquer)
  // Radiating brass fan on the curved enamel windbreak.
  for (let j = -6; j <= 6; j++) {
    const angle = j * 0.144
    const length = 0.53 + Math.abs(j) * 0.028
    m.box(
      [(Math.sin(angle) * length) / 2, 0.27 + (Math.cos(angle) * length) / 2, 0.114],
      [0.027, length, 0.024],
      bronze,
      0,
      0,
      -angle,
    )
  }
  for (const [r, z, finish] of [
    [0.155, 0.145, bronze],
    [0.121, 0.18, lacquer],
    [0.068, 0.21, opal],
  ])
    m.drum([0, 0.31, z], r, 0.039, finish, r, Math.PI / 2)
  for (const h of [0.11, 0.24, 0.84, 1.01])
    m.box([0, h, 0.1], [w - 0.54, 0.045, 0.045], h === 0.84 ? warm : bronze)
  for (const side of sides) {
    const x = side * (w / 2 - 0.66)
    for (const [radius, depth, paint] of [
      [0.243, 0.17, lacquer],
      [0.19, 0.25, bronze],
      [0.147, 0.3, opal],
    ]) {
      m.drum([x, 0.54, depth - 0.08], radius, 0.08, paint, radius, Math.PI / 2)
    }
    for (let i = 0; i < 5; i++)
      m.box([side * (w / 2 - 1.11), 0.36 + i * 0.081, 0.11], [0.28, 0.031, 0.042], bronze)
  }
  return m.build()
}

/** Waist-height landing safety bar. Local origin is the centre of its threshold. */
export function threshold(w: number) {
  const m = new Metalwork()
  for (const h of [0.4, 0.96, 1.12]) m.box([0, h, 0], [w, 0.065, 0.09], h > 1 ? warm : bronze)
  for (const s of sides) m.box([s * (w / 2 - 0.09), 0.58, 0], [0.12, 1.16, 0.16], lacquer)
  return m.build()
}

/** Directory panel centred at local metres, using both faces of the selected atlas row. */
export function panel(m: Metalwork, x: number, y: number, z: number, row: number) {
  const saved = m.pivot
  m.pivot = [x, y]
  m.box([x, y, z], [4.6, 0.68, 0.13], row < 8 ? -21 - row : -31 - (row - 8))
  m.pivot = saved
}
function rail(m: Metalwork, x: number, y: number, z: number, w: number, d: number) {
  const along = w > d,
    span = Math.max(w, d)
  for (const h of [-0.47, 0.38, 0.54])
    m.box([x, y + h, z], [w, 0.077, d], h === 0.54 ? bronze : lacquer)
  const steps = Math.ceil(span / 2.5)
  for (let i = 0; i <= steps; i++) {
    const offset = (i / steps - 0.5) * (span - 0.1)
    m.box([x + (along ? offset : 0), y, z + (along ? 0 : offset)], [0.083, 1.1, 0.083], steel)
  }
}

function residential(
  m: Metalwork,
  c: Court,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
) {
  const s = Math.sign(x)
  // Indigo Tower. Deep jambs frame the rooms and carry the stepped crown.
  const body = bay(w, d, 0.76)
  const cut = y + h / 2 > c.upper ? 1.64 : 0
  m.part(body, [x, y - cut / 2, z], [1, h - cut, 1], facade)
  const cap = y + h / 2
  y -= cut / 2
  h -= cut
  for (const a of sides) {
    if (a * z < 0)
      for (const offset of [-1.88, 0, 1.88]) {
        m.box([x + offset, y, z + (a * d) / 2], [0.24, h, 0.38], -35)
        m.box([x + offset, y, z + a * (d / 2 + 0.198)], [0.05, h, 0.03], bronze)
      }
    for (const offset of [-2.64, 0, 2.64]) {
      const u = x - s * (w / 2 + 0.1)
      if (a < 0) m.box([u, y, z + offset], [0.38, h, 0.26], -35)
      m.box([u - s * 0.198, y, z + offset + a * 0.082], [0.035, h, 0.032], bronze)
    }
  }
  if (cap > c.upper) {
    for (let j = 0; j < 3; j++) {
      const scale = 1 - j * 0.17
      m.part(body, [x, cap - 1.42 + j * 0.54, z], [scale, 0.55, scale], lacquer)
      m.part(
        body,
        [x, cap - 1.21 + j * 0.54, z],
        [scale + 0.012, 0.066, scale + 0.012],
        j === 1 ? opal : bronze,
      )
    }
  }
  const front = x - (s * w) / 2
  for (const t of sides) {
    m.box([front, y, z + t * 5.77], [0.54, h - 0.05, 0.47], stone)
    m.box([front - s * 0.28, y, z + t * 5.77], [0.06, h - 0.09, 0.082], bronze)
  }
  for (let a = Math.ceil((y - h / 2) / 4.2); a * 4.2 < y + h / 2; a++) {
    const v = a * 4.2
    const balcony = hash(c.seed, a, s, Math.sign(z)) % 5 < 3
    m.box(
      [x - s * (balcony ? 0.55 : 0.13), v, z],
      [w + (balcony ? 0.84 : 0.18), 0.29, d - 0.09],
      stone,
    )
    if (balcony) {
      m.box([front - s * 0.9, v + 0.63, z], [0.1, 0.88, d - 0.14], lacquer)
      m.box([front - s * 0.92, v + 1.07, z], [0.11, 0.048, d - 0.05], bronze)
      if (hash(c.seed, a + 9, s, Math.sign(z)) % 3 === 0)
        m.box([front - s * 0.65, v - 0.16, z], [0.17, 0.036, 7.6], warm)
    }
  }
}
function shafts(m: Metalwork, c: Court, s: number) {
  const v = s * (c.reach + half + depth / 2)
  for (const line of c.lines) {
    if (line.run || Math.sign(line.z - c.z) !== s) continue
    const top = line.y + line.rise + 5.2
    const low = line.y
    const x = line.x - c.x
    for (const t of sides) {
      const u = x + t * (width / 2 + 0.24)
      m.box([u, (low + top) / 2, v], [0.32, top - low, 0.82], stone)
      m.box([u - t * 0.18, (low + top) / 2, v], [0.1, top - low, 0.31], bronze)
      for (const b of sides)
        m.box([u, (low + top) / 2, v + b * 0.425], [0.09, top - low, 0.064], warm)
    }
    m.box([x, top, v], [4.28, 0.68, depth + 0.72], -35)
    m.box([x, top + 0.23, v], [4.36, 0.065, depth + 0.81], bronze)
    m.box([x, top - 0.25, v], [4.34, 0.12, depth + 0.79], lacquer)
    for (const y of [low, line.y + line.rise]) {
      const row =
        y === low
          ? line.kind === 'Street lift'
            ? 9
            : 1
          : line.kind === 'Local lift'
            ? 8
            : line.kind === 'Street lift'
              ? 0
              : 9
      for (const b of sides) {
        panel(m, x, y + 3.45, v + b * (depth / 2 + 0.38), row)
        m.box([x, y + 3.97, v + b * (depth / 2 + 0.38)], [4.91, 0.24, 0.63], lacquer)
        m.box([x, y + 3.82, v + b * (depth / 2 + 0.38)], [4.82, 0.05, 0.67], bronze)
        for (const a of sides)
          m.box(
            [x + a * (width / 2 + 0.24), y + 3.93, v + (b * depth) / 4],
            [0.16, 0.19, depth / 2 + 0.78],
            bronze,
          )
      }
    }
  }
}

function incline(m: Metalwork, c: Court) {
  const line = c.lines.find((l) => l.kind === 'Incline')
  if (!line) return
  const { run, rise } = line
  for (const s of sides) {
    const u = walk + s * (width / 2 + 0.52)
    for (const [x, r, paint] of [
      [u, 0.155, steel],
      [u + s * 0.14, 0.055, warm],
    ]) {
      m.rod([x, c.market + 2.25, -run / 2], [x, c.market + rise + 2.25, run / 2], r, paint)
    }
    for (const t of sides) {
      const y = t < 0 ? c.market : c.market + rise
      m.box([u, y + 1.93, (t * run) / 2], [0.26, 3.98, 0.32], bronze)
      m.box([u, y + 1.98, t * (run / 2 + depth / 4)], [0.18, 0.22, depth / 2 + 0.34], lacquer)
    }
  }
  for (const t of sides) {
    const y = t < 0 ? c.market : c.market + rise
    panel(m, walk, y + 3.45, t * (c.reach - half + 0.38), t < 0 ? 8 : 10)
    m.box([walk, y + 3.94, t * (c.reach - half + 0.38)], [4.86, 0.19, 0.57], bronze)
    for (const s of sides)
      m.box(
        [walk + s * (width / 2 + 0.52), y + 3.94, t * (run / 2 + depth / 4)],
        [0.23, 0.23, depth / 2 + 0.75],
        bronze,
      )
  }
}
// Tangent voussoirs follow the collision profile. Thin, inset light channels
// pick up the brass courses from street level without lighting the entire ceiling.
function vault(m: Metalwork, c: Court, s: number) {
  const v = s * c.reach
  for (let k = -15; k <= 15; k++) {
    const u = k * 0.6,
      lo = vaultHeight(c, u),
      hi = c.market - 1.02
    const angle = Math.atan2(vaultHeight(c, u + 0.3) - vaultHeight(c, u - 0.3), 0.6)
    const length = 0.63 / Math.cos(angle)
    m.box([u, (lo + hi) / 2 + 0.06, v], [0.6, hi - lo, 11.9], stone)
    m.box([u, lo, v], [length, 0.23, 11.93], lacquer, 0, 0, angle)
    for (const t of sides) {
      m.box([u, lo - 0.11, v + t * 5.73], [length, 0.17, 0.23], bronze, 0, 0, angle)
      m.box([u, lo - 0.12, v + t * 5.48], [length, 0.07, 0.17], warm, 0, 0, angle)
    }
    if (k % 3 === 0)
      for (const t of [-1, 0, 1]) {
        const z = v + t * 3.4
        m.box([u, lo - 0.13, z], [0.58, 0.11, 1.08], bronze, 0, 0, angle)
        m.box([u, lo - 0.19, z], [0.39, 0.06, 0.87], opal, 0, 0, angle)
      }
  }
  for (const a of sides) {
    const x = a * 8.23
    for (const t of sides) {
      m.box([x, c.market - 3.1, v + t * 5.84], [0.19, 3.98, 0.24], bronze)
    }
    m.box([a * 10.86, c.market - 4.81, v], [5.22, 0.19, 11.88], lacquer)
    for (const t of sides)
      m.box([a * 10.86, c.market - 4.92, v + t * 5.48], [5.25, 0.09, 0.16], warm)
  }
  // Underside of the public street reads as a ribbed span with paired stringers.
  for (const a of sides) {
    const h = a < 0 ? c.market : c.upper
    if (s < 0)
      for (const b of sides) {
        m.box([a * walk + b * 1.72, h - 0.88, 0], [0.22, 0.32, (c.reach - half) * 2], lacquer)
        m.box([a * walk + b * 1.72, h - 1.041, 0], [0.16, 0.045, (c.reach - half) * 2], bronze)
      }
    for (let i = 0; i < c.reach - half; i += 4) {
      m.box([a * walk, h - 0.86, s * (i + 1.3)], [3.6, 0.19, 0.28], steel)
      m.box([a * walk, h - 0.976, s * (i + 1.3)], [1.02, 0.08, 0.23], warm)
    }
  }
}

function portal(m: Metalwork, c: Court, s: number) {
  const v = s * c.reach
  const under = c.name === 'The Underpass'
  const base = c.market + 7
  m.scaleHeight(c.market, c.way.archScale, () => {
    for (const a of sides) {
      const u = a * 8.46
      for (const b of sides) {
        const z = v + b * 5.83
        m.box([u, base - 1, z], [1.14, 2, 1.3], stone)
        for (let j = 0; j < 4; j++)
          m.box(
            [u - a * (0.27 + j * 0.16), base - 0.81, z],
            [0.083, 1.55, 1.42],
            j === 2 ? warm : bronze,
          )
      }
    }
    for (let i = 0; i < 32; i++) {
      const angle = ((i + 0.5) * Math.PI) / 32,
        cos = Math.cos(angle),
        sin = Math.sin(angle)
      for (const [r, w, d, paint] of [
        [8.62, 1.46, 11.8, stone],
        [7.88, 0.18, 12.12, bronze],
        [7.74, 0.09, 11.91, lacquer],
        [9.41, 0.29, 12.23, lacquer],
      ]) {
        m.box(
          [r * cos, base + r * sin, v],
          [(r * Math.PI) / 32 + 0.04, w, d],
          paint,
          0,
          0,
          angle + Math.PI / 2,
        )
      }
      for (const t of sides)
        m.box(
          [7.69 * cos, base + 7.69 * sin, v + t * 5.79],
          [0.78, 0.075, 0.16],
          warm,
          0,
          0,
          angle + Math.PI / 2,
        )
      if (i % 3 === 0)
        for (const t of [-1, 0, 1])
          m.box(
            [7.64 * cos, base + 7.64 * sin, v + t * 3.86],
            [0.41, 0.24, 0.62],
            opal,
            0,
            0,
            angle + Math.PI / 2,
          )
    }
    // Sunburst ribs terminate at the soffit of the motor hall or the outer
    // jamb. Keep their feet outside the enamel ring on both elevations.
    if (!under) {
      for (const side of sides)
        for (const face of sides) {
          for (let i = 0; i < 12; i++) {
            const angle = ((i + 1) * Math.PI) / 30
            const dx = Math.cos(angle),
              dy = Math.sin(angle)
            const radius = 9.54
            const outer = Math.min(8.27 / dx, 9.52 / dy)
            if (outer <= radius + 0.1) continue
            const mid = (radius + outer) / 2
            m.box(
              [side * dx * mid, base + dy * mid, v + face * 5.82],
              [outer - radius, 0.092, 0.15],
              bronze,
              0,
              0,
              side * angle,
            )
          }
        }
    }
    // A solid inhabited lintel carries the upper street on the keyhole frontage.
    if (under) {
      for (const a of sides) m.box([0, base + 9.62, v + a * 5.86], [18.3, 0.28, 0.45], bronze)
    }
  })
  if (c.name === 'Crescent Junction') {
    // Open C-shaped ribs embrace the station in the longitudinal elevation.
    for (const a of sides)
      for (const angle of crescentAngles) {
        for (const [radius, gauge, paint] of [
          [15, 1.3, stone],
          [14.27, 0.14, warm],
          [15.81, 0.25, bronze],
        ]) {
          m.box(
            [a * 9.38, base + 12 + radius * Math.cos(angle), v - s * radius * Math.sin(angle)],
            [1.39, radius * 0.079, gauge],
            paint,
            -s * (Math.PI / 2 + angle),
          )
        }
      }
  }
}

// Reuse a vertical extrusion for the windows, slab edge and brass drip moulding.
// The penthouse depth depends on how many storeys it sits above the opening.
const floors = new Map<string, ExtrudeGeometry>()
function bay(w: number, d: number, r = 2.7) {
  const key = w + 'x' + d + 'r' + r,
    known = floors.get(key)
  if (known) return known
  const path = new Shape()
  for (let j = 0; j < 4; j++) {
    const angle = (j * Math.PI) / 2
    path.absarc(
      (j === 0 || j === 3 ? 1 : -1) * (w / 2 - r),
      (j < 2 ? 1 : -1) * (d / 2 - r),
      r,
      angle,
      angle + Math.PI / 2,
      false,
    )
  }
  path.closePath()
  const shell = new ExtrudeGeometry(path, { depth: 1, bevelEnabled: false, curveSegments: 8 })
    .translate(0, 0, -0.5)
    .rotateX(-Math.PI / 2)
  shell.setIndex(Array.from({ length: shell.attributes.position.count }, (_, i) => i))
  floors.set(key, shell)
  return shell
}

// A continuous bore avoids seams in the soffit and both brass reveals.
function annexe() {
  const { halfWidth: w, halfHeight: h, radius: r, depth } = oculus
  const face = new Shape()
  face.moveTo(-w, -h)
  face.lineTo(w, -h)
  face.lineTo(w, h)
  face.lineTo(-w, h)
  face.closePath()
  const hole = new Path()
  hole.absarc(0, 0, r, 0, Math.PI * 2, true)
  face.holes.push(hole)
  const shell = new ExtrudeGeometry(face, {
    depth,
    bevelEnabled: false,
    curveSegments: 64,
  }).translate(0, 0, -depth / 2)
  shell.setIndex(Array.from({ length: shell.attributes.position.count }, (_, i) => i))
  return shell
}
const bridge = annexe(),
  rim = new TorusGeometry(oculus.radius, 0.16, 10, 112),
  fillet = new TorusGeometry(oculus.radius + 0.46, 0.061, 8, 112)
function bridgeHouse(m: Metalwork, c: Court) {
  const y = c.upper + oculus.centre,
    z = c.reach * bridgeSide(c)
  m.part(bridge, [0, y, z], [1, 1, 1], -35)
  for (const side of sides) {
    const end = z + (side * oculus.depth) / 2
    m.part(rim, [0, y, end], [1, 1, 1], bronze)
    m.part(fillet, [0, y, end], [1, 1, 1], bronze)
    m.part(rim, [0, y, z + side * 2.7], [1, 1, 1], lacquer)
    for (let i = -4; i <= 4; i++) {
      const h = 1.69 - Math.abs(i) * 0.27
      m.box([i * 0.35, y + oculus.halfHeight - h / 2, end], [0.23, h, 0.34], bronze)
      m.box(
        [i * 0.35, y + oculus.halfHeight - h / 2, end + side * 0.18],
        [0.068, h * 0.81, 0.046],
        warm,
      )
    }
    for (const a of sides) {
      for (let j = 0; j < 3; j++) {
        const x = a * (7.58 + j * 0.34)
        m.box([x, y, end], [0.21, 17.92, 0.47], lacquer)
        m.box([x, y, end + side * 0.24], [0.054, 17.84, 0.041], bronze)
      }
    }
  }
  for (let i = -5; i <= 5; i++) {
    const angle = (i * Math.PI) / 14
    for (const side of sides)
      m.box(
        [oculus.radius * Math.sin(angle), y + oculus.radius * Math.cos(angle), z + side * 3.86],
        [0.26, 0.085, 0.93],
        opal,
        0,
        0,
        -angle,
      )
  }
}

// Sample the same suspension path at the ends of each contact strip.
function girder(m: Metalwork, c: Court, z: number, d: number) {
  const l = c.lines[0]
  const point = (v: number) => {
    const t = Math.max(0, Math.min(1, (c.z + v - l.z) / l.run))
    return [carX(l, t) - c.x, carY(l, t) + 4.92]
  }
  const [a, b] = point(z - d / 2),
    [u, v] = point(z + d / 2)
  const x = (a + u) / 2,
    y = (b + v) / 2
  const yaw = Math.atan2(u - a, d),
    pitch = -Math.atan2(v - b, Math.hypot(u - a, d))
  const length = Math.hypot(d, u - a, v - b) + 0.012
  m.box([x, y, z], [1.3, 0.74, length], -35, pitch, yaw)
  for (const s of sides) {
    m.box([x + s * 0.66, y + 0.19, z], [0.17, 0.17, length], steel, pitch, yaw)
    m.box([x + s * 0.68, y - 0.15, z], [0.093, 0.052, length], bronze, pitch, yaw)
  }
}

/** Main structure is retained out to the skyline fade. Details get a shorter independent range. */
export function courtShell(c: Court) {
  const m = new Metalwork()
  m.pivot = [c.reach, walk]
  bridgeHouse(m, c)
  for (const {
    role,
    box: { min, max },
  } of c.contacts) {
    const x = (min.x + max.x) / 2 - c.x,
      y = (min.y + max.y) / 2,
      z = (min.z + max.z) / 2 - c.z
    const w = max.x - min.x,
      h = max.y - min.y,
      d = max.z - min.z
    const at: Point = [x, y, z],
      size: Point = [w, h, d]
    switch (role) {
      case 'fanVault':
      case 'platformRoof':
      case 'winterRoof':
      case 'winterPost':
      case 'teaTable':
      case 'oculus':
      case 'guide':
      case 'arch':
      case 'crescent':
      case 'galleryLink':
      case 'vault':
        break
      case 'bearing':
        m.box(at, size, lacquer)
        for (const face of sides)
          m.box([x, min.y + 0.07, z + (face * d) / 2], [w, 0.105, 0.15], bronze)
        break
      case 'garage':
        m.box(at, size, max.y <= c.way.floor + 0.001 ? -38 : -35)
        break
      case 'headhouse':
        m.box(at, size, facade)
        break
      case 'spandrel':
        m.box(at, size, c.name === 'The Underpass' ? facade : -35)
        break
      case 'pier':
        m.box(at, size, -35)
        // Bond the narrow return to the host podium and carry the fluting
        // through a stepped capital below the inhabited wing.
        m.box([x + (Math.sign(x) * w) / 2, y, z], [0.18, h, d - 0.16], lacquer)
        for (const t of sides) {
          m.box([x, y, z + (t * d) / 2], [0.54, h - 0.2, 0.09], lacquer)
          m.box([x, y, z + t * (d / 2 + 0.065)], [0.085, h - 0.64, 0.06], bronze)
        }
        m.box([x - Math.sign(x) * 0.16, max.y - 0.42, z], [w + 0.39, 0.84, d + 0.21], lacquer)
        m.box([x - Math.sign(x) * 0.16, max.y - 0.79, z], [w + 0.42, 0.09, d + 0.27], bronze)
        for (const a of sides)
          m.box([x - Math.sign(x) * 0.56, y, z + a * 0.38], [0.11, h, 0.12], bronze)
        // Return each corbel to its host wall above the shop awnings.
        for (const v of [min.y + 0.36, min.y + 1.32])
          m.box([Math.sign(x) * 13.89, v, z], [1.22, 0.47, 1.66], bronze)
        m.rod([x, y + h * 0.14, z], [x - Math.sign(x) * 4.3, y + h * 0.51, z], 0.41, stone)
        break
      case 'penthouse': {
        const shape = bay(w, d)
        m.part(shape, at, [1, h, 1], facade)
        m.part(shape, [x, max.y - 0.21, z], [1 + 0.42 / w, 0.42, 1 + 0.42 / d], -35)
        m.part(shape, [x, max.y - 0.32, z], [1 + 0.48 / w, 0.056, 1 + 0.48 / d], bronze)
        break
      }
      case 'arcade': {
        const saved = m.pivot
        m.pivot = [arcadeBay / 2, c.market + courtKit.marketTerraceRise]
        m.box(at, size, -55)
        m.pivot = saved
        break
      }
      case 'block':
        m.box(at, size, facade)
        break
      case 'shops':
        m.box(at, size, timber)
        break
      case 'doorpost':
        m.box(at, size, lacquer)
        for (const v of [0.25, 0.39, h - 0.3])
          m.box([x, min.y + v, z], [w + 0.08, 0.087, d - 0.042], bronze)
        break
      case 'canopy':
        m.box(at, size, stone)
        m.box([x + w / 2, y - 0.46, z], [0.12, 0.07, d], bronze)
        m.box([x + w / 2 - 0.42, min.y - 0.06, z], [0.21, 0.082, d], warm)
        break
      case 'counter':
        m.box(at, size, trim[hash(c.seed, z) % 4])
        m.box([x, max.y, z], [w + 0.19, 0.12, d + 0.06], timber)
        m.box([x + w / 2 + 0.03, max.y - 0.13, z], [0.05, 0.05, d], warm)
        break
      case 'wing':
        residential(m, c, x, y, z, w, h, d)
        break
      case 'deck': {
        const end = (teaBays(c) * courtKit.teaBay) / 2
        if (end && max.y === c.market && x < 0 && Math.abs(z) < 0.01) {
          const saved = m.pivot
          m.pivot = [end, c.reach]
          m.box(at, size, -50)
          m.pivot = saved
        } else
          m.box(at, size, c.middle && max.y === c.upper && Math.abs(z) < 0.01 && x < 0 ? -37 : deck)
        m.box([x, y - h * 0.33, z], [w + 0.08, 0.087, d - 0.055], bronze)
        m.box([x, y - h * 0.5, z], [w - 0.12, 0.105, d - 0.12], stone)
        break
      }
      case 'rail':
        rail(m, x, y, z, w, d)
        break
      case 'beam':
        girder(m, c, z, d)
        break
      case 'post':
        m.box(at, size, stone)
        for (const t of sides) m.box([x, y + t * h * 0.43, z], [w + 0.23, 0.29, d + 0.23], bronze)
        break
      case 'stall':
        m.box([x, y - 0.67, z - Math.sign(z) * 0.79], [w, 1.12, 0.52], timber)
        m.box([x, y + 0.56, z + Math.sign(z) * 0.86], [w, 1.77, 0.25], -1)
        break
      case 'awning':
        m.box(at, size, trim[c.seed % 4])
        break
      case 'bench':
        m.box([x, y + 0.118, z], [w, 0.14, d], timber)
        break
      case 'garden':
        m.box([x, y - 0.04, z], [w - 0.1, h - 0.1, d - 0.1], slate)
        break
    }
  }
  skyConservatory(m, c)
  funicularTower(m, c)
  teaShell(m, c)
  wayShell(m, c)
  atriumShell(m, c)
  incline(m, c)
  if (c.middle) suspendShops(m, c, c.middle)
  for (const s of sides) {
    shafts(m, c, s)
    portal(m, c, s)
    vault(m, c, s)
    fanVault(m, c, s)
    fanElevation(m, c, s)
    tramTerminal(m, c, s)
    const gap = c.reach - half
    panel(m, 0, c.market + 3.89, s * (gap + 0.44), s > 0 ? 2 : 3)
    m.box([0, c.market + 4.43, s * (gap + 0.44)], [4.76, 0.36, 0.33], lacquer)
    m.box([0, c.market + 4.92, s * (gap + 0.31)], [1.43, 0.82, 0.72], bronze)
    // Hangers and diagonal stays suspend the garden square and lower lane.
    for (const a of sides) {
      const start: Point = [a * 8.73, c.upper + 5.23, s * (gap + 0.64)]
      const end: Point = [a * 8.47, c.upper - 0.3, s * 7.7]
      m.rod(start, end, 0.14, steel)
      m.rod(
        [a * 8.4, c.market + 7.36, s * (gap + 0.62)],
        [a * 0.62, c.market + 5.28, s * (gap - 7)],
        0.16,
        bronze,
      )
    }
    // Tie into the canopy girder where the open lane widens into a tea arcade.
    const end = (teaBays(c) * courtKit.teaBay) / 2
    const anchor: Point = end
      ? [courtKit.teaPost, c.market + 4.94, s * end]
      : [-8.41, c.market - 0.27, 0]
    m.rod([-8.41, c.market + 5.38, s * (gap + 0.56)], anchor, 0.14, steel)
  }
  return m.build(quarter(c.x, c.z))
}

/** A boarding gantry at a served garden edge. Local +Z points along the route. */
export function linerGantry() {
  const m = new Metalwork()
  for (const s of sides) {
    const x = s * (courtKit.lane / 2 + 0.11)
    m.box([x, 2.1, 0], [0.18, 4.2, 0.23], lacquer)
    for (const y of [0.22, 1.08, 3.8]) m.box([x, y, 0], [0.22, 0.19, 0.3], bronze)
    for (const t of sides) m.box([x, 2.32, t * 0.124], [0.07, 1.68, 0.048], warm)
  }
  panel(m, 0, 4.3, 0, 11)
  m.box([0, 4.71, 0], [4.99, 0.18, 0.58], bronze)
  for (let i = 0; i < 4; i++)
    m.box(
      [0, 0.017, -0.2 - i * 0.13],
      [courtKit.lane - 0.24, 0.021, 0.052],
      i === 0 ? warm : bronze,
    )
  return m.build()
}

// Four sloping stays carry the residential edge back to the two towers.
// The deep side girders cradle the floors below the shops.
function suspendShops(m: Metalwork, c: Court, y: number) {
  const gap = c.reach - half
  for (const x of [-12.92, -8.72]) {
    m.box([x, y - 9.92, 0], [0.54, 0.48, 36.64], lacquer)
    for (const s of sides) {
      const z = s * 17.82
      m.box([x, y + 3.31, z], [0.42, 26.8, 0.47], stone)
      m.box([x, y + 16.9, z], [0.95, 0.58, 0.96], bronze)
      for (const a of sides) {
        const u = x + a * 0.16
        m.rod([u, y + 16.95, z], [u, c.upper - 1.42, s * (gap + 0.32)], 0.12, steel)
      }
      m.rod([x, y - 9.92, z], [x, y - 0.81, s * (gap + 0.68)], 0.32, stone)
      m.box([x, y - 0.52, (s * (gap + 18)) / 2], [0.44, 0.45, gap - 18], lacquer)
    }
  }
  for (const s of sides) {
    for (let j = 0; j < 4; j++) {
      const z = s * (3 + 4 * j)
      m.box([-10.82, y - 9.91, z], [4.51, 0.3, 0.46], bronze)
      m.box([-10.82, y - 10.08, z], [2.5, 0.071, 0.21], warm)
    }
  }
}
