// The founding east-west expressway viaduct, its piers and the street-level
// collision fixtures of each chunk: market stalls, lamp posts, bridge trusses
// and the elevated rail line.

import { Box3, Vector3 as V } from 'three'

import { streetElevation } from './street-elevation.ts'
import {
  marketBase,
  marketDepth,
  marketLayout,
  marketRow,
  lampPoint,
  type Market,
} from './market-terrace.ts'
export { marketLayout, cord, type Market } from './market-terrace.ts'
import type { generate } from './buildings.ts'
import { worldgen, skycraft, scenery, roadTraffic } from './config.ts'
import { bridgeStyle, bridgeSide, railRuns, portals, type BridgeParts } from './bridges.ts'
import { railX, lineAt, railSpan } from './rail.ts'
import { chunkSize, nearestRoad, nextRoad, type Road } from './roads.ts'
import { lakeFor, lakeRails, bridgeFloor } from './lakes.ts'
import { spaces } from './places.ts'
import { lampHead } from './street.ts'
import { laneHalf, approachClearance } from './street-plan.ts'
import { deckProfile } from './terrain.ts'
import { banksAt, pairAt, crossingHalf, touchesChannel } from './waterways.ts'

const { motorway, roads } = worldgen

type Cell = ReturnType<typeof generate>

/** Plinth overhang in metres. Keeps the full plinth inside the kerb and the building side clear. */
const plinthLip = 0.18

/** Radius in metres of a pier including its plinth. */
export const pierBase = motorway.pier_radius_m + plinthLip

/** Distance in metres from the avenue centre to each pier of a portal frame. */
export const pierOffset = roads.major_width / 2 + roads.curb_width + pierBase

/** Half length in metres of a bus stop: the five-metre canopy plus tactile strips either side. */
export const stopHalf = 4.1

/** Height in metres of the curved crown that carries the deck on each portal pier. */
export const crownDepth = 8

/**
 * Centre in metres of the bus bay between cross roads `a` and `b`, or
 * Infinity when the block is too short for a bay.
 */
export function bayCentre(a: Road, b: Road) {
  const direction = Math.sign(b.position - a.position)
  if (
    Math.abs(b.position - a.position) - a.half - b.half - 2 * approachClearance <
    roadTraffic.minimum_bay_length
  )
    return Infinity
  return (a.position + b.position + direction * (a.half - b.half)) / 2
}

/** Whether a portal frame at coordinate `along` clears both the junctions and the bus stops. */
export function portalFits(along: number) {
  const road = nearestRoad(along)
  // Clear of the junction and its sidewalks (NaN-safe, so written positively).
  if (!(Math.abs(along - road.position) > road.half + roads.sidewalk_width + pierBase)) return false
  // Clear of the bus bay on the block towards `along`.
  const neighbour = nearestRoad(nextRoad(road.position, Math.sign(along - road.position)))
  return Math.abs(along - bayCentre(road, neighbour)) > stopHalf + pierBase + roads.curb_width
}

