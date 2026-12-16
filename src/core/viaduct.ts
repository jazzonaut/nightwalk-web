import { banksAt, pairAt, crossingHalf, touchesChannel } from './waterways.ts'
import { bridgeStyle, bridgeSide, railRuns, portals, type BridgeParts } from './crossings.ts'
import { deckProfile } from './terrain.ts'
import { laneHalf, approachClearance } from './streetPlan.ts'
import { lampHead } from './street.ts'
import { lineAt, railSpan } from './rail.ts'
import { Box3, Vector3 as V } from 'three'
import { worldgen, skycraft, scenery, roadTraffic as traffic } from './config.ts'
import { chunkSize, nearestRoad, nextRoad, type Road } from './roads.ts'
import type { generate } from './buildings.ts'
const { motorway: m, roads } = worldgen
// Keep the full plinth inside the kerb and leave the building side clear.
const plinthLip = 0.18
export const pierBase = m.pier_radius_m + plinthLip
export const pierOffset = roads.major_width / 2 + roads.curb_width + pierBase
// Include the tactile strips either side of the five-metre platform canopy.
export const stopHalf = 4.1
export function bayCentre(a: Road, b: Road) {
  const dir = Math.sign(b.position - a.position)
  if (
    Math.abs(b.position - a.position) - a.half - b.half - 2 * approachClearance <
    traffic.minimum_bay_length
  )
    return Infinity
  return (a.position + b.position + dir * (a.half - b.half)) / 2
}
export function portalFits(along: number) {
  const road = nearestRoad(along)
  return (
    Math.abs(along - road.position) > road.half + roads.sidewalk_width + pierBase &&
    Math.abs(
      along -
        bayCentre(road, nearestRoad(nextRoad(road.position, Math.sign(along - road.position)))),
    ) >
      stopHalf + pierBase + roads.curb_width
  )
}
export const crownDepth = 8
export function validateMotorway(c = m, gap = traffic.motorway_gap_m) {
  const [narrow, wide] = c.width_m
  if (!(
    roads.minor_spacing >= 40 &&
    Number.isFinite(c.barrier_m + c.market_min_m) &&
    c.barrier_m < 5 &&
    c.rise_m >= 0 &&
    c.bend_m >= 0 &&
    c.wave_m >= chunkSize * 3 &&
    (c.rise_m * Math.PI) / c.wave_m < 0.08 &&
    c.deck_m >= 1 &&
    c.barrier_m > 0 &&
    narrow >= 2 * (laneHalf + 0.44) &&
    wide >= narrow &&
    wide / 2 + c.bend_m <
      roads.major_width / 2 + roads.curb_width + c.pier_radius_m + plinthLip + 1 &&
    c.pier_radius_m > 0.5 &&
    2 * (c.pier_radius_m + plinthLip) + roads.curb_width + 2 <= roads.sidewalk_width &&
    c.height_m - c.rise_m - c.deck_m - crownDepth >
      Math.max(
        scenery.blocks.rail_height + skycraft.drifter.altitude_min,
        skycraft.drifter.altitude_max,
      ) +
        3 &&
    c.height_m + c.rise_m + 5 < skycraft.commuter.altitude_min &&
    c.market_min_m >= 32 &&
    scenery.motorway.market_visibility_m > 0 &&
    gap > traffic.fleet.van[0] + traffic.gap &&
    Number.isFinite(gap + traffic.motorway_speed_mps + c.wave_m) &&
    traffic.motorway_speed_mps > 0 &&
    scenery.motorway.visibility_m > 0 &&
    scenery.motorway.visibility_m < (worldgen.chunks.load_radius - 1) * chunkSize &&
    scenery.motorway.market_visibility_m <= scenery.motorway.visibility_m
  ))
    throw RangeError('Invalid motorway envelope, traffic spacing or streaming distance')
}
validateMotorway()
// The founding east-west avenue carries the expressway. Its profile is
// absolute, so geometry, collision and vehicles agree across chunk edges.
export function section(x: number) {
  const a = (x * 2 * Math.PI) / m.wave_m
  return {
    x,
    z: m.bend_m * Math.sin(a),
    y: m.height_m + m.rise_m * Math.sin(a * 0.5),
    half: (m.width_m[0] + m.width_m[1] + (m.width_m[1] - m.width_m[0]) * Math.cos(a)) / 4,
  }
}
export function supports(i: number) {
  const out: number[] = []
  // One portal per minor-street block, away from turning lanes.
  const interval = roads.minor_spacing
  for (
    let x = (Math.ceil((i * chunkSize) / interval - 0.5) + 0.5) * interval;
    x < (i + 1) * chunkSize;
    x += interval
  ) {
    // Try either side of the stop within the same owning chunk.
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
export type Market = { x: number; z: number; side: number }
type Cell = ReturnType<typeof generate>
export function marketLot(x: number, z: number, X: number, Z: number) {
  return Math.min(X - x, Z - z) >= m.market_min_m
}
export function markets(cell: Cell) {
  const out: Market[] = []
  for (const k of cell.empty ?? []) {
    const [x, z, X, Z] = cell.plots[k]
    if (!marketLot(x, z, X, Z)) continue
    // Paired rows face inwards. The original pickup aisle and the four
    // sidewalks remain clear, even at the smallest permitted courtyard.
    for (const side of [-1, 1])
      out.push({ x: (x + X) / 2 + side * 7.5, z: (Z + z) / 2 + side * 4.7, side })
  }
  return out
}
// Stagger the opposing counters so the diagonal from the junction
// to the centre pickup stays open. Carry the festoons between both eaves.
export function cord(x: number, z: number, k: number, n: number) {
  return new V(x + 0.42 + n * 1.18, 4.98 - (0.095 * n * (12 - n)) / 3, z + k * 5.6 + (n * 9.4) / 12)
}
export type Contact = { box: Box3; id?: string; grade?: boolean }
export function solid(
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
export function fixtures(cell: Cell) {
  const out: Contact[] = []
  for (const { x, z, side } of markets(cell)) {
    out.push(
      solid(x + side * 0.17, 1.72, z, 3.69, 3.44, 14.16),
      solid(x - side * 0.68, 3.8, z, 5.32, 0.76, 14.2),
    )
    for (const k of [-1, 0, 1]) {
      if (side < 0)
        for (let n = 0; n < 12; n++) {
          const p = cord(x, z, k, n + 0.5)
          out.push(solid(p.x, p.y - 0.12, p.z, 1.24, 0.43, 0.88))
        }
      out.push(solid(x - side * 2.08, 0.78, z + k * 4.6, 0.95, 1.56, 4.45))
      for (const a of [-1, 1]) {
        out.push(solid(x - side * 2.7, 1.78, z + k * 4.6 + a * 2.17, 0.22, 3.56, 0.22))
        out.push(solid(x - side * 2.74, 2.91, z + k * 4.6 + a * 1.68, 0.46, 0.9, 0.46))
        out.push(solid(x - side * 3.15, 0.46, z + k * 4.6 + a * 0.82, 0.56, 0.92, 0.56))
      }
    }
  }
  for (const p of cell.street?.lamps ?? []) {
    const h = worldgen.street_lights.light_height
    const end = lampHead(p.x, p.z)
    const dx = Math.abs(end.x - p.x),
      dz = Math.abs(end.z - p.z)
    out.push(
      solid((p.x + end.x) / 2, h, (p.z + end.z) / 2, dx + 0.22, 0.46, dz + 0.22),
      solid(end.x, h + 0.15, end.z, dx ? 1.54 : 0.77, 0.45, dz ? 1.54 : 0.77),
    )
    out.push(solid(p.x, h / 2, p.z, 0.32, h, 0.32), solid(p.x, 0.8, p.z, 0.72, 1.6, 0.72))
  }
  out.push(...bridgeSolids(cell))
  const x0 = cell.i * chunkSize,
    z0 = cell.j * chunkSize,
    rail = lineAt(x0 + chunkSize / 2),
    h = scenery.blocks.rail_height
  if (rail >= x0 && rail < x0 + chunkSize) {
    out.push(solid(rail, h - 0.8, z0 + chunkSize / 2, 4.55, 1.6, chunkSize))
    const edge = roads.major_width / 2 + 0.45
    for (let z = z0; z < z0 + chunkSize; z += railSpan) {
      const cross = nearestRoad(z)
      if (Math.abs(z - cross.position) < cross.half + 1) continue
      out.push(solid(rail, h - 2.05, z, 2 * edge + 0.72, 0.9, 1.4))
      for (const a of [-1, 1]) out.push(solid(rail + a * edge, (h - 2.5) / 2, z, 0.65, h - 2.5, 1))
    }
  }
  return out
}
export function spans(i: number) {
  const out: Contact[] = []
  // One metre contact slices bound the chord error to a few centimetres.
  for (let k = 0; k < chunkSize; k++) {
    const { x, y, z, half } = section(i * chunkSize + k + 0.5)
    out.push(solid(x, y - m.deck_m / 2, z, 1, m.deck_m, 2 * half, true))
    for (const s of [-1, 1])
      out.push(solid(x, y - m.deck_m - 0.25, z + s * half * 0.62, 1, 0.56, 0.95))
    for (const s of [-1, 1])
      out.push(solid(x, y + m.barrier_m / 2, z + s * (half - 0.22), 1, m.barrier_m, 0.44))
  }
  for (const x of supports(i)) {
    const { y, z } = section(x),
      top = y - m.deck_m
    for (const side of [-1, 1]) {
      const foot = side * pierOffset
      out.push(
        solid(
          x,
          (top - crownDepth) / 2,
          foot,
          2 * m.pier_radius_m,
          top - crownDepth,
          2 * m.pier_radius_m,
        ),
      )
      out.push(solid(x, 0.85, foot, 2 * pierBase, 1.7, 2 * pierBase))
      for (let j = 0; j < crownDepth; j++) {
        const a = (j + 0.5) / crownDepth
        const end = foot + (z + side * 3 - foot) * a * a
        out.push(
          solid(
            x,
            top - crownDepth + j + 0.5,
            (foot + end) / 2,
            2.1,
            1,
            Math.abs(end - foot) + 1.65,
          ),
        )
      }
    }
    out.push(solid(x, top - 0.7, 0, 2.35, 1.4, pierOffset * 2 + 2))
  }
  return out
}
// Both directions use the same clock as surface traffic. No random draws
// or pool recycling, including when the player reverses across a seam.
export function motorwayCars(
  x: number,
  range: number,
  time: number,
  visit: (p: V, yaw: number, pitch: number, kind: 'van' | 'coupe', id: number) => void,
) {
  const gap = traffic.motorway_gap_m
  for (const s of [-1, 1]) {
    const phase = s * (time * traffic.motorway_speed_mps + gap * 0.23)
    for (let i = Math.ceil((x - range - phase) / gap); i <= (x + range - phase) / gap; i++) {
      const a = section(i * gap + phase),
        b = section(a.x + s)
      const z = (p: ReturnType<typeof section>) => p.z - s * p.half * 0.45
      visit(
        new V(a.x, a.y, z(a)),
        Math.atan2(s, z(b) - z(a)),
        Math.atan(a.y - b.y),
        i % 4 === 0 ? 'van' : 'coupe',
        i,
      )
    }
  }
}

// Reuse the actual truss members. Subdivide inclined members to preserve
// openings rather than blocking the whole area between their endpoints.
const structures = new WeakMap<Cell, Contact[]>()
export function bridgeSolids(cell: Cell) {
  const known = structures.get(cell)
  if (known) return known
  const result: Contact[] = []
  bridgeContacts(result, cell.i * chunkSize, cell.j * chunkSize)
  structures.set(cell, result)
  return result
}
function bridgeContacts(out: Contact[], x: number, z: number) {
  const half = crossingHalf - 0.28
  const n = Math.round((x + chunkSize / 2) / roads.major_spacing),
    axis = n * roads.major_spacing
  if (
    axis + half + 1 < x ||
    axis - half - 1 > x + chunkSize ||
    !touchesChannel(x, z, x + chunkSize, z + chunkSize)
  )
    return
  const put = (p: V, d: V) => {
    if (
      p.x + d.x / 2 < x ||
      p.x - d.x / 2 > x + chunkSize ||
      p.z + d.z / 2 < z ||
      p.z - d.z / 2 > z + chunkSize
    )
      return
    out.push(solid(p.x, p.y, p.z, d.x, d.y, d.z))
  }
  const pieces: BridgeParts = {
    put,
    link(a, b, w) {
      const delta = b.clone().sub(a)
      const steps = Math.max(
        1,
        Math.ceil(Math.min(Math.abs(delta.y), Math.hypot(delta.x, delta.z))),
      )
      const size = new V(Math.abs(delta.x), Math.abs(delta.y), Math.abs(delta.z))
        .divideScalar(steps)
        .addScalar(w)
      for (let j = 0; j < steps; j++) put(new V().lerpVectors(a, b, (j + 0.5) / steps), size)
    },
  }
  for (let id = pairAt(z); id <= pairAt(z + chunkSize) + 1; id++) {
    const style = bridgeStyle(id, n),
      deck = deckProfile(id, n)
    if (style === 'suspension') portals(pieces, id, axis, half)
    for (const a of [-1, 1]) {
      const px = axis + a * half
      const { low, high } = deck ?? banksAt(id, px)
      if (high < z || low > z + chunkSize) continue
      bridgeSide(pieces, style, px, low, high, deck)
      for (const [start, end] of railRuns(low, high, style, deck).runs) {
        for (const [h, w] of [
          [0.23, 0.46],
          [0.73, 0.11],
          [1.15, 0.17],
        ]) {
          const point = (u: number) => new V(px, roads.road_height + h + (deck?.height(u) ?? 0), u)
          pieces.link(point(start), point(end), w, 'steel')
        }
      }
    }
  }
}
