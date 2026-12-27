// Match the camera, vehicle axles and upper floors across steep signed boulevards.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Quaternion, Vector3 } from 'three'
import { courtAt, courtKit } from '../src/core/sky-courts.ts'
import { streetElevation } from '../src/core/street-elevation.ts'
import { eyeHeight } from '../src/core/player-camera.ts'
import { CourtSurface } from '../src/render/court-surface.ts'
import { alignToRoad } from '../src/render/road-pose.ts'

test('both terminals, the tram, and the high garden share one level over steep streets', () => {
  const surface = new CourtSurface()
  for (const [i, j] of [
    [1, -3],
    [-1, -3],
    [2, 3],
    [-2, 0],
  ]) {
    const c = courtAt(i, j)
    surface.update([c], c.x, c.z)
    const level = streetElevation(c.x, c.z)
    assert.ok(
      Math.abs(streetElevation(c.x, c.z - c.reach) - streetElevation(c.x, c.z + c.reach)) > 10,
    )
    for (let z = c.z - c.reach; z <= c.z + c.reach; z++) {
      for (const x of [c.x - courtKit.walk, c.x, c.x + courtKit.walk]) {
        const street = streetElevation(x, z)
        assert.equal(surface.eyeDatum(x, eyeHeight, z, street), street)
        for (const y of [c.market, c.way.floor, c.upper]) {
          assert.ok(Math.abs(surface.eyeDatum(x, y + eyeHeight, z, street) - level) < 1e-5)
        }
      }
    }
    for (const lift of c.lines.filter((l) => l.kind === 'Street lift')) {
      const street = streetElevation(lift.x, lift.z)
      for (const t of [0, 0.5, 1]) {
        const y = lift.y + t * lift.rise
        const cabin = surface.datum(lift.x, y, lift.z, street)
        assert.ok(Math.abs(cabin - surface.eyeDatum(lift.x, y + eyeHeight, lift.z, street)) < 1e-5)
        if (!t) assert.equal(cabin, street)
        if (t === 1) assert.ok(Math.abs(cabin - level) < 1e-5)
      }
    }
    const q = new Quaternion()
    alignToRoad(new Vector3(c.x, c.way.floor, c.z), 0, q, -2, 2, surface)
    assert.ok(q.angleTo(new Quaternion()) < 1e-6)
    surface.update([], c.x, c.z)
    assert.equal(surface.datum(c.x, c.market, c.z, 0), 0)
  }
})
