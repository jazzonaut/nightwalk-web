import { motorwayCell, ceiling } from './motorways.ts'
import { dryLot, touchesChannel } from './waterways.ts'
import { streetFurniture } from './street.ts'
import { towerNeons, type Neon } from './neon.ts'
import { Box3, Vector3 as V } from 'three'
import { worldgen as cfg, beacons } from './config.ts'
import { hash, fraction, Rng } from './seed.ts'
import { influence } from './clusters.ts'
import { shapeTower } from './massing.ts'
import { spans } from './roads.ts'
const b = cfg.buildings,
  o = b.clusters.origin,
  f = Math.fround
export type Block = {
  id: string
  box: Box3
  seed: number
  roof: boolean
  lit: number
  neon: number
  panels?: Neon[]
}
export type Site = { id: string; p: V; frequency: number; shape: number }
type Plot = [number, number, number, number]

function frequency(seed: number, p: V, height: number) {
  const config = beacons.beacon
  if (height < config.min_building_height || fraction(seed, 0xbeac0001) >= config.spawn_chance)
    return -1
  const grid = config.frequency_grid_size
  const offset =
    grid > 0
      ? Math.imul(Math.floor(p.x / grid), 73856093) ^ Math.imul(Math.floor(p.z / grid), 19349663)
      : 0
  const n = config.frequencies.length
  return (((hash(seed, 0xbeac0002) + offset) % n) + n) % n
}

/** Plot order and conditional draws follow BuildingGenerator.GenerateBuildings.
 * Even an unbuildable plot consumes its empty-plot draw. */
