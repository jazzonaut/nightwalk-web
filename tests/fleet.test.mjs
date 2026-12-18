import assert from 'node:assert/strict'
import test from 'node:test'
import {
  airframeNames,
  airframe,
  fleetLivery,
  landing,
  foldedDepth,
} from '../src/render/airframes.ts'
import { scenery, skycraft, worldgen } from '../src/core/config.ts'

test('local drifters show every cab shape and retain their own paint and number', () => {
  const local = [8, 9, 10, 11].map((i) => fleetLivery('drifter', i))
  assert.equal(new Set(local.map((c) => c.model)).size, 3)
  assert.equal(new Set(local.map((c) => c.paint)).size, 4)
  const fleet = Array.from({ length: skycraft.pool.max_pool_size }, (_, i) =>
    fleetLivery('drifter', i),
  )
  assert.equal(new Set(fleet.map((c) => c.number)).size, fleet.length)
  assert.equal(new Set(fleet.map((c) => c.paint)).size, scenery.fleet.paint.length)
  assert.deepEqual(local, fleet.slice(8, 12))
  assert.equal(airframeNames[fleetLivery('express', 7).model], 'Needle')
  assert.equal(airframeNames[fleetLivery('commuter', 7).model], 'Northline')
})
test('each airframe is one indexed mesh with complete shader inputs', () => {
  for (const name of airframeNames) {
    const g = airframe(name)
    assert.ok(g.index.count % 3 === 0)
    for (const a of ['position', 'normal', 'surface', 'uv']) {
      assert.equal(g.attributes[a].count, g.attributes.position.count)
      assert.ok(g.attributes[a].array.every(Number.isFinite))
    }
    if (name !== 'Needle') {
      g.computeBoundingBox()
      assert.ok(Math.abs(g.boundingBox.min.y + foldedDepth) < 1e-5)
    }
    g.dispose()
  }
})
test('street and rooftop gear touch the surface at both scale extremes and retract symmetrically', () => {
  const { gear_height, idle_height, scale_jitter } = skycraft.render
  assert.ok(gear_height > 0 && idle_height > 0)
  for (const profile of ['commuter', 'drifter'])
    for (const jitter of [-scale_jitter, scale_jitter]) {
      const scale = skycraft[profile].base_scale * (1 + jitter)
      const landingHeight = profile === 'commuter' ? 122 : 0
      const p = { y: landingHeight + skycraft.landing.settle_altitude }
      const c = { phase: 'rest', profile, landingHeight, p, scale }
      const { drop, travel, idle } = landing(c)
      assert.equal(idle, 1)
      const floor = landingHeight + (profile === 'drifter' ? worldgen.roads.road_height : 0)
      assert.ok(Math.abs(p.y - drop - scale * (foldedDepth + travel) - floor) < 1e-6)
      p.y += gear_height / 2
      assert.deepEqual(landing({ ...c, phase: 'land' }), landing({ ...c, phase: 'rise' }))
      assert.ok(landing(c).travel > 0 && landing(c).travel < travel)
      p.y += gear_height
      assert.deepEqual(landing(c), { drop: 0, travel: 0, idle: 0 })
    }
})

test('taxi jets, wakes and downwash respond to flight phase and idle power', async () => {
  const { DriveEffects } = await import('../src/render/drive-effects.ts')
  const { Quaternion, Vector3 } = await import('three')
  const effects = new DriveEffects()
  const p = new Vector3(0, 3, 0)
  const pose = new Quaternion()
  const sample = (phase, speed, idle) => {
    effects.begin(0)
    effects.add({ phase, speed, p, landingHeight: 0, scale: 1 }, 'Crown', p, pose, 1, idle)
    effects.flush()
    return effects.mesh.count
  }
  assert.equal(sample('rest', 0, 1), 0)
  assert.equal(sample('rise', 0, 0.5), 5)
  assert.equal(sample('land', 0, 0.5), 5)
  assert.equal(sample('cruise', 0, 0), 4)
  assert.equal(sample('cruise', skycraft.drifter.speed, 0), 6)
})
