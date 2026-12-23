// The planted residential frontage over the market and its curved stone cornices.
import { Float32BufferAttribute, BufferGeometry, ExtrudeGeometry, Shape } from 'three'
import { courtKit, terraceLevels, terraceRadius, type Court } from '../../core/sky-courts.ts'
import { hash, Rng } from '../../core/seed.ts'
import { Metalwork, sides, warm } from '../metalwork.ts'
import {
  bronze,
  lacquer,
  opal,
  oxblood,
  lantern,
  lampPost,
  type PortShell,
} from './moonport-fixtures.ts'
import type { PortGarden } from './port-garden.ts'

const cladding = -35,
  glazing = -36
const rear = courtKit.terraceRear
/** Distance in metres between the paired pilasters over the market. */
export const arcadeBay = 5.87
type Level = ReturnType<typeof terraceLevels>[number]
const shapes = new Map<string, { solid: ExtrudeGeometry; rim: BufferGeometry }>()

// Reuse a unit-high casting for each plan. Each lip is a smaller copy of the slab.
function casting({ front, halfLength: h }: Level) {
  const key = front + '/' + h
  let shape = shapes.get(key)
  if (shape) return shape
  const r = terraceRadius
  const outline = new Shape()
  outline.moveTo(rear, -h)
  outline.lineTo(front - r, -h)
  outline.absarc(front - r, -h + r, r, -Math.PI / 2, 0, false)
  outline.lineTo(front, h - r)
  outline.absarc(front - r, h - r, r, 0, Math.PI / 2, false)
  outline.lineTo(rear, h)
  outline.closePath()
  const solid = new ExtrudeGeometry(outline, { depth: 1, bevelEnabled: false, curveSegments: 8 })
  solid.rotateX(-Math.PI / 2)
  solid.setIndex(Array.from({ length: solid.attributes.position.count }, (_, i) => i))
  // Trim only needs the perimeter. Avoid repeating full deck faces behind each lip.
  const rim = new BufferGeometry()
  const sides = solid.groups.find((g) => g.materialIndex === 1)!
  for (const name of ['position', 'normal']) {
    const attribute = solid.getAttribute(name)
    rim.setAttribute(
      name,
      new Float32BufferAttribute(
        attribute.array.slice(sides.start * 3, (sides.start + sides.count) * 3),
        3,
      ),
    )
  }
  rim.setIndex(Array.from({ length: sides.count }, (_, i) => i))
  shape = { solid, rim }
  shapes.set(key, shape)
  return shape
}

function terrace(m: Metalwork, level: Level) {
  const { front, top, halfLength } = level
  const shape = casting(level)
  const layer = (base: number, height: number, inset: number, finish: number) => {
    const scale = 1 - inset / (front - rear)
    m.part(
      finish === cladding ? shape.solid : shape.rim,
      [rear * (1 - scale) + inset * 0.5, top + base, 0],
      [scale, height, 1 - inset / halfLength],
      finish,
    )
  }
  layer(-1.04, 1.04, 0, cladding)
  layer(-1.04, 0.18, -0.015, lacquer)
  layer(-0.84, 0.045, -0.032, bronze)
  layer(-0.08, 0.08, -0.054, lacquer)
  layer(-0.024, 0.023, -0.074, bronze)

  for (const z of [-12, 0, 12]) {
    m.box([front - 0.55, top - 1.05, z], [0.39, 0.06, 0.47], bronze)
    m.box([front - 0.55, top - 1.09, z], [0.29, 0.033, 0.36], opal)
  }
}

