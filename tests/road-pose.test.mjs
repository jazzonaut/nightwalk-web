// Physical slope checks for roads and rigid model transforms.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Quaternion, Vector3 } from 'three'
import { roadsBetween } from '../src/core/roads.ts'
import { streetElevation } from '../src/core/street-elevation.ts'
import { alignToRoad, axlesFor } from '../src/render/road-pose.ts'
import { roadTraffic } from '../src/core/config.ts'

test('both carriageways are level from kerb to kerb, including signed tile boundaries', () => {
  for (const { position, half } of roadsBetween(-1300, 1300)) {
    for (let u = -1088; u < 1088; u += 3.75) {
      for (const edge of [position - half, position + half]) {
        assert.ok(Math.abs(streetElevation(position, u) - streetElevation(edge, u)) < 1e-5)
        assert.ok(Math.abs(streetElevation(u, position) - streetElevation(u, edge)) < 1e-5)
      }
    }
  }
})

test('rigid bus, car and truck poses preserve model proportions across crests and on turns', () => {
  const up = new Vector3(0, 1, 0)
  let steep = 0
  for (const kind of ['bus', 'coupe', 'freight']) {
    const axles = axlesFor(kind, roadTraffic.fleet[kind][0])
    for (const yaw of [0, Math.PI, Math.PI / 2, -Math.PI / 2, Math.PI / 4])
      for (let z = 308; z < 476; z += 0.75) {
        const p = new Vector3(324, 0, z),
          q = new Quaternion().setFromAxisAngle(up, yaw)
        const shift = alignToRoad(p, yaw, q, axles[0], axles.at(-1))
        const roof = up.clone().applyQuaternion(q)
        const forward = new Vector3(0, 0, 1).applyQuaternion(q)
        assert.ok(Math.abs(roof.dot(forward)) < 1e-8)
        assert.ok(Math.abs(q.length() - 1) < 1e-8)
        if (Math.abs(forward.y) > 0.15) steep++
        for (const axle of [axles[0], axles.at(-1)]) {
          const wheel = p.clone().addScaledVector(forward, axle)
          const gap =
            wheel.y + shift + streetElevation(p.x, p.z) - streetElevation(wheel.x, wheel.z)
          assert.ok(Math.abs(gap) < 0.005, String(gap))
        }
      }
  }
  assert.ok(steep > 100)
})
