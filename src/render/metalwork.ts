// Builder for the merged landmark meshes (observation wheel, river and plaza
// structures). Parts are transformed primitives baked into one indexed geometry
// with per-vertex paint and motion attributes for the river landmark shader.

import * as T from 'three'

/** A position or size in metres as [x, y, z]. */
export type Point = [number, number, number]

export const tau = 2 * Math.PI

/** The two signs used to mirror a part across an axis. */
export const sides = [-1, 1]

// Positive paint values are sRGB hex colours.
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
const xAxis = new V(1, 0, 0)

// Shared unit primitives. Drums use 48 sides, rods only 8.
const drumShape = new T.CylinderGeometry(1, 1, 1, 48),
  rodShape = new T.CylinderGeometry(1, 1, 1, 8)
const boxShape = new T.BoxGeometry(),
  sphereShape = new T.SphereGeometry(1, 48, 24),
  lensShape = new T.SphereGeometry(1, 14, 8)

/** Orbs smaller than this in every dimension (metres) use the coarse lens sphere. */
const lensLimit = 0.6

// Scratch values reused while recording and baking parts.
const partOrigin = new V(),
  partRotation = new T.Quaternion(),
  partScale = new V(),
  normalMatrix = new T.Matrix3(),
  vertex = new V(),
  paintColor = new T.Color()

type Part = {
  shape: T.BufferGeometry
  transform: T.Matrix4
  finish: number
  pivot: number[]
}

/**
 * Records transformed parts and bakes them into one indexed mesh per design.
 * The two motion components of each vertex hold the cabin pivot, a sentinel
 * (x > 50) for the rotating rim, or zero for stationary structure.
 */
export class Metalwork {
  private parts: Part[] = []
  private vertexCount = 0
  private triangleCount = 0

  /** Motion value stamped on parts added from now on. Assign a new array to change it. */
  pivot = [0, 0]

  /** Adds `shape` scaled by `size` and rotated by `turn` about its centre at `at`. */
  part(shape: T.BufferGeometry, at: Point, size: Point, finish: number, turn = new T.Quaternion()) {
    const transform = new T.Matrix4().compose(partOrigin.set(...at), turn, partScale.set(...size))
    this.parts.push({ shape, transform, finish, pivot: this.pivot })
    this.vertexCount += shape.attributes.position.count
    this.triangleCount += shape.index!.count / 3
  }

  /** Merge a reusable casting into this batch with a rigid placement in local metres. */
  place(casting: Metalwork, transform: T.Matrix4) {
    for (const part of casting.parts) {
      this.parts.push({
        ...part,
        transform: new T.Matrix4().multiplyMatrices(transform, part.transform),
      })
    }
    this.vertexCount += casting.vertexCount
    this.triangleCount += casting.triangleCount
  }

  /** Compress a group vertically about a floor in metres, including its rotated trim. */
  scaleHeight(floor: number, scale: number, build: () => void) {
    const first = this.parts.length
    build()
    if (scale === 1) return
    const transform = new T.Matrix4().makeScale(1, scale, 1).setPosition(0, floor * (1 - scale), 0)
    for (let i = first; i < this.parts.length; i++) this.parts[i].transform.premultiply(transform)
  }

  /** Adds a box with Euler rotation (rx, ry, rz) in radians. */
  box(at: Point, size: Point, finish: number, rx = 0, ry = 0, rz = 0) {
    this.part(boxShape, at, size, finish, partRotation.setFromEuler(new T.Euler(rx, ry, rz)))
  }

  /**
   * Adds a vertical cylinder of radius `radius` and height `height`, optionally
   * tapering to `top` and tilted by `rx` radians about x.
   */
  drum(at: Point, radius: number, height: number, finish: number, top = radius, rx = 0) {
    const shape = top === radius ? drumShape : new T.CylinderGeometry(top / radius, 1, 1, 48)
    this.part(shape, at, [radius, height, radius], finish, partRotation.setFromAxisAngle(xAxis, rx))
  }

