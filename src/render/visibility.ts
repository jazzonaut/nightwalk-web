import * as T from 'three'
import { uploadInstances } from './batch.ts'

/** One draw list serves both the main view and wet pavement. */
export class CameraVolumes {
  private direct = new T.Frustum()
  private reflected = new T.Frustum()
  private projection = new T.Matrix4()
  private wet = false
  private prepare(frustum: T.Frustum, camera: T.Camera) {
    camera.updateMatrixWorld()
    frustum.setFromProjectionMatrix(
      this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    )
  }
  update(camera: T.Camera, mirror?: T.Camera) {
    this.prepare(this.direct, camera)
    this.wet = !!mirror
    if (mirror) this.prepare(this.reflected, mirror)
  }
  intersects(bounds: T.Sphere) {
    return (
      this.direct.intersectsSphere(bounds) || (this.wet && this.reflected.intersectsSphere(bounds))
    )
  }
  intersectsBox(bounds: T.Box3) {
    return this.direct.intersectsBox(bounds) || (this.wet && this.reflected.intersectsBox(bounds))
  }
}

/** Keep the complete streamed set on the CPU. Only rewrite slots whose
 * occupants changed, preserving instance order across camera turns. */
export class StaticInstances {
  private bounds: T.Sphere[] = []
  private indices: Int32Array
  private streams: { attribute: T.BufferAttribute; source: Float32Array }[] = []
  private count = 0
  private minY = Infinity
  private maxY = -Infinity
  private mesh: T.InstancedMesh
  private spec?: T.InstancedBufferAttribute
  constructor(mesh: T.InstancedMesh, spec?: T.InstancedBufferAttribute) {
    this.mesh = mesh
    this.spec = spec
    this.indices = new Int32Array(mesh.instanceMatrix.count)
  }
  capture(localBounds?: T.Box3) {
    const mesh = this.mesh
    this.count = mesh.count
    if (!this.count) return
    this.indices.fill(-1, 0, this.count)
    if (!this.streams.length) {
      for (const attribute of [mesh.instanceMatrix, mesh.instanceColor, this.spec]) {
        if (attribute)
          this.streams.push({ attribute, source: new Float32Array(attribute.array.length) })
      }
    }
    for (const { attribute, source } of this.streams)
      source.set(attribute.array.subarray(0, this.count * attribute.itemSize))
    // For an affine transform, the world box has half extents |M| * h.
    // This covers sheared quay segments without transforming eight corners.
    if (!localBounds && !mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
    const box = localBounds ?? mesh.geometry.boundingBox!
    const center = box.getCenter(new T.Vector3())
    const half = box.getSize(new T.Vector3()).multiplyScalar(0.5)
    const a = mesh.instanceMatrix.array
    this.minY = Infinity
    this.maxY = -Infinity
    for (let i = 0; i < this.count; i++) {
      const bounds = (this.bounds[i] ??= new T.Sphere())
      let squared = 0
      for (let axis = 0; axis < 3; axis++) {
        const j = 16 * i + axis
        const x = a[j],
          y = a[j + 4],
          z = a[j + 8]
        bounds.center.setComponent(axis, x * center.x + y * center.y + z * center.z + a[j + 12])
        const extent = Math.abs(x) * half.x + Math.abs(y) * half.y + Math.abs(z) * half.z
        squared += extent * extent
      }
      bounds.radius = Math.sqrt(squared)
      const reach = bounds.radius + (this.spec?.getY(i) ?? 0)
      this.minY = Math.min(this.minY, bounds.center.y - reach)
      this.maxY = Math.max(this.maxY, bounds.center.y + reach)
    }
  }
  filter(view: CameraVolumes, eye: T.Vector3, end = Infinity) {
    const padding = this.spec ? 0 : end
    if (!this.count || eye.y < this.minY - padding || eye.y > this.maxY + padding) {
      this.mesh.count = 0
      this.mesh.visible = false
      return
    }
    let n = 0,
      dirty = false
    // StreetKit stores the per-fitting fade end in spec.y.
    const spec = this.spec ? this.streams.at(-1)?.source : undefined
    for (let i = 0; i < this.count; i++) {
      const bounds = this.bounds[i]
      const range = (spec ? spec[i * 2 + 1] : end) + bounds.radius
      if (bounds.center.distanceToSquared(eye) > range * range || !view.intersects(bounds)) continue
      if (this.indices[n] !== i || n >= this.mesh.count) {
        this.indices[n] = i
        dirty = true
        for (const { attribute, source } of this.streams) {
          const size = attribute.itemSize
          for (let k = 0; k < size; k++) attribute.array[n * size + k] = source[i * size + k]
        }
      }
      n++
    }
    this.mesh.count = n
    this.mesh.visible = n > 0
    if (dirty) for (const { attribute } of this.streams) uploadInstances(attribute, n)
  }
}