/** Throw if the motorway envelope, traffic spacing or streaming distance is invalid. */
export function validateMotorway(settings = motorway, gap = roadTraffic.motorway_gap_m) {
  const [narrow, wide] = settings.width_m
  if (!(
    roads.minor_spacing >= 40 &&
    Number.isFinite(settings.barrier_m + settings.market_min_m) &&
    settings.barrier_m < 5 &&
    settings.rise_m >= 0 &&
    settings.bend_m >= 0 &&
    settings.wave_m >= chunkSize * 3 &&
    // Keep the steepest grade below 8%.
    (settings.rise_m * Math.PI) / settings.wave_m < 0.08 &&
    settings.deck_m >= 1 &&
    settings.barrier_m > 0 &&
    narrow >= 2 * (laneHalf + 0.44) &&
    wide >= narrow &&
    wide / 2 + settings.bend_m <
      roads.major_width / 2 + roads.curb_width + settings.pier_radius_m + plinthLip + 1 &&
    settings.pier_radius_m > 0.5 &&
    2 * (settings.pier_radius_m + plinthLip) + roads.curb_width + 2 <= roads.sidewalk_width &&
    // Drifters and the rail line pass beneath the crown; commuters fly above the deck.
    settings.height_m - settings.rise_m - settings.deck_m - crownDepth >
      Math.max(
        scenery.blocks.rail_height + skycraft.drifter.altitude_min,
        skycraft.drifter.altitude_max,
      ) +
        3 &&
    settings.height_m + settings.rise_m + 5 < skycraft.commuter.altitude_min &&
    settings.market_min_m >= 32 &&
    scenery.motorway.market_visibility_m > 0 &&
    gap > roadTraffic.fleet.van[0] + roadTraffic.gap &&
    Number.isFinite(gap + roadTraffic.motorway_speed_mps + settings.wave_m) &&
    roadTraffic.motorway_speed_mps > 0 &&
    scenery.motorway.visibility_m > 0 &&
    scenery.motorway.visibility_m < (worldgen.chunks.load_radius - 1) * chunkSize &&
    scenery.motorway.market_visibility_m <= scenery.motorway.visibility_m
  ))
    throw RangeError('Invalid motorway envelope, traffic spacing or streaming distance')
}

validateMotorway()

/**
 * Cross-section of the founding expressway at world `x`: deck centre and
 * surface height in metres, and its half width. The profile is absolute, so
 * geometry, collision and vehicles agree across chunk edges.
 */
export function expresswaySection(x: number) {
  const angle = (x * 2 * Math.PI) / motorway.wave_m
  const [narrow, wide] = motorway.width_m
  return {
    x,
    z: motorway.bend_m * Math.sin(angle),
    y: motorway.height_m + motorway.rise_m * Math.sin(angle * 0.5),
    half: (narrow + wide + (wide - narrow) * Math.cos(angle)) / 4,
  }
}

/**
 * X coordinates in metres of the portal frames owned by chunk column `i`:
 * one per minor-street block, away from junctions, bus stops and canals.
 */
export function supports(i: number) {
  const out: number[] = []
  const interval = roads.minor_spacing
  for (
    let x = (Math.ceil((i * chunkSize) / interval - 0.5) + 0.5) * interval;
    x < (i + 1) * chunkSize;
    x += interval
  ) {
    // Try mid-block, then an eighth of a block either side, within the owning chunk.
    for (const candidate of [x, x - interval / 8, x + interval / 8]) {
      if (
        Math.floor(candidate / chunkSize) !== i ||
        !portalFits(candidate) ||
        touchesChannel(candidate - 2, -pierOffset - 2, candidate + 2, pierOffset + 2)
      )
        continue
      out.push(candidate)
      break
    }
  }
  return out
}

/** Whether an empty plot spanning [x, X] by [z, Z] metres is large enough for a market. */
export function marketLot(x: number, z: number, X: number, Z: number) {
  return Math.min(X - x, Z - z) >= motorway.market_min_m
}

/** The paired stall rows on every market-sized empty plot of a cell. */
export function markets(cell: Cell) {
  const out: Market[] = []
  for (const plot of cell.empty ?? []) {
    const [x, z, X, Z] = cell.plots[plot]
    const planned = cell.civicSpaces?.get(cell.plots[plot])
    if (planned !== undefined && spaces[planned] !== 'Lantern market') continue
    if (!marketLot(x, z, X, Z) || lakeFor(cell, cell.plots[plot])) continue
    // Paired rows face inwards. The original pickup aisle and the four
    // sidewalks remain clear, even at the smallest permitted courtyard.
    for (const side of [-1, 1])
      out.push(
        marketRow(
          (x + X) / 2 + side * marketLayout.row,
          (Z + z) / 2 + side * marketLayout.stagger,
          side,
        ),
      )
  }
  return out
}

