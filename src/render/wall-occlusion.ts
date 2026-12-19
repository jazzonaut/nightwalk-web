// Conservative shadows of solid, axis-aligned tower faces as seen from one eye.
import * as T from 'three'

type Axis = 'x' | 'y' | 'z'

// A cube map of candidate walls, with one 16 × 16 array per axis direction.
// A coarse lookup can miss a blocker. Only the exact sphere test can hide geometry.
const side = 16
const area = side * side
const cell = (slope: number) =>
  Math.min(side - 1, Math.max(0, Math.floor(((slope + 1) * side) / 2)))

// The two axes of a face use the same test. Each plane has equation
// u - slope * depth = 0, so its normal has length sqrt(1 + slope²).
class Interval {
  low = 0
  high = 0
  lowLength = 0
  highLength = 0

  set(low: number, high: number) {
    this.low = low
    this.high = high
    this.lowLength = Math.sqrt(1 + low * low)
    this.highLength = Math.sqrt(1 + high * high)
  }

  contains(u: number, depth: number, radius: number) {
    return (
      u - this.low * depth > this.lowLength * radius &&
      this.high * depth - u > this.highLength * radius
    )
  }
}

class Face {
  depth = 0
  across = new Interval()
  up = new Interval()
}

/** Per-camera occluders in metres. Only supply opaque, uncut wall boxes. */
export class WallOcclusion {
  private faces: Face[] = []
  private count = 0
  private candidates = new Array<Face | undefined>(6 * area)
  private eye = new T.Vector3()
  private corner = new T.Vector3()

  /** Rebuild from nearby walls, excluding faces that could cross the near clip plane. */
  update(camera: T.Camera, frustum: T.Frustum, walls?: readonly { box: T.Box3 }[]) {
    this.count = 0
    if (!walls?.length || !camera.layers.isEnabled(0) || !(camera instanceof T.PerspectiveCamera))
      return
    this.candidates.fill(undefined)
    this.eye.setFromMatrixPosition(camera.matrixWorld)

    // Bound every near-plane corner including overscan, zoom and temporal jitter.
    let near = 0
    for (let x = -1; x <= 1; x += 2)
      for (let y = -1; y <= 1; y += 2)
        near = Math.max(
          near,
          this.corner.set(x, y, -1).applyMatrix4(camera.projectionMatrixInverse).length(),
        )

    for (const { box } of walls) {
      if (!frustum.intersectsBox(box)) continue
      this.add(box, 'x', 'z', 'y', 0, near)
      this.add(box, 'z', 'x', 'y', 2, near)
      this.add(box, 'y', 'x', 'z', 4, near)
    }
  }

  private add(box: T.Box3, axis: Axis, across: Axis, up: Axis, pair: number, near: number) {
    const eye = this.eye[axis]
    // Only the near face is front-facing. Inside this slab neither is.
    if (eye >= box.min[axis] && eye <= box.max[axis]) return
    const offset = (eye < box.min[axis] ? box.min[axis] : box.max[axis]) - eye
    if (Math.abs(offset) <= near) return

    // Project onto the perpendicular cube face. At a bin boundary a
    // nearby wall can win despite missing the ray, hence the exact test below.
    const distance = Math.abs(offset)
    const u0 = (box.min[across] - this.eye[across]) / distance
    const u1 = (box.max[across] - this.eye[across]) / distance
    const v0 = (box.min[up] - this.eye[up]) / distance
    const v1 = (box.max[up] - this.eye[up]) / distance
    if (u0 > 1 || u1 < -1 || v0 > 1 || v1 < -1) return

    const start = (pair + Number(offset < 0)) * area
    const face = (this.faces[this.count] ??= new Face())
    face.depth = distance
    face.across.set(u0, u1)
    face.up.set(v0, v1)
    this.count++

    for (let v = cell(v0); v <= cell(v1); v++)
      for (let u = cell(u0); u <= cell(u1); u++) {
        const index = start + v * side + u
        const previous = this.candidates[index]
        if (!previous || distance < previous.depth) this.candidates[index] = face
      }
  }

  /** True only when a single opaque face covers the entire world-space sphere. */
  hides(bounds: T.Sphere) {
    if (!this.count) return false
    const { center, radius } = bounds
    const x = center.x - this.eye.x,
      y = center.y - this.eye.y,
      z = center.z - this.eye.z
    const ax = Math.abs(x),
      ay = Math.abs(y),
      az = Math.abs(z)
    const d = Math.max(ax, ay, az)
    if (d <= radius) return false
    if (d === ax) return this.test(0, x, z, y, radius)
    if (d === az) return this.test(2, z, x, y, radius)
    return this.test(4, y, x, z, radius)
  }

  private test(pair: number, offset: number, u: number, v: number, radius: number) {
    const depth = Math.abs(offset)
    const index = (pair + Number(offset < 0)) * area + cell(v / depth) * side + cell(u / depth)
    const face = this.candidates[index]
    return (
      !!face &&
      depth > face.depth + radius &&
      face.across.contains(u, depth, radius) &&
      face.up.contains(v, depth, radius)
    )
  }
}