function arcade(m: Metalwork, c: Court) {
  const y = c.market
  // Recessed clerestories, display windows and folded canvas awnings.
  for (let i = -3; i < 3; i++) {
    const z = 6 * i + 3
    const fabric = hash(c.seed, 642, i) % 3 === 1 ? 0x19454d : oxblood
    const saved = m.pivot
    m.pivot = [z, y + 2.01]
    m.box([-9.33, y + 2.01, z], [0.18, 3.54, 5.46], glazing)
    m.pivot = saved
    for (const a of sides) {
      m.box([-9.17, y + 2.2, z + a * 2.79], [0.54, 4.42, 0.34], cladding)
      m.box([-8.86, y + 2.24, z + a * 2.79], [0.09, 4.08, 0.069], bronze)
      m.box([-9.19, y + 1.97, z + a * 0.98], [0.16, 3.57, 0.087], lacquer)
      m.box([-9.16, y + 1.97, z + a * 1.03], [0.14, 3.57, 0.032], bronze)
    }
    for (const v of [0.25, 3, 3.76]) m.box([-9.12, y + v, z], [0.22, 0.13, 5.51], lacquer)
    for (let j = -5; j <= 5; j++) {
      const u = z + j * 0.49
      m.box([-8.53, y + 3.68, u], [1.77, 0.092, 0.493], fabric, 0, 0, -0.32)
      m.box([-8.53, y + 3.73, u + 0.221], [1.77, 0.038, 0.029], bronze, 0, 0, -0.32)
      m.box([-7.7, y + 3.29, u], [0.087, 0.25, 0.49], fabric)
      m.box([-7.68, y + 3.16, u], [0.07, 0.037, 0.485], bronze)
    }
    m.box([-7.78, y + 3.15, z], [0.081, 0.041, 5.35], warm)
  }
  // Stone ceiling ribs tie the garden ledge back to the pilasters.
  for (let i = -3; i <= 3; i++) {
    const z = i * arcadeBay
    m.box([-6.98, y + 4.78, z], [4.42, 0.27, 0.39], cladding)
    m.box([-6.98, y + 4.64, z], [3.72, 0.035, 0.086], bronze)
    m.box([-8.59, y + 4.43, z], [0.94, 0.27, 0.39], cladding, 0, 0, 0.61)
  }
  // Tall paired pilasters divide the apartment bays and return into the cap.
  for (let j = -3; j <= 3; j++) {
    const z = j * arcadeBay
    const high = c.middle! - 9.8
    m.box([-9.17, (y + high) / 2, z], [0.61, high - y, 0.31], cladding)
    for (const a of sides)
      m.box([-8.84, (y + high) / 2, z + a * 0.115], [0.06, high - y, 0.053], lacquer)
  }
}

// Taper the bridge fascia into a curved support at each landing.
function springing(m: Metalwork, c: Court, x: number, y: number) {
  const gap = c.reach - courtKit.half
  for (const s of sides) {
    for (let j = 0; j < 20; j++) {
      const a = ((j + 0.5) * Math.PI) / 40
      const z = gap - 10 + 10 * Math.sin(a)
      const h = 5 * (1 - Math.cos(a))
      const angle = Math.atan2(5 * Math.sin(a), 10 * Math.cos(a))
      const length = (Math.hypot(10 * Math.cos(a), 5 * Math.sin(a)) * Math.PI) / 40
      m.box([x, y - 0.91 - h, s * z], [0.44, 0.48, length + 0.07], cladding, s * angle)
      m.box([x, y - 1.17 - h, s * z], [0.26, 0.072, length + 0.06], bronze, s * angle)
    }
    m.box([x, y - 3.46, s * (gap + 0.29)], [0.68, 5.52, 0.79], cladding)
  }
}

/** Structural castings and deep window reveals in the local station frame, in metres. */
export function atriumShell(m: Metalwork, c: Court) {
  if (!c.middle) return
  for (const level of terraceLevels(c)) terrace(m, level)
  arcade(m, c)
  springing(m, c, -2.27, c.middle)
  springing(m, c, courtKit.walk + 1.64, c.upper)
  springing(m, c, -courtKit.walk + 1.64, c.market)
  // Round the corners of the residential bays with layered vertical mouldings.
  for (const s of sides) {
    // Brass moon medallion on the two blank returns of Lantern Row.
    const z = s * 18.03
    m.drum([-10.67, c.middle + 1.79, z], 1.27, 0.14, lacquer, 1.27, Math.PI / 2)
    m.drum([-10.67, c.middle + 1.79, z + s * 0.08], 1.14, 0.056, bronze, 1.14, Math.PI / 2)
    m.drum([-10.67, c.middle + 1.79, z + s * 0.12], 1.07, 0.04, cladding, 1.07, Math.PI / 2)
    m.drum([-10.67, c.middle + 1.79, z + s * 0.16], 0.8, 0.05, opal, 0.8, Math.PI / 2)
    m.drum(
      [-10.67 - s * 0.21, c.middle + 1.96, z + s * 0.19],
      0.74,
      0.043,
      cladding,
      0.74,
      Math.PI / 2,
    )
    for (const [x, low, high] of [
      [-9.49, c.market - 5.8, c.middle - 9.8],
      [-8.37, c.middle - 9.8, c.middle],
      [-8.37, c.middle + 4.56, c.middle + 16.58],
    ]) {
      const z = s * 17.84
      m.rod([x, low, z], [x, high, z], 0.41, cladding)
      m.box([x + 0.4, (low + high) / 2, z], [0.05, high - low, 0.052], bronze)
    }
  }
}

