// Ground contact for imported street furniture. Asset coordinates are in effect-space metres.
import { Box3, Matrix4, Quaternion, Vector3, type BufferGeometry } from 'three'
import { streetElevation } from '../core/street-elevation.ts'
import { footing } from './footing.ts'

/** Bearing area of the bottom ten centimetres of an upright asset, excluding overhanging roofs. */
export function propBase(geometry: BufferGeometry) {
  const bounds = new Box3(),
    point = new Vector3()
  const p = geometry.attributes.position
  for (let i = 0; i < p.count; i++) {
    point.fromBufferAttribute(p, i)
    if (point.y <= 0.1) bounds.expandByPoint(point)
  }
  return bounds
}

/** Raise an upright fixed prop onto a slab covering its rotated feet. Returns the rise in metres. */
export function standOnSlab(matrix: Matrix4, base: Box3, scale: number) {
  const bounds = base.clone()
  bounds.min.multiplyScalar(scale)
  bounds.max.multiplyScalar(scale)
  bounds.applyMatrix4(matrix)
  const { min, max } = bounds
  const { high } = footing((min.x + max.x) / 2, (min.z + max.z) / 2, max.x - min.x, max.z - min.z)
  const a = matrix.elements
  const lift = high - streetElevation(a[12], a[14])
  a[13] += lift
  return lift
}

const up = new Vector3(0, 1, 0),
  normal = new Vector3(),
  tilt = new Matrix4(),
  rotation = new Quaternion()
const point = new Vector3()

/** Turn a loose pile as a single rigid object. Seat its lowest transformed contact on the actual triangles. */
export function restOnPaving(matrix: Matrix4, geometry: BufferGeometry, scale: number) {
  const a = matrix.elements,
    x = a[12],
    y = a[13],
    z = a[14]
  const h = streetElevation(x, z)
  const box = geometry.boundingBox!
  const span = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) * scale
  const r = span / 2
  normal
    .set(
      streetElevation(x - r, z) - streetElevation(x + r, z),
      span,
      streetElevation(x, z - r) - streetElevation(x, z + r),
    )
    .normalize()
  tilt.makeRotationFromQuaternion(rotation.setFromUnitVectors(up, normal))
  matrix.premultiply(tilt).setPosition(x, 0, z)
  let rise = -Infinity
  const p = geometry.attributes.position
  for (let i = 0; i < p.count; i++) {
    point.fromBufferAttribute(p, i).multiplyScalar(scale).applyMatrix4(matrix)
    rise = Math.max(rise, streetElevation(point.x, point.z) - point.y)
  }
  a[13] = y + rise - h
}
