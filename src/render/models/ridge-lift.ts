// Illuminated hillside lift cabins and the fixed twin guide rails.
import { Color, Vector3 } from 'three'
import { streetElevation } from '../../core/street-elevation.ts'
import { cabinAt, cabinDeck, type Incline } from '../../core/incline.ts'
import type { Batch } from '../batch.ts'
import { ridgeLookout } from '../../core/ridge-lookout.ts'
import { worldgen } from '../../core/config.ts'
import { pierAxis, pierWidth, type Upland } from '../../core/uplands.ts'

const body = new Color('#de572b'),
  metal = new Color('#556374'),
  sill = new Color('#18253a')
const amber = new Color(3.2, 1.3, 0.42),
  blue = new Color(0.2, 1.5, 2.1)
const position = new Vector3(),
  size = new Vector3(),
  a = new Vector3(),
  b = new Vector3(),
  floor = new Vector3()

/** Draw the cable guide above the cabin roof and portal frames at each bend. */
export function guideway(batch: Batch, line: Incline, land: Upland) {
  const deck = ridgeLookout(land)
  const entrance = deck?.parts.find((part) => part.kind === 'walk')?.box
  for (const [i, p] of line.points.entries()) {
    // At a trail junction offset the legs along the track, leaving the full
    // boardwalk entrance open while keeping the guide rails at their knots.
    const post =
      entrance && i > 1 && p.x >= entrance.min.x && p.x <= entrance.max.x
        ? entrance.min.x - 0.4
        : p.x
    for (const side of [-1, 1]) {
      const z = p.z + side * 1.14
      // The cantilever over the traffic lane is supported from the pavement side.
      const base = i === 0 ? 0 : i === 1 ? p.y - 0.3 : Math.min(p.y, land.height(post, z)) - 0.35
      if (i === 1) {
        a.set(p.x, line.points[0].y + 3.46, line.points[0].z + side * 1.14)
        b.set(p.x, base, z)
        batch.link(a, b, 0.14, metal)
      }
      const top = p.y + 3.46
      if (post !== p.x)
        batch.link(a.set(post, top - 0.24, z), b.set(p.x, top - 0.24, z), 0.18, metal)
      batch.put(position.set(post, (base + top) / 2, z), size.set(0.14, top - base, 0.14), metal)
      batch.put(position.set(p.x, p.y + 3.46, z), size.set(0.22, 0.2, 0.24), blue)
      if (i) {
        const start = line.points[i - 1]
        a.set(start.x, start.y + 3.2, start.z + side * 0.44)
        b.set(p.x, p.y + 3.2, p.z + side * 0.44)
        batch.link(a, b, 0.085, sill)
        a.y += 0.12
        b.y += 0.12
        batch.link(a, b, 0.024, amber)
      }
    }
    batch.put(position.set(p.x, p.y + 3.22, p.z), size.set(0.26, 0.26, 2.52), metal)
  }
}

