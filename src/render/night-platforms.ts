// Express platforms, suspended timetable signs and pier markers.
import { scenery, worldgen } from '../core/config.ts'
import { lineAt, boulevardSpacing, trainSpacing } from '../core/rail.ts'
import { railLanding, stationCenter, type Landing } from '../core/night-lines.ts'
import { type StreetKit, concrete, iron, teal, amber, wood, V } from './street-kit.ts'

/** Suspended line sign above the street entrance, clear of pedestrians. */
export function entrance(k: StreetKit, stop: Landing) {
  const { y, z } = stop.p
  const rail = stop.line === 'R03'
  // Leave the original Night Line canopy sign visible from the quay.
  const x = stop.p.x + (rail ? 0 : 3.3)
  const tint = rail ? teal : amber
  for (const side of [-1, 1]) {
    const post = x + side * 1.53
    k.cylinder(post, y + 1.81, z, 0.11, 3.62, iron)
    k.cylinder(post, y + 0.26, z, 0.22, 0.52, concrete)
    k.cylinder(post, y + 0.54, z, 0.24, 0.05, tint)
    k.cylinder(post, y + 1.76, z, 0.17, 0.08, iron)
    k.bar(new V(post, y + 2.89, z), new V(post - side * 0.66, y + 3.87, z), 0.09, iron)
    k.cylinder(post, y + 2.38, z, 0.125, 0.91, tint)
  }
  k.box(x, y + 3.4, z, 3.38, 0.94, 0.14, iron)
  for (const side of [-1, 1])
    k.box(x, y + 3.4, z + side * 0.08, 3.19, 0.8, 0.03, tint, rail ? 36 : 37)
  k.box(x, y + 3.91, z, 3.68, 0.1, 1.82, rail ? iron : wood)
  // Trim the roof on both approaches, with a bank of recessed canopy lamps.
  for (const side of [-1, 1]) {
    k.box(x, y + 3.83, z + side * 0.84, 3.68, 0.11, 0.12, iron)
    k.box(x, y + 3.79, z + side * 0.91, 3.18, 0.035, 0.03, tint)
    for (const offset of [-1, 0, 1])
      k.box(x + offset, y + 3.84, z + side * 0.46, 0.65, 0.04, 0.11, amber)
  }
  for (let i = -4; i <= 4; i++) k.box(x + i * 0.41, y + 3.98, z, 0.044, 0.07, 1.83, concrete)
  // Route diagram and card reader are mounted directly on the existing post.
  const post = x + 1.53
  k.box(post, y + 1.38, z, 0.39, 0.74, 0.21, iron)
  for (const side of [-1, 1]) {
    const front = z + side * 0.115
    k.box(post, y + 1.52, front, 0.04, 0.31, 0.025, tint)
    for (let i = -1; i <= 1; i++)
      k.box(post, y + 1.52 + i * 0.14, front + side * 0.017, 0.105, 0.058, 0.025, amber)
    k.box(post, y + 1.23, front, 0.27, 0.14, 0.04, concrete)
    k.box(post, y + 1.23, front + side * 0.03, 0.15, 0.025, 0.02, tint)
  }
}

/** Platforms use the same dry street positions and train spacing as boarding. */
export function expressPlatforms(k: StreetKit, cx: number, cz: number) {
  k.range = scenery.visibility.facade_end
  const reach = k.range + worldgen.chunks.size + boulevardSpacing
  const step = 2 * boulevardSpacing
  const y = scenery.blocks.rail_height
  for (let track = lineAt(cx - reach); track <= cx + reach; track += step) {
    if (track < cx - reach) continue
    const first = Math.ceil((cz - reach - stationCenter(track, 0)) / trainSpacing())
    for (let i = first; stationCenter(track, i) <= cz + reach; i++) {
      const stop = railLanding(track, stationCenter(track, i))
      if (!stop) continue
      entrance(k, stop)
      const { x: lift, z: door } = stop.p
      const z = stop.platformZ
      const extended = z !== door
      // Stop short of the suspension tower on the outer edge of the deck.
      const x = extended ? track + worldgen.roads.major_width / 2 - 1.2 : lift
      const length = x - track - 2.2
      if (extended) concourse(k, x, lift, y, z, door, length)
      k.box(x - length / 2, y - 0.32, z, length, 0.64, 5, iron)
      k.box(track + 2.36, y + 0.015, z, 0.24, 0.03, 5, amber)
      stationFinish(k, x, y, z, length, door, lift)
      k.box(lift, (y + 3.95) / 2, door, 1.95, y - 3.95, 1.95, iron)
      for (const side of [-1, 1]) {
        if (extended && side === Math.sign(door - z)) continue
        const p = z + side * 2.48
        if (!extended) k.bar(new V(x, 4.1, p), new V(track + 3, y - 0.64, p), 0.26, iron)
        if (!extended) k.box(x, (y + 4) / 2, p, 0.22, y - 4, 0.22, teal)
        k.box(x, y + 1.62, p, 0.22, 3.24, 0.22, iron)
        k.box(track + 3, y + 1.62, p, 0.22, 3.24, 0.22, iron)
        k.box(x - length / 2, y + 1, p, length, 0.07, 0.07, teal)
        k.box(x - length / 2, y + 3.07, p, length, 0.11, 0.13, teal)
        k.box(track + 5.7, y + 2.32, p, 3.26, 0.82, 0.08, teal, 36)
      }
      k.box(x - length / 2, y + 3.28, z, length, 0.24, 5.6, iron)
      for (let j = 0; j < 6 && track + 3 + j * 1.6 < x; j++)
        k.box(track + 3 + j * 1.6, y + 3.12, z, 0.17, 0.06, 4.7, amber)
    }
  }
}

