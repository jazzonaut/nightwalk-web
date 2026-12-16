import { Color } from 'three'
import type { Block } from '../core/buildings.ts'
import { worldgen } from '../core/config.ts'
import { fraction } from '../core/seed.ts'
import { StreetKit, V, amber, concrete, iron, net } from './streetKit.ts'
const oxide = new Color('#a35936'),
  wrap = new Color('#426777')
export function renovating({ seed, box, roof }: Block) {
  const { min, max } = box
  return (
    !roof &&
    min.y === 0 &&
    max.x - min.x >= 14 &&
    max.z - min.z >= 14 &&
    max.y > 35 &&
    fraction(seed, 818) < worldgen.buildings.renovation_chance
  )
}
export function renovation(k: StreetKit, b: Block) {
  const { min, max } = b.box
  const x = (min.x + max.x) / 2,
    z = min.z - 1.55,
    w = max.x - min.x - 2
  const bays = Math.ceil(w / 3.4),
    rows = Math.min(9, Math.floor((max.y - 6) / 3))
  for (let i = 0; i <= bays; i++) {
    const a = x + w * (i / bays - 0.5)
    k.box(a, 3 + rows * 1.5, z, 0.094, 6 + rows * 3, 0.094, concrete)
    if (i === bays) continue
    for (let j = 0; j < rows; j++) {
      const y = 6 + j * 3
      k.bar(new V(a, y, z), new V(a + w / bays, y + 3, z), 0.055, iron)
      if (j % 3 !== 0)
        k.box(a + w / bays / 2, y + 1.5, z - 0.09, w / bays - 0.06, 2.93, 0.03, wrap, net)
    }
  }
  for (let j = 0; j <= rows; j++) {
    k.box(x, 6 + j * 3, z + 0.71, w, 0.16, 1.65, iron)
    if (j % 3 === 0) k.box(x, 6.06 + j * 3, z - 0.14, w, 0.047, 0.05, oxide)
  }
  // Keep the hoist outside the glass and above pedestrian head height.
  const mast = min.x + 2,
    front = z - 1,
    y = rows * 3 + 12
  for (const s of [-1, 1]) k.box(mast + s * 0.56, y / 2, front, 0.16, y, 0.22, oxide)
  for (let j = 0; j < y; j += 2)
    k.bar(new V(mast - 0.56, j, front), new V(mast + 0.56, j + 2, front), 0.095, oxide)
  for (let j = 0; j < 2; j++) k.box(mast + w * 0.32, y - 3 + j, front, w * 1.02, 0.19, 0.6, oxide)
  for (let j = 0; j < 12; j++) {
    const a = mast + w * (-0.19 + j * 0.085)
    k.bar(new V(a, y - 3, front), new V(a + w * 0.085, y - 2, front), 0.1, oxide)
  }
  for (const s of [-0.17, 0.8])
    k.bar(new V(mast, y, front), new V(mast + w * s, y - 2, front), 0.045, iron)
  k.box(mast - w * 0.14, y - 3.66, front, 1.8, 1.2, 1.1, concrete)
  k.box(mast + 1.2, y - 3.8, front, 1.36, 1.4, 1.28, iron)
  k.box(mast + 1.2, y - 3.6, front, 1.39, 0.59, 1.31, amber)
  k.box(mast + w * 0.68, y - 6, front, 0.045, 6, 0.045, concrete)
  k.box(mast + w * 0.68, y - 9, front, 0.48, 0.65, 0.54, oxide)
}
