// Shared low-arc zero and swept projectile tests for the rooftop rifles.
import { Box3, Ray, Vector3 } from 'three'
import { blacklist as rifle } from './config.ts'

/** Replace a nonzero sight displacement in metres with launch velocity in m/s.
 * The sight point is fixed at firing time. No target motion is inferred here.
 */
export function zeroRifle(displacement: Vector3) {
  const gravity = rifle.gravity_mps2
  const squared = displacement.lengthSq()
  // Solve |displacement + up * g*t²/2|² = speed²*t² for the shorter
  // flight. Rationalise the root to avoid cancellation at short distances.
  const b = rifle.speed_mps ** 2 - gravity * displacement.y
  const flightSquared = (2 * squared) / (b + Math.sqrt(b * b - gravity ** 2 * squared))
  displacement.y += (gravity * flightSquared) / 2
  displacement.multiplyScalar(1 / Math.sqrt(flightSquared))
}

const relative = new Ray()
const point = new Vector3()
const bounds = new Box3(
  new Vector3(-rifle.width_m / 2, 0, -rifle.depth_m / 2),
  new Vector3(rifle.width_m / 2, 0, rifle.depth_m / 2),
)

/** First contact in a moving body's frame. Values above one are beyond this step.
 * Positions and height are metres. A final partial step uses only part of the body's travel.
 */
export function sweptContact(
  origin: Vector3,
  delta: Vector3,
  before: Vector3,
  after: Vector3,
  fraction: number,
  height: number,
) {
  bounds.max.y = height
  relative.origin.subVectors(origin, before)
  relative.direction.subVectors(before, after).multiplyScalar(fraction).add(delta)
  const length = relative.direction.length()
  if (!length) return Infinity
  relative.direction.normalize()
  return relative.intersectBox(bounds, point)
    ? point.distanceTo(relative.origin) / length
    : Infinity
}
