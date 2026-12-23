// Low-arc zero for the city rifle.
import { Vector3 } from 'three'
import { cityCombat as rifle } from './config.ts'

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
