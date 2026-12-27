// Cable-stayed timber viewing decks, brass binoculars and hillside spillways.
import { Color, MathUtils, Vector3 } from 'three'
import { worldgen } from '../../core/config.ts'
import { eyeHeight } from '../../core/player-camera.ts'
import { streetElevation } from '../../core/street-elevation.ts'
import type { Lookout } from '../../core/ridge-lookout.ts'
import type { Upland } from '../../core/uplands.ts'
import type { Batch } from '../batch.ts'

const carbon = new Color('#132035'),
  steel = new Color('#475268'),
  bronze = new Color('#b58156')
const cedar = new Color('#895343'),
  wood = new Color('#6d4138')
const amber = new Color(3.1, 1.1, 0.24),
  jade = new Color(0.18, 1.95, 2.1)
const p = new Vector3(),
  s = new Vector3(),
  a = new Vector3(),
  b = new Vector3()

/** Camera correction in metres over the rigid deck, easing out beyond its rails in flight. */
export function lookoutRise(deck: Lookout, eye: Vector3, datum: number) {
  const { min, max } = deck.parts.findLast((part) => part.kind === 'walk')!.box
  const across = Math.max(min.x - eye.x, eye.x - max.x)
  const along = Math.max((deck.z - eye.z) * deck.side, (eye.z - deck.seat.z) * deck.side)
  const vertical = Math.abs(eye.y - deck.y) - eyeHeight
  const outside = Math.max(across, along, vertical)
  const weight = 1 - MathUtils.smoothstep(outside, 0, worldgen.roads.sidewalk_width / 2)
  return weight * (streetElevation(deck.x, deck.z) - datum)
}

