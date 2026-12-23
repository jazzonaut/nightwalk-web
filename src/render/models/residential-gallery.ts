// Recessed residential floors use the parent tower's masonry, windows and
// window frames. Only the open loggia and its bearings need extra geometry.
import type { Color } from 'three'
import type { Block } from '../../core/buildings.ts'
import { worldgen } from '../../core/config.ts'
import type { addFacadeRelief } from '../relief.ts'

type Place = (
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  tint: Color,
  fine?: boolean,
) => void

/** Build the reveal from the measured setback in metres. Leave the flight
 * opening clear between the lower parapet and the crown's stepped soffit. */
export function residentialGallery(
  block: Block,
  upper: Block,
  colors: ReturnType<typeof addFacadeRelief>,
  accent: Color,
  box: Place,
) {
  const { min, max } = block.box
  for (const normal of ['x', 'z'] as const) {
    const axis = normal === 'x' ? 'z' : 'x'
    const width = max[axis] - min[axis],
      mid = (max[axis] + min[axis]) / 2
    for (const sign of [-1, 1]) {
      const edge = sign > 0 ? 'max' : 'min'
      const wall = block.box[edge][normal]
      const depth = sign * (upper.box[edge][normal] - wall)
      if (depth <= 0) continue
      const place = (
        u: number,
        y: number,
        v: number,
        w: number,
        h: number,
        d: number,
        tint: Color,
        fine = false,
      ) => {
        const across = wall + sign * v
        if (normal === 'x') box(across, y, mid + u, d, h, w, tint, fine)
        else box(mid + u, y, across, w, h, d, tint, fine)
      }
      // Recessed coffer below the full overhang, with a returned enamel fascia.
      const head = max.y
      place(0, head - 0.14, depth / 2, width - 0.04, 0.32, depth + 0.12, colors.graphite)
      place(0, head - 0.22, depth + 0.09, width - 0.08, 0.16, 0.12, accent)
      const bays = Math.max(2, Math.round(width / (2 * worldgen.facades.window_spacing)))
      for (let i = 0; i <= bays; i++) {
        const u = (width - 0.76) * (i / bays - 0.5)
        place(u, head - 0.41, depth / 2, 0.27, 0.25, depth, colors.alloy)
        if (i > 0 && i < bays)
          place(u, head - 0.67, depth * 0.29, 0.36, 0.33, depth * 0.6, colors.enamel)
        if (i > 0 && i < bays)
          place(u, head - 0.98, depth * 0.13, 0.43, 0.32, depth * 0.28, colors.graphite)
        if (i < bays)
          place(
            u + (width - 0.76) / bays / 2,
            head - 0.32,
            depth * 0.74,
            0.58,
            0.055,
            0.21,
            accent,
            true,
          )
      }
      // Full-height engaged piers and fluted returns tie the reveal to the tower.
      for (const side of [-1, 1]) {
        const u = side * (width / 2 - 0.38)
        const h = head - min.y
        // Pair the existing parapet end posts with the outside soffit ribs.
        // Set the slender ties on the edge, clear of the landing centre.
        const tie = depth - 0.19
        place(u, min.y + h / 2, tie, 0.24, h - 0.64, 0.25, colors.graphite)
        place(u, min.y + h / 2, tie + 0.136, 0.087, h - 0.86, 0.038, accent, true)
        for (const y of [min.y + 0.88, head - 0.99]) {
          place(u, y, tie, 0.38, 0.43, 0.37, colors.enamel)
          place(u, y + 0.19, tie, 0.45, 0.078, 0.41, colors.alloy)
        }
        // At the two edges spread the load in three steps. Leave the
        // long centre open to views and keep all the steps under the slab.
        for (let j = 0; j < 3; j++) {
          const run = depth * (0.93 - j * 0.22)
          place(u, head - 0.74 - j * 0.53, run * 0.5, 0.61 - j * 0.06, 0.56, run, colors.graphite)
          place(u, head - 0.78 - j * 0.53, run, 0.54 - j * 0.06, 0.16, 0.094, accent, true)
        }
        place(u, min.y + h / 2, 0.18, 0.66, h, 0.48, colors.graphite)
        place(u, min.y + h / 2, 0.45, 0.37, h - 0.46, 0.1, colors.enamel)
        place(u, min.y + h / 2, 0.513, 0.077, h - 0.72, 0.036, accent, true)
        for (const y of [min.y + 0.39, head - 0.91])
          place(u, y, 0.32, 0.76, 0.28, 0.7, colors.alloy)
      }
    }
  }
}
