import { MathUtils } from 'three'
import { core, worldgen, scenery } from '../core/config.ts'
import { sidewalkTop } from '../core/crosswalks.ts'
import { banksAt, channelKind, bankSample, waterY } from '../core/waterways.ts'
import { landform } from '../core/terrain.ts'

// Metres in the hull model, measured from the waterline and midships.
export const passengerDeck = 1,
  freightDeck = 1.02,
  doorOffset = 2.49
export const passengerHalfLength = 6.34,
  freightHalfLength = 8.34
export const pierOffset = 4.25,
  pierHalfWidth = 1.95
export type Route = {
  pierBanks: ReturnType<typeof banksAt>
  x: number
  low: number
  high: number
  cargo: boolean
  phase: number
}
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
    pierBanks: banksAt(id, x + pierOffset),
    cargo: (n + id) % 3 !== 0,
    phase: MathUtils.euclideanModulo(n * 0.37 + id * 0.61, 1),
  }
}
export const berth = 11
const halfStop = 0.065
function hullY(route: Route, time: number) {
  return waterY + 0.05 * Math.sin(time * 1.6 + route.phase * 9)
}
// The shore at the pier can differ from the shore on the sailing axis.
// Keep the waiting area at quay height and slope down to a level landing
// before the door nearest the bank.
export function landing(route: Route, low: boolean) {
  const sign = low ? 1 : -1
  const shore = low ? route.pierBanks.low : route.pierBanks.high
  const gateZ = (low ? route.low : route.high) + sign * (berth - doorOffset)
  const gate = sign * (gateZ - shore)
  const rampStart = 5.25,
    rampEnd = Math.max(rampStart + 0.25, gate - 0.65)
  const top = (along: number) =>
    MathUtils.lerp(
      sidewalkTop + 0.04,
      waterY + (route.cargo ? freightDeck : passengerDeck),
      MathUtils.clamp((along - rampStart) / (rampEnd - rampStart), 0, 1),
    )
  return { sign, shore, gateZ, gate, rampStart, rampEnd, top }
}
// Each traveller crosses, waits on the opposite jetty and returns on
// the following sailing. Use absolute phases so eviction never restarts it.
export function jetty(route: Route, time: number, low: boolean) {
  if (route.cargo) return
  const cycle = scenery.blocks.ferry_seconds
  const clock = MathUtils.euclideanModulo(
    time / cycle + route.phase - (low ? 0.5 : 0) + halfStop,
    2,
  )
  if (clock > 1 + 2 * halfStop) return
  const age = Math.min(clock, 1 + 2 * halfStop - clock) * cycle
  const crossing = Math.min(halfStop * cycle, 2.5 / scenery.street.walking_speed)
  const a = Math.min(1, age / crossing)
  const { sign, gate, gateZ, top } = landing(route, low)
  const walk = gate - 3.2
  const b = MathUtils.clamp((age - crossing) * scenery.street.walking_speed, 0, walk)
  const x = 1.38 + 2.5 * a
  // Only the step across the gap follows the boat's heave.
  const blend = MathUtils.smoothstep(x, 2.12, pierOffset - pierHalfWidth)
  const returning = clock > 0.5 + halfStop
  return {
    x: route.x + x,
    y: MathUtils.lerp(hullY(route, time) + passengerDeck, top(gate - b), blend),
    z: gateZ - sign * b,
    deck: 1 - a,
    yaw: b === 0 ? Math.PI / 2 : b < walk ? (sign === 1 ? Math.PI : 0) : Math.PI / 2,
    returning,
    travel: a * 2.5 + b,
    moving: b < walk,
  }
}
export function sailing(route: Route, t: number) {
  const cycle = scenery.blocks.ferry_seconds
  const p = MathUtils.euclideanModulo(t / cycle + route.phase, 1)
  // Half of each berth's stop falls on either side of the turnaround.
  const leg = 0.5 - 2 * halfStop
  const u = MathUtils.clamp((Math.min(p, 1 - p) - halfStop) / leg, 0, 1)
  const travel = u * u * (3 - 2 * u)
  // Differentiate the eased crossing so a short or slow leg makes less foam.
  const distance = route.high - route.low - 2 * berth
  const velocityMps = ((6 * u * (1 - u) * distance) / (leg * cycle)) * (p < 0.5 ? -1 : 1)
  const speed = MathUtils.clamp(velocityMps / core.graphics.waterways.full_wake_mps, -1, 1)
  return {
    length: 2 * (route.cargo ? freightHalfLength : passengerHalfLength),
    y: hullY(route, t),
    x: route.x,
    z: MathUtils.lerp(route.high - berth, route.low + berth, travel),
    velocityMps,
    speed,
  }
}
