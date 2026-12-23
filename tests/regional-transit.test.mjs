// Regional rail entrances, paired coach stops, street access and passenger journeys.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { worldgen, scenery } from '../src/core/config.ts'
import { Network } from '../src/core/lanes.ts'
import { Game } from '../src/core/game.ts'
import { railLanding, stationCenter, NightLines } from '../src/core/night-lines.ts'
import { carriageCount, carriageLength, trainSpacing } from '../src/core/rail.ts'
import { touchesChannel } from '../src/core/waterways.ts'
import { Transit, busPlatform } from '../src/core/transit.ts'
import { serviceLane, Motor } from '../src/core/motor-vehicle.ts'
import { auditCity } from './city-report.mjs'

test('river concourse joins the end carriage to dry pavement and keeps the timetable', () => {
  const track = -480,
    center = stationCenter(track, 0)
  const from = railLanding(track, center)
  assert.notEqual(from.platformZ, from.p.z)
  assert.equal(Math.abs(from.platformZ - center), (carriageLength * (carriageCount - 1)) / 2)
  assert.ok(Math.abs(from.p.z - center) < trainSpacing() / 2)
  const { x, z } = from.p
  assert.equal(touchesChannel(x - 2, z - 2, x + 2, z + 2), false)
  const lines = new NightLines()
  lines.queued = lines.nearby(from.p)
  assert.equal(lines.queued.center, center)
  const ride = lines.board(0)
  assert.equal(ride.to.center, stationCenter(track, 1))
  const p = new Vector3()
  assert.equal(lines.advance(p, scenery.blocks.train_interval), ride.to)
  assert.deepEqual(p, ride.to.p)
})

function service(eye = new Vector3(), reserved) {
  const net = new Network(),
    transit = new Transit()
  transit.rebuild(net, eye, 0, reserved)
  return { net, transit, stops: [...net.lanes.values()].filter((l) => l.coach) }
}

test('stop pairs exclude taxi ranks, flight pads and motorway reservations across streaming', () => {
  const { net, transit, stops } = service()
  const shifted = service(new Vector3(64, 0, 0))
  const denied = stops.find((l) => l.coach === 'M05' && l.X > 0 && l.a.x === 48 && l.a.z === 0)
  const rerouted = service(new Vector3(), (l) => l.key === denied.key)
  assert.ok(!rerouted.net.lanes.get(denied.key).coach)
  assert.ok(!rerouted.transit.pads.has(denied.key))
  for (const lane of stops) {
    assert.ok(!serviceLane(lane) && !transit.pads.has(lane.key))
    if (lane.coach === 'C01') continue
    const back = net.lane(lane.b, (lane.direction + 2) % 4)
    assert.equal(back.coach, lane.coach)
    assert.notEqual(busPlatform(back).heading, busPlatform(lane).heading)
    if (busPlatform(lane).kerb.length() < 200)
      assert.equal(shifted.net.lanes.get(lane.key).coach, lane.coach)
  }
})

test('a feeder reverses at the last full intersection instead of following a partial road into water', () => {
  const { net } = service()
  const end = [...net.lanes.values()].find(
    (l) => l.corridor === 'M05' && l.b.x === 320 && l.b.z === 0 && l.X === 1,
  )
  const v = new Motor(1, 'bus', end, 0, net)
  assert.equal(v.next.X, -1)
  assert.equal(v.next.corridor, v.coach)
  assert.ok(v.lane.b.signal)
})

test('every sampled square has a short dry bus walk and every train has a landing', () => {
  const r = auditCity(0, 0, worldgen.audit.radius_chunks)
  assert.equal(r.summary.missingLandings, 0)
  assert.ok(
    r.centres.length > 0 &&
      r.centres.every((c) => c.walk?.distance <= worldgen.planner.centre_reach_m),
  )
  for (const line of ['M05', 'X09', 'N07']) {
    const stops = r.stops.filter((s) => s.line === line)
    assert.ok(stops.length)
    const bySpan = new Set(stops.map((s) => s.ends.join('/')))
    for (const stop of stops) assert.ok(bySpan.has([...stop.ends].reverse().join('/')))
  }
})

for (const d of [0, 2])
  test(
    'M05 boards, crosses streams and honours a stop request heading ' + (d ? 'west' : 'east'),
    () => {
      const game = new Game()
      const dt = 1 / 60
      game.tick(dt)
      const street = game.street
      const bus = street.traffic.cars.find(
        (v) =>
          v.kind === 'bus' &&
          v.coach === 'M05' &&
          v.lane.direction === d &&
          street.nextBusStop(v) &&
          v.dwell > 0,
      )
      const origin = street.busAt(bus),
        target = street.nextBusStop(bus)
      game.position.copy(origin.kerb)
      game.key('KeyF')
      assert.equal(street.publicBus?.id, bus.id)
      for (let i = 0; i < 360; i++) game.tick(dt)
      game.key('KeyE')
      assert.ok(street.stopRequested)
      for (let i = 0; i < 90 * 60 && street.aboard; i++) game.tick(dt)
      assert.ok(!street.aboard)
      assert.equal(street.nearbyStop(game.position)?.id, target.id)
      assert.ok(origin.p.distanceTo(target.p) > worldgen.chunks.size)
    },
  )
