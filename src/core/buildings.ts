// Seeded chunk generation, ported from BuildingGenerator: plots, stepped towers, massing,
// roof rooms, beacon and collectible sites, neon and street furniture. Draw order defines the
// layout, so every RNG call here must keep its position in the stream.

import { Box3, Vector3 } from 'three'

import { influence } from './clusters.ts'
import { beacons, worldgen } from './config.ts'
import { shapeTower, carveGallery } from './massing.ts'
import { ceiling, motorwayCell } from './motorways.ts'
import { towerNeons, type Neon } from './neon.ts'
import { spans } from './roads.ts'
import { fraction, hash, Rng } from './seed.ts'
import { streetFurniture } from './street.ts'
import { dryLot, touchesChannel } from './waterways.ts'

const buildingSettings = worldgen.buildings,
  clusterOrigin = buildingSettings.clusters.origin,
  fround = Math.fround

/** Smallest building footprint side and lowest motorway clearance for a tower, in metres. */
const MIN_TOWER_SIDE_M = 4

/** Lowest motorway clearance in metres above an empty plot that still gets a park site. */
const MIN_PARK_CLEARANCE_M = 6

/** Half the gap in metres between the two towers of a split plot, measured from its midline. */
const SPLIT_HALF_GAP_M = 2

/** Plots at least this long, in metres, may hold two buildings. */
const SPLIT_MIN_LENGTH_M = 16

/** Minimum roof room height in metres. */
const MIN_ROOF_ROOM_M = 2

/**
 * One box of a building. Stepped towers have several sections sharing an `id`, lowest first;
 * a `roof` section is a rooftop room. `lit` and `neon` are window and sign density weights.
 * `panels` are the tower's large signs, shared by all its sections.
 */
export type Block = {
  /** Recessed residential floors beneath a returning upper wing. */
  gallery?: boolean
  id: string
  box: Box3
  seed: number
  roof: boolean
  lit: number
  neon: number
  panels?: Neon[]
}

/**
 * A rooftop or park site. Beacons have a `frequency` channel; collectibles use -1. `shape`
 * in [0, 5) selects the decoration.
 */
export type Site = { id: string; p: Vector3; frequency: number; shape: number }

/** A buildable plot: [minX, minZ, maxX, maxZ] in metres. */
type Plot = [number, number, number, number]

/**
 * The beacon channel of a tower, or -1 when it has no beacon. Nearby towers share a grid
 * offset so channels vary across the city.
 */
function frequency(seed: number, p: Vector3, height: number) {
  const settings = beacons.beacon
  if (height < settings.min_building_height || fraction(seed, 0xbeac0001) >= settings.spawn_chance)
    return -1
  const grid = settings.frequency_grid_size
  const offset =
    grid > 0
      ? Math.imul(Math.floor(p.x / grid), 73856093) ^ Math.imul(Math.floor(p.z / grid), 19349663)
      : 0
  const channelCount = settings.frequencies.length
  return (((hash(seed, 0xbeac0002) + offset) % channelCount) + channelCount) % channelCount
}

/**
 * Generates chunk (i, j). Plot order and conditional draws follow
 * BuildingGenerator.GenerateBuildings. Even an unbuildable plot consumes its empty-plot draw.
 * `decorate` adds neon and street furniture, which never affect the geometry stream.
 */
