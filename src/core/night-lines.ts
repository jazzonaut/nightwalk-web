// Passenger access for the elevated line and passenger ferries. Both follow the city clock.
import { Vector3 as V } from 'three'
import { scenery, roadTraffic, worldgen } from './config.ts'
import { sidewalkTop } from './crosswalks.ts'
import { berth, ferryRoute, pierOffset, sailing, type Route } from './harbour.ts'
import {
  carriageX,
  trainDwell,
  lineAt,
  linePhase,
  railSpan,
  stationOffset,
  trainProgress,
  trainSpacing,
  carriageLength,
  carriageCount,
} from './rail.ts'
import { nearestRoad } from './roads.ts'
import { pairAt, touchesChannel } from './waterways.ts'

/** A street entrance, with position in metres and train centre or mooring information. */
export type Landing =
  | { p: V; line: 'R03'; track: number; center: number; platformZ: number }
  | { p: V; line: 'F01'; route: Route; low: boolean }

/** Train centre at rest on track x in metres for signed station index i. */
export function stationCenter(x: number, i: number) {
  return x * linePhase + stationOffset + i * trainSpacing()
}

/** Find dry pavement beside a carriage, extending to a bank within the same interval in regional cities. */
export function railLanding(
  track: number,
  center: number,
  spacing = trainSpacing(),
): Extract<Landing, { line: 'R03' }> | undefined {
  const x = track + (worldgen.roads.major_width + worldgen.roads.sidewalk_width) / 2
  // An extended concourse must stay inside its own station interval.
  const end = (carriageCount - 1) / 2
  const step = worldgen.roads.sidewalk_width / 2
  const reach = Math.min(worldgen.roads.major_spacing, (spacing - carriageLength) / 2)
  // Sample at half a pavement width beyond the end carriage. Bound work
  // even when editing scenery with unusually short train intervals.
  const extra = step > 0 ? Math.max(0, Math.floor((reach - end * carriageLength) / step)) : 0
  const limit = end + extra
  for (let i = 0; i <= 2 * limit; i++) {
    const index = Math.ceil(i / 2)
    const offset = Math.min(index, end) * carriageLength + Math.max(0, index - end) * step
    const z = center + (i % 2 ? -offset : offset)
    const road = nearestRoad(z)
    if (
      Math.abs(road.position - z) < road.half + 3 ||
      Math.abs(z - Math.round(z / railSpan) * railSpan) < 2.4 ||
      touchesChannel(x - 2, z - 2, x + 2, z + 2)
    )
      continue
    const platformZ = i < carriageCount ? z : center + Math.sign(z - center) * end * carriageLength
    return { p: new V(x, sidewalkTop, z), line: 'R03', track, center, platformZ }
  }
}

/** The shore end of a passenger pier, within the dry quay. */
export function ferryLanding(route: Route, low: boolean): Landing {
  return {
    line: 'F01',
    route,
    low,
    p: new V(
      route.x + pierOffset,
      sidewalkTop,
      low ? route.pierBanks.low - 1 : route.pierBanks.high + 1,
    ),
  }
}

/** Cache the local stop search until the player leaves its search area. */
export class NightLines {
  private anchor = new V(Infinity, 0, 0)
  private landings: Landing[] = []
  private spacing = 0
  guide?: Landing
  queued?: Landing

  /** Scan adjacent service corridors only on a guide request. */
  find(p: V, line: Landing['line']) {
    let best: Landing | undefined
    let distance = Infinity
    const consider = (stop?: Landing) => {
      if (stop && stop.p.distanceToSquared(p) < distance) {
        best = stop
        distance = stop.p.distanceToSquared(p)
      }
    }
    const block = worldgen.roads.major_spacing
    if (line === 'R03') {
      const x = lineAt(p.x)
      for (const track of [x, x - block * 2, x + block * 2]) {
        const i = Math.round((p.z - stationCenter(track, 0)) / trainSpacing())
        for (let n = i - 2; n <= i + 2; n++) consider(railLanding(track, stationCenter(track, n)))
      }
    } else {
      const id = pairAt(p.z),
        i = Math.floor(p.x / block)
      for (let n = i - 6; n <= i + 6; n++)
        for (let j = id - 2; j <= id + 2; j += 2) {
          const route = ferryRoute(j, n)
          if (route && !route.cargo)
            for (const low of [true, false]) consider(ferryLanding(route, low))
        }
    }
    return best
  }

  ride?: { from: Landing; to: Landing; progress: number }

  nearby(p: V) {
    const radius = roadTraffic.platform_radius
    const spacing = trainSpacing()
    if (this.anchor.distanceToSquared(p) > radius ** 2 || spacing !== this.spacing) {
      this.anchor.copy(p)
      this.spacing = spacing
      this.landings.length = 0
      const track = lineAt(p.x)
      const i = Math.round((p.z - stationCenter(track, 0)) / spacing)
      if (Math.abs(track + worldgen.roads.major_width / 2 - p.x) < radius * 3) {
        const stop = railLanding(track, stationCenter(track, i))
        if (stop) this.landings.push(stop)
      }
      const n = Math.floor(p.x / worldgen.roads.major_spacing)
      if (Math.abs((n + 0.5) * worldgen.roads.major_spacing + pierOffset - p.x) < radius * 2) {
        const id = pairAt(p.z)
        for (let j = id - 2; j <= id + 2; j += 2) {
          const route = ferryRoute(j, n)
          if (route && !route.cargo)
            this.landings.push(ferryLanding(route, true), ferryLanding(route, false))
        }
      }
    }
    return this.landings.find((stop) => stop.p.distanceToSquared(p) < radius ** 2)
  }

  /** Wait until a real vehicle is moored. Skip flooded rail stops and bound the search. */
  board(time: number) {
    const from = this.queued
    if (!from) return
    if (from.line === 'F01') {
      const { route, low } = from
      const boat = sailing(route, time)
      if (Math.abs(boat.z - (low ? route.low + berth : route.high - berth)) > 0.000001) return
      this.ride = { from, to: ferryLanding(route, !low), progress: 0 }
    } else {
      const interval = scenery.blocks.train_interval
      const dwell = trainDwell()
      if ((time + dwell / 2) % interval >= dwell) return
      for (let hop = 1; hop <= 8; hop++) {
        const to = railLanding(from.track, from.center + hop * trainSpacing())
        if (to) {
          this.ride = { from, to, progress: trainProgress(time) }
          break
        }
      }
    }
    this.queued = undefined
    return this.ride
  }

  /** Follow the observation deck and return the street landing once the vehicle arrives. */
  advance(p: V, time: number) {
    if (!this.ride) return
    const { from, to, progress } = this.ride
    if (from.line === 'R03' && to.line === 'R03') {
      const z = from.center + trainProgress(time) - progress
      if (z < to.center - 0.00001) {
        p.set(carriageX(from.track, z), scenery.blocks.rail_height + 3.18, z)
        return
      }
    } else if (from.line === 'F01') {
      const { route, low } = from
      const boat = sailing(route, time)
      if (Math.abs(boat.z - (low ? route.high - berth : route.low + berth)) > 0.00001) {
        p.set(boat.x, boat.y + 3.28, boat.z + (low ? 3 : -3))
        return
      }
    }
    p.copy(to.p)
    this.ride = undefined
    return to
  }
}
