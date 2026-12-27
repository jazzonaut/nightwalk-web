// Botanical arcades and recirculating fountains for the public squares.
import { BufferGeometry, Float32BufferAttribute, Quaternion, Vector3 } from 'three'
import { fountainOffset } from '../../core/public-spaces.ts'
import { Rng } from '../../core/seed.ts'
import { Metalwork, type Point, sides, tau, warm, brass, slate } from '../metalwork.ts'

// Public surface indices shared with river-landmarks.glsl.
const foliage = -10,
  sage = -11,
  soil = -12,
  stone = -13,
  stream = -14,
  water = -8
const iron = 0x323d40,
  bronze = 0x805a37,
  verdigris = 0x40655e
const { cos, sin, PI } = Math
const up = new Vector3(0, 1, 0)

// Fold about the midrib. Keep the two faces so leaves
// silhouetted against the lamps also read from below.
function blade(droop: number, sections: number) {
  const vertices: number[] = [],
    coords: number[] = [],
    indices: number[] = []
  for (let i = 0; i <= sections; i++) {
    const t = i / sections,
      width = 0.008 + Math.pow(sin(PI * t), 0.78) * (0.76 + 0.31 * t)
    for (let j = -1; j <= 1; j++) {
      vertices.push(
        t,
        t + droop * t * (1 - t) - Math.abs(j) * 0.067 * width,
        j * width + 0.12 * sin(5 * t),
      )
      coords.push(j, t)
    }
    if (i)
      for (let j = 0; j < 2; j++) {
        const a = (i - 1) * 3 + j
        indices.push(a, a + 1, a + 3, a + 1, a + 4, a + 3)
      }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(vertices, 3))
  g.setAttribute('roomGrid', new Float32BufferAttribute(coords, 2))
  g.setIndex(indices)
  g.computeVertexNormals()
  g.setIndex([...indices, ...indices.reverse()])
  return g
}
const upright = blade(0.83, 7),
  arching = blade(2.64, 7),
  shortLeaf = blade(0.83, 4),
  shortArch = blade(2.64, 4),
  shoot = blade(2.64, 3)

function rosette(m: Metalwork, rng: Rng, x: number, z: number, height: number, spread: number) {
  const start = rng.range(0, tau)
  for (let i = 0; i < 13; i++) {
    const t = (i + 1) / 13
    const reach = spread * (0.12 + t * 0.88) * rng.range(0.78, 1.08)
    const h = height * (1.09 - 0.83 * t) * rng.range(0.82, 1.15)
    const angle = start + i * 2.39996 // golden angle between successive leaves
    // Thin the undergrowth after sampling so the next crown keeps its position.
    const width = spread * rng.range(0.09, 0.24)
    const low = height < 1
    if (low && i % 3 === 1) continue
    m.part(
      low ? (i < 5 ? shortLeaf : shortArch) : i < 5 ? upright : arching,
      [x, 0.61, z],
      [reach, h, width],
      i % 4 ? foliage : sage,
      new Quaternion().setFromAxisAngle(up, angle),
    )
  }
}

// Winding shoots rise from the bed to the outer posts, then spill over the tie rail.
function climber(m: Metalwork, rng: Rng, x: number, z: number, side: number) {
  const reach = rng.range(0.34, 1.36)
  const stem = (i: number): Point => {
    const t = i / 24
    return [
      x + side * (1.48 - 0.52 * Math.exp(-t * 14) + 0.087 * sin(33 * t)),
      0.61 + 2.06 * Math.min(1, t * 1.49) - Math.max(0, t - 0.86) * 4.3,
      z + 0.094 * cos(t * 33) + reach * Math.min(1, Math.max(0, t - 0.58) * 3.54),
    ]
  }
  for (let i = 0; i < 24; i++) {
    const a = stem(i)
    m.rod(a, stem(i + 1), 0.012, 0x414733)
    for (const sign of sides) {
      const size = rng.range(0.088, 0.246)
      m.part(
        shoot,
        a,
        [size, size * 0.39, size * 0.46],
        i % 3 ? foliage : sage,
        new Quaternion().setFromAxisAngle(up, sign * 1.54 + rng.range(-1.3, 1.3)),
      )
    }
  }
}

