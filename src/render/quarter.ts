import { Color, Vector3 as V } from 'three'
import { scenery, worldgen } from '../core/config.ts'
import { fraction } from '../core/seed.ts'
import { booth, type Refuge } from '../core/refuges.ts'
import type { Block } from '../core/buildings.ts'
import { district } from './districts.ts'
import { type StreetKit, iron, wood, amber } from './streetKit.ts'
import { sidewalkTop } from '../core/crosswalks.ts'

const brass = new Color(0.63, 0.27, 0.075)
const copper = new Color('#99573b'),
  zinc = new Color('#64747e'),
  cable = new Color('#191928')
const fabrics = [new Color('#9c3e39'), new Color('#326774'), new Color('#64517f')]
const paper = new Color(1.45, 0.51, 0.14)
export const poster = 7,
  curtain = 11,
  beacon = 12
// Leave the middle bay open. The lowered side screens frame the street
// from the benches and keep the approach to the centre aisle clear.
export function pavilion(k: StreetKit, site: Refuge) {
  const {
    center: { x, y, z },
    roof,
    seed,
  } = site
  const area = district(x, z),
    fabric = fabrics[area]
  const front = z + booth.halfDepth
  const back = z - booth.halfDepth + 0.06
  k.box(x, y + 0.018, z, 8.35, 0.036, 2.68, wood)
  for (const s of [-1, 1]) {
    const a = x + s * booth.table
    // Keep the outer edges fixed and end the ground screens at the inner seats.
    const inset = roof ? 0 : (3.76 / 2 - booth.seat - 0.23) / 2
    const panel = a + s * inset
    k.box(panel, y + 1.56, back, 3.76 - 2 * inset, 3.08, 0.095, wood)
    k.box(
      a,
      y + 1.79,
      back + 0.061,
      1.55,
      1.55,
      0.02,
      iron,
      poster + (s < 0 ? area : seed % 10 === 4 ? 3 : 2),
    )
    k.box(panel, y + 1.02, back + 0.16, 3.56 - 2 * inset, 0.09, 0.25, copper)
    for (const edge of [-1, 1]) {
      k.box(a + edge * 1.03, y + 1.65, back + 0.07, 0.08, 3.3, 0.1, iron)
      k.box(a + edge * 1.24, y + 2.93, front, 0.8, 0.65, 0.035, fabric, curtain)
    }
    k.box(x + s * 3.99, y + 1.47, z, 0.12, 2.94, 2.64, wood)
    for (let j = 0; j < 7; j++)
      k.box(x + s * 3.9, y + 2.12, z - 0.99 + j * 0.33, 0.08, 1.89, 0.049, copper)
    k.box(x + s * 3.95, y + 1.24, front - 0.05, 0.19, 2.48, 0.18, iron)
    k.box(panel, y + 0.32, front - 0.12, 3.67 - 2 * inset, 0.64, 0.13, wood)
    k.box(panel, y + 0.68, front - 0.12, 3.67 - 2 * inset, 0.09, 0.22, copper)
    k.box(a, y + 2.49, front - 0.14, 3.68, 0.09, 0.12, wood)
    for (let j = -1; j <= 1; j++) {
      const lx = a + j * 0.73
      k.cylinder(lx, y + 2.98, z, 0.037, 0.56, cable)
      k.cylinder(lx, y + 2.47, z, 0.38, 0.52, paper)
      for (const h of [2.29, 2.65]) k.cylinder(lx, y + h, z, 0.39, 0.023, copper)
      for (const h of [2.19, 2.75]) k.cylinder(lx, y + h, z, 0.31, 0.065, iron)
    }
    const drain = x + s * 3.82
    k.cylinder(drain, y + 3.11, front + 0.122, 0.104, 0.17, copper)
    k.spout(drain, y + 3.03, front + 0.122, y)
  }
  k.box(x, y + 3.16, front, 8.42, 0.15, 0.19, iron)
  if (roof) k.box(x, y + 1.54, back, 1.12, 3.08, 0.09, wood)
}
// A zigzag iron stair and narrow landings on the service face.
// These sit outside the structural envelope like the existing balconies.
function escapeStair(k: StreetKit, b: Block) {
  const { min, max } = b.box
  const x = (min.x + max.x) / 2,
    z = min.z - 1.13
  const { floor_height: rise, ground_floor_height: base } = worldgen.facades
  for (let i = 0; i < 4; i++) {
    const y = base + rise * (i + 1)
    if (y + 1.2 > max.y) break
    const s = i % 2 ? 1 : -1
    const a = x + s * 2
    k.box(a, y, z, 1.45, 0.15, 2.08, iron)
    for (const dx of [-0.67, 0.67]) k.box(a + dx, y + 0.52, z - 0.97, 0.064, 1.05, 0.064, zinc)
    for (const h of [0.55, 1.04]) k.box(a, y + h, z - 0.97, 1.42, 0.05, 0.05, copper)
    k.box(a, y - 0.14, z - 0.91, 1.33, 0.056, 0.13, brass)
    k.bar(new V(a, y - 1.34, min.z), new V(a, y - 0.12, z - 0.89), 0.083, iron)
    if (i === 3 || y + rise + 1.2 > max.y) break
    const line = z + s * 0.48
    for (const h of [-0.08, 1.04]) {
      k.bar(new V(a, y + h, line - 0.42), new V(x - s * 2, y + rise + h, line - 0.42), 0.067, zinc)
    }
    for (let j = 0; j < 14; j++) {
      const t = j / 14,
        px = a - s * 4 * t
      k.box(px, y + t * rise, line, 0.3, 0.06, 0.82, iron)
      if (j % 4 === 0) k.box(px, y + t * rise + 0.51, line - 0.42, 0.04, 1.07, 0.04, zinc)
    }
  }
}
export function serviceDetails(k: StreetKit, b: Block, last: boolean) {
  const { min, max } = b.box,
    w = max.x - min.x,
    d = max.z - min.z
  const cfg = scenery.after_dark
  if (last && !b.roof && w > 12 && d > 12 && fraction(b.seed, 7241) < cfg.tank_chance) {
    const x = min.x + 3.1,
      z = min.z + 3.1,
      y = max.y
    for (const s of [-1, 1]) {
      for (const r of [-1, 1]) k.box(x + s * 1.24, y + 1, z + r * 1.24, 0.18, 2, 0.18, iron)
      k.bar(
        new V(x - 1.2, y + 0.1, z + s * 1.24),
        new V(x + 1.2, y + 1.92, z + s * 1.24),
        0.11,
        zinc,
      )
    }
    k.cylinder(x, y + 3.66, z, 3.62, 3.6, wood)
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6
      k.box(x + 1.8 * Math.sin(a), y + 3.63, z + 1.8 * Math.cos(a), 0.06, 3.51, 0.06, copper)
    }
    for (const s of [-1, 1]) k.box(x + 0.37 * s, y + 3, z + 2, 0.052, 6, 0.052, zinc)
    for (let j = 0; j < 14; j++) k.box(x, y + 0.32 + j * 0.41, z + 2, 0.77, 0.05, 0.06, zinc)
    for (const h of [1.9, 2.36, 3.65, 4.93, 5.42]) k.cylinder(x, y + h, z, 3.71, 0.104, iron)
    k.cylinder(x, y + 5.54, z, 3.88, 0.21, zinc)
    k.cylinder(x, y + 5.74, z, 1.54, 0.21, iron)
    k.cylinder(x, y + 6.05, z, 0.18, 0.41, amber, 'y')
    k.cylinder(x + 1.96, y + 1.68, z, 0.16, 3.36, copper)
    k.cylinder(x + 1.84, y + 3.32, z, 0.17, 0.39, copper, 'x')
  }
  if (min.y !== 0 || w < 12 || fraction(b.seed, 7242) >= cfg.service_chance) return
  if (max.y > 24 && w >= 15 && !b.panels?.some((p) => p.z < min.z && p.y < 23)) escapeStair(k, b)
  const x = min.x + (b.seed % 2 === 0 && b.seed % 3 !== 0 ? 3.1 : 1.2),
    z = min.z - 0.24,
    y = sidewalkTop
  // A riser with oxidised couplings, a switched distribution box and two slack feeds.
  k.cylinder(x, y + 4, z, 0.17, 8, copper)
  for (const h of [0.44, 2.18, 5.14, 7.95]) k.cylinder(x, y + h, z, 0.23, 0.12, zinc)
  k.box(x + 0.58, y + 1.37, z, 0.83, 1.32, 0.35, iron)
  k.box(x + 0.58, y + 1.37, z - 0.19, 0.74, 1.21, 0.06, zinc)
  k.box(x + 0.56, y + 1.69, z - 0.224, 0.62, 0.62, 0.014, iron, poster + district(x, z))
  for (const s of [0, 1]) {
    let prev = new V(x, y + 8, z)
    for (let j = 1; j <= 6; j++) {
      const t = j / 6
      const point = new V(
        x + (max.x - 1.2 - x) * t,
        y + 8 - (1.1 + s * 0.48) * 4 * t * (1 - t),
        z - 0.23 * Math.sin(t * Math.PI),
      )
      k.bar(prev, point, 0.034, cable)
      prev = point
    }
  }
  k.box(max.x - 1.2, y + 8, z, 0.22, 0.46, 0.39, zinc)
  k.box(x + 0.26, y + 1.03, z - 0.24, 0.08, 0.06, 0.028, amber, beacon)
}