/** A static collision box. `grade` marks drivable deck surfaces handled by the suspension. */
export type Contact = { box: Box3; id?: string; grade?: boolean }

/** A collision box centred at (x, y, z) with width, height and depth (w, h, d) in metres. */
export function boxContact(
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  grade = false,
): Contact {
  return {
    box: new Box3(new V(x - w / 2, y - h / 2, z - d / 2), new V(x + w / 2, y + h / 2, z + d / 2)),
    grade,
  }
}

/** Collision boxes for a market stall row, matching the model in src/render/viaduct.ts. */
function marketSolids(out: Contact[], m: Market) {
  const { x, z, side, levels } = m
  const opposite =
    side < 0 ? marketRow(x + marketLayout.row * 2, z + marketLayout.stagger * 2, 1) : undefined
  if (!m.stepped)
    out.push(
      boxContact(x + side * 0.17, 1.72, z, 3.69, 3.44, 14.16),
      boxContact(x - side * 0.68, 3.8, z, 5.32, 0.76, 14.2),
    )
  for (const k of [-1, 0, 1]) {
    const middle = z + k * marketLayout.pitch
    const contact = (x: number, y: number, z: number, w: number, h: number, d: number) => {
      const shift = levels[k + 1] - streetElevation(x, z)
      return boxContact(x, y + shift, z, w, h, d)
    }
    if (m.stepped)
      out.push(
        contact(
          x + side * 0.17,
          1.72 - marketDepth / 2,
          middle,
          3.69,
          3.44 + marketDepth,
          marketLayout.pitch,
        ),
        contact(x - side * 0.68, 3.8, middle, 5.32, 0.76, marketLayout.pitch),
      )
    if (opposite)
      for (let n = 0; n < 12; n++) {
        const p = lampPoint(m, opposite, k, n + 0.5)
        p.y -= streetElevation(p.x, p.z)
        out.push(boxContact(p.x, p.y - 0.12, p.z, 1.24, 0.43, 0.88))
      }
    out.push(
      contact(x - side * marketLayout.counter, 0.78, z + k * marketLayout.pitch, 0.95, 1.56, 4.45),
    )
    for (const a of [-1, 1]) {
      if (m.stepped) {
        const width = worldgen.market_terraces.stair_width_m
        const length = (marketLayout.pitch - width) / 2 - 0.09
        out.push(
          contact(
            x - (side * (marketLayout.landing + 2.7)) / 2,
            marketBase + 0.43,
            middle + a * (marketLayout.pitch / 2 - 0.14),
            marketLayout.landing - 2.7,
            0.94,
            0.095,
          ),
        )
        out.push(
          contact(
            x - side * (marketLayout.landing - 0.09),
            marketBase + 0.43,
            middle + a * (width / 2 + length / 2),
            0.095,
            0.94,
            length,
          ),
        )
      }
      out.push(
        contact(x - side * 2.7, 1.78, z + k * marketLayout.pitch + a * 2.17, 0.22, 3.56, 0.22),
      )
      out.push(
        contact(x - side * 2.74, 2.91, z + k * marketLayout.pitch + a * 1.68, 0.46, 0.9, 0.46),
      )
      out.push(
        contact(x - side * 3.15, 0.46, z + k * marketLayout.pitch + a * 0.82, 0.56, 0.92, 0.56),
      )
    }
  }
}

/** Collision boxes for a street lamp: arm, head, pole and base. */
function lampSolids(out: Contact[], p: { x: number; z: number }) {
  const height = worldgen.street_lights.light_height
  const end = lampHead(p.x, p.z)
  const dx = Math.abs(end.x - p.x),
    dz = Math.abs(end.z - p.z)
  out.push(
    boxContact((p.x + end.x) / 2, height, (p.z + end.z) / 2, dx + 0.22, 0.46, dz + 0.22),
    boxContact(end.x, height + 0.15, end.z, dx ? 1.54 : 0.77, 0.45, dz ? 1.54 : 0.77),
  )
  out.push(
    boxContact(p.x, height / 2, p.z, 0.32, height, 0.32),
    boxContact(p.x, 0.8, p.z, 0.72, 1.6, 0.72),
  )
}

