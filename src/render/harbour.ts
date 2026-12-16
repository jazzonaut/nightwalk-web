import { MathUtils } from 'three'
import { core, worldgen, scenery } from '../core/config.ts'
import { banksAt, channelKind, bankSample } from '../core/waterways.ts'
import { landform } from '../core/terrain.ts'

export type Route = { x: number; low: number; high: number; cargo: boolean; phase: number }
const step = worldgen.waterways.sample_step
// Only use straight, unobstructed reaches. The boat and the landing
// share a 14 m strip. Test every knot, including the neighbouring canal.
export function harbour(id: number, n: number): Route | undefined {
  if (channelKind(id) !== 'river' || !landform(id, n).hill.isEmpty()) return
  const x = (n + 0.5) * worldgen.roads.major_spacing
  const { low, high } = banksAt(id, x)
  if (high - low < 60) return
  for (const dx of [-3, 3]) {
    const b = banksAt(id, x + dx)
    if (b.low - low > 2 || high - b.high > 2) return
  }
  for (let i = Math.floor((x - 4) / step); i <= Math.ceil((x + 10) / step); i++) {
    const shore = bankSample(id, i)
    if (
      Math.abs(shore.low - low) > 4 ||
      Math.abs(shore.high - high) > 4 ||
      bankSample(id + 1, i).low - shore.high < worldgen.waterways.quay_width * 2
    )
      return
  }
  return {
    x,
    low,
    high,
    cargo: (n + id) % 3 !== 0,
    phase: MathUtils.euclideanModulo(n * 0.37 + id * 0.61, 1),
  }
}
export const berth = 11
export function sailing(route: Route, t: number) {
  const cycle = scenery.blocks.ferry_seconds
  const p = MathUtils.euclideanModulo(t / cycle + route.phase, 1)
  // Half of each berth's stop falls on either side of the turnaround.
  const halfStop = 0.065,
    leg = 0.5 - 2 * halfStop
  const u = MathUtils.clamp((Math.min(p, 1 - p) - halfStop) / leg, 0, 1)
  const travel = u * u * (3 - 2 * u)
  // Differentiate the eased crossing so a short or slow leg makes less foam.
  const distance = route.high - route.low - 2 * berth
  const velocityMps = ((6 * u * (1 - u) * distance) / (leg * cycle)) * (p < 0.5 ? -1 : 1)
  const speed = MathUtils.clamp(velocityMps / core.graphics.waterways.full_wake_mps, -1, 1)
  return {
    length: route.cargo ? 14 : 10,
    x: route.x,
    z: MathUtils.lerp(route.high - berth, route.low + berth, travel),
    velocityMps,
    speed,
  }
}
