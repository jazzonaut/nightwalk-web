/**
 * Pooled instanced meshes and helpers that upload only the live prefix of
 * an instance buffer. Most dynamic props in the city draw through these.
 */

import * as T from 'three'

const V = T.Vector3

// Scratch objects for building instance transforms.
const up = new V(0, 1, 0)
const identity = new T.Quaternion()
const transform = new T.Matrix4()
const direction = new V()
const midpoint = new V()
const dimensions = new V()
const turn = new T.Quaternion()

/**
 * An instanced mesh refilled from zero each frame with `put`, `putMatrix`
 * or `link`, then uploaded with `flush`. Instances past `capacity` are
 * dropped silently. Opacity below 1 makes the default material transparent.
 */
export class Batch extends T.InstancedMesh {
  constructor(
    scene: T.Scene,
    geometry: T.BufferGeometry,
    opacity = 1,
    capacity = 4096,
    material?: T.Material,
  ) {
    super(
      geometry,
      material ??
        new T.MeshBasicMaterial({
          transparent: opacity < 1,
          opacity,
          depthWrite: opacity === 1,
          side: T.DoubleSide,
        }),
      capacity,
    )
    this.frustumCulled = false
    this.count = 0
    scene.add(this)
  }

  /** Append an instance at `p` with the given scale, colour and rotation. */
  put(p: T.Vector3, scale: T.Vector3, color: T.Color, rotation = identity) {
    this.putMatrix(transform.compose(p, rotation, scale), color)
  }

  /** Append an instance with a ready-made transform. */
  putMatrix(matrix: T.Matrix4, color: T.Color) {
    if (this.count >= this.instanceMatrix.count) return
    this.setMatrixAt(this.count, matrix)
    this.setColorAt(this.count++, color)
  }

  /** Stretch the geometry's local Y axis from `a` to `b`, scaled by `thickness` on X and Z. */
  link(a: T.Vector3, b: T.Vector3, thickness: number, color: T.Color) {
    const delta = direction.subVectors(b, a)
    this.put(
      midpoint.lerpVectors(a, b, 0.5),
      dimensions.set(thickness, delta.length(), thickness),
      color,
      turn.setFromUnitVectors(up, delta.normalize()),
    )
  }

  /** Upload this frame's instances and hide the batch when it is empty. */
  flush() {
    this.visible = this.count > 0
    if (!this.visible) return
    uploadInstances(this.instanceMatrix, this.count)
    if (this.instanceColor) uploadInstances(this.instanceColor, this.count)
  }
}

/** Upload only the live prefix of a pooled attribute. */
export function uploadInstances(attribute: T.BufferAttribute, count: number) {
  if (!count) return
  attribute.clearUpdateRanges()
  attribute.addUpdateRange(0, count * attribute.itemSize)
  attribute.needsUpdate = true
}

/**
 * Snapshot a static run after building it once. Replay into the current
 * batch prefix on subsequent chunk crossings, preserving instance order.
 */
export function captureRun(mesh: T.InstancedMesh, start: number, ...extra: T.BufferAttribute[]) {
  const count = mesh.count - start
  if (!count) return
  const attributes = [mesh.instanceMatrix, ...extra]
  if (mesh.instanceColor) attributes.push(mesh.instanceColor)
  const snapshots = attributes.map((attribute) =>
    attribute.array.slice(start * attribute.itemSize, mesh.count * attribute.itemSize),
  )
  return () => {
    if (mesh.count + count > mesh.instanceMatrix.count)
      throw RangeError('Instance capacity exceeded')
    for (let j = 0; j < attributes.length; j++) {
      const attribute = attributes[j]
      attribute.array.set(snapshots[j], mesh.count * attribute.itemSize)
    }
    mesh.count += count
  }
}
