// Rigid road poses for vehicles whose original model origin is at tyre contact.
import { Quaternion, Vector3 } from 'three'
import type { CourtSurface } from './court-surface.ts'
import { streetElevation } from '../core/street-elevation.ts'
import type { Kind } from '../core/motor.ts'

/** Outside contact locations along local +Z, in metres from the model origin. */
export function axlesFor(kind: Kind, length: number) {
  if (kind === 'bus') return [-2.83, 2.26]
  if (kind === 'freight') return [-length / 2 + 0.85, -length / 2 + 1.9, length / 2 - 0.95]
  return [-length * 0.32, length * 0.32]
}
const axis = new Vector3(),
  tilt = new Quaternion()
/** Rotate the complete pose about the lateral axis. Preserve suspension, steering and bridge pitch.
 * Returns the vertical correction in road-relative metres, including asymmetric axles. */
export function alignToRoad(
  p: Vector3,
  yaw: number,
  rotation: Quaternion,
  rear: number,
  front: number,
  courts?: CourtSurface,
) {
  const dx = Math.sin(yaw),
    dz = Math.cos(yaw)
  function sample(x: number, z: number) {
    const ground = streetElevation(x, z)
    return courts?.datum(x, p.y, z, ground) ?? ground
  }
  const base = sample(p.x, p.z)
  let run = 1,
    grade = 0,
    back = 0
  // Project the rigid wheelbase onto the horizontal plane at a change of grade.
  for (let i = 0; i < 3; i++) {
    back = sample(p.x + rear * run * dx, p.z + rear * run * dz) - base
    const ahead = sample(p.x + front * run * dx, p.z + front * run * dz) - base
    grade = (ahead - back) / ((front - rear) * run)
    if (!grade) break
    run = 1 / Math.hypot(1, grade)
  }
  if (grade) rotation.premultiply(tilt.setFromAxisAngle(axis.set(dz, 0, -dx), -Math.atan(grade)))
  return back - rear * grade * run
}
