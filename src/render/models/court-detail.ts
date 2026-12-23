// Furnishings inside walkable gallery bays, foliage and the stocked market counters.
import { CylinderGeometry, TorusGeometry } from 'three'
import { gardenRoom } from './court-families.ts'
import { teaDetail } from './tea-crescent.ts'
import { wayGarden } from './skyway.ts'
import { atriumDetail } from './court-atrium.ts'
import { courtKit, teaBays, type Court } from '../../core/sky-courts.ts'
import { hash, Rng } from '../../core/seed.ts'
import { sides, warm } from '../metalwork.ts'
import {
  PortShell,
  bronze,
  lacquer,
  timber,
  opal,
  lampPost,
  pendant,
  canister,
  teaCup,
} from './moonport-fixtures.ts'
import { PortGarden, orchard } from './port-garden.ts'
import { panel, trim } from './sky-courts.ts'
const { walk, half } = courtKit

/** Stall program keyed by end of the district. Even entries serve hot food. */
export function stallKind(c: Court, s: number) {
  return hash(c.seed, Math.sign(s), 124) % 4
}

function kiosk(m: PortShell, c: Court, s: number, rng: Rng, garden: PortGarden) {
  const y = c.market,
    z = s * (c.reach + 4.74)
  const kind = stallKind(c, s)
  panel(m, 0, y + 3.12, z - s * 2.62, 4 + kind)
  for (let i = -16; i <= 16; i++) {
    const x = i * 0.268
    m.box([x, y + 3.43, z - s * 0.7], [0.25, 0.04, 3.8], i % 2 ? lacquer : trim[c.seed % 4])
    m.box([x, y + 0.56, z - s * 1.065], [0.069, 1.08, 0.083], timber)
  }
  for (const a of sides) {
    m.box([a * 3.77, y + 1.55, z], [0.19, 3.1, 1.9], lacquer)
    for (const u of [2.67, 3.37]) pendant(m, [a * u, y + 2.55, z - s * 1.51], 0.24, 0.68)
  }
  m.box([0, y + 1.14, z - s * 0.76], [8.01, 0.14, 0.86], lacquer)
  m.box([0, y + 1.05, z - s * 1.16], [7.87, 0.041, 0.067], warm)
  for (let k = 0; k < 2; k++) {
    const h = y + 1.79 + 0.56 * k
    m.box([0, h, z + s * 0.43], [7.46, 0.08, 0.51], timber)
    for (let i = -8; i <= 8; i++) {
      if (Math.abs(i) < 2) continue
      const x = i * 0.41
      if (kind === 3) {
        for (const a of sides)
          m.box(
            [x + a * 0.095, h + 0.23, z + s * 0.42],
            [0.174, rng.range(0.31, 0.44), 0.31],
            trim[rng.int(4)],
          )
      } else if (kind === 1) {
        m.box([x, h + 0.14, z + s * 0.4], [0.33, 0.26, 0.33], trim[rng.int(4)])
        garden.spray(
          1,
          [x, h + 0.25, z + s * 0.41],
          [0.06, 0.54, 0.07],
          0.57,
          rng.range(-0.3, 0.3),
          1.37,
        )
      } else if (i % 2 === 0)
        canister(m, x, h + 0.04, z + s * 0.41, rng.range(0.24, 0.39), trim[rng.int(4)])
    }
  }
  for (const a of sides) {
    if (kind === 0 || kind === 2)
      for (let i = 0; i < 4; i++) teaCup(m, a * (1.37 + i * 0.45), y + 1.21, z - s * 0.77)
    else m.box([a * 2.61, y + 1.25, z - s * 0.73], [1.16, 0.085, 0.48], timber)
  }
  // Cash register and ticket spool.
  m.box([-0.44, y + 1.37, z - s * 0.57], [0.67, 0.31, 0.43], lacquer)
  m.box([-0.44, y + 1.44, z - s * 0.8], [0.48, 0.12, 0.038], opal)
  m.box([0.38, y + 1.22, z - s * 0.57], [0.53, 0.03, 0.43], bronze)
}
function bench(m: PortShell, x: number, y: number, z: number, w: number) {
  for (const a of sides) {
    m.box([x + a * w * 0.37, y - 0.085, z], [0.13, 0.39, 0.56], lacquer)
    m.box([x + a * w * 0.37, y + 0.21, z], [0.091, 0.52, 0.45], bronze)
  }
  for (let i = -2; i <= 2; i++) m.box([x, y + 0.223, z + i * 0.14], [w, 0.078, 0.115], timber)
}

