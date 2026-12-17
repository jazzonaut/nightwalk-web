import { Color, Vector3 as V } from 'three'
import type { Block } from '../core/buildings.ts'
import { scenery } from '../core/config.ts'
import { quarter, skylineStyle } from '../core/places.ts'
import type { Batch } from './batch.ts'

const tau = 2 * Math.PI
// Keep a clear central approach to the beacon. Follow the perimeter
// even on very long, narrow roofs and wrap the frame onto the facade.
export function roofFrame(batch: Batch, block: Block, steel: Color, bronze: Color) {
  const c = block.box.getCenter(new V()),
    size = block.box.getSize(new V())
  const area = quarter(c.x, c.z),
    style = skylineStyle(block.seed, area)
  const lamp = new Color(scenery.blocks.quarter_colors[area]).multiplyScalar(1.63)
  // Keep the silhouettes subordinate to the building on narrow roofs.
  const h = Math.min(
    scenery.blocks.crown_height,
    Math.min(size.x, size.z) * scenery.blocks.crown_span_fraction,
  )
  const point = (x: number, y: number, z: number) =>
    new V(c.x + x * size.x * 0.49, block.box.max.y + y * h, c.z + z * size.z * 0.49)
  const link = (a: V, b: V, w: number, paint = steel) => batch.link(a, b, w, paint)
  const trim = (a: V, b: V) => {
    link(a, b, 0.34, bronze)
    link(a.clone().setY(a.y + 0.21), b.clone().setY(b.y + 0.21), 0.09, lamp)
  }
  for (const x of [-1, 1])
    for (const z of [-1, 1]) {
      const foot = point(x, 0, z)
      link(foot, foot.clone().setY(foot.y - Math.min(6, size.y * 0.7)), 0.56, steel)
    }
  if (style === 4 || style === 10) {
    // Halo and rising double helix with a paired, lit handrail.
    const p = (a: number, y: number) => point(Math.cos(a), y, Math.sin(a))
    for (let i = 0; i < 48; i++) {
      const a = (i * tau) / 48,
        b = ((i + 1) * tau) / 48
      for (const j of [0, 1]) {
        const height = (t: number) =>
          style === 4 ? 0.7 + 0.18 * j : 0.46 + 0.44 * j + 0.32 * Math.sin(t * 2 + Math.PI * j)
        const A = p(a, height(a)),
          B = p(b, height(b))
        trim(A, B)
        if (i % 4 === 0) link(p(a, 0), A, 0.18)
      }
      if (i % 3 === 0) {
        const t = b + tau / 24
        link(p(a, 0), p(t, style === 4 ? 0.7 : 0.46 + 0.32 * Math.sin(t * 2)), 0.11, bronze)
      }
    }
    return
  }
  for (const side of [-1, 1]) {
    const p = (u: number, y: number, inset = 1) => point(u * inset, y, side * inset)
    if (style === 7 || style === 11) {
      for (let j = 0; j < 4; j++) {
        const y = 0.29 + j * 0.255,
          k = style === 7 ? 1 - j * 0.116 : 0.88 + 0.08 * Math.sin((j * Math.PI) / 3)
        for (const end of [-1, 1]) {
          const tip = p(end, y, k)
          link(p(end, 0, 0.72), tip, 0.25)
          if (side === 1) trim(tip, point(end * k, y, -side * k))
          if (style === 7) link(tip, p(end, y - 0.11, k), 0.31, steel)
        }
        trim(p(-1, y, k), p(1, y, k))
        for (let i = -4; i <= 4; i++)
          link(p(i / 5, y, k), p(i / 5, y - 0.14, k), 0.115, i % 2 ? lamp : bronze)
      }
      continue
    }
    const height = (t: number) => {
      const a = Math.abs(t)
      switch (style) {
        case 0:
          return 0.22 + 1.13 * a ** 3
        case 1:
          return 0.39 + 0.66 * a * a
        case 2:
          return 0.33 + 1.21 * (1 - a) ** 2
        case 3:
          return 0.17 + 0.81 * a
        case 5:
          return 0.25 + 1.16 * ((t * side + 1) / 2) ** 1.6
        case 6:
          return 0.48 + 0.31 * Math.cos(t * Math.PI * 4) + 0.42 * (1 - a)
        case 8:
          return 0.53 + 0.38 * ((Math.round((t + 1) * 8) % 4) / 3)
        default:
          return 0.24 + 0.87 * Math.sqrt(Math.max(0, 1 - t * t))
      }
    }
    for (let i = -8; i <= 8; i++) {
      const t = i / 8,
        y = height(t),
        a = p(t, y)
      link(p(t, 0), a, 0.225, i % 2 ? steel : bronze)
      link(p(t, y * 0.72, 1.022), p(t, y, 1.022), 0.097, lamp)
      if (i === 8) continue
      const b = p(t + 0.125, height(t + 0.125))
      if (style === 2 || style === 6) {
        link(a, a.clone().setY(a.y + 0.6), 0.19, lamp)
        link(p(t, 0.18), p(t + 0.125, 0.18), 0.26)
      } else trim(a, b)
      // Brace along the parapet, leaving the centre open for arrivals.
      if (style === 1 || style === 3 || style === 9) link(a, p(t, 0, 0.82), 0.159, bronze)
      if (style === 5 || style === 8 || style === 0) link(p(t, 0.05), b, 0.105)
    }
  }
}
