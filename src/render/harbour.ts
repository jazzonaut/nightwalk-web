// River ferry routes: where a crossing may run, the timetable of each sailing and the
// walking path of passengers between the jetty and the boarding door.

import { MathUtils } from 'three'

import { core, worldgen, scenery } from '../core/config.ts'
import { sidewalkTop } from '../core/crosswalks.ts'
import { landform } from '../core/terrain.ts'
import { banksAt, channelKind, bankSample, waterY } from '../core/waterways.ts'

// Hull and pier dimensions in metres, measured from the waterline and midships.

/** Height of the passenger ferry's deck above the waterline. */
export const passengerDeck = 1

/** Height of the freight ferry's deck above the waterline. */
export const freightDeck = 1.02

/** Distance from midships to each boarding door along the hull. */
export const doorOffset = 2.49

/** Half the hull length of the passenger ferry. */
export const passengerHalfLength = 6.34

/** Half the hull length of the stretched freight ferry. */
export const freightHalfLength = 8.34

/** Distance from the sailing axis to the pier centreline. */
export const pierOffset = 4.25

/** Half the width of the pier deck. */
export const pierHalfWidth = 1.95

/** A ferry crossing of one river reach, perpendicular to the river. */
export type Route = {
  /** River banks measured on the pier centreline, which can differ from the sailing axis. */
  pierBanks: ReturnType<typeof banksAt>
  /** World X of the sailing axis, in metres. */
  x: number
  /** World Z of the low bank on the sailing axis, in metres. */
  low: number
  /** World Z of the high bank on the sailing axis, in metres. */
  high: number
  /** Freight ferries carry containers and no walking passengers. */
  cargo: boolean
  /** Timetable offset as a fraction of one return trip, in [0, 1). */
  phase: number
}

/** Distance from each bank to the ferry's centre when it is moored, in metres. */
export const berth = 11

/**
 * Fraction of the return cycle (`ferry_seconds`) spent moored on each side of a turnaround,
 * so each berth stop lasts twice this.
 */
const halfStop = 0.065

const bankSampleStep = worldgen.waterways.sample_step

// Route acceptance limits, in metres.
const minRiverWidth = 60
const maxBankDrift = 2
const maxReachDeviation = 4

/**
 * Returns the ferry route for the river crossing in waterway `id` at major-road cell `n`,
 * or undefined when the reach is unsuitable. Only straight, unobstructed reaches qualify:
 * the boat and the landing share a 14 m strip, and every bank knot in it is tested,
 * including the quay of the neighbouring canal.
 */