/** Close-range fittings, leaf sprays, hanging gardens and stall inventories. */
export function courtDetail(c: Court, m: PortShell, garden: PortGarden) {
  const rng = new Rng(c.seed)
  for (const {
    role,
    box: { min, max },
  } of c.contacts) {
    const x = (min.x + max.x) / 2 - c.x,
      y = (min.y + max.y) / 2,
      z = (min.z + max.z) / 2 - c.z
    if (role === 'counter') shop(m, c, z, garden, rng)
    if (role === 'garden') orchard(m, garden, x, y, z, c.seed, rng)
    if (role === 'bench') bench(m, x, y, z, max.x - min.x)
    if (role === 'wing') {
      for (let k = Math.ceil(min.y / 4.2); k * 4.2 < max.y; k++) {
        const side = Math.sign(x)
        if (hash(c.seed, k, side, Math.sign(z)) % 5 >= 3) continue
        for (let j = -5; j <= 5; j++) {
          const u = side * 7.66,
            h = k * 4.2 + 1.1
          garden.spray(
            rng.int(3),
            [u, h, z + j],
            [0, rng.range(0.49, 1.13), 0.18],
            1.28,
            1.55,
            1.37,
          )
          if (j % 2 === 0)
            garden.spray(
              3,
              [u, h, z + j],
              [-side * 0.1, -rng.range(0.65, 1.45), 0],
              1.05,
              1.47,
              0.91,
            )
        }
      }
    }
  }
  for (const s of sides) {
    kiosk(m, c, s, rng, garden)
    for (const y of c.middle ? [c.market, c.middle, c.upper] : [c.market, c.upper]) {
      const v = s * c.reach
      for (const a of sides) {
        lampPost(m, y === c.upper && a > 0 ? 3.79 : a * 6.66, y, v + s * 5.45, 2.41, 0.2, 0.76)
        for (const k of [-1, 0, 1]) {
          const x = a * 10.86,
            z = v + k * 3.32
          m.drum([x, y + 5.51, z], 0.41, 0.12, bronze)
          m.drum([x, y + 5.41, z], 0.32, 0.08, opal)
        }
        m.box([a * 7.48, y + 0.014, v], [0.074, 0.02, 11.86], bronze)
      }
    }
    const h = s < 0 ? c.market : c.upper
    for (let k = -Math.floor((c.reach - half - 1) / 8); k <= (c.reach - half - 1) / 8; k++) {
      if (s < 0 && Math.abs(k * 8) < (teaBays(c) * courtKit.teaBay) / 2) continue
      lampPost(m, s * (walk + 1.9), h, k * 8, 1.8, 0.145, 0.49)
      m.box([s * walk, h + 0.011, k * 8], [0.094, 0.018, 2.11], bronze)
    }
    for (const a of sides)
      m.box([s * walk + a * 1.49, h + 0.012, 0], [0.055, 0.019, 2 * (c.reach - half)], bronze)
  }
  gardenRoom(m, c, garden)
  wayGarden(garden, c)
  atriumDetail(m, garden, c)
  teaDetail(m, c)
  return m.build()
}

/** Local Z in metres of the repeated non-food bay, keeping both hot counters. */
export function laundryBay(c: Court) {
  return c.seed % 2 ? 9 : 15
}

const washerRim = new TorusGeometry(0.302, 0.034, 10, 48).rotateY(Math.PI / 2)
const porthole = new CylinderGeometry(0.29, 0.29, 0.046, 48).rotateZ(Math.PI / 2)

function laundry(m: PortShell, y: number, z: number) {
  const saved = m.pivot
  for (let j = -2; j <= 2; j++) {
    const u = z + j * 1.01
    for (let row = 0; row < 2; row++) {
      const h = y + 1.68 + row * 0.97
      m.pivot = [u, h]
      m.box([-12.29, h + 0.04, u], [0.86, 0.952, 0.986], lacquer)
      m.box([-11.85, h + 0.04, u], [0.043, 0.918, 0.951], 0x698383)
      m.part(washerRim, [-11.804, h, u], [1, 1, 1], bronze)
      m.part(porthole, [-11.81, h, u], [1, 1, 1], -46)
      m.box([-11.813, h + 0.406, u], [0.049, 0.101, 0.912], lacquer)
      m.box([-11.78, h + 0.406, u - 0.24], [0.021, 0.045, 0.18], (j + row) % 2 ? opal : bronze)
      for (const s of sides)
        m.part(porthole, [-11.776, h + 0.406, u + 0.25 + s * 0.09], [1, 0.126, 0.126], bronze)
    }
  }
  m.pivot = saved
  for (const side of sides) {
    for (let i = 0; i < 4; i++) {
      const h = y + 1.285 + i * 0.089
      m.box(
        [-11.43, h, z + side * 1.7 + i * 0.012],
        [0.52, 0.087, 0.82],
        i % 2 ? 0xc1aa8a : 0x39817e,
      )
      m.box([-11.162, h, z + side * 1.7 + 0.26], [0.017, 0.086, 0.036], 0xf1dab1)
    }
  }
}

