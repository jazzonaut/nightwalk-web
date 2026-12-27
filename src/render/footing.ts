// Bearing elevations for rigid fittings on the triangulated street surface.
import { streetStep, streetElevation } from '../core/street-elevation.ts'

/** Minimum and maximum absolute street heights under a rectangular footprint, in metres.
 * Extrema lie at corners, grid vertices or intersections with the diagonal x+z = k*step. */
export function footing(x: number, z: number, width: number, depth: number) {
  const left = x - width / 2,
    right = x + width / 2,
    near = z - depth / 2,
    far = z + depth / 2
  let low = Infinity,
    high = -Infinity
  function sample(u: number, v: number) {
    const h = streetElevation(u, v)
    low = Math.min(low, h)
    high = Math.max(high, h)
  }
  for (const u of [left, right]) {
    sample(u, near)
    sample(u, far)
    for (let k = Math.ceil((u + near) / streetStep); k * streetStep < u + far; k++)
      sample(u, k * streetStep - u)
  }
  for (const v of [near, far]) {
    for (let k = Math.ceil((left + v) / streetStep); k * streetStep < right + v; k++)
      sample(k * streetStep - v, v)
  }
  for (let u = Math.ceil(left / streetStep) * streetStep; u < right; u += streetStep) {
    sample(u, near)
    sample(u, far)
    for (let v = Math.ceil(near / streetStep) * streetStep; v < far; v += streetStep) sample(u, v)
  }
  for (let v = Math.ceil(near / streetStep) * streetStep; v < far; v += streetStep) {
    sample(left, v)
    sample(right, v)
  }
  return { low, high }
}
