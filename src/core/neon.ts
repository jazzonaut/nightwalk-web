// Seeded neon signs on tower facades, ported from NeonPlacementGenerator. Every draw comes from
// a per-tower stream, so sign placement never shifts other generation.

import type { Block } from './buildings.ts'
import { worldgen } from './config.ts'
import { hash, Rng } from './seed.ts'

const { neon: neonSettings, facades } = worldgen
const {
  ground_floor_height: groundFloorHeight,
  floor_height: floorHeight,
  window_spacing: windowSpacing,
} = facades

const basic = ['HorizontalBar', 'VerticalStrip', 'Outline', 'Sign'] as const

type Shape =
  | (typeof basic)[number]
  | 'LargeSign'
  | 'CornerStrip'
  | 'FullHeightStrip'
  | 'Billboard'
  | 'KanjiSign'

/**
 * A placed sign. (`x`, `y`, `z`) is its centre in world metres, `w` by `h` its size and
 * `angle` its facing in radians. Panel signs also carry a decoration `seed`, a `broken`
 * flicker amount (0 when working), `layers`, `depth` in metres and a `secondary` colour;
 * corner strips carry a `style`.
 */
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

/**
 * Facing for faces 0-3: +z, -z, -x and +x. Faces 0 and 1 run along x, faces 2 and 3 along z.
 */
const angles = [0, Math.PI, -Math.PI / 2, Math.PI / 2]

const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(x, max))

/**
 * Neon signs for one tower made of stacked `sections` (lowest first), `height` metres tall.
 * Match NeonPlacementGenerator's independent per-tower stream. Rejected signs consume the
 * draws up to their fit check, including the initial floor estimate.
 */
