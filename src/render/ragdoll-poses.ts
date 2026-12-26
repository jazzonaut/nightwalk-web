// Stream solved skinning matrices to the city, reflection and spectral passes.
import { DataTexture, FloatType, Matrix4, Quaternion, RGBAFormat, Vector3 } from 'three'
import { bindPose, type Ragdoll } from '../core/ragdoll.ts'

// Each instance stores ten affine transforms in bind space. Torso, neck,
// thighs, shins, upper arms and forearms, left before right in each pair.
const segments = [
  [4, 4],
  [4, 5],
  [0, 6],
  [1, 7],
  [6, 8],
  [7, 9],
  [2, 10],
  [3, 11],
  [10, 12],
  [11, 13],
]
const matrix = new Matrix4()
const original = new Vector3(),
  solved = new Vector3(),
  translation = new Vector3()
const rotation = new Quaternion()

// Keep complete poses in one row for Three's contiguous partial uploads.
// 32 poses use 1280 texels, below WebGL 2's minimum texture limit of 2048.
const perRow = 32
const poseTexels = segments.length * 4
const components = poseTexels * 4

/** Shared texture layout in RGBA texels for the city and spectral vertex shaders. */
export const poseDefines = { RAGDOLL: 1, POSE_TEXELS: poseTexels, POSES_PER_ROW: perRow }

/** Packed RGBA32F poses in visible instance order. Slots do not retain streamed bodies. */
export class RagdollPoses {
  readonly texture: DataTexture
  private data: Float32Array

  private owners: (Quaternion | undefined)[] = []
  private versions: Float64Array
  private ranges: { start: number; count: number }[] = []

  constructor(capacity: number) {
    const width = poseTexels * perRow
    const height = Math.ceil(capacity / perRow)
    this.data = new Float32Array(width * height * 4)
    this.versions = new Float64Array(capacity)
    this.texture = new DataTexture(this.data, width, height, RGBAFormat, FloatType)
  }

  /** Force resubmission of even sleeping poses after WebGL loses the texture. */
  invalidate() {
    this.owners.length = 0
    this.texture.clearUpdateRanges()
  }

  /** Map model metres to world offsets relative to the bulk position in the instance matrix. */
  put(slot: number, rig: Ragdoll) {
    // Orientation has stable identity over the rig's lifetime. Culling may reorder
    // instances, so a version match alone is insufficient even for sleeping poses.
    if (this.owners[slot] === rig.orientation && this.versions[slot] === rig.poseVersion) return
    this.owners[slot] = rig.orientation
    this.versions[slot] = rig.poseVersion
    let start = slot * components
    const pending = this.texture.updateRanges
    if (!pending.length) this.texture.needsUpdate = true
    // Three merges adjacent ranges in place and clears the list on upload.
    const range = (this.ranges[pending.length] ??= { start, count: components })
    range.start = start
    range.count = components
    pending.push(range)

    for (let i = 0; i < segments.length; i++) {
      const [a, b] = segments[i]
      const root = rig.joints[a],
        tip = rig.joints[b]
      rotation.copy(rig.orientation)
      if (a !== b) {
        original.subVectors(tip.rest, root.rest).applyQuaternion(rig.orientation).normalize()
        solved.subVectors(tip.p, root.p).normalize()
        rotation.setFromUnitVectors(original, solved).multiply(rig.orientation)
      }
      // Anchor the head at its own centre and every limb at the preceding socket.
      const pivot = i === 1 ? b : a
      translation
        .copy(bindPose[pivot])
        .multiply(rig.scale)
        .applyQuaternion(rotation)
        .negate()
        .add(rig.joints[pivot].p)
        .sub(rig.centre)
      matrix.compose(translation, rotation, rig.scale).toArray(this.data, start)
      start += 16
    }
  }
}
