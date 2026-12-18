import { test } from 'node:test'
import assert from 'node:assert/strict'
import { core, scenery, validateWindDebris } from '../src/core/config.ts'
import { debrisPaths, WindDebris } from '../src/render/wind-debris.ts'
import { onStreet, onTable } from '../src/core/street-plan.ts'
import { touchesChannel } from '../src/core/waterways.ts'
import { Scene, Vector3 } from 'three'

test('wind debris stays on dry roads and follows the wind', () => {
  const d = scenery.street.wind_debris_travel_m / 2
  let paper = false,
    leaf = false
  for (const [cx, cz] of [
    [0, 0],
    [48, 48],
    [90, -98],
    [-64, 222],
  ]) {
    for (const [x, z, dx, dz, phase, period, seed, tile] of debrisPaths(cx, cz)) {
      assert.ok(dx * core.weather.wind_x + dz * core.weather.wind_z > 0)
      assert.ok(Number.isFinite(phase + period + seed) && period > 0)
      if (tile < 0) leaf = true
      else paper = true
      for (const t of [-d, 0, d]) {
        const a = x + dx * t,
          b = z + dz * t
        assert.ok(onStreet(a, b) && !onTable(a, b) && !touchesChannel(a, b))
      }
    }
  }
  assert.ok(paper && leaf)
})
test('neighbouring scraps have independent timing and distinct leaf shapes', () => {
  const paths = [...debrisPaths(0, 0)]
  const leaves = new Set(paths.map((p) => p[7]).filter((tile) => tile < 0))
  assert.equal(leaves.size, 4)
  for (let i = 1; i < paths.length; i++) {
    const a = paths[i - 1],
      b = paths[i]
    if (a[0] === b[0] && a[1] === b[1]) {
      assert.notEqual(a[4], b[4])
      assert.notEqual(a[5], b[5])
    }
  }
})
test('gusts stay anchored across uploads and disappear at altitude', () => {
  const scene = new Scene(),
    batch = new WindDebris(scene, {}, '')
  const eye = new Vector3(63, 2, 0)
  batch.update(eye)
  const mesh = scene.children[0],
    g = mesh.geometry
  assert.ok(mesh.visible && g.instanceCount > 0)
  const paths = () => Array.from(g.attributes.gust.array.slice(0, g.instanceCount * 4))
  const before = paths()
  batch.update(new Vector3(70, 2, 0))
  assert.deepEqual(
    paths(),
    Array.from(debrisPaths(70, 0)).flatMap((p) => p.slice(4).map(Math.fround)),
  )
  batch.update(eye)
  assert.deepEqual(paths(), before)
  batch.update(new Vector3(63, 100, 0))
  assert.equal(mesh.visible, false)
  assert.deepEqual([...debrisPaths(0, 0, 8, 0)], [])
})
test('wind settings reject invalid loop steps, ranges and velocities', () => {
  for (const patch of [
    { litter_spacing: 0 },
    { wind_debris_chance: 1.5 },
    { wind_debris_travel_m: 0 },
    { wind_debris_range_m: Infinity },
    { wind_debris_lift_m: NaN },
  ])
    assert.throws(() => validateWindDebris({ ...scenery.street, ...patch }), RangeError)
  assert.throws(
    () => validateWindDebris(scenery.street, { ...core.weather, wind_z: NaN }),
    RangeError,
  )
})
