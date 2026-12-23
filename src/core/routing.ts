// Cable geometry, picking and obstruction tests.

import { Line3, Ray, Vector3 } from 'three'

import { tools } from './config.ts'
import type { World } from './world.ts'

/** Number of points sampled along a zipline cable, including both anchors. */
const CABLE_POINTS = 25

/** Largest sag per metre of horizontal span, and the lowest a cable may hang, in metres. */
const CABLE_SAG_PER_METRE = 0.12
const CABLE_MIN_HEIGHT_M = 0.1

/** Offset in metres along each anchor normal so cable tests do not hit their own wall. */
const ANCHOR_CLEARANCE_M = 0.1

/** Tolerance in metres between a cable segment's end and the nearest hit. */
const CABLE_HIT_TOLERANCE_M = 0.05

/** Closest point on the segment `line` to `p`, as a new vector. */
export const closest = (line: Line3, p: Vector3) => line.closestPointToPoint(p, true, new Vector3())

/**
 * Shortest distance from a finite sight line (ray clipped at `range` metres) to a cable or
 * beam segment. Writes the closest point on the segment to `point`.
 */
export function sightDistance(ray: Ray, range: number, segment: Line3, point: Vector3) {
  const onRay = new Vector3()
  const distanceSq = ray.distanceSqToSegment(segment.start, segment.end, onRay, point)
  if (onRay.distanceToSquared(ray.origin) <= range * range) return Math.sqrt(distanceSq)
  ray.at(range, onRay)
  segment.closestPointToPoint(onRay, true, point)
  return onRay.distanceTo(point)
}

/**
 * Samples a sagging zipline between anchors `a` and `b`. Sag is parabolic, limited by the
 * configured sag, the horizontal span and both anchor heights, and never dips below 0.1 m.
 */
export function cable(a: Vector3, b: Vector3) {
  const line = new Line3(a, b)
  const lastIndex = CABLE_POINTS - 1
  return Array.from({ length: CABLE_POINTS }, (_, i) => {
    const t = i / lastIndex,
      p = line.at(t, new Vector3())
    if (t === 0 || t === 1) return p
    const horizontal = Math.hypot(a.x - b.x, a.z - b.z)
    p.y = Math.max(
      CABLE_MIN_HEIGHT_M,
      p.y -
        4 *
          t *
          (1 - t) *
          Math.min(tools.zipline.cable_sag, horizontal * CABLE_SAG_PER_METRE, a.y, b.y),
    )
    return p
  })
}

/**
 * Whether anything blocks a cable `path`. The end segments start just off their anchor
 * surfaces along the given normals.
 */
export function blocked(world: World, path: Vector3[], startNormal?: Vector3, endNormal?: Vector3) {
  for (let i = 1; i < path.length; i++) {
    let a = path[i - 1],
      b = path[i]
    if (i === 1 && startNormal) a = a.clone().addScaledVector(startNormal, ANCHOR_CLEARANCE_M)
    if (i === path.length - 1 && endNormal)
      b = b.clone().addScaledVector(endNormal, ANCHOR_CLEARANCE_M)
    if (
      world.hit(a, b.clone().sub(a).normalize(), a.distanceTo(b)).distanceTo(b) >
      CABLE_HIT_TOLERANCE_M
    )
      return true
  }
  return false
}
