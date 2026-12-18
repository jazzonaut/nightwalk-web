// Bridge and quay structure along the waterways: quay wall intervals,
// per-channel bridge styles and the seeded beams, cables and towers of
// each bridge side, emitted through a renderer-supplied batch.

import { Vector3 } from 'three'

import { core, worldgen, scenery } from './config.ts'
import { hash } from './seed.ts'
import { deckProfile, type Deck } from './terrain.ts'
import { banksAt, channelKind, crossingHalf } from './waterways.ts'

/** Material slot for a bridge part. */
type Surface = 'steel' | 'edge' | 'amber'

/** Sink for bridge geometry. `link` draws a beam between two points; `put` a box. */
export type BridgeParts = {
  link(a: Vector3, b: Vector3, width: number, surface: Surface): void
  put(p: Vector3, scale: Vector3, surface: Surface): void
}

const look = core.graphics.waterways
const spacing = worldgen.roads.major_spacing
const rises = look.bridge_rise_fraction
if (
  !Number.isInteger(look.quay_open_interval) ||
  look.quay_open_interval < 2 ||
  !(look.quay_divider_gap > 0) ||
  !(look.bridge_bay_length >= 2) ||
  !(look.bridge_structure_end >= look.detail_end) ||
  !(look.quay_divider_height > 0) ||
  !Object.values(rises).every((n) => n > 0 && n < 0.5)
)
  throw new RangeError('Invalid bridge or quay dimensions')

/** Height of the bridge structure's base above the road, in metres. */
const base = 1.22

/** Tower positions as fractions of the span on suspension bridges. */
const suspensionTowers = [0.21, 0.79]

/**
 * The part of linear bank segment `k` outside both adjacent roads, as
 * X bounds in metres, or undefined when the roads cover it.
 */
export function quayInterval(k: number) {
  const x = k * worldgen.waterways.sample_step
  const road = Math.floor((x + worldgen.waterways.sample_step / 2) / spacing) * spacing
  const left = Math.max(x, road + crossingHalf)
  const right = Math.min(x + worldgen.waterways.sample_step, road + spacing - crossingHalf)
  return right > left ? { left, right } : undefined
}

const styles = {
  river: ['fan', 'suspension', 'arch'],
  branch: ['truss', 'arch', 'fan'],
  canal: ['arch', 'truss'],
} as const

/**
 * Style of the `n`th bridge over channel `id`. Offset the sequence once per
 * channel. Both rails share a style even where the river is wider on one
 * side of a crossing.
 */
export function bridgeStyle(id: number, n: number) {
  const options = styles[channelKind(id)]
  const index = (hash(worldgen.seed, id) % options.length) + n
  return options[((index % options.length) + options.length) % options.length]
}

type BridgeStyle = ReturnType<typeof bridgeStyle>

/**
 * Rail runs from `low` to `high` along Z. Leave a water-level landing
 * between a pair of suspension hangers, of half-width `gap` metres. Use the
 * same opening for rail geometry, posts and player contact.
 */
export function railRuns(low: number, high: number, style: BridgeStyle, deck?: Deck) {
  const mid = (low + high) / 2
  const gap = !deck && style === 'suspension' ? look.bridge_post_spacing * 0.5 : 0
  const knots = deck?.knots ?? (gap ? [low, mid - gap, mid + gap, high] : [low, high])
  const runs: [number, number][] = []
  for (let k = 1; k < knots.length; k++) if (!gap || k !== 2) runs.push([knots[k - 1], knots[k]])
  return { runs, gap }
}

/** Height of the main structure above its base for a span in metres, at least 1.9 m. */
const riseFor = (span: number, style: BridgeStyle) => Math.max(1.9, span * rises[style])

/**
 * Draw the portal beams joining both suspension towers of the bridge at `x`
 * over channel `id`, only where the elevated line clears them.
 */
export function portals(batch: BridgeParts, id: number, x: number, half: number) {
  const deck = deckProfile(id, Math.round(x / spacing))
  for (const t of suspensionTowers) {
    const ends = [x - half, x + half].map((px) => {
      const { low, high } = deck ?? banksAt(id, px)
      return new Vector3(
        px,
        worldgen.roads.road_height +
          base +
          riseFor(high - low, 'suspension') -
          2 +
          (deck?.height(low + t * (high - low)) ?? 0),
        low + t * (high - low),
      )
    })
    if (Math.min(ends[0].y, ends[1].y) < scenery.blocks.rail_height + 5) continue
    batch.link(ends[0], ends[1], 1.18, 'steel')
    for (const v of ends) v.y -= 0.64
    batch.link(ends[0], ends[1], 0.11, 'edge')
  }
}