// A neighbourhood storefront faces east into the walk. The projecting valance,
// display cases and stock are all behind the primary pedestrian lane.
function shop(m: PortShell, c: Court, z: number, garden: PortGarden, rng: Rng) {
  const y = c.middle!
  const kind = (Math.floor((z + 18) / 6) + c.seed) % 4
  const wash = z === laundryBay(c)
  const paint = trim[kind]
  const saved = m.pivot
  m.pivot = [z, y + 3.99]
  m.box([-6.76, y + 3.99, z], [0.18, 0.68, 4.6], wash ? -45 : -25 - kind)
  m.pivot = saved
  for (const s of sides) {
    m.box([-12.29, y + 1.71, z + s * 2.7], [0.81, 3.42, 0.16], lacquer)
    m.box([-8.39, y + 3, z + s * 2.83], [1.29, 0.087, 0.13], bronze)
    pendant(m, [-7.88, y + 2.56, z + s * 2.83], 0.21, 0.66)
    m.box([-9.66, y + 3.32, z + s * 1.6], [1.71, 0.13, 0.25], bronze)
    m.box([-9.66, y + 3.24, z + s * 1.6], [1.6, 0.09, 0.19], opal)
  }
  for (let j = -5; j <= 5; j++) {
    const along = z + j * 0.49
    m.box([-8.48, y + 3.14, along], [0.072, 0.61, 0.475], j % 2 ? paint : 0xc79367)
    m.box([-8.43, y + 2.88, along], [0.038, 0.036, 0.43], bronze)
    m.box([-10.98, y + 0.57, along], [0.124, 1.08, 0.054], bronze)
  }
  if (wash) return laundry(m, y, z)
  // Neon-backed niches, cut brass shelf lips, staggered books and stoneware.
  for (let i = 0; i < 3; i++) {
    const h = y + 1.31 + i * 0.6
    m.box([-12.69, h + 0.26, z], [0.115, 0.49, 5.15], i === 2 ? opal : paint)
    m.box([-12.32, h, z], [0.84, 0.084, 5.23], timber)
    m.box([-11.9, h, z], [0.063, 0.079, 5.23], bronze)
    for (let j = -5; j <= 5; j++) {
      const along = z + j * 0.43
      if (kind === 3) {
        for (const s of sides) {
          const ht = rng.range(0.31, 0.53)
          m.box(
            [-12.12, h + ht / 2 + 0.043, along + s * 0.094],
            [0.29, ht, 0.168],
            trim[rng.int(4)],
          )
          m.box([-11.969, h + ht * 0.7, along + s * 0.094], [0.017, 0.041, 0.14], bronze)
        }
      } else if (kind === 1) {
        m.box([-12.16, h + 0.137, along], [0.318, 0.22, 0.314], trim[rng.int(4)])
        garden.spray(j % 2 ? 0 : 1, [-12.16, h + 0.22, along], [0.19, 0.47, 0.02], 0.58, 1.57, 1.83)
      } else if (i === 1 && j % 2 === 0) canister(m, -12.16, h + 0.047, along, 0.35, paint)
      else m.box([-12.18, h + 0.207, along], [0.31, 0.33, 0.31], trim[rng.int(4)])
    }
  }
  for (const s of sides) {
    if (kind === 0 || kind === 2) teaCup(m, -11.44, y + 1.24, z + s * 1.36)
    else if (kind === 1) {
      m.box([-11.51, y + 1.39, z + s * 1.41], [0.58, 0.29, 1.97], timber)
      for (let i = 0; i < 9; i++)
        garden.spray(
          i % 2,
          [-11.47, y + 1.53, z + s * 1.41 + i * 0.22 - 0.91],
          [0.26, rng.range(0.37, 0.84), 0.14],
          0.82,
          1.54,
          1.71,
        )
    } else
      for (let i = 0; i < 4; i++)
        m.box(
          [-11.45, y + 1.29 + i * 0.094, z + s * 1.42],
          [0.43, 0.091, 0.65],
          trim[i],
          0,
          rng.range(-0.16, 0.16),
        )
  }
  m.box([-11.45, y + 1.42, z], [0.44, 0.36, 0.63], lacquer)
  m.box([-11.218, y + 1.51, z], [0.024, 0.08, 0.54], opal)
}
