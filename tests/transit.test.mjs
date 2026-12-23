import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 as V } from 'three'
import { Game } from '../src/core/game.ts'
import { Network } from '../src/core/lanes.ts'
import { landing } from '../src/render/airframes.ts'
import { roadTraffic as c, worldgen, scenery, skycraft } from '../src/core/config.ts'
import { Transit, validateTransit } from '../src/core/transit.ts'
import { medianPad } from '../src/core/traffic.ts'
import { MotorTraffic } from '../src/core/motor.ts'
const dt = 1 / 60
function start() {
  const g = new Game()
  g.tick(dt)
  return g
}
test('transit rejects impossible flight times, low cruise and undersized bays', () => {
  for (const patch of [
    { shuttle_interval_seconds: 2 * (c.dwell_seconds + 2 * c.shuttle_lift_seconds) },
    { shuttle_height: 3 },
    { minimum_bay_length: c.fleet.bus[0] },
    { platform_inset: worldgen.roads.sidewalk_width },
  ])
    assert.throws(() => validateTransit({ ...c, ...patch }), RangeError)
})
test('taxi pads exclude junctions, rail, crosswalks and shuttle lanes', () => {
  assert.ok(medianPad(new V(26.75, 0, 0)))
  for (const p of [new V(), new V(12, 0, 0), new V(160, 0, 26.75), new V(26.75, 0, 9.06)])
    assert.ok(!medianPad(p))
})
test('low taxis clear the A02 flight path and the elevated train', () => {
  const y = skycraft.drifter.altitude_min
  const height = (x, z) =>
    y - landing({ p: new V(x, y, z), phase: 'cruise', scale: 1, profile: 'drifter' }).drop
  assert.ok(
    height(64, worldgen.roads.major_width / 2 - c.parking_clearance) >
      c.shuttle_height + skycraft.render.wash_radius,
  )
  assert.ok(height(worldgen.roads.major_spacing, 0) > scenery.blocks.rail_height)
  assert.equal(height(64, 0), y)
})
test('A02 follows a continuous timetable through streaming and reserves both ends', () => {
  const g = start(),
    t = g.street.traffic
  const s = t.transit.shuttles.find((s) => s.id === 'A02/0,0/0')
  assert.equal(s.at, s.stops[0])
  for (const q of s.stops) assert.ok(!t.parked.some((v) => v.lane.key === q.lane.key))
  const phases = new Set()
  for (let i = 1; i <= c.shuttle_interval_seconds * 60; i++) {
    s.update(i * dt)
    phases.add(s.phase)
    assert.ok(s.p.distanceTo(s.prev) < 0.26)
    assert.ok(Math.abs(s.lastYaw - s.yaw) < 0.04)
    if (i === 600) {
      const fresh = new Transit()
      fresh.rebuild(new Network(), s.p, i * dt)
      assert.deepEqual(fresh.shuttles.find((v) => v.id === s.id).p, s.p)
    }
  }
  assert.deepEqual([...phases].sort(), ['cruise', 'land', 'rest', 'rise'])
  assert.equal(s.at, s.stops[0])
})
test('walk away to cancel a queue, catch the return shuttle, then find a bus', () => {
  const g = start(),
    s = g.street
  const q = s.traffic.transit.platforms.find((s) => s.id === 'A02/0,0/0')
  const dest = s.shuttle(q).next
  for (let i = 0; i < 360; i++) g.tick(dt)
  g.position.copy(q.kerb)
  g.key('KeyF')
  assert.equal(s.waiting.id, q.id)
  g.position.x += 2 * c.platform_radius
  g.tick(dt)
  assert.ok(!s.waiting)
  g.position.copy(q.kerb)
  g.key('KeyF')
  for (let i = 0; i < 60 * 40; i++) g.tick(dt)
  assert.equal(s.air.at.id, q.id)
  for (let i = 0; i < 60 * 18; i++) g.tick(dt)
  assert.ok(!s.aboard)
  assert.equal(s.nearbyStop(g.position).id, dest.id)
  g.key('KeyT')
  assert.equal(s.guide(g.position).line, 'N07')
})
test('N07 carries the passenger across chunks and honours a stop request', () => {
  const g = start(),
    s = g.street
  const q = s.traffic.transit.closest(g.position, 'N07')
  g.position.copy(q.kerb)
  g.key('KeyT')
  assert.equal(s.guide(g.position).line, 'A02')
  g.key('KeyF')
  assert.ok(s.publicBus)
  for (let i = 0; i < 360; i++) g.tick(dt)
  g.key('KeyE')
  assert.ok(s.stopRequested)
  for (let i = 0; i < 60 * 80 && s.aboard; i++) g.tick(dt)
  assert.ok(!s.aboard)
  const end = s.nearbyStop(g.position)
  assert.equal(end.line, 'N07')
  assert.equal(end.heading, q.heading)
  assert.ok(end.p.distanceTo(q.p) >= worldgen.roads.minor_spacing)
})
test('a passenger walking from spawn can wait on the curb without blocking the arriving bus', () => {
  const g = start(),
    s = g.street
  for (let i = 0; i < 60; i++) g.tick(dt)
  const stop = s.traffic.transit.closest(g.position, 'N07')
  g.yaw = 0
  g.keys.add('KeyA')
  while (g.time < 5 && g.position.x > stop.kerb.x + 0.5) g.tick(dt)
  g.keys.clear()
  g.keys.add('KeyW')
  while (g.time < 10 && g.position.z > stop.kerb.z + 1) g.tick(dt)
  g.keys.clear()
  g.key('KeyF')
  assert.equal(s.waiting?.line, 'N07')
  for (let i = 0; i < 60 * 160 && !s.aboard; i++) g.tick(dt)
  assert.ok(s.publicBus)
  assert.equal(s.busAt(s.publicBus).id, stop.id)
})
test('later N07 departures serve the starting platform', () => {
  const t = new MotorTraffic(),
    eye = new V()
  const arrivals = new Set()
  for (let i = 0; i < 60 * 180; i++) {
    t.tick(dt, eye)
    for (const v of t.cars)
      if (v.kind === 'bus' && v.lane.key === '0,-48/1' && v.dwell > 0) arrivals.add(v.id)
  }
  assert.ok(arrivals.size >= 2)
})

test('N07 uses the road vehicle roof key and a separate stop interaction', () => {
  const g = start(),
    s = g.street
  const stop = s.traffic.transit.closest(g.position, 'N07')
  g.position.copy(stop.kerb)
  g.key('KeyF')
  assert.ok(s.publicBus)
  g.key('KeyE')
  assert.ok(!s.aboard)
  g.key('KeyF')
  const bus = s.publicBus
  assert.ok(bus)
  for (let i = 0; i < 360; i++) g.tick(dt)
  g.key('Space')
  assert.equal(s.publicBus, bus)
  g.key('KeyE')
  assert.ok(s.stopRequested)
  g.key('KeyE')
  assert.ok(!s.stopRequested)
  g.key('KeyE')
  g.key('KeyF')
  assert.ok(!s.aboard && !s.stopRequested)
  assert.equal(s.surf, bus)
})