/** Collision boxes for the elevated rail line through a cell: trackbed, portal beams and legs. */
export function railSolids(out: Contact[], cell: Pick<Cell, 'i' | 'j'>) {
  const x0 = cell.i * chunkSize,
    z0 = cell.j * chunkSize,
    rail = lineAt(x0 + chunkSize / 2),
    height = scenery.blocks.rail_height
  // Written positively so a cell without grid coordinates (NaN) adds nothing.
  if (!(rail >= x0 && rail < x0 + chunkSize)) return
  // Chord bounds share endpoints across signed chunk boundaries.
  const steps = Math.ceil(chunkSize / (railSpan / 8)),
    step = chunkSize / steps
  let a = railX(rail, z0)
  for (let i = 0; i < steps; i++) {
    const b = railX(rail, z0 + (i + 1) * step)
    out.push(
      boxContact(
        (a + b) / 2,
        height - 0.8,
        z0 + (i + 0.5) * step,
        4.55 + Math.abs(b - a),
        1.6,
        step,
      ),
    )
    a = b
  }
  const edge = roads.major_width / 2 + 0.45
  for (let z = z0; z < z0 + chunkSize; z += railSpan) {
    const cross = nearestRoad(z)
    if (Math.abs(z - cross.position) < cross.half + 1) continue
    out.push(boxContact(rail, height - 2.05, z, 2 * edge + 0.72, 0.9, 1.4))
    for (const a of [-1, 1])
      out.push(boxContact(rail + a * edge, (height - 2.5) / 2, z, 0.65, height - 2.5, 1))
  }
}

/** Planted pocket gardens fit across the narrow end of a vacant lot.
 * Keep both pavements, the central pickup and its approaches open.
 */
export function* pocketGardens(cell: Cell) {
  for (const index of cell.empty ?? []) {
    const [x, z, X, Z] = cell.plots[index]
    const short = Math.min(X - x, Z - z)
    const long = Math.max(X - x, Z - z)
    const setback = roads.sidewalk_width
    const inset = setback + 2
    // 7.5 m deck across the lot plus a 25 cm margin either side.
    if (
      short >= worldgen.buildings.square_min_span ||
      short < 2 * setback + 8 ||
      long / 2 < inset + 1.59 + 3 ||
      marketLot(x, z, X, Z)
    )
      continue
    const across = X - x > Z - z
    yield { x: across ? x + inset : (x + X) / 2, z: across ? (z + Z) / 2 : z + inset, across }
  }
}