/** Raised fern beds with iron ribs, copper collars and sheltered pendant lights. */
export function winterGarden(m: Metalwork, x: number) {
  const rng = new Rng(x < 0 ? 371 : 728)
  m.box([x, 0.32, 0], [2.5, 0.6, 11.48], stone)
  m.box([x, 0.625, 0], [2.32, 0.08, 11.26], soil)
  for (const s of sides) {
    m.box([x + s * 1.214, 0.65, 0], [0.12, 0.13, 11.51], bronze)
    m.box([x, 0.65, s * 5.69], [2.41, 0.13, 0.12], bronze)
    m.box([x + s * 1.52, 2.63, 0], [0.1, 0.14, 9.92], iron)
    m.box([x + s * 1.08, 3.664, 0], [0.055, 0.084, 9.82], bronze)
  }
  for (let i = -3; i <= 3; i++) {
    const z = i * 1.62
    rosette(
      m,
      rng,
      x + rng.range(-0.32, 0.32),
      z + rng.range(-0.17, 0.17),
      rng.range(1.05, 2.06),
      rng.range(0.67, 1.13),
    )
    for (const s of sides) {
      for (let k = -1; k <= 1; k++) {
        rosette(
          m,
          rng,
          x + s * rng.range(0.54, 1.02),
          z + k * 0.49 + rng.range(-0.12, 0.12),
          rng.range(0.32, 0.93),
          rng.range(0.29, 0.64),
        )
      }
      const u = x + s * 1.52
      m.rod([u, 0.03, z], [u, 2.63, z], 0.05, iron)
      m.drum([u, 0.17, z], 0.128, 0.29, slate)
      for (const y of [0.34, 2.53]) m.drum([u, y, z], 0.095, 0.072, bronze)
      m.rod([u, 2.31, z], [u - s * 0.45, 3.65, z], 0.028, bronze)
    }
    const arch = (k: number): Point => [
      x + 1.52 * cos((PI * k) / 24),
      2.62 + 1.48 * sin((PI * k) / 24),
      z,
    ]
    for (let k = 0; k < 24; k++) m.rod(arch(k), arch(k + 1), 0.053, iron)
    if (i < 3 && (i + (x < 0 ? 1 : 0)) % 2 === 0)
      for (const side of sides) climber(m, rng, x, z, side)
    if (i % 2 === 0) {
      m.rod([x, 3.47, z], [x, 4.1, z], 0.013, bronze)
      m.drum([x, 3.45, z], 0.232, 0.119, verdigris, 0.086)
      m.orb([x, 3.34, z], [0.093, 0.138, 0.093], warm)
      m.drum([x, 3.205, z], 0.08, 0.04, bronze)
    }
  }
  // A low fringe closes the gaps in the soil between the tall crowns.
  for (const side of sides)
    for (let k = 0; k < 19; k++) {
      const z = -5.25 + k * 0.58 + rng.range(-0.16, 0.16)
      rosette(m, rng, x + side * 1.051, z, rng.range(0.19, 0.43), rng.range(0.16, 0.36))
    }
  m.box([x, 4.1, 0], [0.13, 0.11, 9.92], iron)
}

/** The paired basins share a water level within each bowl. Pivot stores its local centre in metres. */
export function cascadeFountain(m: Metalwork, x: number) {
  for (const s of sides) {
    const z = s * fountainOffset
    m.pivot = [x, z]
    m.drum([x, -0.51, z], 1.79, 1.85, stone)
    m.drum([x, 0.32, z], 1.811, 0.069, bronze)
    m.drum([x, 0.232, z], 1.817, 0.069, stone)
    m.drum([x, 0.42, z], 1.85, 0.108, stone)
    m.drum([x, 0.484, z], 1.69, 0.041, water)
    for (let i = 0; i < 36; i++) {
      const a = (i * tau) / 36
      m.box([x + 1.776 * cos(a), 0.535, z + 1.776 * sin(a)], [0.268, 0.167, 0.302], stone, 0, -a)
    }
    m.drum([x, 0.556, z], 0.52, 0.118, bronze, 0.45)
    m.drum([x, 0.98, z], 0.347, 0.78, verdigris, 0.197)
    m.drum([x, 1.397, z], 0.26, 0.15, bronze, 0.445)
    m.drum([x, 1.608, z], 0.396, 0.29, verdigris, 0.88)
    m.drum([x, 1.777, z], 0.881, 0.068, bronze)
    m.drum([x, 1.841, z], 0.839, 0.066, water)
    m.ring([x, 1.851, z], 0.861, 0.037, bronze, true)
    m.drum([x, 1.88, z], 0.16, 0.19, verdigris, 0.09)
    m.orb([x, 2.014, z], [0.112, 0.105, 0.112], brass)
    for (let i = 0; i < 12; i++) {
      const a = (i * tau) / 12
      const radial = (r: number, y: number): Point => [x + r * cos(a), y, z + r * sin(a)]
      m.rod(radial(0.375, 0.6), radial(0.221, 1.335), 0.028, bronze)
      m.rod(radial(0.435, 1.49), radial(0.867, 1.74), 0.021, bronze)
      m.drum(radial(0.941, 1.725), 0.047, 0.098, bronze)
      m.rod(radial(0.82, 1.763), radial(0.963, 1.763), 0.046, bronze)
      // Gravity accelerates each spill and narrows its section on the way down.
      const jet = (t: number) => radial(0.947 + 0.458 * t, 1.694 - 1.213 * t * t)
      for (let j = 0; j < 12; j++)
        m.rod(jet(j / 12), jet((j + 1) / 12), 0.027 / (1 + j * 0.062), stream)
      if (i % 3 === 0) {
        m.drum(radial(0.77, 0.512), 0.084, 0.033, bronze)
        m.drum(radial(0.77, 0.534), 0.057, 0.012, warm)
      }
    }
  }
  m.pivot = [0, 0]
}
