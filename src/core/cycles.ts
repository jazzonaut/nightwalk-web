import { MathUtils } from 'three'
import { scenery, roadTraffic, worldgen } from './config.ts'
import { localLinks, laneHalf } from './streetPlan.ts'
import { roadsBetween } from './roads.ts'
import { touchesChannel } from './waterways.ts'
import { hash, fraction } from './seed.ts'
import { validateCrowd } from './footTraffic.ts'

export type CycleLink = {
  start: number
  end: number
  axis: number
  across: boolean
  avenue: boolean
}
export function* cycleLinks(x: number, z: number, radius: number): Generator<CycleLink> {
  for (const link of localLinks(x, z, radius)) if (!link.span) yield { ...link, avenue: false }
  // The north–south avenues have a wide footway on each side. Stay on
  // dry blocks and turn back before the zebra stripes and junctions.
  const r = worldgen.roads
  const rows = roadsBetween(z - radius - r.major_spacing, z + radius + r.major_spacing)
  for (const col of roadsBetween(x - radius, x + radius)) {
    if (col.half !== r.major_width / 2) continue
    for (let i = 1; i < rows.length; i++) {
      const start = rows[i - 1].position + rows[i - 1].half,
        end = rows[i].position - rows[i].half
      if (start > z + radius || end < z - radius) continue
      for (const sign of [-1, 1]) {
        const axis = col.position + sign * (laneHalf + r.bridge_footway_width)
        if (!touchesChannel(axis - 1, start, axis + 1, end))
          yield { start, end, axis, across: false, avenue: true }
      }
    }
  }
}

// Each rider owns a fixed slot on a stadium-shaped loop. Both sides
// have the same speed so a late stream cannot cause an overtake.
export function* cycles(link: CycleLink, time: number) {
  const { axis, start, end, across, avenue } = link
  const { cyclist_density: density, cycle_spacing_m: spacing } = scenery.street
  validateCrowd()
  const radius = 0.64,
    arc = Math.PI * radius
  const inset = avenue ? 6 : 3,
    straight = end - start - 2 * inset
  if (straight <= 0) return
  const half = straight + arc,
    length = 2 * half
  const seed = hash(axis * 2, start * 2, +across, worldgen.seed)
  const riders = Math.round((straight * density) / spacing)
  const robot = !avenue && fraction(seed, 72) < 0.5
  const count = riders + Number(robot)
  const lap = roadTraffic.cycle_seconds * Math.max(1, straight / worldgen.roads.minor_spacing)
  const phase = time / lap + (axis + start) / (Math.PI * 2)
  for (let i = 0; i < count; i++) {
    const travel = (phase + i / count) * length + straight / 2
    const s = MathUtils.euclideanModulo(travel, length)
    const u = s % half
    const a = Math.max(0, u - straight) / radius
    const sign = s < half ? 1 : -1
    const along =
      (start + end) / 2 + sign * (Math.min(u, straight) - straight / 2 + radius * Math.sin(a))
    const lateral = axis + sign * radius * Math.cos(a)
    const yaw = (across ? Math.PI / 2 + a : -a) + (sign < 0 ? Math.PI : 0)
    yield {
      x: across ? along : lateral,
      z: across ? lateral : along,
      yaw,
      travel,
      variant: fraction(seed, i),
      robot: i === riders,
    }
  }
}