/** All street-level collision fixtures of a cell, in a fixed order. */
export function fixtures(cell: Cell) {
  const out: Contact[] = []
  for (const n of cell.empty ?? []) {
    const lake = lakeFor(cell, cell.plots[n])
    if (!lake) continue
    const { north, south, spans, halfWidth } = lakeRails(lake)
    const length = (south - north) / spans
    for (const side of [-1, 1])
      for (let i = 0; i < spans; i++) {
        const x = lake.x + side * halfWidth,
          z = north + (i + 0.5) * length
        out.push(boxContact(x, bridgeFloor(lake, x, z) - 0.1, z, 0.125, 2, length))
      }
    for (const p of lake.seats) {
      out.push(
        boxContact(p.x, p.y + 0.23, p.z, 0.6, 0.46, 2.52),
        boxContact(p.x, p.y + 2.7, p.z, 2.14, 0.16, 3.86),
      )
      for (const side of [-1, 1])
        out.push(
          boxContact(
            p.x + Math.sign(p.x - lake.x) * 0.47,
            p.y + 1.35,
            p.z + side * 1.52,
            0.13,
            2.7,
            0.13,
          ),
        )
    }
  }
  for (const market of markets(cell)) marketSolids(out, market)
  for (const { x, z, across } of pocketGardens(cell)) {
    const ground = roads.road_height + roads.curb_height
    // Local right and forward axes rotate together with the garden model.
    const add = (u: number, v: number, y: number, w: number, d: number, h: number) =>
      out.push(
        boxContact(
          x + (across ? v : u),
          ground + y,
          z + (across ? -u : v),
          across ? d : w,
          h,
          across ? w : d,
        ),
      )
    for (const s of [-1, 1]) {
      add(s * 3, 0, 0.53, 1.18, 3, 0.94)
      add(s * 2.28, -1.31, 1.53, 0.1, 0.1, 2.9)
      add(s * 2.28, -0.63, 2.89, 0.12, 1.62, 0.12)
    }
    add(0, -0.55, 0.62, 3.22, 0.78, 1.12)
    add(0, -1.47, 0.74, 7.3, 0.05, 0.73)
    add(0, -1.3, 2.97, 5.15, 0.15, 0.15)
  }
  for (const lamp of cell.street?.lamps ?? []) lampSolids(out, lamp)
  out.push(...bridgeSolids(cell))
  railSolids(out, cell)
  return out
}

/** Collision boxes for the expressway deck, barriers and portal piers in chunk column `i`. */
export function spans(i: number) {
  const out: Contact[] = []
  // One metre contact slices bound the chord error to a few centimetres.
  for (let k = 0; k < chunkSize; k++) {
    const { x, y, z, half } = expresswaySection(i * chunkSize + k + 0.5)
    out.push(boxContact(x, y - motorway.deck_m / 2, z, 1, motorway.deck_m, 2 * half, true))
    for (const side of [-1, 1])
      out.push(boxContact(x, y - motorway.deck_m - 0.25, z + side * half * 0.62, 1, 0.56, 0.95))
    for (const side of [-1, 1])
      out.push(
        boxContact(
          x,
          y + motorway.barrier_m / 2,
          z + side * (half - 0.22),
          1,
          motorway.barrier_m,
          0.44,
        ),
      )
  }

  for (const x of supports(i)) {
    const { y, z } = expresswaySection(x),
      top = y - motorway.deck_m
    for (const side of [-1, 1]) {
      const foot = side * pierOffset
      const columnHeight = top - crownDepth
      out.push(
        boxContact(
          x,
          columnHeight / 2,
          foot,
          2 * motorway.pier_radius_m,
          columnHeight,
          2 * motorway.pier_radius_m,
        ),
      )
      out.push(boxContact(x, 0.85, foot, 2 * pierBase, 1.7, 2 * pierBase))
      // The crown curves quadratically from the pier towards the deck edge.
      for (let j = 0; j < crownDepth; j++) {
        const a = (j + 0.5) / crownDepth
        const end = foot + (z + side * 3 - foot) * a * a
        out.push(
          boxContact(
            x,
            columnHeight + j + 0.5,
            (foot + end) / 2,
            2.1,
            1,
            Math.abs(end - foot) + 1.65,
          ),
        )
      }
    }
    out.push(boxContact(x, top - 0.7, 0, 2.35, 1.4, pierOffset * 2 + 2))
  }
  return out
}

/**
 * Visit every expressway car within `range` metres of `x` at time `time`
 * seconds. Both directions use the same clock as surface traffic, with no
 * random draws or pool recycling, so cars stay put when the player reverses
 * across a seam. Yaw and pitch are in radians.
 */
