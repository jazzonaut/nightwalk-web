import test from 'node:test'
import assert from 'node:assert/strict'
import { Game, timestep } from '../src/core/game.ts'
import { core, scenery, gameplay, validateAfterDark } from '../src/core/config.ts'
import { refuges, nearestRefuge, covered, seatAt, booth } from '../src/core/refuges.ts'
import { celebrationAge } from '../src/render/celebrations.ts'
import { Vector3 as V } from 'three'

test('street and roof booths support a seated view without moving the collision body', () => {
  const booths = [...new Game().world.cells.values()].flatMap(refuges)
  for (const roof of [false, true]) {
    const p = booths.find((s) => s.roof === roof).center.clone()
    const g = new Game(1)
    g.position.copy(p)
    g.ground = true
    g.tick(timestep)
    const site = nearestRefuge(g.world, p)
    assert.ok(covered(site, g.eye))
    assert.equal(covered(site, site.center.clone().add(new V(0, booth.height + 0.01, 0))), false)
    assert.equal(seatAt(site, site.center.clone().add(new V(0, 0, 2))), undefined)
    assert.ok(g.seat)
    const start = g.position.clone()
    g.key('KeyX')
    assert.ok(g.resting)
    g.tick(timestep)
    assert.ok(g.position.equals(start))
    assert.ok(Math.abs(g.eye.y - site.center.y - gameplay.on_foot.seated_eye_m) < 1e-5)
    g.key('KeyH')
    assert.ok(g.resting && g.immersive)
    g.key('KeyW')
    assert.equal(g.resting, undefined)
    g.flight = true
    assert.equal(g.seat, undefined)
  }
})
test('walking motion follows footfalls and can be disabled without stopping movement', () => {
  const g = new Game(1)
  g.keys.add('KeyW')
  for (let i = 0; i < 65; i++) g.tick(timestep)
  assert.ok(Number.isFinite(g.lastStep))
  assert.ok(Math.abs(g.walkOffset) > 0)
  const before = g.position.clone()
  assert.equal(core.ui.camera_bob, true)
  try {
    core.ui.camera_bob = false
    g.tick(timestep)
    assert.equal(g.walkOffset, 0)
    assert.ok(g.position.distanceTo(before) > 0)
  } finally {
    core.ui.camera_bob = true
  }
})
test('releasing movement settles the camera without another oscillation, even while coasting', () => {
  for (const sprint of [false, true]) {
    // Settle at street level before starting the walk.
    const game = new Game(0)
    game.position.y = 0
    game.ground = true
    game.keys.add('KeyW')
    if (sprint) game.keys.add('ShiftLeft')
    for (let i = 0; i < 18; i++) game.tick(timestep)
    const initial = game.walkOffset
    assert.ok(Math.abs(initial) > 0)
    game.keys.clear()
    let previous = 1
    for (let i = 0; i < Math.ceil(gameplay.on_foot.bob_stop_s / timestep); i++) {
      game.tick(timestep)
      const fraction = game.walkOffset / initial
      assert.ok(fraction >= 0 && fraction <= previous)
      previous = fraction
    }
    assert.equal(game.walkOffset, 0)
    game.tick(timestep)
    assert.equal(game.walkOffset, 0)
  }
})

test('celebrations survive time jumps and reject bad event ranges', () => {
  const time = 845.04
  const phase = celebrationAge(633228642, time)
  assert.ok(phase > 2 && phase < 3)
  assert.equal(celebrationAge(633228642, 4) > 6, true)
  assert.equal(celebrationAge(633228642, time), phase)
  for (const bad of [
    { event_cycle_seconds: 0 },
    { outage_seconds: 60 },
    { fireworks_chance: NaN },
    { tank_chance: 1.1 },
    { patina: -1 },
  ]) {
    assert.throws(() => validateAfterDark({ ...scenery.after_dark, ...bad }), RangeError)
  }
  assert.throws(
    () => validateAfterDark(undefined, { ...gameplay.on_foot, bob_stop_s: 0 }),
    RangeError,
  )
  assert.throws(
    () => validateAfterDark(undefined, { ...gameplay.on_foot, settle_seconds: 0 }),
    RangeError,
  )
})
