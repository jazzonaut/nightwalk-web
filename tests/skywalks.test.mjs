import test from 'node:test'
import assert from 'node:assert/strict'
import { Game, timestep } from '../src/core/game.ts'
import { validateSkywalks, gameplay, worldgen, physics } from '../src/core/config.ts'
import { Lift, rise } from '../src/core/skywalks.ts'
import { Vector3 } from 'three'

function mall() {
  const g = new Game(1)
  const s = g.world.skywalks.find((s) => s.x === -48 && s.z === 26.75)
  assert.ok(s?.next)
  g.position.set(-54.6, 0, 19)
  g.yaw = 0
  g.tick(timestep)
  g.key('KeyV')
  assert.ok(g.walkingOnly)
  g.key('Tab')
  assert.ok(!g.flight)
  return g
}
function advance(g, count) {
  for (let i = 0; i < count; i++) g.tick(timestep)
}
// Decelerate with the same stopping distance as ordinary keyboard input.
function walk(g, axis, target) {
  const dir = Math.sign(target - g.position[axis])
  const key = (axis === 'x' ? ['KeyA', 'KeyD'] : ['KeyW', 'KeyS'])[Number(dir > 0)]
  for (let i = 0; i < 480; i++) {
    if (Math.abs(target - g.position[axis]) < 0.2 && Math.abs(g.velocity[axis]) < 0.02) break
    if (
      (target - g.position[axis]) * dir >
      0.04 + g.velocity[axis] ** 2 / (2 * physics.movement.friction)
    )
      g.keys.add(key)
    else g.keys.delete(key)
    g.tick(timestep)
  }
  g.keys.delete(key)
  assert.ok(
    Math.abs(g.position[axis] - target) < 0.21,
    axis + ' goal ' + target + ' stopped at ' + g.position.toArray(),
  )
}
function flight(g) {
  walk(g, 'z', 32)
  walk(g, 'x', -52.6)
  walk(g, 'z', 20.75)
}
test('the signed lift entrance is reachable from spawn without thrust', () => {
  const g = new Game(1)
  advance(g, 90)
  g.yaw = 0
  g.key('KeyV')
  assert.ok(g.walkingOnly)
  walk(g, 'x', -42.5)
  walk(g, 'z', 24.25)
  assert.ok(g.vertical.nearby(g)?.inside)
})

