// Rooftop crowns: lit steel and bronze frames on landmark towers, one of the
// twelve skyline styles from core/places.ts chosen per block and quarter.

import { Color, Vector3 as V } from 'three'

import type { Block } from '../core/buildings.ts'
import { scenery } from '../core/config.ts'
import { quarter, skylineStyle } from '../core/places.ts'
import type { Batch } from './batch.ts'

const tau = 2 * Math.PI

/** Indices into `crowns` in core/places.ts, as returned by `skylineStyle`. */
const Crown = {
  lyre: 0,
  catenary: 1,
  needles: 2,
  butterfly: 3,
  halo: 4,
  sail: 5,
  diadem: 6,
  setback: 7,
  sawtooth: 8,
  vault: 9,
  helix: 10,
  lantern: 11,
} as const

/** Segments around the circular halo and helix crowns. */
const ringSegments = 48

/** Posts per half of each parapet profile; the profile runs from -postSteps to postSteps. */
const postSteps = 8

/**
 * Profile height of a parapet crown, as a fraction of the crown height, at
 * position `t` in [-1, 1] along a side. `side` is -1 or 1 for the two faces.
 */
function parapetHeight(style: number, t: number, side: number) {
  const a = Math.abs(t)
  switch (style) {
    case Crown.lyre:
      return 0.22 + 1.13 * a ** 3
    case Crown.catenary:
      return 0.39 + 0.66 * a * a
    case Crown.needles:
      return 0.33 + 1.21 * (1 - a) ** 2
    case Crown.butterfly:
      return 0.17 + 0.81 * a
    case Crown.sail:
      return 0.25 + 1.16 * ((t * side + 1) / 2) ** 1.6
    case Crown.diadem:
      return 0.48 + 0.31 * Math.cos(t * Math.PI * 4) + 0.42 * (1 - a)
    case Crown.sawtooth:
      return 0.53 + 0.38 * ((Math.round((t + 1) * 8) % 4) / 3)
    default:
      return 0.24 + 0.87 * Math.sqrt(Math.max(0, 1 - t * t))
  }
}

/**
 * Adds the crown frame of a tower block to `batch`. Keeps a clear central
 * approach to the pickup, follows the perimeter even on very long, narrow
 * roofs and wraps the frame onto the facade with four corner legs.
 */
export function addRoofCrown(batch: Batch, block: Block, steel: Color, bronze: Color) {
  const center = block.box.getCenter(new V()),
    size = block.box.getSize(new V())
  const area = quarter(center.x, center.z),
    style = skylineStyle(block.seed, area)
  const lamp = new Color(scenery.blocks.quarter_colors[area]).multiplyScalar(1.63)

  // Keep the silhouettes subordinate to the building on narrow roofs.
  const crownHeight = Math.min(
    scenery.blocks.crown_height,
    Math.min(size.x, size.z) * scenery.blocks.crown_span_fraction,
  )

  /** Roof point from x and z in [-1, 1] across the roof and y as a fraction of the crown height. */
  const point = (x: number, y: number, z: number) =>
    new V(
      center.x + x * size.x * 0.49,
      block.box.max.y + y * crownHeight,
      center.z + z * size.z * 0.49,
    )
  const link = (a: V, b: V, width: number, paint = steel) => batch.link(a, b, width, paint)

  /** Bronze rail with a lit strip just above it. */
  const trim = (a: V, b: V) => {
    link(a, b, 0.34, bronze)
    link(a.clone().setY(a.y + 0.21), b.clone().setY(b.y + 0.21), 0.09, lamp)
  }

  // Corner legs down the facade.
  for (const x of [-1, 1])
    for (const z of [-1, 1]) {
      const foot = point(x, 0, z)
      link(foot, foot.clone().setY(foot.y - Math.min(6, size.y * 0.7)), 0.56, steel)
    }

  if (style === Crown.halo || style === Crown.helix) {
    // Halo and rising double helix with a paired, lit handrail.
    const ringPoint = (angle: number, y: number) => point(Math.cos(angle), y, Math.sin(angle))
    for (let i = 0; i < ringSegments; i++) {
      const a = (i * tau) / ringSegments,
        b = ((i + 1) * tau) / ringSegments
      for (const strand of [0, 1]) {
        const height = (angle: number) =>
          style === Crown.halo
            ? 0.7 + 0.18 * strand
            : 0.46 + 0.44 * strand + 0.32 * Math.sin(angle * 2 + Math.PI * strand)
        const from = ringPoint(a, height(a)),
          to = ringPoint(b, height(b))
        trim(from, to)
        if (i % 4 === 0) link(ringPoint(a, 0), from, 0.18)
      }
      if (i % 3 === 0) {
        const angle = b + tau / 24
        const top = style === Crown.halo ? 0.7 : 0.46 + 0.32 * Math.sin(angle * 2)
        link(ringPoint(a, 0), ringPoint(angle, top), 0.11, bronze)
      }
    }
    return
  }

  for (const side of [-1, 1]) {
    /** Point along this side at `u` in [-1, 1], pulled towards the centre by `inset`. */
    const sidePoint = (u: number, y: number, inset = 1) => point(u * inset, y, side * inset)

    if (style === Crown.setback || style === Crown.lantern) {
      // Stacked tiers: shrinking for setback, gently bulging for the lantern.
      for (let tier = 0; tier < 4; tier++) {
        const y = 0.29 + tier * 0.255,
          inset =
            style === Crown.setback
              ? 1 - tier * 0.116
              : 0.88 + 0.08 * Math.sin((tier * Math.PI) / 3)
        for (const end of [-1, 1]) {
          const tip = sidePoint(end, y, inset)
          link(sidePoint(end, 0, 0.72), tip, 0.25)
          if (side === 1) trim(tip, point(end * inset, y, -side * inset))
          if (style === Crown.setback) link(tip, sidePoint(end, y - 0.11, inset), 0.31, steel)
        }
        trim(sidePoint(-1, y, inset), sidePoint(1, y, inset))
        for (let i = -4; i <= 4; i++)
          link(
            sidePoint(i / 5, y, inset),
            sidePoint(i / 5, y - 0.14, inset),
            0.115,
            i % 2 ? lamp : bronze,
          )
      }
      continue
    }

    // Parapet profiles: alternating posts with a lit inner strip and a top rail.
    const step = 1 / postSteps
    for (let i = -postSteps; i <= postSteps; i++) {
      const t = i / postSteps,
        y = parapetHeight(style, t, side),
        top = sidePoint(t, y)
      link(sidePoint(t, 0), top, 0.225, i % 2 ? steel : bronze)
      link(sidePoint(t, y * 0.72, 1.022), sidePoint(t, y, 1.022), 0.097, lamp)
      if (i === postSteps) continue

      const next = sidePoint(t + step, parapetHeight(style, t + step, side))
      if (style === Crown.needles || style === Crown.diadem) {
        link(top, top.clone().setY(top.y + 0.6), 0.19, lamp)
        link(sidePoint(t, 0.18), sidePoint(t + step, 0.18), 0.26)
      } else trim(top, next)

      // Brace along the parapet, leaving the centre open for arrivals.
      if (style === Crown.catenary || style === Crown.butterfly || style === Crown.vault)
        link(top, sidePoint(t, 0, 0.82), 0.159, bronze)
      if (style === Crown.sail || style === Crown.sawtooth || style === Crown.lyre)
        link(sidePoint(t, 0.05), next, 0.105)
    }
  }
}
