import * as T from 'three'
const V = T.Vector3,
  up = new V(0, 1, 0)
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
  put(p: T.Vector3, scale: T.Vector3, c: T.Color, rotation = new T.Quaternion()) {
    this.putMatrix(new T.Matrix4().compose(p, rotation, scale), c)
  }
  putMatrix(matrix: T.Matrix4, c: T.Color) {
    if (this.count >= this.instanceMatrix.count) return
    this.setMatrixAt(this.count, matrix)
    this.setColorAt(this.count++, c)
  }
  link(a: T.Vector3, b: T.Vector3, r: number, c: T.Color) {
    const d = b.clone().sub(a)
    this.put(
      a.clone().lerp(b, 0.5),
      new V(r, d.length(), r),
      c,
      new T.Quaternion().setFromUnitVectors(up, d.normalize()),
    )
  }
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
