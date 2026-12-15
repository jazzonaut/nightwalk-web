import { worldgen } from './config.ts'
import { hash, Rng } from './seed.ts'
import type { Block } from './buildings.ts'

const { neon: c, facades: f } = worldgen
const { ground_floor_height: G, floor_height: F, window_spacing: S } = f
const basic = ['HorizontalBar', 'VerticalStrip', 'Outline', 'Sign'] as const
type Shape =
  | (typeof basic)[number]
  | 'LargeSign'
  | 'CornerStrip'
  | 'FullHeightStrip'
  | 'Billboard'
  | 'KanjiSign'
export type Neon = {
  kind: Shape
  x: number
  y: number
  z: number
  w: number
  h: number
  angle: number
  color: string
  intensity: number
  style?: number
  seed?: number
  broken?: number
  layers?: number
  depth?: number
  secondary?: string
}
const angles = [0, Math.PI, -Math.PI / 2, Math.PI / 2]
const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(x, max))

/** Match NeonPlacementGenerator's independent per-tower stream. Rejected signs
 * consume the draws up to their fit check, including the initial floor estimate. */
export function towerNeons(chunkSeed: number, sections: Block[], height: number) {
  const result: Neon[] = []
  if (!c.color_palette.length) return result
  const { box, neon } = sections[0]
  const cx = (box.min.x + box.max.x) / 2,
    cz = (box.min.z + box.max.z) / 2
  const rng = new Rng(
    hash(chunkSeed, Math.trunc(Math.fround(cx * 1000)), Math.trunc(Math.fround(cz * 1000))),
  )
  const color = () => c.color_palette[rng.int(c.color_palette.length)]
  const intensity = () => rng.range(c.intensity_min, c.intensity_max)
  const peak = c.intensity_max * 0.5
  const floors = Math.trunc((height - G) / F)
  const section = (y: number) => (sections.find((s) => s.box.max.y >= y) ?? sections.at(-1)!).box
  function grid(face: number, y: number) {
    const { min, max } = section(y)
    const width = face < 2 ? max.x - min.x : max.z - min.z
    const base = min.y + (min.y === 0 ? G : 0)
    const columns = Math.trunc((width - 2) / S)
    const align = (span: number) => (rng.int(columns - span + 1) + (span - columns) / 2) * S
    return { width, base, columns, align, end: max.y, levels: Math.trunc((max.y - base) / F) }
  }
  function place(
    kind: Shape,
    face: number,
    tint: string,
    power: number,
    y: number,
    w: number,
    h: number,
    offset: number,
    extra = 0,
  ) {
    const { min, max } = section(y)
    if (w > (face < 2 ? max.x - min.x : max.z - min.z) * 0.9) return
    const gap = f.facade_inset + extra
    const x = face < 2 ? (min.x + max.x) / 2 + offset : face === 2 ? min.x - gap : max.x + gap
    const z = face >= 2 ? (min.z + max.z) / 2 + offset : face === 0 ? max.z + gap : min.z - gap
    const sign: Neon = { kind, x, y, z, w, h, angle: angles[face], color: tint, intensity: power }
    result.push(sign)
    return sign
  }
  const span = (n: number) => 1 + rng.int(clamp(n - 1, 1, 4))
  const start = (n: number, length: number) => 1 + rng.int(Math.max(1, n - length))
  function small() {
    const face = rng.int(4),
      kind = basic[rng.int(4)],
      tint = color(),
      power = intensity() * (kind === 'Outline' ? 0.1 : 0.5)
    const estimate = kind === 'VerticalStrip' || kind === 'Outline' ? span(floors) : 0
    const level = start(floors, estimate || 1) + estimate / 2
    const { base, width, end, columns, align, levels } = grid(
      face,
      clamp(G + level * F, G + F, height - 2),
    )
    if (columns < 1) return
    let w, h, y, offset
    if (kind === 'HorizontalBar') {
      const cols = 1 + rng.int(Math.min(3, columns))
      w = cols * S - 0.2
      h = rng.range(0.15, 0.3)
      y = base + start(levels, 1) * F
      offset = align(cols)
    } else if (kind === 'VerticalStrip') {
      w = rng.range(0.12, 0.22)
      const rows = span(levels)
      h = rows * F - 0.5
      y = base + start(levels, rows) * F + h / 2
      offset = (rng.int(columns + 1) - columns / 2) * S
    } else if (kind === 'Outline') {
      const cols = 1 + rng.int(Math.min(4, columns)),
        rows = span(levels)
      w = (cols - 1) * S + f.window_width + 1.1
      h = (rows - 1) * F + f.window_height + 1.1
      offset = align(cols)
      y = base + (start(levels, rows) + rows / 2) * F
    } else {
      w = f.window_width * rng.range(0.8, 1.4)
      h = rng.range(0.6, 1.4)
      y = base + (start(levels, 1) + 0.75) * F
      offset = align(1)
    }
    const edge = width / 2 - 1
    place(
      kind,
      face,
      tint,
      power,
      clamp(y, base + F, end - 1),
      w,
      h,
      clamp(offset, -edge, edge),
      kind === 'HorizontalBar' ? 0.32 : 0,
    )
  }
  function large() {
    const face = rng.int(4),
      tint = color()
    const low = Math.trunc(floors * c.large_sign_min_floor),
      high = floors - 2
    if (high <= low) return
    const g = grid(face, clamp(G + (low + rng.int(high - low + 1)) * F, G, height - 2))
    const min = Math.ceil(c.large_sign_min_width / S),
      max = Math.min(Math.trunc(c.large_sign_max_width / S), g.columns)
    if (g.columns < 2 || max < min) return
    const cols = min + rng.int(max - min + 1),
      w = cols * S - 0.4,
      rows = 1 + rng.int(2)
    const h = clamp(rows * F - 1, c.large_sign_min_height, c.large_sign_max_height)
    const first = Math.trunc(g.levels * c.large_sign_min_floor),
      last = g.levels - rows
    if (last <= first) return
    const y = Math.min(
      g.base + (first + rng.int(last - first + 1) + rows / 2) * F,
      g.end - h / 2 - 0.5,
    )
    const offset = g.align(cols),
      edge = (g.width - w - 1) / 2
    if (edge >= 0) place('LargeSign', face, tint, peak, y, w, h, clamp(offset, -edge, edge), 0.05)
  }
  function corners() {
    const tint = color(),
      power = intensity() * 0.5,
      count = 1 + rng.int(2)
    const order = [0, 1, 2, 3].map((i) => ({ i, key: rng.int() })).sort((a, b) => a.key - b.key)
    for (const { i } of order.slice(0, count)) {
      const x = i < 2 ? box.max.x - 0.15 : box.min.x + 0.15,
        z = i % 2 ? box.min.z + 0.15 : box.max.z - 0.15
      const top =
        sections.findLast(
          ({ box: { min, max } }) =>
            x >= min.x - 0.1 && x <= max.x + 0.1 && z >= min.z - 0.1 && z <= max.z + 0.1,
        )?.box.max.y ?? height
      const length = top * rng.range(0.7, 0.95),
        bottom = rng.range(3, 8),
        h = Math.min(length, top - bottom - 1)
      if (h >= 5)
        result.push({
          kind: 'CornerStrip',
          x,
          y: bottom + h / 2,
          z,
          w: c.corner_strip_width,
          h,
          angle: 0,
          color: tint,
          intensity: power,
          style: rng.int(4),
        })
    }
  }
  function full() {
    const face = rng.int(4),
      side = rng.int(2) ? 1 : -1,
      tint = color()
    const { width, end } = grid(face, 0),
      h = Math.min(end - 5, end * 0.9)
    place(
      'FullHeightStrip',
      face,
      tint,
      peak,
      2.5 + h / 2,
      c.full_height_strip_width,
      h,
      side * (width / 2 - 0.5),
    )
  }
  function panel(billboard: boolean) {
    const face = rng.int(4),
      tint = color(),
      secondary = billboard ? color() : undefined
    let w = 0,
      h,
      estimate
    if (billboard) {
      const rows = 1 + rng.int(2),
        max = floors - rows
      if (max <= 3) return
      const target = clamp(Math.trunc(floors * 0.2 + rng.double() * floors * 0.5), 3, max)
      estimate = clamp(G + (target + rows / 2) * F, G + 3 * F, height - 2)
      h = clamp(rows * F - 0.5, 2, 6)
    } else {
      w = rng.range(1.5, 3)
      h = rng.range(4, 12)
      const min = G + 2 * F,
        max = height - h / 2 - 1
      if (max <= min) return
      estimate = min + rng.double() * Math.min(max - min, 20)
    }
    const g = grid(face, estimate),
      y = Math.min(estimate, g.end - h / 2 - 0.5)
    if (g.columns < 1) return
    let cols = 1
    if (billboard) {
      if (y < g.base + 3 * F) return
      const min = Math.max(2, Math.trunc(4 / S)),
        max = Math.min(Math.trunc((g.width * 0.75) / S), g.columns)
      if (max < min) return
      cols = min + rng.int(max - min + 1)
      w = clamp(cols * S - 0.5, 4, 16)
    }
    const offset = g.align(cols),
      edge = (g.width - w - 1) / 2
    if (edge < 0) return
    const sign = place(
      billboard ? 'Billboard' : 'KanjiSign',
      face,
      tint,
      peak,
      y,
      w,
      h,
      clamp(offset, -edge, edge),
      billboard ? 0.31 : 0.05,
    )
    if (!sign) return
    sign.secondary = secondary
    sign.broken = rng.double() < 0.2 ? rng.range(0.4, 0.9) : 0
    sign.layers = 2 + rng.int(2)
    sign.depth = billboard ? rng.range(0.08, 0.16) : rng.range(0.1, 0.2)
    sign.seed = rng.int(10000)
  }
  const area = (box.max.x - box.min.x + box.max.z - box.min.z) * 2 * height
  const count = Math.trunc((area * c.placement_density * neon) / 500) + rng.int(3) - 1
  for (let i = 0; i < count; i++) small()
  if (height > 40 && rng.double() < c.large_sign_chance) large()
  if (height > 30 && rng.double() < c.corner_strip_chance) corners()
  if (height > 50 && rng.double() < c.full_height_strip_chance) full()
  if (height > c.kanji_sign_min_height && rng.double() < c.kanji_sign_chance) panel(false)
  if (height > c.billboard_min_height && rng.double() < c.billboard_chance) panel(true)
  return result
}
