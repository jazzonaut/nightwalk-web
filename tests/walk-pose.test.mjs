// Check the model-space targets used by both the body and its clothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Quaternion, Vector3 } from 'three'
import { streetElevation } from '../src/core/street-elevation.ts'
import { marketLayout } from '../src/core/market-terrace.ts'
import { worldgen } from '../src/core/config.ts'
import { WalkPose, stance } from '../src/render/walk-pose.ts'

const up = new Vector3(0, 1, 0)
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, a + ' vs ' + b)

test('a planted foot keeps its world elevation and angle as the body crosses the grade break', () => {
  const pose = new WalkPose()
  for (const yaw of [0, Math.PI, 0.69, -Math.PI / 2]) {
    const rotation = new Quaternion().setFromAxisAngle(up, yaw)
    for (const scale of [new Vector3(1, 1, 1), new Vector3(0.89, 1.14, 0.89)]) {
      for (const side of [-1, 1]) {
        const fixed = new Vector3(200, 0, 344)
        let initial
        for (const reach of [-0.36, -0.18, 0, 0.18, 0.36]) {
          const offset = new Vector3(
            side * stance.walker * scale.x,
            0,
            side * reach,
          ).applyQuaternion(rotation)
          const p = fixed.clone().sub(offset)
          pose.sample(p, rotation, scale, reach, 'street')
          const foot = side === 1 ? pose.right : pose.left
          close(streetElevation(p.x, p.z) + foot.x * scale.y, streetElevation(fixed.x, fixed.z))
          initial ??= foot.clone()
          close(foot.y, initial.y)
          close(foot.z, initial.z)
        }
      }
    }
  }
})

test('shoes face uphill and downhill, then reset when entering a level room', () => {
  const pose = new WalkPose(),
    p = new Vector3(328, 0, 344),
    scale = new Vector3(1, 1, 1)
  for (const sign of [-1, 1]) {
    const q = new Quaternion().setFromAxisAngle(up, sign === 1 ? 0 : Math.PI)
    pose.sample(p, q, scale, 0.32, 'street')
    assert.ok(sign * (pose.right.x - pose.left.x) > 0.1)
    assert.ok(sign * pose.right.z > 0.1)
    pose.sample(p, q, scale, 0.32)
    assert.equal(pose.left.lengthSq() + pose.right.lengthSq(), 0)
  }
})

test('feet on adjacent market steps have level soles at different heights', () => {
  const { tread_m, riser_m } = worldgen.market_terraces
  const p = new Vector3(8, 0, 24),
    scale = new Vector3(1, 1, 1)
  const level = streetElevation(p.x, p.z) + 1
  const market = {
    x: p.x + marketLayout.landing,
    z: p.z,
    side: 1,
    levels: [level, level, level],
    stepped: true,
  }
  const pose = new WalkPose()
  pose.sample(p, new Quaternion().setFromAxisAngle(up, Math.PI / 2), scale, tread_m / 2, market)
  close(pose.right.x - pose.left.x, riser_m)
  for (const foot of [pose.left, pose.right]) close(Math.hypot(foot.y, foot.z), 0)
})
