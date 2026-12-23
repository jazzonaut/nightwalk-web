import test from 'node:test'
import assert from 'node:assert/strict'
import { Game } from '../src/core/game.ts'
import { skycraft, validatePilot } from '../src/core/config.ts'
import { boxContact } from '../src/core/viaduct.ts'

test('reject unsafe flight controls', () => {
  for (const [key, value] of [
    ['acceleration_mps2', 0],
    ['boost_multiplier', 0.5],
    ['turn_radians_per_second', NaN],
    ['vertical_speed_mps', Infinity],
  ])
    assert.throws(() => validatePilot({ ...skycraft.pilot, [key]: value }), RangeError)
})

function ticks(g, count, ...keys) {
  g.keys.clear()
  for (const key of keys) g.keys.add(key)
  for (let i = 0; i < count; i++) g.tick(1 / 60)
}
function setup(profile = 'drifter') {
  const g = new Game(1)
  ticks(g, 12)
  const c = g.aircraft.pool.find((c) => c.profile === profile)
  if (profile !== 'drifter') {
    c.p.set(0, 310, 0)
    c.lift = 0
    c.yaw = 0
  }
  g.flight = true
  g.position.copy(c.p).setY(c.roof - c.height / 2 - g.eyeHeight)
  g.yaw = -Math.PI / 2
  g.pitch = 0
  g.position.x -= 10
  assert.equal(g.street.focus(g)?.inRange, false)
  g.key('KeyF')
  assert.equal(g.street.aboard, undefined)
  g.position.x += 6
  assert.equal(g.street.focus(g)?.craft, c)
  g.key('KeyF')
  assert.equal(g.street.aboard, c)
  assert.equal(g.flight, false)
  return { g, c }
}

test('ride a moving drifter, take over at rendered height, cross chunks and step onto the roof', () => {
  const { g, c } = setup()
  const start = c.p.z
  ticks(g, 10)
  assert.ok(c.p.z > start)
  const roof = c.roof
  g.key('KeyG')
  assert.equal(c.roof, roof)
  // Climb in the open junction before crossing the S30 roofline.
  ticks(g, 390, 'Space')
  ticks(g, 360, 'KeyW', 'Space', 'ShiftLeft')
  assert.ok(c.p.z > 64 && c.p.y > 60, c.p.toArray().join())
  assert.equal(g.position.y, c.roof)
  assert.equal(c.speed, skycraft.drifter.speed * skycraft.pilot.boost_multiplier)
  g.key('KeyG')
  const stop = c.p.clone()
  ticks(g, 20, 'KeyW', 'Space')
  assert.deepEqual(c.p, stop)
  g.key('KeyG')
  ticks(g, 30, 'KeyA', 'KeyQ')
  assert.ok(c.yaw > 0 && c.p.y < stop.y)
  assert.ok(!g.overheadView)
  g.key('KeyF')
  assert.equal(g.street.aboard, undefined)
  ticks(g, 60)
  assert.equal(g.position.y, c.roof)
  assert.equal(g.ground, true)
  g.key('KeyF')
  assert.equal(g.street.aboard, c)
})

test('a late climb below Sky Court stops under the elevated roadway', () => {
  const { g, c } = setup()
  ticks(g, 10)
  g.key('KeyG')
  c.p.z += 361
  g.position.z += 361
  g.world.update(g.position)
  ticks(g, 360, 'KeyW', 'Space', 'ShiftLeft')
  const court = g.world.courts.find((court) => court.x === 0 && court.z === 402.5)
  assert.ok(court)
  assert.ok(Math.abs(c.p.z - court.z) < court.way.gap, JSON.stringify([c.p, court.way.gap]))
  assert.ok(c.p.y > court.market && c.roof < court.way.floor - 1)
})

for (const profile of ['commuter', 'express'])
  test(profile + ' brakes at walls and can reverse away', () => {
    const { g, c } = setup(profile)
    g.key('KeyG')
    g.world.obstacles.push(boxContact(0, 310, 12, 20, 20, 1))
    ticks(g, 120, 'KeyW')
    assert.ok(c.p.z > 5 && c.p.z + c.length / 2 <= 11.5)
    assert.equal(c.speed, 0)
    ticks(g, 90, 'KeyS')
    assert.ok(c.p.z < 0)
  })

test('density changes preserve the occupied aircraft', () => {
  const { g, c } = setup()
  const density = skycraft.density
  try {
    skycraft.density = 0
    ticks(g, 30)
    assert.deepEqual(g.aircraft.pool, [c])
  } finally {
    skycraft.density = density
  }
})
