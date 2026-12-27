// Seeded tower construction, roof collectibles and scenery for whole street blocks.

import { Box3, Vector3 } from 'three'

import { influence } from './clusters.ts'
import { assignIndigo, type IndigoPlan } from './indigo-tower.ts'
import { worldgen } from './config.ts'
import { shapeTower, carveGallery, balconyReach } from './massing.ts'
import { ceiling, motorwayCell } from './motorways.ts'
import { towerNeons, type Neon } from './neon.ts'
import { chunkSize } from './roads.ts'
import { parkPlot, plotPlans } from './regional-plan.ts'
import { ridgeSiteAt, valleyView } from './uplands.ts'
import { centreSpace, type BlockUse } from './neighbourhoods.ts'
import { marketLot, pierBase } from './viaduct.ts'
import { fraction, hash, Rng } from './seed.ts'
import { streetFurniture } from './street.ts'
import { touchesChannel } from './waterways.ts'

const buildingSettings = worldgen.buildings,
  clusterOrigin = buildingSettings.clusters.origin,
  fround = Math.fround

/** Smallest building footprint side and lowest motorway clearance for a tower, in metres. */
const MIN_TOWER_SIDE_M = 4

/** Lowest motorway clearance in metres above an empty plot that still gets a park site. */
const MIN_PARK_CLEARANCE_M = 6

/** Minimum roof room height in metres. */
const MIN_ROOF_ROOM_M = 2

/**
 * One box of a building. Stepped towers have several sections sharing an `id`, lowest first;
 * a `roof` section is a rooftop room. `lit` and `neon` are window and sign density weights.
 * `panels` are the tower's large signs, shared by all its sections.
 */
export type Block = {
  /** Shared by all fitted tiers of an Indigo Tower. */
  indigo?: IndigoPlan
  /** Shared regional street-block assignment, optional on synthetic geometry. */
  landUse?: BlockUse
  /** Recessed residential floors beneath a returning upper wing. */
  gallery?: boolean
  /** Outward X normal of a podium wall carrying station supports. */
  stationFace?: -1 | 1
  id: string
  box: Box3
  seed: number
  roof: boolean
  lit: number
  neon: number
  panels?: Neon[]
}

/** Collectible site at a roof or park in world metres. */
export type Site = { id: string; p: Vector3; shape: number }

/** A buildable plot: [minX, minZ, maxX, maxZ] in metres. */
type Plot = [number, number, number, number]

/**
 * Generate the parcels owned by signed chunk (i,j). Court siting omits the
 * final fit, which trims upper floors and returns a roof limit in metres.
 * `decorate` adds neon and street furniture, which never affect the geometry stream.
 */
