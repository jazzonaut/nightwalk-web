// Cache and upload invariants of the shared city / reflection / Spectral Vision palette.
import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 } from 'three'
import { Ragdoll } from '../src/core/ragdoll.ts'
import { poseDefines, RagdollPoses } from '../src/render/ragdoll-poses.ts'

const zero = new Vector3()
const pose = (yaw) => new Ragdoll(zero, zero, yaw, 0, 0.5)

test('only changed or reassigned slots upload, including reappearance and graphics recovery', () => {
  const poses = new RagdollPoses(2)
  const { texture } = poses
  const a = pose(0),
    b = pose(1)
  poses.put(0, a)
  poses.put(1, b)
  const stride = poseDefines.POSE_TEXELS * 4
  const second = texture.image.data.slice(stride, 2 * stride)
  const version = texture.version
  texture.clearUpdateRanges()
  poses.put(0, a)
  poses.put(1, b)
  assert.equal(texture.version, version)
  assert.deepEqual(texture.updateRanges, [])

  // A leaves the view and B moves forward, despite having the same revision.
  poses.put(0, b)
  assert.deepEqual(texture.updateRanges, [{ start: 0, count: stride }])
  assert.deepEqual(texture.image.data.slice(0, stride), second)
  texture.clearUpdateRanges()
  b.poseVersion++
  poses.put(0, b)
  assert.equal(texture.updateRanges.length, 1)
  texture.clearUpdateRanges()
  poses.invalidate()
  poses.put(0, b)
  assert.equal(texture.updateRanges.length, 1)
})

test('packed pose uploads never straddle texture rows', () => {
  const poses = new RagdollPoses(128)
  const { texture } = poses
  const width = texture.image.width * 4
  const rig = pose(0)
  for (let i = 0; i < 128; i++) poses.put(i, rig)
  assert.equal(texture.updateRanges.length, 128)
  assert.ok(texture.image.height > 1)
  for (const { start, count } of texture.updateRanges) {
    assert.equal(Math.floor(start / width), Math.floor((start + count - 1) / width))
    assert.ok(start + count <= texture.image.data.length)
  }
})
