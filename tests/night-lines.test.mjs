// Real player journeys from street to observation deck and back to a dry pavement.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { Game, timestep } from '../src/core/game.ts'
import { audio, validateAudio, scenery } from '../src/core/config.ts'
import { ferryRoute } from '../src/core/harbour.ts'
import { NightLines, railLanding, stationCenter, ferryLanding } from '../src/core/night-lines.ts'
import {
  bogieOffset,
  carriageX,
  carriageLength,
  carriageCount,
  railX,
  validateRail,
  trainProgress,
  trainSpacing,
} from '../src/core/rail.ts'

function travel(stop, start, seconds) {
  const g = new Game(1)
  g.position.copy(stop.p)
  g.world.update(g.position)
  g.railTime = start
  g.key('KeyF')
  assert.equal(g.street.lines.queued?.line, stop.line)
  g.tick(timestep)
  const ride = g.street.lines.ride
  assert.ok(ride)
  assert.equal(g.street.aboard, ride)
  const before = g.pitch
  g.look(0.5, 0.2)
  assert.ok(g.pitch < before)
  for (let i = 0; i < seconds / timestep && g.street.aboard; i++) g.tick(timestep)
  assert.equal(g.street.aboard, undefined)
  assert.ok(g.position.distanceTo(ride.to.p) < 0.5, g.position.toArray().join(','))
  return g
}
test('R03 dwells, crosses cells and releases at the next dry entrance', () => {
  assert.equal(trainProgress(1), trainProgress(0))
  assert.ok(
    Math.abs(trainProgress(scenery.blocks.train_interval) - trainProgress(0) - trainSpacing()) <
      0.001,
  )
  const g = travel(railLanding(160, stationCenter(160, 0)), 1, scenery.blocks.train_interval)
  assert.ok(g.position.z > 400)
})
test('F01 follows both directions of the passenger crossing', () => {
  const route = ferryRoute(0, 0)
  const cycle = scenery.blocks.ferry_seconds
  for (const low of [true, false])
    travel(ferryLanding(route, low), cycle * ((low ? 0.5 : 1) - route.phase), cycle * 0.6)
})
test('a rail passenger can leave the queue before departure', () => {
  const g = new Game(1)
  g.position.copy(railLanding(160, stationCenter(160, 0)).p)
  g.flight = true
  g.railTime = 10
  g.key('KeyF')
  g.tick(timestep)
  assert.ok(g.street.lines.queued)
  g.position.x += 6
  g.tick(timestep)
  assert.ok(!g.street.lines.queued)
})
for (const [line, z, x = 0] of [
  ['M05', 0],
  ['X09', 320],
  ['C01', 640, 640],
]) {
  test(line + ' boards a real coach, crosses the block and honours a stop request', () => {
    const g = new Game(1)
    g.position.set(x, 0, z)
    g.tick(timestep)
    const street = g.street
    const car = street.traffic.cars.find(
      (v) => v.coach === line && street.busAt(v) && street.nextBusStop(v),
    )
    assert.ok(car)
    const origin = street.busAt(car),
      destination = street.nextBusStop(car)
    g.position.copy(origin.kerb)
    g.key('KeyF')
    assert.equal(street.publicBus?.id, car.id)
    for (let i = 0; i < 60 * 8; i++) g.tick(timestep)
    g.key('KeyE')
    for (let i = 0; i < 60 * 155 && street.aboard; i++) g.tick(timestep)
    assert.ok(!street.aboard, car.lane.key + ' ' + car.delay + ' ' + car.p.toArray())
    assert.equal(street.nearbyStop(g.position)?.id, destination.id)
  })
}

test('the interval must leave space for all five cars', () => {
  const saved = scenery.blocks.train_interval
  try {
    for (const value of [0, -1, 0.01, Infinity]) {
      scenery.blocks.train_interval = value
      assert.throws(trainSpacing, RangeError)
    }
  } finally {
    scenery.blocks.train_interval = saved
  }
})

test('wall filtering keeps gain and cutoff inside the supported range', () => {
  for (const override of [
    { behind_wall_gain: 1.1 },
    { behind_wall_gain: -1 },
    { behind_wall_cutoff_hz: 0 },
    { behind_wall_cutoff_hz: Infinity },
  ]) {
    const mix = structuredClone(audio)
    Object.assign(mix.sfx.environment, override)
    assert.throws(() => validateAudio(mix), RangeError)
  }
})

test('a glazed alley shelters only the space under its roof', async () => {
  const { passages, canopyHeight } = await import('../src/core/passages.ts')
  const g = new Game(1)
  g.world.update(g.position)
  const lane = Array.from(g.world.cells.values())
    .flatMap((c) => passages(c.blocks))
    .find((l) => l.covered)
  assert.ok(lane)
  const p = g.position.clone().set(lane.line, 2, (lane.start + lane.end) / 2)
  assert.equal(g.world.passageCover(p)?.[4], canopyHeight)
  p.y = canopyHeight + 1
  assert.equal(g.world.passageCover(p), undefined)
})

test('R03 leaves straight berths, turns on its bogies and reverses the next approach', () => {
  for (const bad of [NaN, -0.1, Infinity, 30]) assert.throws(() => validateRail(bad), RangeError)
  const period = trainSpacing(),
    half = (carriageLength * carriageCount) / 2
  for (const track of [-480, -160, 160, 480]) {
    for (const i of [-2, -1, 0, 1]) {
      const stop = stationCenter(track, i)
      for (let z = -half; z <= half; z++) assert.equal(railX(track, stop + z), track)
      const mid = stop + period / 2
      assert.ok(Math.abs(railX(track, mid) - track) > 1)
      assert.ok(Math.abs(railX(track, mid) + railX(track, mid + period) - 2 * track) < 1e-8)
      const centre = mid + carriageLength
      for (const offset of [-bogieOffset, bogieOffset]) {
        const z = centre + offset
        assert.ok(Math.abs(carriageX(track, centre, z) - railX(track, z)) < 1e-8)
      }
      const heading = (z) => carriageX(track, z, z + 1) - carriageX(track, z)
      assert.ok(Math.abs(heading(mid) - heading(centre)) > 0.01)
      for (let offset = 0; offset < 2 * half; offset++)
        assert.equal(railX(track, stop + offset, 2 * half), track)
    }
  }
})

test('the R03 observation deck stays centred on the middle carriage across a station interval', () => {
  const line = new NightLines(),
    p = new Vector3()
  line.queued = railLanding(160, stationCenter(160, 0))
  const ride = line.board(0)
  for (let t = 0; t < scenery.blocks.train_interval / 2; t += 0.25) {
    line.advance(p, t)
    assert.ok(Math.abs(p.x - carriageX(ride.from.track, p.z)) < 1e-7)
  }
})