/**
 * Draw one side of a bridge at `x`, spanning `low` to `high` along Z, in
 * the given style. Part order is part of the instanced draw order.
 */
export function bridgeSide(
  batch: BridgeParts,
  style: BridgeStyle,
  x: number,
  low: number,
  high: number,
  deck?: Deck,
) {
  const span = high - low
  const rise = riseFor(span, style)
  const y = worldgen.roads.road_height
  // Point at fraction `t` of the span and `h` metres above the road or deck.
  const at = (t: number, h: number) => {
    const z = low + t * span
    return new Vector3(x, y + h + (deck?.height(z) ?? 0), z)
  }
  const beam = (a: Vector3, b: Vector3, width: number, surface: Surface = 'steel') =>
    batch.link(a, b, width, surface)
  const cap = (v: Vector3, width: number, height: number, surface: Surface = 'steel') =>
    batch.put(v, new Vector3(width, height, width), surface)
  // An even number of bays, each at most bridge_bay_length metres.
  const bays = Math.max(4, 2 * Math.ceil(span / (2 * look.bridge_bay_length)))

  if (style === 'arch') {
    const arch = (t: number, h = 0) => at(t, base + 4 * rise * t * (1 - t) + h)
    const thick = Math.min(0.84, 0.22 + rise * 0.024)
    const segments = Math.max(12, bays) * 3
    for (let i = 0; i < segments; i++) {
      const t = i / segments,
        u = (i + 1) / segments
      beam(arch(t), arch(u), thick)
      beam(arch(t, thick * 0.6), arch(u, thick * 0.6), 0.16, 'amber')
      if (i && i % 3 === 0) beam(at(t, base), arch(t), 0.115)
    }
  } else if (style === 'truss') {
    beam(at(0, base + rise), at(1, base + rise), 0.24)
    for (let i = 0; i < bays; i++) {
      const h = i % 2 ? rise : 0
      beam(at(i / bays, base + h), at((i + 1) / bays, base + rise - h), 0.19)
      if (i % 2) cap(at(i / bays, base + rise), 0.31, 0.25, 'amber')
    }
  } else {
    const top = base + rise
    const fan = style === 'fan'
    const towers = fan ? [0.5] : suspensionTowers
    for (const t of towers) {
      cap(at(t, top / 2), 1.48, top)
      cap(at(t, 1.15), 2.04, 2.3)
      cap(at(t, top - 0.5), 1.56, 0.36, 'amber')
      cap(at(t, top + 0.4), 1.13, 0.8)
      // Recessed light down the outside face of each pier.
      const sign = Math.sign(x - Math.round(x / spacing) * spacing)
      beam(
        at(t, 2.4).add(new Vector3(sign * 0.75, 0, 0)),
        at(t, top - 1).add(new Vector3(sign * 0.75, 0, 0)),
        0.105,
        'edge',
      )
    }
    if (fan) {
      for (let i = 0; i <= bays; i++) {
        const t = i / bays
        if (t === 0.5) continue
        beam(
          at(0.5, top - rise * 0.43 * (1 - 2 * Math.abs(t - 0.5))),
          at(t, base),
          0.18,
          i % 3 === 0 ? 'edge' : 'steel',
        )
      }
    } else {
      const [a, b] = towers
      beam(at(0, base), at(a, top), 0.29, 'edge')
      beam(at(b, top), at(1, base), 0.29, 'edge')
      // Parabolic main cable between the towers, sagging to 24% of the rise.
      const cable = (t: number) => at(a + (b - a) * t, top - 4 * rise * 0.76 * t * (1 - t))
      const gap = railRuns(low, high, style, deck).gap
      const segments = bays * 3
      for (let i = 0; i < segments; i++) {
        const t = i / segments
        beam(cable(t), cable((i + 1) / segments), 0.27, 'edge')
        if (i && i % 3 === 0) {
          if (gap && t === 0.5) {
            // Split the middle hanger either side of the landing.
            for (const s of [-1, 1]) {
              const u = t + (s * gap) / (span * (b - a))
              beam(cable(u), at(a + (b - a) * u, base), 0.15)
            }
          } else beam(cable(t), at(a + (b - a) * t, base), 0.15)
        }
      }
    }
  }
}