export function planBuildings(
  i: number,
  j: number,
  decorate = false,
  massing = buildingSettings.massing.enabled,
  fit?: (blocks: Block[], first: number) => number,
) {
  const chunkSeed = hash(worldgen.seed, i, j)
  let plotSeed = chunkSeed,
    rng = new Rng(chunkSeed),
    address = ''
  const neons: Neon[] = []
  const blocks: Block[] = [],
    sites: Site[] = [],
    plots: Plot[] = [],
    empty: number[] = []
  const corridor = motorwayCell(i, j)
  const civicSpaces = new Map<Plot, number>()
  let overhead = corridor
  let landUse: BlockUse | undefined
  let index = 0

  /** Builds one tower on the rectangle left..right by front..back and records its site. */
  function tower(left: number, front: number, right: number, back: number) {
    const first = blocks.length
    // Sample the original parcel before cutting it so the draws for subsequent
    // towers and the motorway's original exclusion decision stay unchanged.
    const {
      height: factor,
      scale,
      originWeight,
    } = influence((left + right) / 2, (front + back) / 2)
    const limit = ceiling(overhead, left, front, right, back)
    if (limit >= MIN_TOWER_SIDE_M && overhead.length) {
      const pad = pierBase + worldgen.planner.alley_m + balconyReach
      for (const { a, b, pier, portal } of overhead) {
        if (!pier || portal) continue
        const px = (a.p.x + b.p.x) / 2,
          pz = (a.p.z + b.p.z) / 2
        if (px + pad <= left || px - pad >= right || pz + pad <= front || pz - pad >= back) continue
        // At a corner take the cut that retains the most frontage area.
        const west = px < (left + right) / 2,
          north = pz < (front + back) / 2
        const w = west ? right - px - pad : px - pad - left,
          d = north ? back - pz - pad : pz - pad - front
        if (
          w >= MIN_TOWER_SIDE_M &&
          (d < MIN_TOWER_SIDE_M || w * (back - front) >= d * (right - left))
        ) {
          if (west) left = px + pad
          else right = px - pad
        } else if (d >= MIN_TOWER_SIDE_M) {
          if (north) front = pz + pad
          else back = pz - pad
        }
      }
    }
    const x = (left + right) / 2,
      z = (front + back) / 2
    let width = right - left,
      depth = back - front
    const height = fround(
      rng.range(buildingSettings.min_height, buildingSettings.max_height) * factor,
    )
    const seed = rng.int(),
      id = [i, j, address + index++].join('/')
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
      blocks.push({ box, id, seed, roof, lit, neon, landUse })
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
            // Regional crowns may not project into an adjacent parcel or passage.
            centreX = Math.max(left + width / 2, Math.min(right - width / 2, centreX))
            centreZ = Math.max(front + depth / 2, Math.min(back - depth / 2, centreZ))
          }
        }
        section(heights[k])
      }
    } else section(height)

    // Keep parcel edges fixed while shaping the tower.
    let roomHeight = 2 + 7 * fraction(seed, 4)
    const roomScaleX = 0.5 + 0.5 * fraction(seed, 2),
      roomScaleZ = 0.5 + 0.5 * fraction(seed, 3)
    // The street podium is part of the slope foundation even in bare plans.
    const land = ridgeSiteAt(x, z)
    const foundation =
      land &&
      left >= land.bounds.min.x &&
      right <= land.bounds.max.x &&
      front >= land.bounds.min.z &&
      back <= land.bounds.max.z
    const outlook = valleyView(x, z)
    if (massing || foundation || outlook) {
      const ceilings = blocks.slice(first).map((block) => block.box.max.y)
      const oldTop = y,
        oldX = centreX,
        oldZ = centreZ,
        oldWidth = width,
        oldDepth = depth
      const limit = shapeTower(blocks, first)
      const roofLimit = Math.min(limit, fit?.(blocks, first) ?? Infinity)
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

    if (massing || foundation || outlook) carveGallery(blocks, first)

    // Keep street entrances in the undercroft. Set back the homes above them
    // and step their roofs with the ridge, preserving parcel ownership and IDs.
    if (
      foundation &&
      !blocks[first].stationFace &&
      (outlook || y < land.profile(centreX, centreZ) + worldgen.facades.floor_height)
    ) {
      const count = blocks.length - first
      const { house_width_m, clearance_m } = worldgen.uplands
      const stories = 1 + Math.floor(fraction(seed, 71) * 3)
      const storey = worldgen.facades.floor_height
      const base = blocks[first].box
      const cx = (base.min.x + base.max.x) / 2,
        cz = (base.min.z + base.max.z) / 2
      const half = Math.min(house_width_m, base.max.x - base.min.x, base.max.z - base.min.z) / 2
      const shoulder = land.profile(cx, cz)
      const top = Math.max(shoulder + stories * storey, clearance_m + (count - 1) * storey)
      for (let k = 0; k < count; k++) {
        const block = blocks[first + k]
        const { min, max } = block.box
        if (k) {
          min.set(cx - half, blocks[first + k - 1].box.max.y, cz - half)
          max.set(cx + half, clearance_m + ((top - clearance_m) * k) / (count - 1), cz + half)
        } else max.y = count === 1 ? top : clearance_m
      }
      const crown = blocks.at(-1)!.box
      centreX = (crown.max.x + crown.min.x) / 2
      centreZ = (crown.max.z + crown.min.z) / 2
      width = crown.max.x - crown.min.x
      depth = crown.max.z - crown.min.z
      y = crown.max.y
    }

    // Step down the outer shoulder towards the water. Keep all sections, entrances,
    // station supports and transport reservations on their original footprints.
    if (outlook && !land && !blocks[first].stationFace) {
      const floors = worldgen.buildings.massing.podium_floors + Math.floor(fraction(seed, 72) * 4)
      const cap = Math.max(floors, blocks.length - first) * worldgen.facades.floor_height
      if (y > cap) {
        const scale = cap / y
        for (let k = first; k < blocks.length; k++) {
          const box = blocks[k].box
          box.min.y *= scale
          box.max.y *= scale
        }
        y = blocks.at(-1)!.box.max.y
      }
    }

    const hasRoom =
      roomHeight >= MIN_ROOF_ROOM_M && fraction(seed, 1) < worldgen.facades.rooftop_feature_chance
    // Choose only after all transit clearances and roof reservations have been resolved.
    if (massing && !hasRoom) assignIndigo(blocks, first)
    if (decorate && !blocks[first].indigo) {
      const sections = blocks.slice(first)
      const base = sections[0]
      const face = base.stationFace
      const signs = towerNeons(plotSeed, sections, y).filter(
        (sign) =>
          !face || sign.angle !== (face * Math.PI) / 2 || sign.y - sign.h / 2 >= base.box.max.y,
      )
      const panels = signs.filter(
        (sign) =>
          sign.kind === 'Billboard' || sign.kind === 'KanjiSign' || sign.kind === 'LargeSign',
      )
      for (const tower of sections) tower.panels = panels
      neons.push(...signs)
    }
    if (hasRoom) {
      width *= roomScaleX
      depth *= roomScaleZ
      section(roomHeight, true)
    }
    sites.push({
      id,
      p: new Vector3(centreX, y, centreZ),
      shape: hash(plotSeed, index - 1) % 5,
    })
  }

  // Walk the plots between roads, in source order.
  for (const { x, z, land, regional } of plotPlans(i, j)) {
    const plot = plots.length
    landUse = regional.landUse
    plotSeed = regional.seed
    rng = new Rng(plotSeed)
    address = regional.address + '/'
    index = 0
    // Query every intersecting motorway cell, but emit deck contacts only in their owner.
    overhead = corridor.slice()
    for (let u = Math.floor(x.min / chunkSize); u <= Math.floor(x.max / chunkSize); u++)
      for (let v = Math.floor(z.min / chunkSize); v <= Math.floor(z.max / chunkSize); v++)
        if (u !== i || v !== j) overhead.push(...motorwayCell(u, v))
    plots.push([x.min, land.min, x.max, land.max])
    const center = new Vector3((x.min + x.max) / 2, 0, (z.min + z.max) / 2)

    // Draw even for a square to preserve the seeded tower stream.
    const parkRoll = rng.double()
    if (landUse?.use === 'square' || parkPlot(center.x, center.z, parkRoll)) {
      center.z = (land.min + land.max) / 2
      if (ceiling(overhead, x.min, land.min, x.max, land.max) < MIN_PARK_CLEARANCE_M) continue
      empty.push(plot)
      if (landUse?.use === 'square' && landUse.centre)
        civicSpaces.set(plots[plot], centreSpace(landUse.centre, marketLot(...plots[plot])))
      sites.push({
        id: [i, j, address + 'park'].join('/'),
        p: center,
        shape: hash(plotSeed, 0x10000) % 5,
      })
      continue
    }

    for (const parcel of regional.parcels)
      tower(parcel.left, parcel.front, parcel.right, parcel.back)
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
    civicSpaces,
    sites,
  }
}
