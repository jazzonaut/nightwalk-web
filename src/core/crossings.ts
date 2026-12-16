import { Vector3 as V } from 'three'
import { core, worldgen, scenery } from './config.ts'
import { hash } from './seed.ts'
import { banksAt, channelKind, crossingHalf } from './waterways.ts'
import { deckProfile, type Deck } from './terrain.ts'
type Surface = 'steel' | 'edge' | 'amber'
export type BridgeParts = {
  link(a: V, b: V, width: number, surface: Surface): void
  put(p: V, scale: V, surface: Surface): void
}

const look = core.graphics.waterways
const spacing = worldgen.roads.major_spacing
const steel: Surface = 'steel',
  edge: Surface = 'edge',
  amber: Surface = 'amber'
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

// Return the part of one linear bank segment outside both adjacent roads.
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
// Offset the sequence once per channel. Both rails share a style even
// where the river is wider on one side of a crossing.
export function bridgeStyle(id: number, n: number) {
  const options = styles[channelKind(id)]
  const index = (hash(worldgen.seed, id) % options.length) + n
  return options[((index % options.length) + options.length) % options.length]
}

const base = 1.22
// Leave a water-level landing between a pair of suspension hangers.
// Use the same opening for rail geometry, posts and player contact.
export function railRuns(
  low: number,
  high: number,
  style: ReturnType<typeof bridgeStyle>,
  deck?: Deck,
) {
  const mid = (low + high) / 2
  const gap = !deck && style === 'suspension' ? look.bridge_post_spacing * 0.5 : 0
  const knots = deck?.knots ?? (gap ? [low, mid - gap, mid + gap, high] : [low, high])
  const runs: [number, number][] = []
  for (let k = 1; k < knots.length; k++) if (!gap || k !== 2) runs.push([knots[k - 1], knots[k]])
  return { runs, gap }
}
const suspensionTowers = [0.21, 0.79]
const riseFor = (span: number, style: ReturnType<typeof bridgeStyle>) =>
  Math.max(1.9, span * rises[style])

// A portal spans the two towers only where the elevated line clears it.
export function portals(batch: BridgeParts, id: number, x: number, half: number) {
  const deck = deckProfile(id, Math.round(x / spacing))
  for (const t of suspensionTowers) {
    const ends = [x - half, x + half].map((px) => {
      const { low, high } = deck ?? banksAt(id, px)
      return new V(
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
    batch.link(ends[0], ends[1], 1.18, steel)
    for (const v of ends) v.y -= 0.64
    batch.link(ends[0], ends[1], 0.11, edge)
  }
}
export function bridgeSide(
  batch: BridgeParts,
  style: ReturnType<typeof bridgeStyle>,
  x: number,
  low: number,
  high: number,
  deck?: Deck,
) {
  const span = high - low
  const rise = riseFor(span, style)
  const y = worldgen.roads.road_height
  const p = (t: number, h: number) => {
    const z = low + t * span
    return new V(x, y + h + (deck?.height(z) ?? 0), z)
  }
  const beam = (a: V, b: V, width: number, color: Surface = steel) => batch.link(a, b, width, color)
  const cap = (v: V, w: number, h: number, color: Surface = steel) =>
    batch.put(v, new V(w, h, w), color)
  const bays = Math.max(4, 2 * Math.ceil(span / (2 * look.bridge_bay_length)))
  if (style === 'arch') {
    const point = (t: number, h = 0) => p(t, base + 4 * rise * t * (1 - t) + h)
    const thick = Math.min(0.84, 0.22 + rise * 0.024)
    const segments = Math.max(12, bays) * 3
    for (let i = 0; i < segments; i++) {
      const t = i / segments,
        u = (i + 1) / segments
      beam(point(t), point(u), thick)
      beam(point(t, thick * 0.6), point(u, thick * 0.6), 0.16, amber)
      if (i && i % 3 === 0) beam(p(t, base), point(t), 0.115)
    }
  } else if (style === 'truss') {
    beam(p(0, base + rise), p(1, base + rise), 0.24)
    for (let i = 0; i < bays; i++) {
      const h = i % 2 ? rise : 0
      beam(p(i / bays, base + h), p((i + 1) / bays, base + rise - h), 0.19)
      if (i % 2) cap(p(i / bays, base + rise), 0.31, 0.25, amber)
    }
  } else {
    const top = base + rise
    const fan = style === 'fan'
    const towers = fan ? [0.5] : suspensionTowers
    for (const t of towers) {
      cap(p(t, top / 2), 1.48, top)
      cap(p(t, 1.15), 2.04, 2.3)
      cap(p(t, top - 0.5), 1.56, 0.36, amber)
      cap(p(t, top + 0.4), 1.13, 0.8)
      // Recessed light down the outside face of each pier.
      const sign = Math.sign(x - Math.round(x / spacing) * spacing)
      beam(
        p(t, 2.4).add(new V(sign * 0.75, 0, 0)),
        p(t, top - 1).add(new V(sign * 0.75, 0, 0)),
        0.105,
        edge,
      )
    }
    if (fan) {
      for (let i = 0; i <= bays; i++) {
        const t = i / bays
        if (t === 0.5) continue
        beam(
          p(0.5, top - rise * 0.43 * (1 - 2 * Math.abs(t - 0.5))),
          p(t, base),
          0.18,
          i % 3 === 0 ? edge : steel,
        )
      }
    } else {
      const [a, b] = towers
      beam(p(0, base), p(a, top), 0.29, edge)
      beam(p(b, top), p(1, base), 0.29, edge)
      const cable = (t: number) => p(a + (b - a) * t, top - 4 * rise * 0.76 * t * (1 - t))
      const gap = railRuns(low, high, style, deck).gap
      const segments = bays * 3
      for (let i = 0; i < segments; i++) {
        const t = i / segments
        beam(cable(t), cable((i + 1) / segments), 0.27, edge)
        if (i && i % 3 === 0) {
          if (gap && t === 0.5) {
            for (const s of [-1, 1]) {
              const u = t + (s * gap) / (span * (b - a))
              beam(cable(u), p(a + (b - a) * u, base), 0.15)
            }
          } else beam(cable(t), p(a + (b - a) * t, base), 0.15)
        }
      }
    }
  }
}