/** Append the lookout at its collision surfaces. Water tint encodes the flow direction. */
export function drawLookout(
  batch: Batch,
  water: Batch,
  land: Upland,
  deck: Lookout,
  spillways: Batch,
) {
  const { x, y, z, side } = deck
  function box(px: number, py: number, pz: number, w: number, h: number, d: number, tint: Color) {
    target.put(p.set(px, py, pz), s.set(w, h, d), tint)
  }
  let target = batch
  let spill: number | undefined
  for (const { box: bounds, kind } of deck.parts) {
    target = kind === 'pool' ? spillways : batch
    const { x: px, z: pz } = bounds.getCenter(p)
    const { x: w, y: h, z: d } = bounds.getSize(s)
    const top = bounds.max.y
    if (kind === 'walk') {
      box(px, top - h / 2 - 0.022, pz, w, h - 0.044, d, carbon)
      const n = Math.ceil(d / 0.21)
      for (let i = 0; i < n; i++) {
        const board = bounds.min.z + ((i + 0.5) * d) / n
        box(px, top - 0.022, board, w, 0.044, d / n - 0.012, i % 2 ? cedar : wood)
      }
      for (const edge of [-1, 1]) {
        box(px + edge * (w / 2 - 0.16), top + 0.006, pz, 0.042, 0.016, d * 0.86, amber)
        // Project the bronze fascia 12 mm beyond the beam to avoid coplanar faces.
        box(px + edge * (w / 2 - 0.033), top - 0.18, pz, 0.09, 0.21, d - 0.01, bronze)
      }
    } else if (kind === 'rail') {
      const across = w > d
      const length = Math.max(d, w)
      const n = Math.ceil(length / 1.1)
      for (let i = 0; i < n; i++) {
        const u = (i / n - 0.5) * length
        box(px + (across ? u : 0), top - h / 2, pz + (across ? 0 : u), 0.088, h, 0.088, steel)
      }
      box(px, top - 0.04, pz, w + 0.035, 0.08, d + 0.035, bronze)
      for (const drop of [0.15, 0.52, 0.86])
        box(
          px,
          top - drop,
          pz,
          across ? w : 0.027,
          0.027,
          across ? 0.027 : d,
          drop === 0.15 ? jade : carbon,
        )
    } else if (kind === 'scope') {
      const base = top - h
      box(px, base + 0.075, pz, 0.58, 0.15, 0.55, carbon)
      box(px, base + 0.65, pz, 0.18, 1.21, 0.18, steel)
      for (const u of [0.15, 0.27, 1.09]) box(px, base + u, pz, 0.23, 0.043, 0.23, bronze)
      box(px, top - 0.25, pz, 0.52, 0.2, 0.26, bronze)
      for (const edge of [-1, 1]) {
        const lens = px + edge * 0.119
        for (const [offset, radius, length, tint] of [
          [0, 0.118, 0.41, carbon],
          [0.18, 0.134, 0.09, bronze],
          [-0.21, 0.09, 0.09, bronze],
          [-0.265, 0.065, 0.028, jade],
        ] as const) {
          const centre = pz + side * offset
          for (let k = 0; k < 10; k++) {
            const angle = (k * Math.PI) / 5
            box(
              lens + radius * 0.69 * Math.cos(angle),
              top - 0.12 + radius * 0.69 * Math.sin(angle),
              centre,
              radius * 0.62,
              radius * 0.62,
              length,
              tint,
            )
          }
        }
        box(lens, top - 0.12, pz - side * 0.265, 0.076, 0.076, 0.033, jade)
        box(lens, top - 0.12, pz, 0.151, 0.151, 0.43, carbon)
        box(px + edge * 0.31, top - 0.31, pz, 0.067, 0.32, 0.067, carbon)
      }
    } else {
      // Lower basins are emitted first. Each lip pours into the previous one.
      box(px, top - h / 2 - 0.04, pz, w, h - 0.08, d, steel)
      for (const edge of [-1, 1]) {
        box(px + edge * (w / 2 - 0.065), top, pz, 0.13, 0.23, d, carbon)
        box(px + edge * (w / 2 - 0.065), top + 0.12, pz, 0.094, 0.023, d, bronze)
      }
      water.put(p.set(px, top - 0.025, pz), s.set(w - 0.26, 0.05, d), side > 0 ? jade : amber)
      if (spill !== undefined) {
        const face = pz + side * (d / 2 + 0.033)
        water.put(
          p.set(px, (top + spill) / 2, face),
          s.set(w * 0.68, top - spill + 0.04, 0.074),
          side > 0 ? jade : amber,
        )
        box(px, spill + 0.02, face + side * 0.075, w * 0.73, 0.029, 0.054, jade)
      }
      if (spill === undefined) {
        const face = pz + side * (d / 2 + 0.04)
        box(px, top - 0.05, face, w, 0.18, 0.1, carbon)
        for (let i = -3; i <= 3; i++)
          box(px + 0.14 * i, top - 0.24, face, 0.064, 0.23, 0.09, bronze)
      }
      spill = top
    }
  }
  target = batch
  // Tie the overhanging corners back to pylons sunk in the rock.
  const platform = deck.parts.findLast((part) => part.kind === 'walk')!.box
  const end = side > 0 ? platform.max.z : platform.min.z
  const half = (platform.max.x - platform.min.x) / 2
  const anchor = z + side * 5.45
  for (const edge of [-1, 1]) {
    const toe = x + edge * 1.35
    const base = land.height(toe, anchor) - 0.28
    const cap = y + 3.45
    box(toe, (base + cap) / 2, anchor, 0.22, cap - base, 0.22, carbon)
    box(toe, cap, anchor, 0.27, 0.12, 0.27, bronze)
    box(toe, cap + 0.22, anchor, 0.14, 0.36, 0.14, amber)
    a.set(toe, cap, anchor)
    for (const u of [0, 1.8, 3.8]) {
      b.set(x + edge * (half - 0.05), y - 0.2, end - side * u)
      batch.link(a, b, 0.049, steel)
    }
    batch.link(a, b.set(x + edge * 1.34, y - 0.28, z + side * 2), 0.053, steel)
    batch.link(
      a.set(toe, base, anchor),
      b.set(x + edge * (half - 0.15), y - 0.32, end),
      0.22,
      steel,
    )
  }
}