// Carry the platform back to dry pavement above the eastern bridge lane.
function concourse(
  k: StreetKit,
  outer: number,
  lift: number,
  y: number,
  z: number,
  door: number,
  length: number,
) {
  // The straight passage occupies the strip between the train's swept
  // envelope and the bridge towers. Turn outwards only over dry land.
  const width = 1.4,
    inner = outer - width,
    axis = (inner + outer) / 2
  const sign = Math.sign(door - z)
  const start = z + sign * 2.5,
    end = door - sign * 1.5
  const run = Math.abs(door - z) - 4,
    mid = (start + end) / 2
  const cross = lift + 1.5 - inner
  if (run > 0) {
    k.box(axis, y - 0.32, mid, width, 0.64, run, iron)
    k.box(axis, y + 3.28, mid, width, 0.24, run, iron)
    const bays = Math.ceil(run / 5)
    for (const edge of [inner, outer]) {
      for (const h of [0.52, 1, 3.06]) k.box(edge, y + h, mid, 0.09, 0.09, run, teal)
      for (let i = 0; i <= bays; i++)
        k.box(edge, y + 1.6, start + (sign * run * i) / bays, 0.16, 3.2, 0.16, iron)
    }
  }
  k.box(inner + cross / 2, y - 0.32, door, cross, 0.64, 3, iron)
  k.box(inner + cross / 2, y + 3.28, door, cross, 0.24, 3, iron)
  for (const h of [0.52, 1, 3.06]) {
    // Close the exposed edges, keeping both entry openings clear.
    k.box(outer, y + h, z, 0.09, 0.09, 5, teal)
    const cap = length - width
    k.box(inner - cap / 2, y + h, start, cap, 0.09, 0.09, teal)
    k.box(inner, y + h, door, 0.09, 0.09, 3, teal)
    k.box(inner + cross / 2, y + h, door + sign * 1.5, cross, 0.09, 0.09, teal)
    k.box(outer + (cross - width) / 2, y + h, end, cross - width, 0.09, 0.09, teal)
  }
}

/** Lift casing, drainage ribs, canopy vents and safety rail infill in station coordinates. */
function stationFinish(
  k: StreetKit,
  x: number,
  y: number,
  platform: number,
  length: number,
  z: number,
  lift: number,
) {
  const shaft = y - 4
  for (const side of [-1, 1]) {
    const edge = z + side * 0.99
    for (const offset of [-0.84, 0.84]) {
      k.box(lift + offset, 4 + shaft / 2, edge, 0.13, shaft, 0.14, concrete)
      k.box(lift + offset, 4 + shaft / 2, edge + side * 0.08, 0.028, shaft, 0.035, teal)
    }
    for (let i = 1; i < 7; i++) k.box(lift, 4 + (i * shaft) / 7, edge, 1.78, 0.09, 0.1, concrete)
    for (const offset of [-0.38, 0.38])
      k.box(lift + offset, y + 1.18, edge, 0.72, 2.32, 0.07, concrete)
    k.box(lift, y + 2.56, edge, 1.35, 0.065, 0.1, amber)
    if (side === Math.sign(z - platform)) continue
    const edgeZ = platform + side * 2.48
    k.box(x - length / 2, y + 0.57, edgeZ, length, 0.06, 0.05, concrete)
    for (let i = 1; i < 9; i++) k.box(x - (length * i) / 9, y + 0.5, edgeZ, 0.052, 1, 0.052, iron)
    k.box(x - length / 2, y + 3.43, platform + side * 2.73, length, 0.19, 0.15, concrete)
  }
  k.box(lift, y + 1.45, z, 1.95, 2.91, 1.95, iron)
  for (let i = 0; i < 14; i++)
    k.box(x - ((i + 0.5) * length) / 14, y + 3.42, platform, 0.07, 0.085, 5.39, concrete)
  for (const offset of [-1.7, 1.7]) {
    k.box(x - 2.1, y + 3.58, platform + offset, 1.75, 0.34, 1.12, concrete)
    for (let i = -3; i <= 3; i++)
      k.box(x - 2.1 + i * 0.2, y + 3.76, platform + offset, 0.12, 0.04, 0.88, iron)
  }
}
