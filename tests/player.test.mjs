import test from 'node:test'
import assert from 'node:assert/strict'
import { Box3, Euler, MathUtils, Vector3 } from 'three'
import { physics, scenery } from '../src/core/config.ts'
import { commuter } from '../src/render/night-models.ts'
import { Game } from '../src/core/game.ts'
import { cable } from '../src/core/routing.ts'
import trace from './fixtures/player.json' with { type: 'json' }

function near(actual, expected, label = '') {
  assert.ok(Math.abs(actual - expected) < 0.001, label + ' expected ' + expected + ' got ' + actual)
}
function grounded(level = 0) {
  const g = new Game(level)
  g.yaw = 0
  for (let i = 0; i < 60; i++) g.tick(1 / 60)
  return g
}
test('walking camera has headroom inside the collision body', () => {
  const g = grounded()
  near(g.eye.y - g.position.y, 1.95)
  near(physics.body.height - g.eyeHeight, 0.1)
})
test('both commuter batches match shop staff height', () => {
  const person = commuter(false)
  person.computeBoundingBox()
  const height = person.boundingBox.getSize(new Vector3()).y
  assert.ok(Math.abs(scenery.interiors.staff_height - height) < 0.01)
  near(height * scenery.street.pedestrian_scale, height)
})
test('Godot 60 Hz replay matches walk, run, jump, pitched flight, coast, overhead and return', () => {
  const g = grounded()
  for (let i = 0; i <= 230; i++) {
    const sample = trace.find(([tick]) => tick === i)
    if (sample) {
      // The recording uses a 3.4 m eye. Its 21-tick overhead blend ends at the same altitude.
      const overhead = MathUtils.smoothstep(i, 170, 191) - MathUtils.smoothstep(i, 200, 221)
      const recordedOffset = (3.4 - g.eyeHeight) * (1 - overhead)
      const values = [
        g.position.y + (g.overheadView ? g.camera.height : g.eyeHeight) + recordedOffset,
        g.position.z,
        g.velocity.y,
        g.velocity.z,
        g.camera.fov,
      ]
      values.forEach((v, j) => near(v, sample[j + 1], 'tick ' + i + ' field ' + j))
    }
    if (i === 0) g.keys.add('KeyW')
    if (i === 30) g.keys.add('ShiftLeft')
    if (i === 60) g.key('Space')
    if (i === 100) {
      g.look(0, -0.5)
      g.key('Tab')
    }
    if (i === 150) g.keys.delete('KeyW')
    if (i === 170 || i === 200) g.key('KeyQ')
    g.tick(1 / 60)
  }
})
test('overhead wheel moves smoothly and inspection preserves player aim', () => {
  const g = grounded()
  g.look(0.4, -0.6)
  const aim = g.dir
  g.key('Tab')
  g.key('KeyQ')
  g.keys.add('KeyW')
  for (let i = 0; i < 30; i++) g.tick(1 / 60)
  near(g.camera.height, 120.6)
  g.wheel(-1)
  g.look(1, 1)
  g.tick(1 / 60)
  near(g.camera.height, 118.6)
  const angles = new Euler().setFromQuaternion(g.camera.orientation, 'YXZ')
  near(angles.y, -1.1)
  near(angles.x, (-88 * Math.PI) / 180)
  g.key('Tab')
  for (let i = 0; i < 20; i++) g.tick(1 / 60)
  assert.ok(g.overheadView)
  near(g.position.length(), 0)
  g.tick(1 / 60)
  assert.ok(!g.overheadView && !g.flight)
  near(g.camera.height, g.eyeHeight)
  near(g.dir.distanceTo(aim), 0)
})
test('held jump waits a tick for thrust and cannot recharge while held', () => {
  const g = grounded()
  g.keys.add('Space')
  g.key('Space')
  g.tick(1 / 60)
  near(g.velocity.y, 8)
  near(g.energy, 50)
  g.tick(1 / 60)
  near(g.velocity.y, 8.25)
  near(g.energy, 49.8)
  g.energy = 0
  g.tick(1 / 60)
  near(g.energy, 0)
  near(g.velocity.y, 8.25 - 20 / 60)
})
test('control and space do not drive flight, braking costs nothing', () => {
  const g = grounded(1)
  g.score = 200
  g.key('Tab')
  g.keys.add('Space')
  g.look(0, -10)
  near(g.pitch, Math.PI / 2 - 0.1)
  g.tick(1 / 60)
  near(g.position.y, 0)
  g.keys.clear()
  g.keys.add('ControlLeft')
  g.velocity.copy(new Vector3(3, 4, 0))
  g.tick(1 / 60)
  near(g.velocity.y, 3.6)
  near(g.velocity.x, 2.7)
  near(g.score, 200)
})
test('30, 60 and 144 Hz render clocks produce the same flight', () => {
  const results = [30, 60, 144].map((rate) => {
    const g = grounded()
    g.key('Tab')
    g.look(0, -0.6)
    g.keys.add('KeyW')
    g.keys.add('ShiftLeft')
    for (let i = 0; i < rate; i++) g.advance(1 / rate)
    return [g.position, g.velocity, g.camera.fov]
  })
  assert.deepEqual(results[0], results[1])
  assert.deepEqual(results[1], results[2])
})

test('sprint flight stops at thin walls while the other axis slides', () => {
  const g = grounded()
  g.position.y = 20
  g.world.near = [
    { box: new Box3(new Vector3(0.7, 0, -10), new Vector3(0.75, 40, 10)), id: 'wall' },
  ]
  g.key('Tab')
  g.velocity.set(60, 0, -30)
  g.tick(1 / 60)
  near(g.position.x, 0.3)
  near(g.velocity.x, 0)
  assert.ok(g.position.z < -0.4)
})
test('cable attachment blends, accelerates, and releases with tangent momentum', () => {
  const g = grounded()
  const line = cable(new Vector3(0, 6, -15), new Vector3(0, 6, 15))
  g.cables = [line]
  g.tick(1 / 60)
  assert.equal(g.riddenCable, line)
  assert.ok(g.position.y > 0 && g.position.y < 0.1)
  for (let i = 0; i < 25; i++) g.tick(1 / 60)
  near(g.position.y, 2.4)
  g.keys.add('KeyW')
  for (let i = 0; i < 20; i++) g.tick(1 / 60)
  g.key('Space')
  assert.ok(g.velocity.z < -3 && g.velocity.y >= 5)
  g.tick(1 / 60)
  assert.equal(g.riddenCable, undefined)
})
test('prism wheel has a smoothed field of view and a bounded pitch', () => {
  const g = grounded()
  g.viewPrism = { p: new Vector3(0, 15, 0), dir: g.dir }
  g.wheel(-1)
  g.look(0, -3)
  g.tick(1 / 60)
  near(g.prismFov, 75 - 5 / 6)
  near(Math.asin(g.dir.y), Math.PI / 2 - 0.1)
})
