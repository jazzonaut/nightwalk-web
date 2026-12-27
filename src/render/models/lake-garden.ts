// Small timber bridges, reading shelters, lanterns and lakeside planting.
import { Color, Vector3 } from 'three'
import {
  bankEnd,
  bridgeRise,
  lakeFloor,
  lakePoint,
  lakeWalk,
  lakeLevel,
  lakeRails,
  type Lake,
} from '../../core/lakes.ts'
import { Rng } from '../../core/seed.ts'
import type { LakeFurniture } from '../lake-furniture.ts'
import { scenery, core } from '../../core/config.ts'
import { shoreLampOffset, shoreLamps } from '../lake-surface.ts'

const dark = new Color('#291e28'),
  wood = new Color('#634639'),
  bark = new Color('#48352e'),
  tile = new Color('#293750')
const brass = new Color('#926844'),
  gold = new Color(3.1, 1.56, 0.42),
  paper = new Color(1.46, 0.69, 0.26)
const lotus = new Color(0.44, 0.25, 0.23),
  pad = new Color('#344e39')
const point = new Vector3(),
  size = new Vector3(),
  a = new Vector3(),
  b = new Vector3()
type Plant = (p: Vector3, w: number, h: number, d: number, yaw: number, light: number) => void

/** Build details in metres. Near planting is faded by the existing river vegetation batches. */
export function lakeGarden(
  l: Lake,
  batch: LakeFurniture,
  tree: Plant,
  grass: Plant,
  fern: Plant,
  rock: Plant,
  shrub: Plant,
) {
  const rng = new Rng(l.seed)
  batch.level = l.level
  const deck = (z: number) => bridgeRise(l, z)
  // A separate sequence lets plank widths change without replanting the shore.
  const grain = new Rng(l.seed + 1)
  const plank = wood.clone()
  function box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: Color,
    finish = 0,
  ) {
    batch.finish = finish
    batch.put(point.set(x, y, z), size.set(w, h, d), color)
    batch.finish = 0
  }
  function lamp(x: number, y: number, z: number, r: number) {
    box(x, y, z, r, 0.34, r, paper, 3)
    for (const sign of [-1, 1]) {
      box(x, y + sign * 0.17, z, r + 0.045, 0.045, r + 0.045, dark)
      box(x, y, z + sign * r * 0.51, 0.026, 0.34, 0.026, brass)
      box(x + sign * r * 0.51, y, z, 0.026, 0.34, 0.026, brass)
    }
    box(x, y - 0.23, z, 0.04, 0.09, 0.04, gold)
  }
  // Sink each foot just below its own patch of ground on a sloping bank.
  function support(x: number, z: number, top: number, w: number, d: number, timber: boolean) {
    const base = lakeFloor(l, x, z) - lakeLevel(l, x, z) - 0.12
    box(x, (base + top) / 2, z, w, top - base, d, timber ? bark : dark, timber ? 1 : 0)
  }
  // Inward-facing benches under layered tile eaves.
  for (const seat of l.seats) {
    const { x, z } = seat,
      y = seat.y - lakeLevel(l, x, z)
    const sign = Math.sign(x - l.x)
    for (const end of [-1, 1]) {
      support(x + sign * 0.47, z + end * 1.52, y + 2.7, 0.13, 0.13, true)
      a.set(x + sign * 0.47, y + 1.91, z + end * 1.52)
      b.set(x - sign * 0.23, y + 2.55, z + end * 1.52)
      batch.link(a, b, 0.09, bark)
      box(x, y + 2.55, z + end * 1.52, 1.96, 0.14, 0.12, wood, 1)
      support(x, z + end * 0.96, y + 0.44, 0.49, 0.12, false)
      box(x - sign * 0.64, y + 2.34, z + end * 1.51, 0.028, 0.54, 0.028, brass)
      lamp(x - sign * 0.64, y + 2.05, z + end * 1.51, 0.28)
    }
    for (let i = 0; i < 5; i++) {
      box(x + sign * (i - 2) * 0.12, y + 0.43, z, 0.104, 0.074, 2.56, wood, 1)
      box(x + sign * 0.32, y + 0.59 + i * 0.104, z, 0.082, 0.084, 2.56, wood, 1)
    }
    for (let i = 0; i < 6; i++)
      box(x, y + 2.7 + i * 0.085, z, 2.14 - i * 0.34, 0.11, 3.86 - i * 0.1, tile)
    box(x, y + 3.19, z, 0.16, 0.12, 3.65, brass)
    box(x, y + 2.61, z, 0.83, 0.03, 2.31, new Color(0.12, 0.061, 0.028))
  }

  const rails = lakeRails(l),
    north = rails.north - lakeWalk,
    south = rails.south + lakeWalk
  const n = Math.ceil((south - north) / scenery.islands.lake_plank_width_m),
    step = (south - north) / n
  const spans = rails.spans
  const lit = (j: number) => j === 0 || j === spans || (j === Math.floor(spans / 2) && spans > 6)
  const railZ = (j: number) => rails.north + ((rails.south - rails.north) * j) / spans
  for (let k = 0; k < n; k++) {
    const z = north + (k + 0.5) * step
    plank.copy(wood).multiplyScalar(grain.range(0.78, 1.08))
    let nearest = Infinity
    for (let j = 0; j <= spans; j++) if (lit(j)) nearest = Math.min(nearest, Math.abs(z - railZ(j)))
    batch.lampDistance = nearest
    box(l.x, deck(z) - 0.069, z, lakeWalk, 0.155, step - 0.006, plank, 2)
  }
  batch.lampDistance = 0
  for (const side of [-1, 1]) {
    const x = l.x + side * rails.halfWidth
    for (let j = 0; j <= spans; j++) {
      const z = railZ(j)
      const y = deck(z)
      box(x, y + 0.21, z, 0.124, 1.38, 0.124, dark)
      box(x, y + 0.88, z, 0.18, 0.066, 0.18, brass)
      if (lit(j)) lamp(x, y + 1.11, z, 0.18)
      // Socket plates, timber piles below the girders and slender iron pickets.
      box(x, y + 0.075, z, 0.172, 0.15, 0.172, tile)
      if (j % 2 === 0 || j === spans) {
        box(x, y * 0.5 - 0.24, z, 0.22, y + 0.4, 0.22, bark, 1)
        box(x, y - 0.22, z, 0.27, 0.12, 0.27, dark)
      }
      if (j) {
        const last = railZ(j - 1)
        for (let i = 1; i < 5; i++) {
          const t = i / 5,
            u = last + t * (z - last)
          const base = deck(u)
          const top = deck(last) * (1 - t) + y * t + 0.8
          box(x, (top + base) / 2, u, 0.026, top - base, 0.026, dark)
        }
        for (const h of [-0.11, 0.34, 0.81]) {
          a.set(x, deck(last) + h, last)
          b.set(x, y + h, z)
          batch.link(a, b, h < 0 ? 0.17 : h > 0.5 ? 0.09 : 0.036, h > 0.5 ? wood : dark)
        }
      }
    }
  }
  for (const angle of shoreLamps(l)) {
    const p = lakePoint(l, angle, shoreLampOffset)
    const y = p.y - lakeLevel(l, p.x, p.z)
    box(p.x, y + 0.32, p.z, 0.076, 0.77, 0.076, dark)
    box(p.x, y + 0.06, p.z, 0.24, 0.21, 0.24, tile)
    lamp(p.x, y + 0.83, p.z, 0.19)
  }
  // Alternate dense windbreaks with openings towards the surrounding city.
  // Reserve the two approaches and the sheltered seats.
  const [small, tall] = core.graphics.waterways.island_tree_height
  const clear = (q: Vector3) => Math.abs(q.x - l.x) > lakeWalk && Math.abs(q.z - l.z) > 2.85
  // Plant between the paving and the outer rim for every supported path width.
  const border = (t: number) => lakeWalk * 1.5 + (bankEnd - lakeWalk * 1.5) * t
  const groves = scenery.islands.lake_groves
  for (let k = 0; k < groves; k++) {
    const angle = l.phase + ((k + rng.double() * 0.62) * 2 * Math.PI) / groves
    const canopy = Math.sin(angle * 3 + l.phase) > -0.48
    for (let i = 0; i < 3; i++) {
      const u = angle + rng.range(-0.17, 0.17)
      const p = lakePoint(l, u, border(rng.range(0.375, 0.9625)))
      if (!clear(p)) continue
      if (canopy && i < 2) {
        const h = rng.range(small, tall) * (i === 0 ? 1 : 0.64)
        const r = h * rng.range(0.57, 0.98)
        tree(p, r, h, r * 0.91, rng.range(0, 6.28), rng.range(0.71, 1.23))
      }
      for (let j = 0; j < 7; j++) {
        const q = lakePoint(l, u + rng.range(-0.15, 0.15), border(rng.range(0.17, 0.94)))
        if (!clear(q)) continue
        const r = rng.range(0.37, 1.4)
        const plant = j % 5 === 0 ? shrub : fern
        plant(q, r, r * rng.range(0.58, 1.17), r, rng.range(0, 6.28), rng.range(0.21, 0.56))
      }
    }
  }

  // Irregular shelves of weathered stone with sedges growing in the gaps.
  const shore = Math.PI * (l.rx + l.rz)
  const count = Math.ceil(shore / scenery.islands.shore_rock_spacing_m)
  for (let k = 0; k < count; k++) {
    const angle = ((k + rng.double()) * 2 * Math.PI) / count
    const shelter = Math.sin(3 * angle + l.phase) + 0.62 * Math.cos(7 * angle - l.phase)
    const offset = rng.range(-0.16, 0.65),
      p = lakePoint(l, angle, offset)
    if (Math.abs(p.x - l.x) < lakeWalk * 0.77) continue
    if (shelter > 0.62) {
      const r = Math.min(rng.range(0.31, 1.03), (lakeWalk / 2 - Math.max(0, offset)) * 0.88)
      rock(p, r, r * rng.range(0.39, 0.89), r * rng.range(0.51, 1.15), angle, 1.12)
      if (shelter > 1.02) {
        const shelf = lakePoint(l, angle, -rng.range(0.27, 0.79))
        const width = rng.range(0.53, 1.21)
        if (Math.abs(shelf.x - l.x) > lakeWalk / 2 + width)
          rock(shelf, width, 0.81, width * 0.67, angle, 1.18)
      }
      for (let i = 0; i < 3; i++) {
        const q = lakePoint(l, angle + rng.range(-0.063, 0.063), rng.range(-0.06, 0.87))
        const size = rng.range(0.12, 0.32)
        rock(q, size, size * 0.48, size * 0.86, angle + i, 1.34)
      }
    }
    if (shelter < 0.1) {
      for (let i = 0; i < 7; i++) {
        const q = lakePoint(l, angle + rng.range(-0.11, 0.11), rng.range(0.01, 0.95))
        if (Math.abs(q.x - l.x) < lakeWalk * 0.85) continue
        const r = rng.range(0.26, 0.79)
        grass(q, r, r * rng.range(0.68, 1.41), r, angle + i, rng.range(0.56, 0.99))
        if (i > 2 || shelter > -0.5) continue
        const y = q.y - lakeLevel(l, q.x, q.z)
        a.set(q.x, y - 0.1, q.z)
        b.set(q.x + rng.range(-0.17, 0.17), y + rng.range(0.38, 1.05), q.z + rng.range(-0.23, 0.23))
        batch.link(a, b, 0.012, pad)
        box(b.x, b.y, b.z, 0.029, 0.14, 0.029, bark)
      }
    }
    if (shelter > -0.55 || rng.double() > 0.62) continue
    for (let i = 0; i < 10; i++) {
      const q = lakePoint(l, angle + rng.range(-0.12, 0.12), -rng.range(0.53, 2.1))
      if (Math.abs(q.x - l.x) < lakeWalk * 0.86) continue
      const r = rng.range(0.12, 0.34)
      box(q.x, 0.016 + i * 0.001, q.z, r, 0.012, r * 0.91, pad, 4)
      if (i === 0)
        for (let j = 0; j < 6; j++) {
          const t = (j * Math.PI) / 3
          a.set(q.x, 0.02, q.z)
          b.set(q.x + 0.08 * Math.cos(t), 0.086, q.z + 0.08 * Math.sin(t))
          batch.link(a, b, 0.039, lotus)
        }
    }
  }
}
