import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 as V, ConeGeometry, CylinderGeometry } from 'three'
import { Game } from '../src/core/game.ts'
import { crystal } from '../src/core/routing.ts'
import { strutFrame, platonicSolids } from '../src/render/crystals.ts'
import { gameplay, beacons } from '../src/core/config.ts'
import { ObjectLights } from '../src/render/object-lights.ts'
import { Color } from 'three'

test('wire cages follow the actual polyhedron edges, excluding coplanar diagonals', () => {
  const shapes = platonicSolids()
  for (const geometry of shapes) {
    geometry.computeBoundingBox()
    assert.ok(Math.abs(geometry.boundingBox.max.y - 1) < 0.00001)
  }
  shapes.push(new ConeGeometry(1, 2, 6), new CylinderGeometry(1, 1, 1, 6))
  assert.deepEqual(
    shapes.map((shape) => strutFrame(shape, 0.01).index.count / 36),
    [6, 12, 12, 30, 30, 12, 18],
  )
})
test('starting collectible is the Godot icosahedron and its plasma expires without a score', () => {
  const game = new Game(0)
  const site = game.world.sites.find((q) => q.id === '0/-1/park1')
  assert.equal(site.shape, 4)
  game.position.copy(site.p)
  game.tick(1 / 60)
  assert.equal(game.bursts[0].site.id, site.id)
  for (let i = 0; i < gameplay.collectibles.particle_duration * 60 + 2; i++) game.tick(1 / 60)
  assert.equal(game.bursts.length, 0)
})
test('signal starts at pyramid apex and bends at the first prism', () => {
  const game = new Game(0)
  const site = game.world.sites.find((q) => q.id === '0/-1/1')
  game.position.copy(site.p)
  game.key('KeyE')
  game.tick(1 / 60)
  assert.deepEqual(game.beam[0], crystal(site))
  assert.equal(game.beam[0].y, site.p.y + beacons.beacon.height)
  assert.equal(game.beam[1], game.prisms[0].p)
})
test('surface lighting keeps the four closest sources and resets between frames', () => {
  const lights = new ObjectLights()
  lights.reset(new V())
  for (const x of [8, 3, 4, 5, 7, 2, 1]) lights.add(new V(x, 0, 0), new Color(), 1, 8)
  assert.equal(lights.uniforms.objectCount.value, 4)
  assert.deepEqual(lights.uniforms.objectCenters.value.map((p) => p.x).sort(), [1, 2, 3, 4])
  lights.reset(new V())
  assert.equal(lights.uniforms.objectCount.value, 0)
})
test('the light height bound follows retained spheres through replacement and reset', () => {
  const lights = new ObjectLights()
  lights.reset(new V())
  lights.add(new V(0, 20, 0), new Color(), 1, 10)
  for (const y of [1, 2, 3, 4]) lights.add(new V(0, y, 0), new Color(), 1, y === 2 ? 8 : 1)
  lights.finish()
  assert.equal(lights.uniforms.objectTop.value, 10)
  lights.reset(new V())
  lights.finish()
  assert.equal(lights.uniforms.objectTop.value, 0)
  lights.add(new V(0, -5, 0), new Color(), 1, 3)
  lights.finish()
  assert.equal(lights.uniforms.objectTop.value, -2)
})