export function motorwayCars(
  x: number,
  range: number,
  time: number,
  visit: (p: V, yaw: number, pitch: number, kind: 'van' | 'coupe', id: number) => void,
) {
  const gap = roadTraffic.motorway_gap_m
  for (const direction of [-1, 1]) {
    const phase = direction * (time * roadTraffic.motorway_speed_mps + gap * 0.23)
    // Each direction keeps to its own side of the centre line.
    const laneZ = (p: ReturnType<typeof expresswaySection>) => p.z - direction * p.half * 0.45
    for (let i = Math.ceil((x - range - phase) / gap); i <= (x + range - phase) / gap; i++) {
      const a = expresswaySection(i * gap + phase),
        b = expresswaySection(a.x + direction)
      visit(
        new V(a.x, a.y, laneZ(a)),
        Math.atan2(direction, laneZ(b) - laneZ(a)),
        Math.atan(a.y - b.y),
        i % 4 === 0 ? 'van' : 'coupe',
        i,
      )
    }
  }
}

/** Bridge contacts per generated cell, computed once. */
const structures = new WeakMap<Cell, Contact[]>()

/**
 * Collision boxes for the canal bridge members in a cell. Reuses the actual
 * truss members and subdivides inclined ones to preserve openings rather
 * than blocking the whole area between their endpoints.
 */
export function bridgeSolids(cell: Cell) {
  const known = structures.get(cell)
  if (known) return known
  const result: Contact[] = []
  bridgeContacts(result, cell.i * chunkSize, cell.j * chunkSize)
  structures.set(cell, result)
  return result
}

/** Rail heights and thicknesses in metres above the deck: kerb, mid rail and handrail. */
const bridgeRails: [number, number][] = [
  [0.23, 0.46],
  [0.73, 0.11],
  [1.15, 0.17],
]

/** Append bridge boxes for the chunk whose minimum corner is (x, z). */
function bridgeContacts(out: Contact[], x: number, z: number) {
  const half = crossingHalf - 0.28
  const avenue = Math.round((x + chunkSize / 2) / roads.major_spacing),
    axis = avenue * roads.major_spacing
  if (
    axis + half + 1 < x ||
    axis - half - 1 > x + chunkSize ||
    !touchesChannel(x, z, x + chunkSize, z + chunkSize)
  )
    return

  // Keep only boxes that reach into this chunk.
  const put = (p: V, size: V) => {
    if (
      p.x + size.x / 2 < x ||
      p.x - size.x / 2 > x + chunkSize ||
      p.z + size.z / 2 < z ||
      p.z - size.z / 2 > z + chunkSize
    )
      return
    out.push(boxContact(p.x, p.y, p.z, size.x, size.y, size.z))
  }
  const pieces: BridgeParts = {
    put,
    link(a, b, thickness) {
      const delta = b.clone().sub(a)
      const steps = Math.max(
        1,
        Math.ceil(Math.min(Math.abs(delta.y), Math.hypot(delta.x, delta.z))),
      )
      const size = new V(Math.abs(delta.x), Math.abs(delta.y), Math.abs(delta.z))
        .divideScalar(steps)
        .addScalar(thickness)
      for (let j = 0; j < steps; j++) put(new V().lerpVectors(a, b, (j + 0.5) / steps), size)
    },
  }

  for (let id = pairAt(z); id <= pairAt(z + chunkSize) + 1; id++) {
    const style = bridgeStyle(id, avenue),
      deck = deckProfile(id, avenue)
    if (style === 'suspension') portals(pieces, id, axis, half)
    for (const a of [-1, 1]) {
      const px = axis + a * half
      const { low, high } = deck ?? banksAt(id, px)
      if (high < z || low > z + chunkSize) continue
      bridgeSide(pieces, style, px, low, high, deck)
      for (const [start, end] of railRuns(low, high, style, deck).runs) {
        for (const [height, thickness] of bridgeRails) {
          const point = (u: number) =>
            new V(px, roads.road_height + height + (deck?.height(u) ?? 0), u)
          pieces.link(point(start), point(end), thickness, 'steel')
        }
      }
    }
  }
}