export function towerNeons(chunkSeed: number, sections: Block[], height: number) {
  const result: Neon[] = []
  if (!neonSettings.color_palette.length) return result
  const { box, neon } = sections[0]
  const centreX = (box.min.x + box.max.x) / 2,
    centreZ = (box.min.z + box.max.z) / 2
  const rng = new Rng(
    hash(
      chunkSeed,
      Math.trunc(Math.fround(centreX * 1000)),
      Math.trunc(Math.fround(centreZ * 1000)),
    ),
  )
  const color = () => neonSettings.color_palette[rng.int(neonSettings.color_palette.length)]
  const intensity = () => rng.range(neonSettings.intensity_min, neonSettings.intensity_max)
  const peak = neonSettings.intensity_max * 0.5
  const floors = Math.trunc((height - groundFloorHeight) / floorHeight)

  /** The section box containing height `y`, or the top one. */
  const section = (y: number) =>
    (sections.find((candidate) => candidate.box.max.y >= y) ?? sections.at(-1)!).box

  /** The window grid of `face` on the section at height `y`. `align` draws a column offset. */
  function grid(face: number, y: number) {
    const { min, max } = section(y)
    const width = face < 2 ? max.x - min.x : max.z - min.z
    const base = min.y + (min.y === 0 ? groundFloorHeight : 0)
    const columns = Math.trunc((width - 2) / windowSpacing)
    const align = (span: number) =>
      (rng.int(columns - span + 1) + (span - columns) / 2) * windowSpacing
    return {
      width,
      base,
      columns,
      align,
      end: max.y,
      levels: Math.trunc((max.y - base) / floorHeight),
    }
  }

  /**
   * Adds a sign on `face` at height `y`, offset along the face and standing `extra` metres
   * proud of the facade inset. Signs wider than 90% of the face are rejected.
   */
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
    const gap = facades.facade_inset + extra
    const x = face < 2 ? (min.x + max.x) / 2 + offset : face === 2 ? min.x - gap : max.x + gap
    const z = face >= 2 ? (min.z + max.z) / 2 + offset : face === 0 ? max.z + gap : min.z - gap
    const sign: Neon = { kind, x, y, z, w, h, angle: angles[face], color: tint, intensity: power }
    result.push(sign)
    return sign
  }

  /** Draws a run of 1-4 rows or columns, at most `n - 1`. */
  const span = (n: number) => 1 + rng.int(clamp(n - 1, 1, 4))

  /** Draws a starting index for a run of `length` among `n`. */
  const start = (n: number, length: number) => 1 + rng.int(Math.max(1, n - length))

  /** A small bar, strip, window outline or sign near a window. */
  function small() {
    const face = rng.int(4),
      kind = basic[rng.int(4)],
      tint = color(),
      power = intensity() * (kind === 'Outline' ? 0.1 : 0.5)
    const estimate = kind === 'VerticalStrip' || kind === 'Outline' ? span(floors) : 0
    const level = start(floors, estimate || 1) + estimate / 2
    const { base, width, end, columns, align, levels } = grid(
      face,
      clamp(groundFloorHeight + level * floorHeight, groundFloorHeight + floorHeight, height - 2),
    )
    if (columns < 1) return
    let w, h, y, offset
    if (kind === 'HorizontalBar') {
      const cols = 1 + rng.int(Math.min(3, columns))
      w = cols * windowSpacing - 0.2
      h = rng.range(0.15, 0.3)
      y = base + start(levels, 1) * floorHeight
      offset = align(cols)
    } else if (kind === 'VerticalStrip') {
      w = rng.range(0.12, 0.22)
      const rows = span(levels)
      h = rows * floorHeight - 0.5
      y = base + start(levels, rows) * floorHeight + h / 2
      offset = (rng.int(columns + 1) - columns / 2) * windowSpacing
    } else if (kind === 'Outline') {
      const cols = 1 + rng.int(Math.min(4, columns)),
        rows = span(levels)
      w = (cols - 1) * windowSpacing + facades.window_width + 1.1
      h = (rows - 1) * floorHeight + facades.window_height + 1.1
      offset = align(cols)
      y = base + (start(levels, rows) + rows / 2) * floorHeight
    } else {
      w = facades.window_width * rng.range(0.8, 1.4)
      h = rng.range(0.6, 1.4)
      y = base + (start(levels, 1) + 0.75) * floorHeight
      offset = align(1)
    }
    const edge = width / 2 - 1
    place(
      kind,
      face,
      tint,
      power,
      clamp(y, base + floorHeight, end - 1),
      w,
      h,
      clamp(offset, -edge, edge),
      kind === 'HorizontalBar' ? 0.32 : 0,
    )
  }

  /** A large sign spanning several columns on the upper floors. */
  function large() {
    const face = rng.int(4),
      tint = color()
    const low = Math.trunc(floors * neonSettings.large_sign_min_floor),
      high = floors - 2
    if (high <= low) return
    const faceGrid = grid(
      face,
      clamp(
        groundFloorHeight + (low + rng.int(high - low + 1)) * floorHeight,
        groundFloorHeight,
        height - 2,
      ),
    )
    const minColumns = Math.ceil(neonSettings.large_sign_min_width / windowSpacing),
      maxColumns = Math.min(
        Math.trunc(neonSettings.large_sign_max_width / windowSpacing),
        faceGrid.columns,
      )
    if (faceGrid.columns < 2 || maxColumns < minColumns) return
    const cols = minColumns + rng.int(maxColumns - minColumns + 1),
      w = cols * windowSpacing - 0.4,
      rows = 1 + rng.int(2)
    const h = clamp(
      rows * floorHeight - 1,
      neonSettings.large_sign_min_height,
      neonSettings.large_sign_max_height,
    )
    const first = Math.trunc(faceGrid.levels * neonSettings.large_sign_min_floor),
      last = faceGrid.levels - rows
    if (last <= first) return
    const y = Math.min(
      faceGrid.base + (first + rng.int(last - first + 1) + rows / 2) * floorHeight,
      faceGrid.end - h / 2 - 0.5,
    )
    const offset = faceGrid.align(cols),
      edge = (faceGrid.width - w - 1) / 2
    if (edge >= 0) place('LargeSign', face, tint, peak, y, w, h, clamp(offset, -edge, edge), 0.05)
  }

  /** One or two vertical strips on randomly ordered tower corners. */
  function corners() {
    const tint = color(),
      power = intensity() * 0.5,
      count = 1 + rng.int(2)
    const order = [0, 1, 2, 3]
      .map((corner) => ({ corner, key: rng.int() }))
      .sort((a, b) => a.key - b.key)
    for (const { corner } of order.slice(0, count)) {
      const x = corner < 2 ? box.max.x - 0.15 : box.min.x + 0.15,
        z = corner % 2 ? box.min.z + 0.15 : box.max.z - 0.15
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
          w: neonSettings.corner_strip_width,
          h,
          angle: 0,
          color: tint,
          intensity: power,
          style: rng.int(4),
        })
    }
  }

  /** A strip running almost the full height near one edge of a face. */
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
      neonSettings.full_height_strip_width,
      h,
      side * (width / 2 - 0.5),
    )
  }

  /** A wide two-colour billboard or a tall kanji sign, with decoration draws. */
  function panel(billboard: boolean) {
    const face = rng.int(4),
      tint = color(),
      secondary = billboard ? color() : undefined
    let w = 0,
      h,
      estimate
    if (billboard) {
      const rows = 1 + rng.int(2),
        maxFloor = floors - rows
      if (maxFloor <= 3) return
      const target = clamp(Math.trunc(floors * 0.2 + rng.double() * floors * 0.5), 3, maxFloor)
      estimate = clamp(
        groundFloorHeight + (target + rows / 2) * floorHeight,
        groundFloorHeight + 3 * floorHeight,
        height - 2,
      )
      h = clamp(rows * floorHeight - 0.5, 2, 6)
    } else {
      w = rng.range(1.5, 3)
      h = rng.range(4, 12)
      const minY = groundFloorHeight + 2 * floorHeight,
        maxY = height - h / 2 - 1
      if (maxY <= minY) return
      estimate = minY + rng.double() * Math.min(maxY - minY, 20)
    }
    const faceGrid = grid(face, estimate),
      y = Math.min(estimate, faceGrid.end - h / 2 - 0.5)
    if (faceGrid.columns < 1) return
    let cols = 1
    if (billboard) {
      if (y < faceGrid.base + 3 * floorHeight) return
      const minColumns = Math.max(2, Math.trunc(4 / windowSpacing)),
        maxColumns = Math.min(Math.trunc((faceGrid.width * 0.75) / windowSpacing), faceGrid.columns)
      if (maxColumns < minColumns) return
      cols = minColumns + rng.int(maxColumns - minColumns + 1)
      w = clamp(cols * windowSpacing - 0.5, 4, 16)
    }
    const offset = faceGrid.align(cols),
      edge = (faceGrid.width - w - 1) / 2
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

  // Small signs scale with facade area and the block's neon weight; taller towers can add
  // feature signs. Height thresholds are in metres.
  const area = (box.max.x - box.min.x + box.max.z - box.min.z) * 2 * height
  const count = Math.trunc((area * neonSettings.placement_density * neon) / 500) + rng.int(3) - 1
  for (let i = 0; i < count; i++) small()
  if (height > 40 && rng.double() < neonSettings.large_sign_chance) large()
  if (height > 30 && rng.double() < neonSettings.corner_strip_chance) corners()
  if (height > 50 && rng.double() < neonSettings.full_height_strip_chance) full()
  if (height > neonSettings.kanji_sign_min_height && rng.double() < neonSettings.kanji_sign_chance)
    panel(false)
  if (height > neonSettings.billboard_min_height && rng.double() < neonSettings.billboard_chance)
    panel(true)
  return result
}