function foliage(garden: PortGarden, level: Level, rng: Rng) {
  const { front, top, halfLength } = level
  const turn = halfLength - terraceRadius
  const radius = terraceRadius - 0.25
  const end = turn + (radius * Math.PI) / 2
  for (let j = -Math.floor(end / 0.53); j <= end / 0.53; j++) {
    const u = j * 0.53
    // Let the corner gardens frame an open central stretch of railing.
    // Stagger the smaller beds so they don't form stacked horizontal stripes.
    const centre = Math.sign(Math.sin(top)) * turn * 0.37
    if (Math.abs(u) < turn * 0.76 && Math.abs(u - centre) > turn * 0.14) continue
    const angle = (Math.sign(u) * Math.max(0, Math.abs(u) - turn)) / radius
    const dx = Math.cos(angle),
      dz = Math.sin(angle)
    const x = front - terraceRadius + radius * dx
    const z = Math.max(-turn, Math.min(turn, u)) + radius * dz
    const high = rng.range(0.45, 1.08) * (1 + 0.29 * Math.sin(u * 1.23))
    garden.spray(
      rng.int(3),
      [x, top, z],
      [0.22 * dx, high, 0.22 * dz],
      1.22,
      Math.PI / 2 + angle,
      0.83,
    )
    garden.spray(
      1,
      [x - 0.41 * dx, top, z - 0.41 * dz],
      [0.1, high * 1.27, 0],
      1.13,
      0.77 + angle,
      0.58,
    )
    if (rng.int(4) === 0)
      garden.spray(
        3,
        [x + 0.32 * dx, top + 0.13, z + 0.32 * dz],
        [0.15 * dx, -rng.range(0.41, 1.5), 0.15 * dz],
        0.93,
        Math.PI / 2 + angle,
        0.73,
      )
  }
}

/** Keep the planted balcony and promenade details in the close-range batch. */
export function atriumDetail(m: PortShell, garden: PortGarden, c: Court) {
  if (!c.middle) return
  common(m, garden, c)
  const rng = new Rng(hash(c.seed, 754))
  const planted = terraceLevels(c).filter((level) => level.planted)
  for (const level of planted) {
    foliage(garden, level, rng)
    // Narrow troughs hang from the rear spandrel. Alternate pairs so they
    // follow the shop piers without forming another continuous shelf.
    const beds = new Rng(hash(c.seed, Math.round(level.top * 100), 0x4c79))
    for (let bay = 0; bay < 6; bay++) {
      if ((bay + Math.round(level.top)) % 3 !== 0) continue
      const z = 6 * bay - 15,
        h = level.top - 0.43
      m.box([rear - 0.18, h, z], [0.62, 0.39, 4.84], lacquer)
      m.box([rear - 0.18, h + 0.16, z], [0.67, 0.065, 4.93], bronze)
      for (const sign of sides)
        m.box([rear - 0.21, h - 0.22, z + sign * 1.72], [0.58, 0.15, 0.13], bronze)
      for (let i = -5; i <= 5; i++) {
        const centre = z + 0.412 * i
        garden.spray(
          beds.int(3),
          [rear - 0.26, h + 0.19, centre],
          [-0.13, beds.range(0.27, 0.65), 0.11],
          0.79,
          1.57,
          0.96,
        )
        if (beds.int(3))
          garden.spray(
            3,
            [rear - 0.5, h + 0.21, centre],
            [-0.12, -beds.range(0.31, 1.05), 0.09],
            0.55,
            1.57,
            0.91,
          )
      }
    }
    const length = level.halfLength - terraceRadius
    const front = level.front - 0.34
    m.box([front, level.top + 0.82, 0], [0.064, 0.084, 2 * length], bronze)
    for (let i = -8; i <= 8; i++)
      m.box([front, level.top + 0.42, (i * length) / 8], [0.052, 0.84, 0.062], lacquer)
    for (const s of sides) {
      for (let j = 0; j < 12; j++) {
        const a = ((j + 0.5) * Math.PI) / 24
        const r = terraceRadius - 0.34
        const x = level.front - terraceRadius + r * Math.cos(a),
          z = s * (length + r * Math.sin(a))
        m.box(
          [x, level.top + 0.82, z],
          [0.064, 0.084, (r * Math.PI) / 24 + 0.01],
          bronze,
          0,
          -s * a,
        )
        if (j % 4 === 2) m.box([x, level.top + 0.42, z], [0.052, 0.84, 0.062], lacquer)
      }
    }
    for (const z of [-length, length]) {
      m.box([level.front - 0.13, level.top + 0.101, z], [0.14, 0.13, 0.31], opal)
    }
  }
  // Potted bay trees punctuate the longer terraces. Keep their foliage clear of windows above.
  for (const level of planted) {
    if (level.front < -6.7) continue
    for (const sign of sides) {
      const x = level.front - 1.42,
        z = sign * (11 + rng.range(-2, 3)),
        y = level.top
      m.drum([x, y + 0.27, z], 0.41, 0.52, lacquer, 0.54)
      m.drum([x, y + 0.52, z], 0.56, 0.087, bronze)
      m.rod([x, y + 0.5, z], [x + 0.09, y + 1.85, z], 0.082, 0x714833)
      for (let j = 0; j < 7; j++) {
        const a = j * 2.4
        const u = x + 0.09 + 0.59 * Math.sin(a),
          v = z + 0.63 * Math.cos(a)
        const h = y + 1.6 + j * 0.148
        m.rod([x + 0.065, y + 1.22, z], [u, h, v], 0.038, 0x6a483d)
        for (const t of sides)
          garden.spray(j % 2, [u, h - 0.17, v], [t * 0.25, 0.73, 0.11], 1.22, a + t * 0.65, 0.82)
      }
      lantern(m, x + 0.46, y + 0.78, z, 0.103, 0.38)
    }
  }
  for (let j = -3; j <= 3; j++) lantern(m, -8.72, c.market + 2.54, j * arcadeBay, 0.136, 0.48)
  const end = Math.floor((c.reach - courtKit.half - 1) / 4)
  for (const [x, y] of [
    [-2.1, c.middle],
    [-courtKit.walk + 1.9, c.market],
    [courtKit.walk + 1.9, c.upper],
  ]) {
    for (let j = -end; j <= end; j++) {
      const z = j * 4
      if (x > 0 && j % 2 === 0) continue
      lampPost(m, x, y, z, 0.79, 0.124, 0.36)
      m.box([x, y + 0.106, z], [0.28, 0.19, 0.31], lacquer)
    }
  }
}

