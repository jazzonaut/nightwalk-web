/**
 * View-volume culling shared by the main and reflected cameras, and a CPU
 * mirror of static instance batches that compacts only the visible set.
 */

import * as T from 'three'
import type { CityFold } from './fold.ts'
import type { Block } from '../core/buildings.ts'
import { uploadInstances } from './batch.ts'
import { WallOcclusion } from './wall-occlusion.ts'

/** One draw list serves both the main view and wet pavement. */
export class CameraVolumes {
  fold?: CityFold
  private boxSphere = new T.Sphere()
  private direct = new T.Frustum()
  private reflected = new T.Frustum()
  private projection = new T.Matrix4()
  private wet = false
  private directWalls = new WallOcclusion()
  private reflectedWalls = new WallOcclusion()

  private prepare(frustum: T.Frustum, camera: T.Camera) {
    camera.updateMatrixWorld()
    frustum.setFromProjectionMatrix(
      this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    )
  }

  /** Rebuild the frustums. Pass `mirror` only when the reflection renders this frame. */
  update(camera: T.Camera, mirror?: T.Camera, walls?: readonly Pick<Block, 'box' | 'indigo'>[]) {
    this.prepare(this.direct, camera)
    this.directWalls.update(camera, this.direct, walls)
    this.wet = !!mirror
    if (mirror) {
      this.prepare(this.reflected, mirror)
      this.reflectedWalls.update(mirror, this.reflected, walls)
    }
  }

  /** True when the sphere is visible to either camera. */
  intersects(bounds: T.Sphere) {
    if (this.fold) bounds = this.fold.transform(bounds)
    return (
      (this.direct.intersectsSphere(bounds) && !this.directWalls.hides(bounds)) ||
      (this.wet && this.reflected.intersectsSphere(bounds) && !this.reflectedWalls.hides(bounds))
    )
  }

  /** True when the box is visible to either camera. */
  intersectsBox(bounds: T.Box3) {
    if (this.fold) return this.intersects(bounds.getBoundingSphere(this.boxSphere))
    return (
      (this.direct.intersectsBox(bounds) && !this.directWalls.hidesBox(bounds)) ||
      (this.wet && this.reflected.intersectsBox(bounds) && !this.reflectedWalls.hidesBox(bounds))
    )
  }
}

/**
 * Keep the complete streamed set on the CPU. Only rewrite slots whose
 * occupants changed, preserving instance order across camera turns.
 *
 * The optional `spec` attribute (at least two channels) stores a per-instance fade end
 * in metres in Y. Without it, `filter` uses its `end` argument for every instance.
 */
export class StaticInstances {
  private bounds: T.Sphere[] = []

  // Source instance index currently held in each compacted slot.
  private indices: Int32Array

  private streams: { attribute: T.BufferAttribute; source: Float32Array }[] = []
  private count = 0

  // Vertical extent of every instance, including its fade reach, for a quick reject.
  private minY = Infinity
  private maxY = -Infinity

  private mesh: T.InstancedMesh
  private spec?: T.InstancedBufferAttribute

  constructor(mesh: T.InstancedMesh, spec?: T.InstancedBufferAttribute) {
    this.mesh = mesh
    this.spec = spec
    this.indices = new Int32Array(mesh.instanceMatrix.count)
  }

  /**
   * Snapshot the mesh's current instances and their world bounding spheres.
   * `localBounds` overrides the geometry's own bounding box. Include the maximum
   * world-space vertex displacement in metres in `motion`. For a translated
   * parent, supply its fixed world offset without changing the local matrices.
   */
  capture(localBounds?: T.Box3, motion = 0, parentOffset?: T.Vector3) {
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
    const matrices = mesh.instanceMatrix.array
    this.minY = Infinity
    this.maxY = -Infinity
    for (let i = 0; i < this.count; i++) {
      const bounds = (this.bounds[i] ??= new T.Sphere())
      let squared = 0
      for (let axis = 0; axis < 3; axis++) {
        // Row `axis` of the column-major 4x4 matrix.
        const j = 16 * i + axis
        const x = matrices[j],
          y = matrices[j + 4],
          z = matrices[j + 8]
        bounds.center.setComponent(
          axis,
          x * center.x + y * center.y + z * center.z + matrices[j + 12],
        )
        const extent = Math.abs(x) * half.x + Math.abs(y) * half.y + Math.abs(z) * half.z
        squared += extent * extent
      }
      if (parentOffset) bounds.center.add(parentOffset)
      bounds.radius = Math.sqrt(squared) + motion
      const reach = bounds.radius + (this.spec?.getY(i) ?? 0)
      this.minY = Math.min(this.minY, bounds.center.y - reach)
      this.maxY = Math.max(this.maxY, bounds.center.y + reach)
    }
  }

  /** Fill a same-capacity depth batch from the full snapshot, independent of eye visibility. */
  copyCasters(target: T.InstancedMesh, frustum: T.Frustum) {
    const matrices = target.instanceMatrix
    const size = matrices.itemSize
    let count = 0
    for (let i = 0; i < this.count; i++) {
      if (!frustum.intersectsSphere(this.bounds[i])) continue
      // The first captured stream is always the instance matrix.
      const source = this.streams[0].source
      for (let k = 0; k < size; k++) matrices.array[count * size + k] = source[i * size + k]
      count++
    }
    target.count = count
    target.visible = count > 0
    uploadInstances(matrices, count)
  }

  /**
   * Compact the instances within range of `eye` and inside either view volume
   * into the front of the mesh. `end` in metres applies when there is no `spec`.
   */
  filter(view: CameraVolumes, eye: T.Vector3, end = Infinity) {
    const padding = this.spec ? 0 : end
    if (!this.count || eye.y < this.minY - padding || eye.y > this.maxY + padding) {
      this.mesh.count = 0
      this.mesh.visible = false
      return
    }
    let visible = 0,
      firstChange = Infinity,
      lastChange = -1
    // StreetKit stores the per-fitting fade end in spec.y.
    const spec = this.spec ? this.streams.at(-1)?.source : undefined
    for (let i = 0; i < this.count; i++) {
      const bounds = this.bounds[i]
      const range = (spec ? spec[i * this.spec!.itemSize + 1] : end) + bounds.radius
      if (bounds.center.distanceToSquared(eye) > range * range || !view.intersects(bounds)) continue
      if (this.indices[visible] !== i || visible >= this.mesh.count) {
        this.indices[visible] = i
        firstChange = Math.min(firstChange, visible)
        lastChange = visible
        for (const { attribute, source } of this.streams) {
          const size = attribute.itemSize
          for (let k = 0; k < size; k++) attribute.array[visible * size + k] = source[i * size + k]
        }
      }
      visible++
    }
    this.mesh.count = visible
    this.mesh.visible = visible > 0
    if (lastChange < 0) return

    // One contiguous upload per stream. Keep pending edits if the batch
    // was filtered again before Three consumed its previous update range.
    for (const { attribute } of this.streams) {
      let start = firstChange * attribute.itemSize
      let end = (lastChange + 1) * attribute.itemSize
      for (const range of attribute.updateRanges) {
        start = Math.min(start, range.start)
        end = Math.max(end, range.start + range.count)
      }
      attribute.clearUpdateRanges()
      attribute.addUpdateRange(start, end - start)
      attribute.needsUpdate = true
    }
  }
}