export function generate(
  i: number,
  j: number,
  decorate = false,
  massing = buildingSettings.massing.enabled,
) {
  const chunkSeed = hash(worldgen.seed, i, j),
    rng = new Rng(chunkSeed)
  const neons: Neon[] = []
  const blocks: Block[] = [],
    sites: Site[] = [],
    plots: Plot[] = [],
    empty: number[] = []
  const corridor = motorwayCell(i, j)
  let index = 0
  /** Dry span of the current plot along z, inside its pavements, or undefined in water. */
  let usable: { min: number; max: number } | undefined

  /** Builds one tower on the rectangle left..right by front..back and records its site. */
  function tower(left: number, front: number, right: number, back: number) {
    const first = blocks.length
    const x = (left + right) / 2,
      z = (front + back) / 2
    let width = right - left,
      depth = back - front
    const { height: factor, scale, originWeight } = influence(x, z)
    const height = fround(
      rng.range(buildingSettings.min_height, buildingSettings.max_height) * factor,
    )
    const seed = rng.int(),
      id = [i, j, index++].join('/')
    const lit =
      worldgen.windows.lit_percentage *
      (scale + originWeight * (clusterOrigin.window_lit_percentage_multiplier - 1))
    const neon =
      worldgen.neon.density_multiplier *
      (scale + originWeight * (clusterOrigin.neon_density_multiplier - 1))
    let centreX = x,
      centreZ = z,
      y = 0

    /** Stacks a section of height `h` on the current top. */
    function section(h: number, roof = false) {
      const top = fround(y + h)
      const box = new Box3(
        new Vector3(centreX - width / 2, y, centreZ - depth / 2),
        new Vector3(centreX + width / 2, top, centreZ + depth / 2),
      )
      blocks.push({ box, id, seed, roof, lit, neon })
      y = top
    }

    // Stepped towers split the height into sections with setbacks, in float32 like the C#.
    const chance =
      buildingSettings.stepped_building_chance *
      (scale + originWeight * (clusterOrigin.stepped_building_chance_multiplier - 1))
    if (height >= buildingSettings.stepped_min_height && rng.double() < fround(chance)) {
      const count =
        buildingSettings.stepped_min_sections +
        rng.int(buildingSettings.stepped_max_sections - buildingSettings.stepped_min_sections + 1)
      const heights: number[] = []
      let remaining = height
      for (let k = 0; k < count - 1; k++) {
        const min = buildingSettings.stepped_section_min_height,
          max = fround(remaining - (count - k - 1) * min)
        const h = fround(
          min + fround(fround(fround(rng.double()) * fround(max - min)) * fround(0.6)),
        )
        heights.push(h)
        remaining = fround(remaining - h)
      }
      heights.push(remaining)
      const asymmetric = rng.double() < fround(buildingSettings.stepped_asymmetric_chance * scale),
        direction = rng.int(4)
      let offset = 0
      for (let k = 0; k < count; k++) {
        if (k) {
          const ratio = rng.range(
            buildingSettings.stepped_setback_min,
            buildingSettings.stepped_setback_max,
          )
          const reduction = fround(width * ratio)
          width = Math.max(4, fround(width - reduction))
          depth = Math.max(4, fround(depth - fround(depth * ratio)))
          // The original also uses the width reduction for Z setbacks.
          if (asymmetric) {
            offset = fround(offset + fround(reduction * fround(0.3)) * (direction % 2 ? -1 : 1))
            if (direction < 2) centreX = x + offset
            else centreZ = z + offset
          }
        }
        section(heights[k])
      }
    } else section(height)

    // Clip only after the original draws. This keeps unrelated towers, site IDs and RNG
    // streams unchanged. Move the roof and signs together.
    const start = usable ? Math.max(front, usable.min) : back
    const end = usable ? Math.min(back, usable.max) : front
    if (end - start < MIN_TOWER_SIDE_M) {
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
      centreZ = remap(centreZ)
      depth *= ratio
    }

    // Keep the puzzle endpoints and their original roof geometry fixed. All layout work
    // follows the legacy draws, before signs and pickups.
    const channel = frequency(seed, new Vector3(centreX, y, centreZ), height)
    let roomHeight = 2 + 7 * fraction(seed, 4)
    const roomScaleX = 0.5 + 0.5 * fraction(seed, 2),
      roomScaleZ = 0.5 + 0.5 * fraction(seed, 3)
    if (massing && channel < 0) {
      const ceilings = blocks.slice(first).map((block) => block.box.max.y)
      const oldTop = y,
        oldX = centreX,
        oldZ = centreZ,
        oldWidth = width,
        oldDepth = depth
      const roofLimit = shapeTower(blocks, first)
      const { min, max } = blocks.at(-1)!.box
      centreX = (min.x + max.x) / 2
      centreZ = (min.z + max.z) / 2
      width = max.x - min.x
      depth = max.z - min.z
      y = max.y
      roomHeight = Math.min(roomHeight, roofLimit - y)
      // A lowered roof room must fit under the old ceiling. For an offset crown at the
      // original height, fit the room inside its former outline.
      if (y < oldTop) {
        roomHeight = Math.min(roomHeight, (ceilings.find((h) => h >= y) ?? oldTop) - y)
      } else if (
        Math.abs(centreX - oldX) + (width * roomScaleX) / 2 > (oldWidth * roomScaleX) / 2 + 0.001 ||
        Math.abs(centreZ - oldZ) + (depth * roomScaleZ) / 2 > (oldDepth * roomScaleZ) / 2 + 0.001
      )
        roomHeight = 0
    }

    // Fit under any motorway overhead, dropping upper sections that start within 3 m of it.
    const limit = ceiling(corridor, left, start, right, end)
    if (limit < MIN_TOWER_SIDE_M) {
      blocks.length = first
      return
    }
    if (y > limit) {
      while (blocks.length > first + 1 && blocks.at(-1)!.box.min.y > limit - 3) blocks.pop()
      const top = blocks.at(-1)!.box
      y = top.max.y = Math.min(top.max.y, limit)
      centreX = (top.min.x + top.max.x) / 2
      centreZ = (top.min.z + top.max.z) / 2
      width = top.max.x - top.min.x
      depth = top.max.z - top.min.z
    }
    roomHeight = Math.min(roomHeight, limit - y)

    if (massing && channel < 0) carveGallery(blocks, first)

    if (decorate) {
      const sections = blocks.slice(first)
      const signs = towerNeons(chunkSeed, sections, y)
      const panels = signs.filter(
        (sign) =>
          sign.kind === 'Billboard' || sign.kind === 'KanjiSign' || sign.kind === 'LargeSign',
      )
      for (const tower of sections) tower.panels = panels
      neons.push(...signs)
    }
    if (
      roomHeight >= MIN_ROOF_ROOM_M &&
      fraction(seed, 1) < worldgen.facades.rooftop_feature_chance
    ) {
      width *= roomScaleX
      depth *= roomScaleZ
      section(roomHeight, true)
    }
    sites.push({
      id,
      p: new Vector3(centreX, y, centreZ),
      frequency: channel,
      shape: hash(chunkSeed, index - 1) % 5,
    })
  }

  // Walk the plots between roads, in source order.
  const columns = spans(i),
    rows = spans(j)
  let sourcePlot = -1
  for (const x of columns)
    for (const z of rows) {
      sourcePlot++
      const plot = plots.length
      const land = dryLot(x.min, z.min, x.max, z.max)
      if (land) plots.push([x.min, land.min, x.max, land.max])
      usable = land && {
        min: land.min === z.min ? z.from : land.min + worldgen.roads.sidewalk_width,
        max: land.max === z.max ? z.to : land.max - worldgen.roads.sidewalk_width,
      }
      const center = new Vector3((x.min + x.max) / 2, 0, (z.min + z.max) / 2)
      const { scale, originWeight } = influence(center.x, center.z)

      // Empty plots become parks with a collectible site.
      if (
        rng.double() <
        fround(
          buildingSettings.empty_plot_chance *
            (scale + originWeight * (clusterOrigin.empty_plot_chance_multiplier - 1)),
        )
      ) {
        if (!land) continue
        center.z = (land.min + land.max) / 2
        if (ceiling(corridor, x.min, land.min, x.max, land.max) < MIN_PARK_CLEARANCE_M) continue
        empty.push(plot)
        sites.push({
          id: [i, j, 'park' + sourcePlot].join('/'),
          p: center,
          frequency: -1,
          shape: hash(chunkSeed, sourcePlot + 0x10000) % 5,
        })
        continue
      }

      // One tower, or two split across the longer side.
      const width = x.to - x.from,
        depth = z.to - z.from
      if (width < MIN_TOWER_SIDE_M || depth < MIN_TOWER_SIDE_M) continue
      if (
        rng.double() < fround(buildingSettings.two_building_chance * scale) &&
        Math.max(width, depth) >= SPLIT_MIN_LENGTH_M
      ) {
        if (width >= depth) {
          const mid = (x.from + x.to) / 2
          tower(x.from, z.from, mid - SPLIT_HALF_GAP_M, z.to)
          tower(mid + SPLIT_HALF_GAP_M, z.from, x.to, z.to)
        } else {
          const mid = (z.from + z.to) / 2
          tower(x.from, z.from, x.to, mid - SPLIT_HALF_GAP_M)
          tower(x.from, mid + SPLIT_HALF_GAP_M, x.to, z.to)
        }
      } else tower(x.from, z.from, x.to, z.to)
    }

  // Street furniture stays out of the water and below motorways.
  const street = decorate ? streetFurniture(i, j) : undefined
  if (street) {
    const dry = ({ x, z }: { x: number; z: number }) =>
      !touchesChannel(x, z) && ceiling(corridor, x, z, x, z) > worldgen.street_lights.light_height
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