// An inlaid compass aligns the garden with the two outbound liner berths.
// All metalwork stands on the planting bed or lies flush with the paving.
function common(m: PortShell, garden: PortGarden, c: Court) {
  const x = -3,
    y = c.upper
  const rng = new Rng(hash(c.seed, 2885))
  for (const s of sides) {
    for (const a of sides) {
      const u = x + s * 4.08,
        z = a * 1.63
      lampPost(m, u, y + 0.64, z, 2.38, 0.184, 0.69)
      for (let i = 0; i < 6; i++)
        garden.spray(
          (i % 2) + 1,
          [u - s * 0.24, y + 0.66, z - a * 0.18],
          [0.46 * Math.sin(i), rng.range(0.42, 0.93), 0.4 * Math.cos(i)],
          0.8,
          i * 1.25,
          1.31,
        )
    }
    for (let j = -13; j <= 13; j++) {
      m.box([x + j * 0.3, y + 0.31, s * 1.906], [0.24, 0.5, 0.06], j % 4 === 0 ? bronze : 0x5d433f)
      garden.spray(
        rng.int(3),
        [x + j * 0.3, y + 0.68, s * 1.59],
        [0.04, rng.range(0.23, 0.74), s * 0.32],
        0.81,
        rng.range(-0.57, 0.57),
        1.25,
      )
    }
    m.box([x, y + 0.56, s * 1.96], [8.49, 0.045, 0.031], warm)
    for (let j = -4; j <= 4; j++)
      m.box([x + s * 4.31, y + 0.3, j * 0.39], [0.073, 0.44, 0.28], lacquer)
    m.box([x + s * 4.35, y + 0.56, 0], [0.054, 0.05, 3.56], warm)
  }
  for (let j = 0; j < 96; j++) {
    const angle = ((j + 0.5) * Math.PI) / 48
    const dx = Math.cos(angle),
      dz = Math.sin(angle)
    for (const r of [5.06, 5.58])
      m.box(
        [x + dx * r, y + 0.009, dz * r],
        [0.047, 0.015, (r * Math.PI) / 48 + 0.004],
        bronze,
        0,
        -angle,
      )
    const major = j % 8 === 0
    m.box(
      [x + dx * 5.31, y + 0.009, dz * 5.31],
      [major ? 0.44 : 0.19, 0.017, major ? 0.094 : 0.036],
      major ? opal : bronze,
      0,
      -angle,
    )
  }
}
