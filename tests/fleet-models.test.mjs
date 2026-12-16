import { test } from 'node:test'
import assert from 'node:assert/strict'
import { roadTraffic } from '../src/core/config.ts'
import { motorModel, robot } from '../src/render/motorModels.ts'

test('fleet wheels turn about their own axles and touch road level', () => {
  for (const kind of Object.keys(roadTraffic.fleet)) {
    const mesh = motorModel(kind)
    const { position, joint, label } = mesh.attributes
    const axles = new Map()
    for (let i = 0; i < position.count; i++) {
      if (joint.getX(i) !== 7) continue
      const r = label.getX(i),
        z = label.getY(i)
      assert.ok(r > 0, kind)
      const radius = Math.hypot(position.getY(i) - r, position.getZ(i) - z)
      assert.ok(radius <= r + 1e-6, kind)
      axles.set(z, Math.min(axles.get(z) ?? Infinity, r - radius))
    }
    assert.equal(axles.size, kind === 'freight' ? 3 : 2, kind)
    for (const gap of axles.values()) assert.ok(Math.abs(gap) < 1e-6, kind)
  }
  const delivery = robot()
  delivery.computeBoundingBox()
  assert.ok(Math.abs(delivery.boundingBox.min.y) < 1e-6)
})

test('the bus front tyre clears the closed boarding doors', () => {
  const { position, joint, label } = motorModel('bus').attributes
  let front = -Infinity,
    step = Infinity
  for (let i = 0; i < position.count; i++) {
    if (joint.getX(i) === 7) front = Math.max(front, label.getY(i) + label.getX(i))
    if (Math.abs(joint.getX(i)) === 8) step = Math.min(step, position.getZ(i))
  }
  assert.ok(front > 0 && Number.isFinite(step) && front < step)
})