/** Open-sided carriage with a level floor and a sprung hanger, at simulation seconds. */
export function cabin(batch: Batch, line: Incline, time: number) {
  const stopped = cabinAt(line, time, floor)
  const { x, y, z } = floor
  const first = batch.count
  const { width, depth, thickness } = cabinDeck
  batch.put(position.set(x, y - thickness / 2, z), size.set(width, thickness, depth), sill)
  for (const side of [-1, 1])
    batch.put(
      position.set(x, y - 0.05, z + (side * depth) / 2),
      size.set(width, 0.065, 0.035),
      body,
    )
  batch.put(position.set(x, y + 2.42, z), size.set(2.04, 0.18, 1.96), body)
  batch.put(position.set(x, y + 2.77, z), size.set(0.42, 0.64, 0.68), metal)
  batch.put(position.set(x, y + 3.07, z), size.set(0.72, 0.15, 1.12), sill)
  batch.put(position.set(x, y + 2.3, z), size.set(1.25, 0.04, 0.5), amber)
  for (const side of [-1, 1]) {
    batch.put(position.set(x + side * 0.95, y + 0.18, z), size.set(0.08, 0.38, 1.84), body)
    batch.put(
      position.set(x + side * 0.96, y + 0.41, z),
      size.set(0.09, 0.053, 1.86),
      stopped ? blue : amber,
    )
    batch.put(position.set(x, y + 2.35, z + side * 0.96), size.set(1.98, 0.08, 0.04), amber)
    for (const edge of [-1, 1]) {
      batch.put(
        position.set(x + edge * 0.91, y + 1.16, z + side * 0.88),
        size.set(0.08, 2.36, 0.08),
        metal,
      )
    }
  }
  // One grade for the whole suspended assembly, even on a side slope.
  const data = batch.instanceMatrix.array
  const grade = streetElevation(x, z)
  for (let i = first; i < batch.count; i++) {
    const origin = 16 * i + 12
    data[origin + 1] += grade - streetElevation(data[origin], data[origin + 2])
  }
}

/** Carry the garden on paired piers and elliptical steel ribs, in local street metres. */
export function gallery(batch: Batch, land: Upland) {
  const top = worldgen.uplands.clearance_m
  const spring = top * 0.62
  const w = pierWidth
  for (const side of [-1, 1]) {
    const z = land.pathZ + side * pierAxis
    const beamAxis = worldgen.roads.minor_width / 2 - w / 2
    // Cross streets need a wider, shallower arch above the corner lamps.
    for (let k = 1; k < land.portals.length; k++) {
      const left = land.portals[k - 1],
        right = land.portals[k]
      if (right - left <= top) continue
      for (let i = 0; i <= 16; i++) {
        const angle = (Math.PI * i) / 16
        const px = (left + right) / 2 - ((right - left) / 2) * Math.cos(angle)
        const py = top - 0.3 - (1 - Math.sin(angle)) * (top - spring) * 0.65
        b.set(px, py, z - side * Math.sin(angle) * (pierAxis - beamAxis))
        if (i) batch.link(a, b, w * 0.64, metal)
        a.copy(b)
      }
    }
    for (const p of land.trail.slice(1)) {
      const step = worldgen.uplands.sample_m
      batch.put(
        position.set(p.x - step / 2, top - 0.24, land.pathZ + side * beamAxis),
        size.set(step, 0.74, w),
        sill,
      )
    }
    for (const x of land.portals) {
      batch.put(
        position.set(x, top - 0.24, land.pathZ + (side * (pierAxis + beamAxis)) / 2),
        size.set(w, 0.74, pierAxis - beamAxis),
        sill,
      )
      batch.put(position.set(x, top / 2, z), size.set(w * 0.87, top, w * 0.87), metal)
      for (const y of [0.5, spring, top - 0.55]) {
        batch.put(position.set(x, y, z), size.set(w, y === 0.5 ? 1 : 0.52, w), sill)
      }
      batch.put(position.set(x, spring - 0.34, z), size.set(w * 0.92, 0.065, w * 0.92), amber)
      batch.put(position.set(x, 2.4, z - side * w * 0.44), size.set(w * 0.22, 1.4, 0.05), sill)
      batch.put(position.set(x, 2.4, z - side * w * 0.47), size.set(w * 0.075, 1.15, 0.03), amber)
      a.set(x, spring, z)
      for (let i = 1; i <= 6; i++) {
        const angle = (Math.PI * i) / 12
        b.set(
          x,
          spring + (top - spring - 0.18) * Math.sin(angle),
          land.pathZ + side * pierAxis * Math.cos(angle),
        )
        batch.link(a, b, w * 0.64, metal)
        a.copy(b)
        if (i === 2 || i === 3)
          batch.put(
            position.set(x, (b.y + top) / 2, b.z),
            size.set(w * 0.32, top - b.y, w * 0.32),
            sill,
          )
      }
    }
  }
}
