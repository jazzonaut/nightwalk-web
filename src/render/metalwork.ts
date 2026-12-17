import * as T from 'three'

export type Point = [number, number, number]
export const tau = 2 * Math.PI
export const sides = [-1, 1]
export const steel = 0x65758a,
  brass = 0xbe8850,
  slate = 0x303951,
  porcelain = 0xcad6de,
  copper = 0x427f82
// Negative paint indices select optical finishes in the river shader.
export const glass = -1,
  warm = -2,
  ice = -3,
  red = -4,
  bulb = -5,
  retainingWall = -6,
  pitch = -7
const V = T.Vector3
const up = new V(0, 1, 0)
const cylinder = new T.CylinderGeometry(1, 1, 1, 48),
  bar = new T.CylinderGeometry(1, 1, 1, 8)
const cube = new T.BoxGeometry(),
  sphere = new T.SphereGeometry(1, 48, 24),
  lens = new T.SphereGeometry(1, 14, 8)
const origin = new V(),
  rotation = new T.Quaternion(),
  scale = new V(),
  normal = new T.Matrix3(),
  p = new V(),
  color = new T.Color()
// Bake one indexed mesh per design. The two motion components encode the
// cabin pivot, or a sentinel for the rotating rim and stationary structure.
export class Metalwork {
  private parts: {
    shape: T.BufferGeometry
    transform: T.Matrix4
    finish: number
    pivot: number[]
  }[] = []
  private count = 0
  private triangles = 0
  pivot = [0, 0]
  part(shape: T.BufferGeometry, at: Point, size: Point, finish: number, turn = new T.Quaternion()) {
    const transform = new T.Matrix4().compose(origin.set(...at), turn, scale.set(...size))
    this.parts.push({ shape, transform, finish, pivot: this.pivot })
    this.count += shape.attributes.position.count
    this.triangles += shape.index!.count / 3
  }
  box(at: Point, size: Point, finish: number, rx = 0, ry = 0, rz = 0) {
    this.part(cube, at, size, finish, rotation.setFromEuler(new T.Euler(rx, ry, rz)))
  }
  drum(at: Point, r: number, h: number, finish: number, top = r, rx = 0) {
    const shape = top === r ? cylinder : new T.CylinderGeometry(top / r, 1, 1, 48)
    this.part(shape, at, [r, h, r], finish, rotation.setFromAxisAngle(new V(1, 0, 0), rx))
  }
  deck(r: number, depth: number, height: number) {
    this.part(
      cylinder,
      [0, -height / 2, 0],
      [r - 1.15, height - 0.2, (r - 1.15) * depth],
      retainingWall,
    )
    this.part(cylinder, [0, -0.81, 0], [r, 1.64, r * depth], slate)
  }
  orb(at: Point, size: Point, finish: number) {
    this.part(Math.max(...size) < 0.6 ? lens : sphere, at, size, finish)
  }
  rod(a: Point, b: Point, r: number, finish: number) {
    const d = new V(...b).sub(new V(...a))
    this.part(
      bar,
      [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2],
      [r, d.length(), r],
      finish,
      rotation.setFromUnitVectors(up, d.normalize()),
    )
  }
  ring(at: Point, r: number, tube: number, finish: number, flat = false, depth = 1) {
    this.part(
      new T.TorusGeometry(r, tube, 8, 96),
      at,
      flat ? [1, depth, 1] : [1, 1, 1],
      finish,
      rotation.setFromAxisAngle(new V(1, 0, 0), flat ? Math.PI / 2 : 0),
    )
  }
  build() {
    // Allocate once. Pushing each vertex into growing JS arrays causes a
    // noticeable garbage collection pause on the first wheel approach.
    const vertices = new Float32Array(this.count * 3),
      normals = new Float32Array(this.count * 3)
    const paint = new Float32Array(this.count * 4),
      motion = new Float32Array(this.count * 2)
    const indices =
      this.count >= 65535
        ? new Uint32Array(this.triangles * 3)
        : new Uint16Array(this.triangles * 3)
    let offset = 0,
      index = 0
    for (const { shape, transform, finish, pivot } of this.parts) {
      normal.getNormalMatrix(transform)
      const { position, normal: n } = shape.attributes
      color.setHex(Math.max(0, finish))
      for (let i = 0; i < position.count; i++) {
        const v = offset + i
        p.fromBufferAttribute(position, i)
          .applyMatrix4(transform)
          .toArray(vertices, 3 * v)
        p.fromBufferAttribute(n, i)
          .applyNormalMatrix(normal)
          .toArray(normals, 3 * v)
        color.toArray(paint, 4 * v)
        paint[4 * v + 3] = Math.max(0, -finish)
        motion[2 * v] = pivot[0]
        motion[2 * v + 1] = pivot[1]
      }
      for (const i of shape.index!.array) indices[index++] = offset + i
      offset += position.count
    }
    const g = new T.BufferGeometry()
    for (const [name, data, size] of [
      ['position', vertices, 3],
      ['normal', normals, 3],
      ['paint', paint, 4],
      ['pivot', motion, 2],
    ] as const)
      g.setAttribute(name, new T.BufferAttribute(data, size))
    g.setIndex(new T.BufferAttribute(indices, 1))
    g.computeBoundingSphere()
    return g
  }
}
