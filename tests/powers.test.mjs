// Power inputs, timing, damage and traffic impulses without a renderer.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Box3, Vector3 } from 'three'
import { Game, timestep } from '../src/core/game.ts'
import { actions } from '../src/core/actions.ts'
import { gameplay, validatePowers } from '../src/core/config.ts'
import { action, bindings, restoreBindings } from '../src/ui/controls.ts'

const cfg = gameplay.powers

test('Z and C are available after loading an old default courier binding', () => {
  const old = { ...bindings }
  try {
    restoreBindings({ KeyC: 'KeyC' })
    assert.equal(action('KeyC'), actions.spectral)
    assert.equal(action('KeyU'), actions.courier)
    assert.equal(action('KeyZ'), actions.gravity_well)
    restoreBindings({ KeyC: 'KeyJ' })
    assert.equal(action('KeyJ'), actions.courier)
  } finally {
    Object.assign(bindings, old)
  }
})

test('the well lifts a moving car, spares buses and releases it on the next press', () => {
  const g = new Game(1)
  g.position.set(0, 0, 0)
  g.tick(timestep)
  g.pitch = g.yaw = 0
  g.key(actions.gravity_well)
  const powers = g.powers
  assert.equal(powers.centre.z, -cfg.well_range_m)
  assert.equal(powers.centre.y, cfg.well_height_m)
  const start = powers.centre.clone()
  const cars = g.street.traffic.cars
  const car = cars.find((c) => c.kind !== 'bus' && c.p.distanceTo(start) < cfg.well_radius_m)
  assert.ok(car)
  for (let i = 0; i < 100; i++) g.tick(timestep)
  assert.ok(car.free && car.p.y > 2)
  assert.ok(cars.filter((c) => c.kind === 'bus').every((c) => !c.free))
  assert.deepEqual(powers.centre, start)
  const before = car.free.velocity.clone()
  const vertical = car.free.vertical
  g.key(actions.gravity_well)
  g.tick(timestep)
  assert.ok(
    Math.hypot(car.free.velocity.distanceTo(before), car.free.vertical - vertical) >
      cfg.release_mps / 2,
  )
  for (let i = 0; i < 120; i++) g.tick(timestep)
  assert.ok(!powers.active)
  assert.ok(car.p.y < 2)
})

test('the well takes walkers off their routes, orbits them and releases once', () => {
  const g = new Game(0)
  g.position.set(0, 0, 0)
  g.tick(timestep)
  g.pitch = g.yaw = 0
  const foot = g.street.traffic.foot
  g.key(actions.gravity_well)
  for (let i = 0; i < 100; i++) g.tick(timestep)
  const crowd = foot.fallen.filter((p) => p.motion?.centre.y > cfg.well_height_m)
  assert.ok(crowd.length >= 2)
  const person = crowd[0]
  assert.ok(!foot.walkers.some((w) => w.id === person.id))
  const { velocity, centre } = person.motion
  const radial = centre.clone().sub(g.powers.centre)
  assert.ok(Math.abs(radial.x * velocity.z - radial.z * velocity.x) > 1)
  const before = velocity.clone()
  g.key(actions.gravity_well)
  g.tick(timestep)
  const impulse = velocity.clone().sub(before)
  assert.ok(impulse.y > 0 && impulse.dot(radial) > 0)
  before.copy(velocity)
  g.tick(timestep)
  assert.ok(velocity.distanceTo(before) < 1)
  for (let i = 0; i < 180; i++) g.tick(timestep)
  assert.ok(!person.motion)
})

test('a well respects cover, indoor walkers, range and already detached crossings', () => {
  const g = new Game(0)
  g.position.set(0, 0, 0)
  g.tick(timestep)
  const traffic = g.street.traffic,
    foot = traffic.foot
  const [covered, inside, far] = foot.walkers.filter((w) => !w.threshold && !w.indoors)
  covered.p.set(0, 0, -6)
  far.p.set(0, 0, -cfg.well_radius_m - 2)
  inside.p.set(1, 0, -2)
  inside.indoors = true
  g.powers.centre.set(0, cfg.well_height_m, 0)
  g.powers.age = 1
  g.powers.remaining = 2
  g.world.ledges.push({ box: new Box3(new Vector3(-1, 0, -4), new Vector3(1, 7, -3)) })
  const crossing = { x: 4, z: 0, alongX: true, half: 2, offset: 0.12, raised: true }
  traffic.walkers = [crossing]
  g.powers.attract(g, timestep)
  g.powers.attract(g, timestep)
  assert.ok([covered, inside, far].every((w) => foot.walkers.includes(w)))
  assert.equal(foot.fallen.filter((p) => p.crossing === crossing && p.motion).length, 1)
  g.world.ledges.pop()
  g.powers.attract(g, timestep)
  assert.ok(!foot.walkers.includes(covered))
})

test('scan uses real time during Overclock and the well follows simulation seconds', () => {
  const g = new Game(1)
  g.key(actions.spectral)
  g.key(actions.overclock)
  g.key(actions.gravity_well)
  for (let i = 0; i < 90; i++) g.tick(timestep)
  assert.equal(g.powers.scan, 1)
  assert.ok(g.powers.age < 1)
  g.key(actions.spectral)
  for (let i = 0; i < 90; i++) g.tick(timestep)
  assert.equal(g.powers.scan, 0)
  g.key(actions.spectral)
  g.takeBlast(100)
  assert.ok(!g.powers.active && !g.powers.spectral)
})

test('Fold reverses in real time, works with the scanner and resets on death', () => {
  const g = new Game(1)
  assert.equal(action('KeyI'), actions.fold)
  g.key(actions.overclock)
  g.key(actions.spectral)
  g.key(actions.fold)
  const p = g.powers
  p.tick(0, cfg.fold_duration_s / 2)
  assert.equal(p.fold, 0.5)
  g.key(actions.fold)
  p.tick(0, cfg.fold_duration_s / 4)
  assert.equal(p.fold, 0.25)
  p.tick(0, cfg.fold_duration_s)
  assert.equal(p.fold, 0)
  g.key(actions.fold)
  p.tick(0, cfg.fold_duration_s * 2)
  assert.equal(p.fold, 1)
  assert.equal(p.scan, 1)
  g.takeBlast(100)
  assert.ok(!p.folding && !p.fold)
})

test('a well expires without another input and rejects unsafe configuration', () => {
  const g = new Game(1)
  g.key(actions.gravity_well)
  for (let i = 0; i < cfg.well_duration_s / timestep + 2; i++) g.powers.tick(timestep, timestep)
  assert.ok(!g.powers.active)
  for (const bad of [
    { well_range_m: Infinity },
    { scan_duration_s: 0 },
    { fold_duration_s: 0 },
    { fold_fog_scale: 2 },
    { fold_radius_m: 0.01 },
    { fold_start_m: 500 },
    // The semicircle fits, but the inverted street would end before the eye.
    { fold_start_m: 100, fold_radius_m: 110 },
    { well_duration_s: cfg.collapse_s },
    { well_radius_m: cfg.core_radius_m },
    { orbit_mps: 0 },
  ])
    assert.throws(() => validatePowers({ ...cfg, ...bad }), RangeError)
})
