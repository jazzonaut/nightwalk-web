// Ground targets for the pedestrian leg rig. The body origin follows the street once.
import { Vector3, type Quaternion } from 'three'
import { sidewalkTop } from '../core/crosswalks.ts'
import { lakeFloor, type Lake } from '../core/lakes.ts'
import { marketFloor, type Market } from '../core/market-terrace.ts'
import { streetElevation } from '../core/street-elevation.ts'

/** Walking surface under a yaw-only pedestrian. Omit for a level local floor. */
export type WalkSurface = 'street' | Market | Lake

/** Rest-mesh ankle offsets and leg length in model metres. */
export const stance = { commuter: 0.093, walker: 0.116, bone: 0.41 }

function height(surface: WalkSurface, x: number, z: number) {
  const grade = streetElevation(x, z)
  if (surface === 'street') return grade
  const floor = 'levels' in surface ? marketFloor(surface, x, z) : lakeFloor(surface, x, z)
  return grade + Math.max(0, floor - sidewalkTop)
}

/** Reusable ankle heights (x) and sideways/forward sole slopes (yz) in model space. */
export class WalkPose {
  readonly left = new Vector3()
  readonly right = new Vector3()

  /** Reach is signed horizontal travel in world metres, as in the planted-foot simulation. */
  sample(
    p: Vector3,
    q: Quaternion,
    scale: Vector3,
    reach: number,
    surface?: WalkSurface,
    halfStance = stance.walker,
  ) {
    if (!surface) {
      this.left.setScalar(0)
      this.right.setScalar(0)
      return
    }
    const fx = 2 * q.y * q.w,
      fz = 1 - 2 * q.y * q.y
    const limit = stance.bone * 1.8 * scale.z
    const stride = Math.min(limit, Math.max(-limit, reach))
    const dx = halfStance * scale.x * fz + stride * fx,
      dz = stride * fz - halfStance * scale.x * fx
    const { x, z } = p
    const base = height(surface, x, z)
    sampleFoot(this.left, surface, x - dx, z - dz, fx, fz, scale, base)
    sampleFoot(this.right, surface, x + dx, z + dz, fx, fz, scale, base)
  }
}

function sampleFoot(
  out: Vector3,
  surface: WalkSurface,
  x: number,
  z: number,
  fx: number,
  fz: number,
  scale: Vector3,
  base: number,
) {
  const rise = height(surface, x, z) - base
  // A stair riser changes the ankle target, never the angle of a tread.
  if (
    surface !== 'street' &&
    'levels' in surface &&
    surface.stepped &&
    marketFloor(surface, x, z) > sidewalkTop
  ) {
    out.set(rise / scale.y, 0, 0)
    return
  }
  // Measure the grade over this shoe, even when the other foot has crossed the crest.
  const width = 0.156,
    length = 0.3
  const r = (width * scale.x) / 2,
    forward = (length * scale.z) / 2
  const roll =
    (height(surface, x + r * fz, z - r * fx) - height(surface, x - r * fz, z + r * fx)) / width
  const pitch =
    (height(surface, x + forward * fx, z + forward * fz) -
      height(surface, x - forward * fx, z - forward * fz)) /
    length
  out.set(rise, roll, pitch).multiplyScalar(1 / scale.y)
}
