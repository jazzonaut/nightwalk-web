// Physical road and altitude invariants across streamed neighbourhoods.
import { Game } from '../src/core/game.ts'
import { move } from '../src/core/movement.ts'
import { actions } from '../src/core/actions.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { worldgen } from '../src/core/config.ts'
import {
  gradeStep,
  streetStep,
  curveLength,
  streetElevation,
  gradeAlong,
  validateRelief,
} from '../src/core/street-elevation.ts'
import { bankSample } from '../src/core/waterways.ts'
import { groundHeight } from '../src/core/terrain.ts'
import { World } from '../src/core/world.ts'

test('road profiles reject stalled, inverted and unbounded grades', () => {
  for (const patch of [
    { max_grade: 0 },
    { intersection_grade: 0.5 },
    { summit_m: 10000 },
    { wave_m: 0 },
    { downtown_radius_m: NaN },
  ]) {
    assert.throws(() => validateRelief({ ...worldgen.relief, ...patch }), RangeError)
  }
})

test('continuous grades across signed streaming boundaries, level riverbanks and expressway', () => {
  let peak = 0
  for (let i = -300; i <= 300; i++) {
    const x = i * gradeStep
    assert.equal(streetElevation(x, 0), 0)
    for (let channel = -3; channel <= 3; channel++) {
      const bank = bankSample(channel, i)
      for (const z of [bank.low, bank.high]) assert.equal(streetElevation(x, z), 0)
    }
    for (let j = -150; j <= 150; j++) {
      const z = j * gradeStep
      const y = streetElevation(x, z)
      peak = Math.max(peak, y)
      for (const other of [streetElevation(x + gradeStep, z), streetElevation(x, z + gradeStep)])
        assert.ok(Math.abs(other - y) <= worldgen.relief.max_grade * gradeStep + 1e-5)
    }
  }
  assert.ok(peak > worldgen.relief.summit_m / 2)
})

test('steep zebra approaches change grade gradually on both sides of the waterfront', () => {
  for (const [x, z, direction] of [
    [-280, 288, 1],
    [-184, -480, -1],
  ]) {
    let previous = 0,
      steepest = 0
    for (let u = x - gradeStep; u < x + gradeStep; u += streetStep) {
      const grade =
        (direction * (streetElevation(u + streetStep, z) - streetElevation(u, z))) / streetStep
      assert.ok(grade >= -1e-5 && grade <= worldgen.relief.max_grade + 1e-5)
      assert.ok(
        Math.abs(grade - previous) <= (worldgen.relief.max_grade * streetStep) / curveLength + 1e-5,
      )
      previous = grade
      steepest = Math.max(steepest, grade)
    }
    assert.ok(steepest > 0.15)
  }
})

test('the avenue climbs to a crest and a horizontal sightline hits its rising pavement', () => {
  const x = 192,
    z = 344
  assert.ok(gradeAlong(x, z, 0, 1) > 0.15)
  assert.ok(gradeAlong(x, 456, 0, 1) < -0.1)
  const normal = new Vector3()
  const p = new World().sight(new Vector3(x, 2, z), new Vector3(0, 0, 1), 50, normal)
  assert.ok(normal.y > 0 && p.z > z && p.z < z + 50)
  assert.ok(Math.abs(groundHeight(x, p.z) - streetElevation(x, z) - 2) < 1e-5)
})

test('walking climbs the street and level flight holds altitude over a chunk boundary', () => {
  const game = new Game(0)
  game.position.set(192, 0, 338)
  game.world.update(game.position)
  game.yaw = Math.PI
  game.pitch = 0
  game.keys.add(actions.forward)
  game.ground = true
  const start = game.altitude
  for (let i = 0; i < 240; i++) move(game, 1 / 60)
  assert.ok(game.ground && game.altitude > start + 5)
  game.flight = true
  game.ground = false
  game.position.y = 250
  const altitude = game.altitude
  for (let i = 0; i < 120; i++) move(game, 1 / 60)
  assert.ok(game.position.z > 384)
  assert.ok(Math.abs(game.altitude - altitude) < 1e-6)
})
