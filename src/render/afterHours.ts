import { Color, Vector3 as V } from 'three'
import { sidewalkTop } from './pavement.ts'
import { StreetKit, amber, wood, iron, signCafe, signJazz } from './streetKit.ts'
import type { Block } from '../core/buildings.ts'
import { fraction } from '../core/seed.ts'
import { clear, type footways } from './footways.ts'
import { scenery } from '../core/config.ts'
const canopyY = 3.33,
  canopyThickness = 0.18,
  signHeight = 1.14
const skylight = new Color('#344357')
const wine = new Color('#762e35'),
  leaf = new Color('#40594a'),
  honey = new Color(0.93, 0.29, 0.066)
function festoon(k: StreetKit, start: V, end: V, lantern: boolean) {
  let prev = start
  for (let i = 1; i <= 6; i++) {
    const p = start.clone().lerp(end, i / 6)
    p.y -= 0.42 * Math.sin((i * Math.PI) / 6)
    k.bar(prev, p, 0.033, iron)
    prev = p
    if (i === 6) break
    if (lantern) {
      if (i % 2 === 0) continue
      k.cylinder(p.x, p.y - 0.31, p.z, 0.4, 0.55, honey)
      for (const h of [0.04, 0.59]) k.cylinder(p.x, p.y - h, p.z, 0.32, 0.085, wine)
    } else k.box(p.x, p.y - 0.07, p.z, 0.116, 0.16, 0.116, amber)
  }
}
function shelter(k: StreetKit, x: number, y: number, z: number, roof: boolean, cups: V[]) {
  for (const s of [-1, 1]) {
    const a = x + s * 3.8
    for (const b of [-1, 1]) k.box(a, y + 1.65, z + b * 1.06, 0.105, 3.3, 0.105, iron)
    k.box(a, y + 0.28, z, 0.68, 0.56, 1.47, wood)
    for (let i = -2; i <= 2; i++)
      k.bar(
        new V(a, y + 0.52, z),
        new V(a + i * 0.14, y + 1.1 + 0.32 * Math.cos(i), z + i * 0.26),
        0.23,
        leaf,
      )
    const table = x + s * 2.1
    k.box(table, y + 0.8, z, 1.08, 0.095, 1.14, wood)
    k.cylinder(table, y + 0.38, z, 0.125, 0.76, iron)
    k.cylinder(table, y + 0.04, z, 0.54, 0.078, iron)
    k.cylinder(table, y + 0.864, z, 0.29, 0.032, skylight)
    k.cylinder(table, y + 0.885, z, 0.235, 0.015, wine)
    k.box(table + 0.29, y + 0.858, z - 0.23, 0.23, 0.018, 0.34, skylight)
    for (const i of [-1, 0, 1])
      k.box(table + 0.29, y + 0.871, z - 0.23 + i * 0.057, 0.17, 0.009, 0.014, honey)
    for (const b of [-1, 1]) {
      for (const edge of [-1, 1]) {
        k.box(table + b * 0.84, y + 0.26, z + edge * 0.48, 0.39, 0.52, 0.07, iron)
        k.cylinder(table + b * 1.05, y + 0.74, z + edge * 0.48, 0.05, 0.61, skylight)
      }
      for (let i = 0; i < 3; i++)
        k.box(table + b * 1.05, y + 0.72 + i * 0.13, z, 0.066, 0.105, 1.2, wood)
      k.box(table + b * 0.84, y + 0.55, z, 0.46, 0.11, 1.21, wine)
    }
    k.cylinder(table, y + 0.973, z, 0.145, 0.17, amber)
    k.cylinder(table, y + 1.059, z, 0.118, 0.006, wood)
    if (!roof) cups.push(new V(table, y + 1.02, z))
  }
  k.box(x, y + canopyY, z, 8.42, canopyThickness, 2.7, roof ? iron : wine)
  k.box(x, y + 3.2, z, 7.68, 0.065, 0.14, honey)
  if (roof)
    festoon(k, new V(x - 3.8, y + 3.18, z + 1.06), new V(x + 3.8, y + 3.18, z + 1.06), false)
}
export function gathering(
  k: StreetKit,
  b: Block,
  blocks: Block[],
  last: boolean,
  cups: V[],
  lights: V[],
  areas: ReturnType<typeof footways>,
) {
  const { min, max } = b.box,
    w = max.x - min.x,
    x = (min.x + max.x) / 2
  if (
    last &&
    !b.roof &&
    w >= 15 &&
    max.z - min.z >= 15 &&
    fraction(b.seed, 6192) < scenery.blocks.terrace_chance
  )
    shelter(k, x, max.y, max.z - 2, true, cups)
  if (min.y !== 0) return
  if (
    w >= 18 &&
    clear(areas, x, max.z + 1.42, 4.5, 1.5) &&
    (b.seed % 10 === 5 || b.seed % 10 === 4)
  ) {
    const z = max.z + 1.42
    shelter(k, x, sidewalkTop, z, false, cups)
    // Seat the panel on the canopy. Overlap puts the two front faces at
    // exactly the same depth and hides the lower border as the camera moves.
    const y = sidewalkTop + canopyY + (canopyThickness + signHeight) / 2
    k.box(x, y, z + 1.26, 4.2, signHeight, 0.18, amber, b.seed % 10 === 5 ? signJazz : signCafe)
    lights.push(new V(x, y - 0.2, z + 1.43))
  }
  if (b.seed % 2) return
  for (const other of blocks) {
    const a = other.box.min,
      gap = a.x - max.x
    if (a.y !== 0 || gap < 3 || gap > 6) continue
    const start = Math.max(min.z, a.z),
      end = Math.min(max.z, other.box.max.z)
    if (end - start < 12) continue
    // Shelter the shops along both sides, with a clerestory over the lane.
    const mid = max.x + gap / 2
    for (const side of [-1, 1]) {
      k.box(mid + side * gap * 0.31, 5.66, (start + end) / 2, gap * 0.38, 0.13, end - start, iron)
      k.box(mid + side * gap * 0.12, 5.79, (start + end) / 2, 0.086, 0.26, end - start, wood)
    }
    k.box(mid, 5.94, (start + end) / 2, gap * 0.27, 0.07, end - start, skylight)
    for (let z = start + 2; z < end - 1; z += 6) {
      k.box(mid, 5.51, z, gap, 0.2, 0.14, wood)
      festoon(k, new V(max.x, 5.4, z), new V(a.x, 5.4, z), true)
      lights.push(new V(max.x + gap / 2, 4.4, z))
    }
  }
}