export function ferryRoute(id: number, n: number): Route | undefined {
  if (channelKind(id) !== 'river' || !landform(id, n).hill.isEmpty()) return

  const x = (n + 0.5) * worldgen.roads.major_spacing
  const { low, high } = banksAt(id, x)
  if (high - low < minRiverWidth) return

  for (const dx of [-3, 3]) {
    const nearby = banksAt(id, x + dx)
    if (nearby.low - low > maxBankDrift || high - nearby.high > maxBankDrift) return
  }

  const first = Math.floor((x - 4) / bankSampleStep)
  const last = Math.ceil((x + 10) / bankSampleStep)
  for (let i = first; i <= last; i++) {
    const shore = bankSample(id, i)
    if (
      Math.abs(shore.low - low) > maxReachDeviation ||
      Math.abs(shore.high - high) > maxReachDeviation ||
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

/** World Y of the hull origin at `time` seconds, with a gentle per-route heave. */
function hullY(route: Route, time: number) {
  return waterY + 0.05 * Math.sin(time * 1.6 + route.phase * 9)
}

/**
 * Describes the pier on one bank. The shore at the pier can differ from the shore on the
 * sailing axis, so the waiting area stays at quay height and slopes down to a level landing
 * before the door nearest the bank. Distances along the pier (`along`, `gate`, ramp ends) are
 * metres from the shore, measured towards the water.
 */
export function pierLanding(route: Route, low: boolean) {
  /** +1 when the pier extends towards +Z (from the low bank), -1 otherwise. */
  const sign = low ? 1 : -1
  const shore = low ? route.pierBanks.low : route.pierBanks.high
  const gateZ = (low ? route.low : route.high) + sign * (berth - doorOffset)
  const gate = sign * (gateZ - shore)
  const rampStart = 5.25,
    rampEnd = Math.max(rampStart + 0.25, gate - 0.65)
  /** Walking surface height at `along` metres from the shore. */
  const top = (along: number) =>
    MathUtils.lerp(
      sidewalkTop + 0.04,
      waterY + (route.cargo ? freightDeck : passengerDeck),
      MathUtils.clamp((along - rampStart) / (rampEnd - rampStart), 0, 1),
    )
  return { sign, shore, gateZ, gate, rampStart, rampEnd, top }
}

/**
 * Pose of the passenger who rides route `route` from the `low` or high jetty at `time`
 * seconds, or undefined when nobody is on that side. Each traveller crosses, waits on the
 * opposite jetty and returns on the following sailing. Absolute phases mean streaming
 * eviction never restarts the walk.
 */
export function jettyPassenger(route: Route, time: number, low: boolean) {
  if (route.cargo) return

  const cycle = scenery.blocks.ferry_seconds
  const clock = MathUtils.euclideanModulo(
    time / cycle + route.phase - (low ? 0.5 : 0) + halfStop,
    2,
  )
  if (clock > 1 + 2 * halfStop) return

  const walkingSpeed = scenery.street.walking_speed
  const age = Math.min(clock, 1 + 2 * halfStop - clock) * cycle
  // First step across the 2.5 m gap from the door, then walk along the pier.
  const crossing = Math.min(halfStop * cycle, 2.5 / walkingSpeed)
  const stepAcross = Math.min(1, age / crossing)
  const { sign, gate, gateZ, top } = pierLanding(route, low)
  const walk = gate - 3.2
  const walked = MathUtils.clamp((age - crossing) * walkingSpeed, 0, walk)
  const x = 1.38 + 2.5 * stepAcross

  // Only the step across the gap follows the boat's heave.
  const blend = MathUtils.smoothstep(x, 2.12, pierOffset - pierHalfWidth)
  const returning = clock > 0.5 + halfStop
  return {
    x: route.x + x,
    y: MathUtils.lerp(hullY(route, time) + passengerDeck, top(gate - walked), blend),
    z: gateZ - sign * walked,
    deck: 1 - stepAcross,
    yaw: walked === 0 ? Math.PI / 2 : walked < walk ? (sign === 1 ? Math.PI : 0) : Math.PI / 2,
    returning,
    travel: stepAcross * 2.5 + walked,
    moving: walked < walk,
  }
}

/**
 * Ferry state on `route` at `time` seconds: hull length, position and signed velocity in
 * metres per second, plus `speed` as a wake strength in [-1, 1].
 */
export function sailing(route: Route, time: number) {
  const cycle = scenery.blocks.ferry_seconds
  const progress = MathUtils.euclideanModulo(time / cycle + route.phase, 1)

  // Half of each berth's stop falls on either side of the turnaround.
  const leg = 0.5 - 2 * halfStop
  const u = MathUtils.clamp((Math.min(progress, 1 - progress) - halfStop) / leg, 0, 1)
  const travel = u * u * (3 - 2 * u)

  // Differentiate the eased crossing so a short or slow leg makes less foam.
  const distance = route.high - route.low - 2 * berth
  const velocityMps = ((6 * u * (1 - u) * distance) / (leg * cycle)) * (progress < 0.5 ? -1 : 1)
  const speed = MathUtils.clamp(velocityMps / core.graphics.waterways.full_wake_mps, -1, 1)
  return {
    length: 2 * (route.cargo ? freightHalfLength : passengerHalfLength),
    y: hullY(route, time),
    x: route.x,
    z: MathUtils.lerp(route.high - berth, route.low + berth, travel),
    velocityMps,
    speed,
  }
}
