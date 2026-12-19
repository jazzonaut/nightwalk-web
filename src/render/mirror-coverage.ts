// Screen coverage of road, pavement and river samples in the shared HDR mirror.
import * as T from 'three'
import { worldgen } from '../core/config.ts'

// Vertical UV coefficients shared with the wet surface and water shaders.
const grain = 0.052,
  ripple = 0.017,
  spread = 0.04,
  blur = 0.032,
  riverWave = 2.7

/** Keep the shader kernels and the CPU scissor guard in the same units. */
export const mirrorConstants = `
const float mirrorGrain=${grain}, mirrorRipple=${ripple}, mirrorSpread=${spread};
const float mirrorBlur=${blur}, riverWave=${riverWave};
`

// A trilinear fetch can touch the next coarser level. Include two whole
// texels there for linear filtering and the mip reduction footprint.
function filterReach(height: number, lod: number) {
  return 2 / Math.max(1, Math.floor(height / 2 ** Math.ceil(lod)))
}

function guard(height: number, rain: number, distortion: number) {
  // Grain amplitude <= .5 * (.34 + .73 seam) * (1 + .83 lip) < 1.
  // Two unit impacts scaled by 1.32 plus one footfall, and a gutter
  // current bounded by .36 * length(vec2(.5, 1)).
  const pavement = grain + ripple * (4 * Math.abs(rain) + 0.5) + spread
  // The river combines two signed half-amplitude noise samples at 1 and .54.
  const river = riverWave * Math.abs(distortion)
  return Math.max(
    pavement + filterReach(height, Math.log2(Math.max(1, height * blur))),
    river + filterReach(height, 4 + 0.6),
  )
}

const { roads } = worldgen

/** Bounds of reflecting surfaces in metres. Rebuild the raised walks with the pavement. */
export class MirrorCoverage {
  private raised: T.Box3[] = []
  private count = 0
  private grade = 0
  private corner = new T.Vector3()

  /** Start a new set of streamed footways. */
  reset() {
    this.count = 0
    this.grade = 0
  }

  /** Record each inclined or raised tile's footprint and endpoint heights above the curb. */
  tile(x: number, z: number, X: number, Z: number, a: number, b: number) {
    if (a === 0 && b === 0) return
    this.grade = Math.max(this.grade, Math.abs(b - a) / (Z - z))
    if (Math.max(a, b) <= 0) return
    const box = (this.raised[this.count] ??= new T.Box3())
    this.count++
    const top = roads.road_height + roads.curb_height
    box.min.set(x, top + Math.min(a, b), z)
    box.max.set(X, top + Math.max(a, b), Z)
  }

  /**
   * First required row from the bottom, or height if all wet surfaces face away.
   * Camera matrices must be current. Height is in texels, rain and distortion
   * are the shader strengths for this frame.
   */
  firstRow(camera: T.PerspectiveCamera, height: number, rain: number, distortion: number) {
    const eye = camera.position
    const altitude = eye.y - roads.road_height
    if (altitude <= 0) return 0

    // Use the actual padded, jittered frustum, including camera roll.
    const m = camera.matrixWorld.elements
    const pitchSin = -m[9]
    let minY = Infinity,
      maxLength = 0
    for (let x = -1; x <= 1; x += 2)
      for (let y = -1; y <= 1; y += 2) {
        const ray = this.corner.set(x, y, -1).applyMatrix4(camera.projectionMatrixInverse)
        ray.divideScalar(-ray.z)
        minY = Math.min(minY, m[1] * ray.x + m[5] * ray.y + pitchSin)
        maxLength = Math.max(maxLength, ray.length())
      }

    // Horizontal surfaces face away on upward rays. Keep sloped bridge
    // walks and crossing ramps until the whole view clears their steepest grade.
    if (minY > this.grade * maxLength) return height

    // Reflection clip W = main clip W - 2 * pitchSin * surface height above road.
    // A point close enough to cross W=0 can sample the opposite texture edge.
    // Water is translated by twice its drop in pavementVertex, so its
    // mirror W equals main W just as it does on the road plane.
    if (pitchSin > 0) {
      const reach = 2 * pitchSin * maxLength
      if (altitude - roads.curb_height <= reach * roads.curb_height) return 0
      for (let i = 0; i < this.count; i++) {
        const box = this.raised[i]
        if (box.distanceToPoint(eye) <= reach * (box.max.y - roads.road_height)) return 0
      }
    }

    // The mirror uses lookAt with world up. All receivers project above
    // its horizontal vanishing line, before distortion and roughness.
    const cos = Math.hypot(m[8], m[10])
    if (cos === 0) return 0
    const p = camera.projectionMatrix.elements
    const horizon = 0.5 * (1 - p[9] + (p[5] * pitchSin) / cos)

    // Keep a complete 2x2 fragment quad at the edge for derivatives.
    return Math.max(
      0,
      Math.min(
        height - 2,
        2 * Math.floor(((horizon - guard(height, rain, distortion)) * height) / 2) - 2,
      ),
    )
  }
}
