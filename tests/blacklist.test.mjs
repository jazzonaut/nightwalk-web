// The three real city sightlines double as deterministic ballistics fixtures.
import test from 'node:test'
import { opening } from '../src/core/contracts.ts'
import assert from 'node:assert/strict'
import { Game } from '../src/core/game.ts'
import { blacklist, validateBlacklist } from '../src/core/config.ts'

test('range rejects invalid movement, time, coordinates and optics', () => {
  for (const change of [
    { stations_m: [] },
    { stations_m: [blacklist.target_m] },
    { range_m: 100 },
    { target_m: [0, 0] },
    { zoom_min: 1 },
    { zoom_max: 2 },
    { zoom_step: 1 },
    { recovery_s: 0 },
    { vehicle_damage_fraction: 1.01 },
    { vehicle_alarm_s: -1 },
    { blood_spray_speed_mps: 0 },
    { splatter_s: -1 },
    { crowd_run_multiplier: 0.5 },
    { pedestrian_fall_s: 0 },
    { stride_m: 0 },
    { speed_mps: 1 },
    { fog_scale: 2 },
    { gravity_mps2: NaN },
    { gravity_mps2: 1000 },
    { overclock_scale: 1 },
    { thread_turn_rad: Math.PI / 2 },
    { thread_terminal_mps: 0 },
    { thread_brake_fraction: 1.5 },
    { thread_cruise_s: 0.05 },
    { thread_wide_deg: 180 },
    { thread_fov_deg: 90 },
  ]) {
    assert.throws(() => validateBlacklist({ ...blacklist, ...change }))
  }
})

test('patrol reverses and range controls preserve zoom, clear shots and cycle roofs', () => {
  const game = new Game()
  game.startRange()
  const range = game.range
  const start = game.position.clone()
  game.click(true)
  for (let i = 0; i < 25; i++) game.wheel(-1)
  game.key('KeyW')
  for (let i = 0; i < 240; i++) game.tick(1 / 60)
  assert.equal(range.heading, -1)
  assert.deepEqual(game.position, start)
  assert.ok(Math.abs(range.zoom - blacklist.zoom_max) < 0.01)
  game.click()
  game.click()
  assert.deepEqual(game.cues, ['Rifle'])
  game.key('KeyR')
  assert.deepEqual(game.cues, [])
  assert.equal(range.scoped, true)
  assert.equal(range.state, 'ready')
  assert.equal(range.recoil, 0)
  assert.deepEqual(range.target.toArray(), blacklist.target_m)
  for (const station of [1, 2, 0]) {
    game.key('KeyV')
    assert.equal(range.station, station)
    assert.deepEqual(game.position.toArray(), blacklist.stations_m[station])
  }
})

test('lead and gravity compensation reach the moving target on every roof', () => {
  const game = new Game()
  game.startRange()
  const range = game.range
  for (const station of [0, 1, 2]) {
    range.reset(game, station)
    game.key('KeyE')
    assert.ok(Math.abs(range.reading - range.distance) < 1)
    const seconds = range.distance / blacklist.speed_mps
    const aim = range.target.clone().sub(game.eye)
    aim.x += seconds * blacklist.walk_mps
    aim.y += blacklist.height_m * 0.6 + (blacklist.gravity_mps2 * seconds ** 2) / 2
    game.yaw = Math.atan2(-aim.x, -aim.z)
    game.pitch = Math.asin(aim.y / aim.length())
    game.click()
    game.advance(0.1)
    assert.equal(range.hit, false)
    for (let i = 0; i < 50; i++) game.tick(1 / 60)
    assert.equal(range.hit, true)
    assert.deepEqual(game.cues, ['Rifle', 'Confirm'])
    assert.ok(Math.abs(range.flight * 1000 - seconds * 1000) < 3)
  }
})

test('the scope cancels drop at each roof without tracking the moving patrol', () => {
  const game = new Game()
  game.startRange()
  const range = game.range
  game.click(true)
  for (const station of [0, 1, 2]) {
    range.reset(game, station)
    const aim = range.target.clone().sub(game.eye)
    aim.x += (blacklist.walk_mps * range.distance) / blacklist.speed_mps
    aim.y += blacklist.height_m * 0.64
    game.yaw = Math.atan2(-aim.x, -aim.z)
    game.pitch = Math.asin(aim.y / aim.length())
    const eye = game.eye
    const direction = game.dir
    game.click()
    assert.ok(Math.abs(range.velocity.length() - blacklist.speed_mps) < 1e-8)
    for (let i = 0; i < 50; i++) game.tick(1 / 60)
    assert.equal(range.hit, true)
    const impact = range.impact.clone().sub(eye)
    const verticalError = impact.y - (direction.y * impact.z) / direction.z
    assert.ok(Math.abs(verticalError) < 0.01, 'scope error in metres ' + verticalError)
  }
  range.reset(game, 2)
  game.click()
  for (let i = 0; i < 50; i++) game.tick(1 / 60)
  assert.equal(range.hit, false)
})

