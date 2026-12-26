import assert from 'node:assert/strict'
import { actions } from '../src/core/actions.ts'
import test from 'node:test'
import { Game, timestep } from '../src/core/game.ts'
import { sessionChoices } from '../src/ui/session-actions.ts'

test('independent sessions stream the same street and air traffic on a matched route', () => {
  const games = [new Game(1), new Game(1)]
  for (const x of [0, 120, -120]) {
    const snapshots = games.map((g) => {
      g.position.x = x
      for (let i = 0; i < 30; i++) g.tick(timestep)
      const traffic = g.street.traffic
      assert.ok(traffic.cars.length)
      return [traffic.cars, traffic.parked, traffic.express.cars, g.aircraft.pool].map((fleet) =>
        fleet.map((v) => v.p.toArray()),
      )
    })
    assert.deepEqual(...snapshots)
  }
})

test('Overclock slows the city independently of equipment and camera mode', () => {
  const g = new Game(1)
  g.tool = ''
  g.key(actions.overclock)
  assert.ok(g.range.overclock)
  for (let i = 0; i < 60; i++) g.tick(timestep)
  assert.ok(g.time < 60 * timestep)
  g.tool = 'Rifle'
  g.tool = 'Spotlight'
  assert.ok(g.range.overclock)
  g.key(actions.overhead)
  assert.ok(g.overheadView)
  sessionChoices(g, 'wheel')
    .items.find((item) => item.command === 'overclock')
    .run()
  assert.ok(!g.range.overclock && g.overheadView)
})

test('city free shooting hits scenery, can repeat', () => {
  const g = new Game(1)
  g.tool = 'Rifle'
  const range = g.range
  g.pitch = -1
  g.click()
  assert.equal(range.state, 'flight')
  g.tick(timestep)
  assert.ok(range.impactTime > 0)
  assert.equal(range.state, 'complete')
  assert.equal(g.score, 0)
  for (let i = 0; i < 90; i++) g.tick(timestep)
  g.click(true)
  g.key(actions.overclock)
  g.key('KeyF')
  assert.ok(range.armed && range.overclock)
  g.pitch = 1
  g.click()
  assert.ok(range.tracking)
  g.tick(timestep)
  assert.ok(range.scale < 1 && range.flight > 0)
  g.key('KeyE')
  assert.equal(g.range, range)
  g.click(true)
  assert.equal(range.tracking, false)
  g.key(actions.overclock)
  for (let i = 0; i < 600 && range.state === 'flight'; i++) g.tick(timestep)
  g.tool = 'Spotlight'
  assert.ok(!range.scoped && !range.overclock)
  assert.equal(g.tool, 'Spotlight')
})

test('city boards, drives and exits with the same keyboard and mouse commands', () => {
  const g = new Game(1)
  g.position.set(0, 0, 0)
  g.tick(timestep)
  const car = g.street.traffic.cars.find((v) => v.kind !== 'bus' && v.speed > 0)
  g.position.copy(car.p)
  g.pitch = 1.5
  g.tool = 'Rifle'
  assert.ok(sessionChoices(g, 'wheel').items.some((i) => i.label === 'Board'))
  g.key('KeyF')
  assert.equal(g.street.seat?.car, car)
  assert.equal(g.tool, '')
  g.click()
  assert.ok(g.street.seat.drive)
  g.key(actions.overclock)
  assert.ok(g.range.overclock && g.street.seat.drive)
  g.key(actions.overclock)
  assert.ok(!g.range.overclock)
  g.keys.add('KeyW')
  const origin = car.p.clone()
  for (let i = 0; i < 30; i++) g.tick(timestep)
  assert.ok(car.p.distanceTo(origin) > 0)
  assert.equal(g.position.x, car.p.x)
  g.click(true)
  assert.equal(g.street.aboard, undefined)
})