test('stairs and the inter-block skywalk form a continuous route on foot', () => {
  const g = mall()
  flight(g)
  assert.equal(g.position.y, rise)
  walk(g, 'x', -54.6)
  flight(g)
  assert.equal(g.position.y, rise * 2)
  walk(g, 'x', -48)
  assert.ok(g.vertical.cover(g.eye, g.world.skywalks))
  walk(g, 'z', 66)
  assert.equal(g.world.center.z, 1)
  assert.equal(g.position.y, rise * 2)
  walk(g, 'x', -42.5)
  g.key('KeyL')
  advance(g, 300)
  walk(g, 'z', 69.5)
  assert.ok(g.vertical.nearby(g)?.inside)
  g.key('KeyL')
  advance(g, 300)
  assert.equal(g.position.y, rise)
  assert.equal(g.vertical.riding, undefined)
  assert.equal(g.energy, gameplay.energy.max_energy)
})
test('escalator carries a stationary player up and a lift opens onto a real rooftop', () => {
  const g = mall()
  flight(g)
  walk(g, 'x', -50.7)
  g.keys.add('KeyS')
  advance(g, 20)
  g.keys.clear()
  advance(g, 700)
  assert.equal(g.position.y, rise * 2)
  walk(g, 'z', 40)
  walk(g, 'x', -48)
  walk(g, 'z', 20.75)
  walk(g, 'x', -42.5)
  g.key('KeyL')
  advance(g, 300)
  walk(g, 'z', 24.25)
  g.key('KeyK')
  g.key('KeyL')
  assert.ok(g.vertical.riding)
  advance(g, 180)
  assert.ok(g.position.y > 16 && g.position.y < 128.75)
  advance(g, 1200)
  assert.equal(g.position.y, 128.75)
  assert.equal(g.vertical.riding, undefined)
  walk(g, 'z', 20.75)
  walk(g, 'x', -59.7)
  assert.ok(g.climbed.has('-2/0/r2/-96/0/2'))
  assert.equal(g.position.y, 128.75)
})
test('bridge shops keep a covered central route with seats at both edges', () => {
  const g = mall()
  const station = g.world.skywalks.find((s) => s.x === -48 && s.next)
  const z = station.marketZ
  assert.ok(Number.isFinite(z))
  for (const side of [-1, 1]) {
    g.position.set(station.x, 2 * rise, z - side * 3.55)
    g.velocity.setScalar(0)
    g.tick(timestep)
    walk(g, 'x', station.x + side * 4.61)
    assert.ok(g.vertical.cover(g.eye, g.world.skywalks))
    g.key('KeyX')
    assert.ok(g.resting)
    assert.equal(g.yaw, (side * Math.PI) / 2)
    g.key('KeyX')
    assert.equal(g.resting, undefined)
    g.yaw = 0
    walk(g, 'x', station.x)
    walk(g, 'z', z + side * 1.25)
    const towards = side < 0 ? 'KeyA' : 'KeyD'
    g.keys.add(towards)
    advance(g, 90)
    g.keys.clear()
    const dx = side * (g.position.x - station.x)
    assert.ok(dx > 3 && dx < 4, 'stops at the customer side of the counter')
  }
})
test('closed gates and service schedule, return after eviction and invalid settings', () => {
  const g = mall()
  const s = g.world.skywalks.find((v) => v.x === -48 && v.z === 26.75)
  const c = g.vertical.car(s)
  c.request(2)
  advance(g, 300)
  g.position.set(-42.5, 0, 20)
  g.keys.add('KeyS')
  advance(g, 60)
  assert.ok(g.position.z < 22.75)
  g.world.update(new Vector3(1700, 0, 1750))
  g.world.update(g.position)
  const restored = g.world.skywalks.find((o) => o.id === s.id)
  assert.deepEqual(restored.levels, s.levels)
  assert.equal(g.vertical.car(restored).floor, 2)
  const lift = new Lift()
  lift.request(3)
  let y = 0
  for (let i = 0; i < 1500; i++) {
    lift.tick(timestep, s.levels)
    assert.ok(lift.y >= y && lift.y - y <= gameplay.lifts.speed_mps * timestep + 1e-8)
    if (lift.y > 0 && lift.y < 128.75) assert.equal(lift.door, 0)
    y = lift.y
  }
  assert.equal(lift.door, 1)
  assert.equal(lift.y, 128.75)
  for (const bad of [
    { level_height_m: 3 },
    { treads_per_flight: 1 },
    { treads_per_flight: Infinity },
    { minimum_street_m: 0 },
  ])
    assert.throws(() => validateSkywalks({ ...worldgen.skywalks, ...bad }), RangeError)
  for (const bad of [{ speed_mps: 0 }, { door_seconds: NaN }, { acceleration_seconds: 0 }])
    assert.throws(() => validateSkywalks(undefined, { ...gameplay.lifts, ...bad }), RangeError)
})
test('garden promenade and return stair form a loop between Market and Skywalk', () => {
  const g = mall()
  flight(g)
  walk(g, 'x', -48)
  walk(g, 'z', 40)
  walk(g, 'x', -45.12)
  walk(g, 'z', 20.75)
  assert.equal(g.position.y, 2 * rise)
  walk(g, 'z', 40)
  assert.equal(g.position.y, rise)
  walk(g, 'x', -48)
  walk(g, 'z', 20.75)
  assert.equal(g.position.y, rise)
})
test('the third flight climbs above the shops and connects both planted bays to the far lift', () => {
  const g = mall()
  for (let i = 0; i < 3; i++) {
    if (i) walk(g, 'x', -54.6)
    flight(g)
  }
  assert.equal(g.position.y, 3 * rise)
  walk(g, 'x', -48)
  walk(g, 'z', 44.75)
  for (const x of [-51, -45, -48]) walk(g, 'x', x)
  walk(g, 'z', 66)
  assert.equal(g.position.y, 3 * rise)
  walk(g, 'x', -42.5)
  assert.ok(g.vertical.nearby(g))
})