export function generate(i: number, j: number, decorate = false, massing = b.massing.enabled) {
  const chunkSeed = hash(cfg.seed, i, j),
    rng = new Rng(chunkSeed)
  const neons: Neon[] = []
  const blocks: Block[] = [],
    sites: Site[] = [],
    plots: Plot[] = [],
    empty: number[] = []
  const corridor = motorwayCell(i, j)
  let index = 0
  let usable: { min: number; max: number } | undefined
  function tower(left: number, front: number, right: number, back: number) {
    const first = blocks.length
    const x = (left + right) / 2,
      z = (front + back) / 2
    let width = right - left,
      depth = back - front
    const { height: factor, scale, originWeight } = influence(x, z)
    const height = f(rng.range(b.min_height, b.max_height) * factor)
    const seed = rng.int(),
      id = [i, j, index++].join('/')
    const lit =
      cfg.windows.lit_percentage * (scale + originWeight * (o.window_lit_percentage_multiplier - 1))
    const neon =
      cfg.neon.density_multiplier * (scale + originWeight * (o.neon_density_multiplier - 1))
    let cx = x,
      cz = z,
      y = 0
    function section(h: number, roof = false) {
      const top = f(y + h)
      const box = new Box3(
        new V(cx - width / 2, y, cz - depth / 2),
        new V(cx + width / 2, top, cz + depth / 2),
      )
      blocks.push({ box, id, seed, roof, lit, neon })
      y = top
    }
    const chance =
      b.stepped_building_chance *
      (scale + originWeight * (o.stepped_building_chance_multiplier - 1))
    if (height >= b.stepped_min_height && rng.double() < f(chance)) {
      const count =
        b.stepped_min_sections + rng.int(b.stepped_max_sections - b.stepped_min_sections + 1)
      const heights: number[] = []
      let remaining = height
      for (let k = 0; k < count - 1; k++) {
        const min = b.stepped_section_min_height,
          max = f(remaining - (count - k - 1) * min)
        const h = f(min + f(f(f(rng.double()) * f(max - min)) * f(0.6)))
        heights.push(h)
        remaining = f(remaining - h)
      }
      heights.push(remaining)
      const asymmetric = rng.double() < f(b.stepped_asymmetric_chance * scale),
        dir = rng.int(4)
      let offset = 0
      for (let k = 0; k < count; k++) {
        if (k) {
          const ratio = rng.range(b.stepped_setback_min, b.stepped_setback_max)
          const reduction = f(width * ratio)
          width = Math.max(4, f(width - reduction))
          depth = Math.max(4, f(depth - f(depth * ratio)))
          // The original also uses the width reduction for Z setbacks.
          if (asymmetric) {
            offset = f(offset + f(reduction * f(0.3)) * (dir % 2 ? -1 : 1))
            if (dir < 2) cx = x + offset
            else cz = z + offset
          }
        }
        section(heights[k])
      }
    } else section(height)
    // Clip only after the original draws. This keeps unrelated towers,
    // site IDs and RNG streams unchanged. Move the roof and signs together.
    const start = usable ? Math.max(front, usable.min) : back
    const end = usable ? Math.min(back, usable.max) : front
    if (end - start < 4) {
      blocks.length = first
      return
    }
    if (start !== front || end !== back) {
      const ratio = (end - start) / (back - front)
      const remap = (v: number) => start + (v - front) * ratio
      for (let k = first; k < blocks.length; k++) {
        const { min, max } = blocks[k].box
        min.z = remap(min.z)
        max.z = remap(max.z)
      }
      cz = remap(cz)
      depth *= ratio
    }
    // Keep the puzzle endpoints and their original roof geometry fixed.
    // All layout work follows the legacy draws, before signs and pickups.
    const channel = frequency(seed, new V(cx, y, cz), height)
    let roomHeight = 2 + 7 * fraction(seed, 4)
    const roomScaleX = 0.5 + 0.5 * fraction(seed, 2),
      roomScaleZ = 0.5 + 0.5 * fraction(seed, 3)
    if (massing && channel < 0) {
      const ceilings = blocks.slice(first).map((b) => b.box.max.y)
      const oldTop = y,
        oldX = cx,
        oldZ = cz,
        oldWidth = width,
        oldDepth = depth
      const roofLimit = shapeTower(blocks, first)
      const { min, max } = blocks.at(-1)!.box
      cx = (min.x + max.x) / 2
      cz = (min.z + max.z) / 2
      width = max.x - min.x
      depth = max.z - min.z
      y = max.y
      roomHeight = Math.min(roomHeight, roofLimit - y)
      // A lowered roof room must fit under the old ceiling. For an offset
      // crown at the original height, fit the room inside its former outline.
      if (y < oldTop) {
        roomHeight = Math.min(roomHeight, (ceilings.find((h) => h >= y) ?? oldTop) - y)
      } else if (
        Math.abs(cx - oldX) + (width * roomScaleX) / 2 > (oldWidth * roomScaleX) / 2 + 0.001 ||
        Math.abs(cz - oldZ) + (depth * roomScaleZ) / 2 > (oldDepth * roomScaleZ) / 2 + 0.001
      )
        roomHeight = 0
    }
    const limit = ceiling(corridor, left, start, right, end)
    if (limit < 4) {
      blocks.length = first
      return
    }
    if (y > limit) {
      while (blocks.length > first + 1 && blocks.at(-1)!.box.min.y > limit - 3) blocks.pop()
      const top = blocks.at(-1)!.box
      y = top.max.y = Math.min(top.max.y, limit)
      cx = (top.min.x + top.max.x) / 2
      cz = (top.min.z + top.max.z) / 2
      width = top.max.x - top.min.x
      depth = top.max.z - top.min.z
    }
    roomHeight = Math.min(roomHeight, limit - y)
    if (decorate) {
      const sections = blocks.slice(first)
      const signs = towerNeons(chunkSeed, sections, y)
      const panels = signs.filter(
        (s) => s.kind === 'Billboard' || s.kind === 'KanjiSign' || s.kind === 'LargeSign',
      )
      for (const section of sections) section.panels = panels
      neons.push(...signs)
    }
    if (roomHeight >= 2 && fraction(seed, 1) < cfg.facades.rooftop_feature_chance) {
      width *= roomScaleX
      depth *= roomScaleZ
      section(roomHeight, true)
    }
    const p = new V(cx, y, cz)
    sites.push({
      id,
      p,
      frequency: channel,
      shape: hash(chunkSeed, index - 1) % 5,
    })
  }
  const xs = spans(i),
    zs = spans(j)
  let sourcePlot = -1
  for (const x of xs)
    for (const z of zs) {
      sourcePlot++
      const plot = plots.length
      const land = dryLot(x.min, z.min, x.max, z.max)
      if (land) plots.push([x.min, land.min, x.max, land.max])
      usable = land && {
        min: land.min === z.min ? z.from : land.min + cfg.roads.sidewalk_width,
        max: land.max === z.max ? z.to : land.max - cfg.roads.sidewalk_width,
      }
      const center = new V((x.min + x.max) / 2, 0, (z.min + z.max) / 2)
      const { scale, originWeight } = influence(center.x, center.z)
      if (
        rng.double() <
        f(b.empty_plot_chance * (scale + originWeight * (o.empty_plot_chance_multiplier - 1)))
      ) {
        if (!land) continue
        center.z = (land.min + land.max) / 2
        if (ceiling(corridor, x.min, land.min, x.max, land.max) < 6) continue
        empty.push(plot)
        sites.push({
          id: [i, j, 'park' + sourcePlot].join('/'),
          p: center,
          frequency: -1,
          shape: hash(chunkSeed, sourcePlot + 0x10000) % 5,
        })
        continue
      }
      const w = x.to - x.from,
        d = z.to - z.from
      if (w < 4 || d < 4) continue
      if (rng.double() < f(b.two_building_chance * scale) && Math.max(w, d) >= 16) {
        if (w >= d) {
          const mid = (x.from + x.to) / 2
          tower(x.from, z.from, mid - 2, z.to)
          tower(mid + 2, z.from, x.to, z.to)
        } else {
          const mid = (z.from + z.to) / 2
          tower(x.from, z.from, x.to, mid - 2)
          tower(x.from, mid + 2, x.to, z.to)
        }
      } else tower(x.from, z.from, x.to, z.to)
    }
  const street = decorate ? streetFurniture(i, j) : undefined
  if (street) {
    const dry = ({ x, z }: { x: number; z: number }) =>
      !touchesChannel(x, z) && ceiling(corridor, x, z, x, z) > cfg.street_lights.light_height
    street.lamps = street.lamps.filter(dry)
    street.covers = street.covers.filter(dry)
  }
  return {
    i,
    j,
    chunkSeed,
    corridor,
    street,
    neons,
    blocks,
    plots,
    empty,
    sites,
  }
}
