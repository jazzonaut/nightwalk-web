import { Color } from 'three'
import { scenery, worldgen } from '../core/config.ts'
import { chunkSize } from '../core/roads.ts'
import { localLinks, approachClearance } from '../core/streetPlan.ts'
import { sidewalkTop } from './pavement.ts'
import { StreetKit, iron, amber, wood, concrete, V } from './streetKit.ts'
const brass = new Color('#a97343'),
  jade = new Color('#31615b'),
  leaf = new Color('#50775b')

// Furniture occupies the widened pavement only. The centre of a pedestrian
// link remains open, including the two paths used by umbrella walkers.
export function streetGardens(k: StreetKit, x: number, z: number) {
  const r = worldgen.roads
  k.range = scenery.visibility.facade_end
  for (const { across, axis, start, end, span } of localLinks(x, z, k.range + chunkSize)) {
    const point = (u: number, v: number, y: number) =>
      new V(across ? u : axis + v, sidewalkTop + y, across ? axis + v : u)
    const box = (u: number, v: number, y: number, w: number, d: number, h: number, c: Color) => {
      const p = point(u, v, y)
      k.box(p.x, p.y, p.z, across ? w : d, h, across ? d : w, c)
    }
    const post = (u: number, v: number) => {
      const p = point(u, v, 0)
      k.cylinder(p.x, p.y + 0.41, p.z, 0.164, 0.82, iron)
      k.cylinder(p.x, p.y + 0.07, p.z, 0.235, 0.14, concrete)
      k.cylinder(p.x, p.y + 0.7, p.z, 0.178, 0.072, amber)
      for (const height of [0.16, 0.633, 0.765])
        k.cylinder(p.x, p.y + height, p.z, 0.19, 0.029, brass)
      k.cylinder(p.x, p.y + 0.836, p.z, 0.19, 0.048, brass)
    }
    for (const sign of [-1, 1]) {
      if (span) {
        if (r.curb_extension < 2) continue
        const u = start + approachClearance + Math.abs(span) * (sign === 1 ? 0.25 : 0.75)
        const v = -sign * Math.sign(span) * (r.minor_width / 2 - r.curb_extension * 0.6)
        post(u, v)
        continue
      }
      const v = sign * (r.minor_width / 2 - 1.32)
      post(start + 0.81, v)
      post(end - 0.81, v)
      if (end - start < 13) continue
      const u = (start + end) / 2 + sign * (end - start) * 0.18
      // Low planted tubs with timber seats facing the path.
      box(u, v, 0.31, 3.64, 1.03, 0.62, iron)
      box(u, v, 0.62, 3.73, 1.12, 0.115, brass)
      box(u, v, 0.683, 3.55, 0.97, 0.039, jade)
      for (const off of [-1.32, 1.32]) {
        const edge = point(u + off, v - sign * 1.024, 0.36),
          rear = point(u + off, v - sign * 0.529, 0.36)
        k.tube(edge, rear, 0.066, iron)
        k.tube(edge, point(u + off, v - sign * 0.558, 0.043), 0.068, brass)
        k.tube(
          point(u + off, v - sign * 0.612, 0.028),
          point(u + off, v - sign * 0.612, 0.39),
          0.081,
          iron,
        )
        const arm = point(u + off, v - sign * 0.973, 0.654)
        k.tube(edge, arm, 0.043, iron)
        k.tube(arm, point(u + off, v - sign * 0.494, 0.654), 0.058, wood)
      }
      for (let i = 0; i < 4; i++)
        box(u, v - sign * (0.55 + 0.15 * i), 0.42, 3.19, 0.13, 0.086, wood)
      for (let i = -5; i <= 5; i++) {
        const stem = u + i * 0.3
        const s = Math.sin(stem * 9.2 + axis)
        k.tube(
          point(stem, v, 0.69),
          point(stem + 0.17 * s, v + 0.24 * s, 1.03 + 0.19 * s),
          0.15,
          leaf,
        )
        k.tube(
          point(stem, v, 0.69),
          point(stem - 0.11 * s, v - 0.23 * s, 1.16 - 0.21 * s),
          0.13,
          jade,
        )
      }
    }
  }
}
