// Bollards, planted tubs and timber benches on converted pedestrian links and angled curb
// extensions, built into the shared StreetKit.

import { Color } from 'three'

import { scenery, worldgen } from '../core/config.ts'
import { chunkSize } from '../core/roads.ts'
import { localLinks, approachClearance } from '../core/street-plan.ts'
import { sidewalkTop } from './pavement.ts'
import { StreetKit, iron, amber, wood, concrete, V } from './street-kit.ts'

const brass = new Color('#a97343'),
  jade = new Color('#31615b'),
  leaf = new Color('#50775b')

/** Curb extensions narrower than this (metres) are too tight for a bollard. */
const minBollardExtension = 2

/** Links shorter than this (metres) keep their end bollards but get no planter. */
const minPlanterLink = 13

/**
 * Add street gardens for every pedestrian link within the facade range of `(x, z)` (metres).
 * Furniture occupies the widened pavement only. The centre of a pedestrian link remains open,
 * including the two paths used by umbrella walkers. Sets `kit.range` to the facade range.
 */
export function streetGardens(kit: StreetKit, x: number, z: number) {
  const roads = worldgen.roads
  kit.range = scenery.visibility.facade_end

  for (const { across, axis, start, end, span } of localLinks(x, z, kit.range + chunkSize)) {
    // Link-local coordinates: `u` runs along the link, `v` across it from the axis, and `y`
    // is height above the pavement.
    const point = (u: number, v: number, y: number) =>
      new V(across ? u : axis + v, sidewalkTop + y, across ? axis + v : u)

    const box = (
      u: number,
      v: number,
      y: number,
      length: number,
      depth: number,
      height: number,
      color: Color,
      tag = 0,
    ) => {
      const p = point(u, v, y)
      kit.box(p.x, p.y, p.z, across ? length : depth, height, across ? depth : length, color, tag)
    }

    const bollard = (u: number, v: number) => {
      const p = point(u, v, 0)
      kit.cylinder(p.x, p.y + 0.41, p.z, 0.164, 0.82, iron, 'y', 146)
      kit.cylinder(p.x, p.y + 0.873, p.z, 0.143, 0.026, iron)
      kit.cylinder(p.x, p.y + 0.89, p.z, 0.086, 0.018, brass)
      kit.cylinder(p.x, p.y + 0.07, p.z, 0.235, 0.14, concrete)
      kit.cylinder(p.x, p.y + 0.7, p.z, 0.178, 0.072, amber)
      for (const height of [0.16, 0.633, 0.765])
        kit.cylinder(p.x, p.y + height, p.z, 0.19, 0.029, brass)
      kit.cylinder(p.x, p.y + 0.836, p.z, 0.19, 0.048, brass)
    }

    for (const sign of [-1, 1]) {
      // Angled links: one bollard on each curb extension.
      if (span) {
        if (roads.curb_extension < minBollardExtension) continue
        const u = start + approachClearance + Math.abs(span) * (sign === 1 ? 0.25 : 0.75)
        const v = -sign * Math.sign(span) * (roads.minor_width / 2 - roads.curb_extension * 0.6)
        bollard(u, v)
        continue
      }

      // Straight links: bollards at both ends, then a planter bench on longer links.
      const v = sign * (roads.minor_width / 2 - 1.32)
      bollard(start + 0.81, v)
      bollard(end - 0.81, v)
      if (end - start < minPlanterLink) continue
      const u = (start + end) / 2 + sign * (end - start) * 0.18

      // Low planted tubs with timber seats facing the path.
      box(u, v, 0.31, 3.64, 1.03, 0.62, iron)
      box(u, v, 0.62, 3.73, 1.12, 0.115, brass)
      box(u, v, 0.683, 3.55, 0.97, 0.039, jade)
      for (const offset of [-1.32, 1.32]) {
        const edge = point(u + offset, v - sign * 1.024, 0.36),
          rear = point(u + offset, v - sign * 0.529, 0.36)
        kit.tube(edge, rear, 0.066, iron)
        kit.tube(edge, point(u + offset, v - sign * 0.558, 0.043), 0.068, brass)
        kit.tube(
          point(u + offset, v - sign * 0.612, 0.028),
          point(u + offset, v - sign * 0.612, 0.39),
          0.081,
          iron,
        )
        const arm = point(u + offset, v - sign * 0.973, 0.654)
        kit.tube(edge, arm, 0.043, iron)
        kit.tube(arm, point(u + offset, v - sign * 0.494, 0.654), 0.058, wood)
      }
      for (let i = 0; i < 4; i++)
        box(u, v - sign * (0.55 + 0.15 * i), 0.42, 3.19, 0.13, 0.086, wood)

      // Cast end bands, slatted fascia and a narrow lamp recessed beneath the rim.
      for (const side of [-1, 1]) {
        box(u + side * 1.75, v, 0.344, 0.065, 1.065, 0.51, brass)
        box(u + side * 1.76, v, 0.59, 0.12, 1.122, 0.079, iron)
        box(u + side * 1.32, v - sign * 0.76, 0.67, 0.072, 0.47, 0.051, brass)
      }
      box(u, v - sign * 0.522, 0.516, 3.42, 0.025, 0.129, jade, 147)
      box(u, v - sign * 0.55, 0.565, 3.16, 0.025, 0.016, amber)
      box(u, v, 0.707, 3.47, 0.865, 0.021, iron)
      // Thin intersecting leaf clusters preserve the sightline through the garden.

      for (let i = -5; i <= 5; i++) {
        const stem = u + i * 0.3
        const sway = Math.sin(stem * 9.2 + axis)
        const height = 0.52 + 0.14 * sway
        box(
          stem,
          v + 0.15,
          0.674 + height / 2,
          0.68,
          height * 0.03,
          height,
          leaf,
          142 + ((i + 5) % 4),
        )
        box(
          stem + 0.09 * sway,
          v - 0.18,
          0.645 + height * 0.48,
          0.62,
          0.018,
          height * 0.96,
          jade,
          142 + ((i + 6) % 4),
        )
        box(stem, v, 0.66 + height * 0.52, 0.02, 0.73, height * 1.04, leaf, 142 + ((i + 7) % 4))
      }
    }
  }
}