  /** Adds an elliptical landing of radius `radius` (z scaled by `depth`) over a retaining wall `height` deep. */
  deck(radius: number, depth: number, height: number) {
    this.part(
      drumShape,
      [0, -height / 2, 0],
      [radius - 1.15, height - 0.2, (radius - 1.15) * depth],
      retainingWall,
    )
    this.part(drumShape, [0, -0.81, 0], [radius, 1.64, radius * depth], slate)
  }

  /** Adds an ellipsoid with radii `size`. */
  orb(at: Point, size: Point, finish: number) {
    this.part(Math.max(...size) < lensLimit ? lensShape : sphereShape, at, size, finish)
  }

  /** Adds a thin cylinder of radius `radius` from `a` to `b`. */
  rod(a: Point, b: Point, radius: number, finish: number) {
    const direction = new V(...b).sub(new V(...a))
    this.part(
      rodShape,
      [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2],
      [radius, direction.length(), radius],
      finish,
      partRotation.setFromUnitVectors(up, direction.normalize()),
    )
  }

  /**
   * Adds a torus of radius `radius` and tube radius `tube`, upright in the xy
   * plane or laid flat in the xz plane with its z extent scaled by `depth`.
   */
  ring(at: Point, radius: number, tube: number, finish: number, flat = false, depth = 1) {
    this.part(
      new T.TorusGeometry(radius, tube, 8, 96),
      at,
      flat ? [1, depth, 1] : [1, 1, 1],
      finish,
      partRotation.setFromAxisAngle(xAxis, flat ? Math.PI / 2 : 0),
    )
  }

  /**
   * Bakes every recorded part into a new geometry with `position`, `normal`,
   * `paint` (rgb colour, w = optical finish index) and `pivot` attributes.
   */
  build(quarter = -1) {
    // Allocate once. Pushing each vertex into growing JS arrays causes a
    // noticeable garbage collection pause on the first wheel approach.
    const vertices = new Float32Array(this.vertexCount * 3),
      normals = new Float32Array(this.vertexCount * 3)
    const paint = new Float32Array(this.vertexCount * 4),
      motion = new Float32Array(this.vertexCount * 2)
    const indices =
      this.vertexCount >= 65535
        ? new Uint32Array(this.triangleCount * 3)
        : new Uint16Array(this.triangleCount * 3)

    let offset = 0,
      index = 0
    for (const { shape, transform, finish, pivot } of this.parts) {
      normalMatrix.getNormalMatrix(transform)
      const { position, normal, roomGrid } = shape.attributes
      paintColor.setHex(Math.max(0, finish))
      // Stone, lacquer and fan enamel have procedural albedo. Encode the
      // station quarter in their unused red channel, reserving zero for ports.
      if (finish === -35 || finish === -15 || finish === -52) paintColor.r = quarter + 1
      for (let i = 0; i < position.count; i++) {
        const v = offset + i
        vertex
          .fromBufferAttribute(position, i)
          .applyMatrix4(transform)
          .toArray(vertices, 3 * v)
        vertex
          .fromBufferAttribute(normal, i)
          .applyNormalMatrix(normalMatrix)
          .toArray(normals, 3 * v)
        paintColor.toArray(paint, 4 * v)
        paint[4 * v + 3] = Math.max(0, -finish)
        // Swept architectural panels can carry continuous room coordinates across bends.
        motion[2 * v] = roomGrid ? roomGrid.getX(i) : pivot[0]
        motion[2 * v + 1] = roomGrid ? roomGrid.getY(i) : pivot[1]
      }
      for (const i of shape.index!.array) indices[index++] = offset + i
      offset += position.count
    }

    const geometry = new T.BufferGeometry()
    for (const [name, data, size] of [
      ['position', vertices, 3],
      ['normal', normals, 3],
      ['paint', paint, 4],
      ['pivot', motion, 2],
    ] as const)
      geometry.setAttribute(name, new T.BufferAttribute(data, size))
    geometry.setIndex(new T.BufferAttribute(indices, 1))
    geometry.computeBoundingSphere()
    return geometry
  }
}