test('a distant centre shot misses and nearer geometry intercepts a close shot', () => {
  const game = new Game()
  game.startRange()
  const range = game.range
  range.reset(game, 2)
  game.click()
  for (let i = 0; i < 60; i++) game.tick(1 / 60)
  assert.equal(range.hit, false)
  assert.deepEqual(game.cues, ['Rifle', 'Deflect'])
  range.reset(game, 0)
  game.world.hit = (origin, dir) => origin.clone().addScaledVector(dir, 2)
  game.click()
  game.tick(1 / 60)
  assert.equal(range.hit, false)
  assert.equal(range.state, 'complete')
  assert.ok(range.impactTime > 0)
  assert.ok(Math.abs(range.impact.distanceTo(game.eye) - 2) < 1e-5)
  assert.deepEqual(range.projectile, range.impact)
})

test('a roaming shooter cannot accelerate Thread or launch a nonfinite round', () => {
  const game = new Game(0, 'deployment', { fixed: opening() })
  for (const distance of [0, blacklist.speed_mps * blacklist.thread_cruise_s * 2]) {
    game.startDeployment()
    const range = game.range
    game.position.copy(range.target)
    game.position.y -= game.eyeHeight
    game.position.x += distance
    range.distance = range.target.distanceTo(game.eye)
    game.click(true)
    game.key('KeyF')
    game.click()
    assert.ok(Math.abs(range.velocity.length() - blacklist.speed_mps) < 1e-6)
    assert.ok(range.scale > 0 && range.scale < 1)
  }
})

test('Overclock slows the city and the patrol together while the optics stay responsive', () => {
  const game = new Game()
  game.startRange()
  game.key('KeyQ')
  game.click(true)
  for (let i = 0; i < 60; i++) game.tick(1 / 60)
  assert.ok(game.time < 0.2)
  assert.equal(game.range.elapsed, game.time)
  assert.ok(game.range.zoom > 3.99)
  assert.ok(Math.abs(game.range.scale - blacklist.overclock_scale) < 0.001)
  game.key('KeyQ')
  for (let i = 0; i < 60; i++) game.tick(1 / 60)
  assert.ok(game.range.scale > 0.999)
})

test('Thread preserves the flight time of an unsteered hit and returns to the rifle', () => {
  const game = new Game()
  game.startRange()
  game.key('KeyF')
  game.key('KeyT')
  game.click()
  const yaw = game.yaw
  for (let i = 0; i < 600 && game.range.tracking; i++) {
    game.look(0.3, -0.2)
    game.tick(1 / 60)
  }
  assert.equal(game.yaw, yaw)
  assert.equal(game.range.hit, true)
  assert.equal(game.range.tracking, false)
  assert.ok(game.range.rideTime > 3)
  assert.ok(Math.abs(game.range.flight - 0.146) < 0.002)
  assert.equal(game.range.deflection, 0)
  assert.ok(game.range.returnTime > 0)
})

test('a controlled correction can recover the long shot with the same collision rules', () => {
  const game = new Game()
  game.startRange()
  const range = game.range
  range.reset(game, 2)
  game.key('KeyF')
  game.click()
  for (let i = 0; i < 60; i++) game.tick(1 / 60)
  // Aim above and ahead of the patrol using the remaining travel time.
  const t = range.remaining / blacklist.speed_mps
  const aim = range.target.clone().sub(range.projectile)
  aim.x += t * blacklist.walk_mps
  aim.y += blacklist.height_m * 0.64 + (blacklist.gravity_mps2 * t * t) / 2
  const v = range.velocity
  const dx = Math.atan2(aim.x, -aim.z) - Math.atan2(v.x, -v.z)
  const dy = Math.asin(v.y / v.length()) - Math.asin(aim.y / aim.length())
  game.look(dx / blacklist.thread_sensitivity, dy / blacklist.thread_sensitivity)
  for (let i = 0; i < 600 && range.tracking; i++) game.tick(1 / 60)
  assert.equal(range.hit, true)
  assert.ok(range.deflection < 1 && range.deflection > 0)
  assert.deepEqual(game.cues, ['Rifle', 'Confirm'])
})

test('steering is bounded, clears on pause and does not follow the camera back', () => {
  const game = new Game()
  game.startRange()
  game.key('KeyF')
  game.click()
  const range = game.range
  game.look(2, 0)
  game.clearInput()
  game.tick(1 / 60)
  assert.equal(range.deflection, 0)
  game.look(10, 0)
  game.tick(1 / 60)
  assert.ok(range.deflection > 0.999)
  const x = range.velocity.x
  game.look(1, 0)
  game.tick(1 / 60)
  assert.equal(range.velocity.x, x)
  game.clearInput()
  game.look(-0.1, 0)
  game.tick(1 / 60)
  assert.ok(range.velocity.x < x)
  assert.ok(range.deflection < 0.99)
  game.click(true)
  assert.equal(range.tracking, false)
  assert.equal(range.state, 'flight')
  game.key('KeyR')
  assert.equal(range.state, 'ready')
  assert.equal(range.deflection, 0)
  assert.equal(range.returnTime, 0)
})
