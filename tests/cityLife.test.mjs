import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { Game } from '../src/core/game.ts'
import { Network } from '../src/core/lanes.ts'
import { MotorTraffic } from '../src/core/motor.ts'
import { cityLife, scenery, roadTraffic } from '../src/core/config.ts'
import {
  activity,
  drivePlan,
  neighbourhood,
  validateLife,
  trainPulse,
} from '../src/core/city-life.ts'
import {
  ferryRoute,
  jettyPassenger,
  sailing,
  doorOffset,
  pierLanding,
  passengerDeck,
  pierHalfWidth,
  pierOffset,
} from '../src/render/harbour.ts'
import { Walker } from '../src/core/foot-traffic.ts'

test('the night wraps smoothly and station demand tracks passing trains', () => {
  const cycle = scenery.blocks.night_cycle_seconds
  for (const area of Object.keys(cityLife.activity)) {
    assert.equal(activity(area, 0), activity(area, cycle))
    assert.ok(Math.abs(activity(area, cycle - 0.001) - activity(area, 0)) < 0.001)
  }
  assert.ok(activity('office', 0) > activity('office', cycle / 2))
  assert.ok(activity('clubs', 0) < activity('clubs', cycle / 2))
  assert.equal(neighbourhood(160, 0), 'market')
  assert.ok(trainPulse(160, 51.2, 0) > trainPulse(160, 51.2, scenery.blocks.train_interval / 2))
  for (const changes of [
    { route_budget: Infinity },
    { visit_seconds: 0 },
    { delivery_seconds: -1 },
    { driver_walk_m: Infinity },
    { driver_walk_m: 1 },
    { conversation_fraction: 1.1 },
    { conversation_seconds: 0 },
    { driver_variation: 1 },
    { bus_capacity: 0 },
    { exchange_seconds: 5 },
    { memory_size: 0 },
    { activity: { ...cityLife.activity, rail: [] } },
  ])
    assert.throws(() => validateLife({ ...cityLife, ...changes }), RangeError)
})

test('district journeys remain legal after graph eviction and keep turns off short approaches', () => {
  for (const kind of ['van', 'freight', 'taxi', 'coupe']) {
    const net = new Network()
    const start = net.lane(net.node(0, 240), 1)
    const route = () => drivePlan(net, start, kind, 902, 100, 0.4, (l) => l.major)
    const path = route()
    assert.deepEqual(path, route())
    assert.ok(path.length >= 2 && path.length <= cityLife.route_budget)
    let lane = start
    for (const key of path.reverse()) {
      const exits = new Network().exits(lane, kind === 'freight')
      const next = exits.find((l) => l.key === key)
      assert.ok(next)
      if (
        lane.major &&
        lane.length < roadTraffic.fleet.bus[0] + roadTraffic.gap &&
        exits[0].direction === lane.direction
      )
        assert.equal(next.direction, lane.direction)
      lane = next
    }
  }
})

test('reachable fares and breakdowns take priority over speculative neighbourhood demand', () => {
  const net = new Network(),
    start = net.lane(net.node(0, 96), 0)
  const target = '96,96/0'
  for (const kind of ['taxi', 'rescue']) {
    const path = drivePlan(
      net,
      start,
      kind,
      758,
      10,
      0,
      (l) => l.key === target,
      (l) => (l.key === target ? 4 : 0),
    )
    assert.equal(path[0], target)
  }
})

test('a parked driver visits a building, comes back to the same car and leaves the bay', () => {
  const g = new Game(1)
  g.position.set(-160, 0, 0)
  g.tick(1 / 60)
  const t = g.street.traffic,
    f = t.foot
  let driver, vehicle, kerb
  const states = new Set()
  let completed = false,
    conversation = false,
    shopping = false
  for (let i = 0; i < 30 * 150; i++) {
    t.tick(1 / 30, g.position)
    for (const w of f.walkers) {
      if (w.conversation) {
        assert.ok(!w.edge?.cross)
        if (w.gesture > 0.1) conversation = true
      }
      if (w.shopping && !w.indoors) shopping = true
    }
    if (!driver) {
      driver = f.walkers.find((w) => w.car)
      if (!driver) continue
      vehicle = driver.car
      kerb = vehicle.p.clone()
    }
    if (f.driverAway(vehicle)) {
      assert.ok(vehicle.dwell > 0)
      assert.ok(vehicle.p.distanceTo(kerb) < 0.1)
      assert.ok(f.walkers.includes(driver))
      if (driver.indoors) {
        assert.ok(driver.from.door)
        states.add('inside')
      }
      if (driver.from.opening > 0.9) states.add('open')
      if (driver.returning) states.add('return')
      if (driver.status === 'getting in') states.add('boarding')
    } else if (vehicle.p.distanceTo(kerb) > 2) {
      assert.ok(!f.walkers.includes(driver))
      completed = true
      break
    }
  }
  assert.ok(completed)
  assert.ok(conversation && shopping)
  assert.deepEqual(states, new Set(['inside', 'open', 'return', 'boarding']))
})

test('passengers board in arrival order, keep their identity across streaming and walk away', () => {
  const t = new MotorTraffic(),
    eye = new Vector3()
  t.stream(eye)
  const shuttle = t.transit.shuttles.find((v) => v.at?.id === 'A02/0,0/0')
  const f = t.foot
  const slots = f.queues.get(shuttle.at.id)
  assert.ok(slots.length >= 3)
  const queue = [1, 2].map((i) => {
    const w = new Walker(100 + i, slots[i])
    w.path = []
    w.rest = 80
    w.arrived = 3 - i
    w.home = 'home'
    w.from.booked = true
    return w
  })
  f.walkers = queue.slice()
  function tick(time) {
    shuttle.update(time)
    f.tick(1 / 60, time, [], undefined, [], 0, [shuttle])
  }
  for (let i = 0; i < 300; i++) tick(i / 60)
  assert.deepEqual(
    f.loads.get(shuttle).map((p) => p.id),
    [102, 101],
  )
  assert.equal(f.boarded, 2)
  const seats = f.seatMask(shuttle)
  assert.equal(seats.toString(2).split('1').length - 1, 2)
  t.stream(new Vector3(34, 0, 0))
  assert.equal(f.seatMask(shuttle), seats)
  assert.ok(!f.walkers.some((w) => queue.some((p) => p.id === w.id)))
  const arrival = roadTraffic.shuttle_interval_seconds / 2
  for (let i = 0; i < 300; i++) tick(arrival + i / 60)
  const w = f.walkers.find((w) => w.id === 102)
  assert.ok(w)
  assert.equal(w.home, 'home')
  assert.equal(w.variant, queue[1].variant)
  assert.ok(w.next)
  assert.equal(w.path[0].platform, undefined)
  assert.ok(f.alighted >= 1)
  assert.notEqual(f.seatMask(shuttle), seats)
})

test('a commuter rides the opening N07 through an intermediate stop and walks away at the next', () => {
  const g = new Game(1)
  g.tick(1 / 60)
  const t = g.street.traffic,
    f = t.foot
  const bus = t.cars.find((v) => v.kind === 'bus' && v.lane.key === '0,-48/1')
  const origin = 'N07/' + bus.lane.key
  const waiting = f.walkers.find((w) => !w.next && w.from.platform?.id === origin)
  assert.equal(waiting.role, 'commuter')
  assert.equal(f.seatMask(bus), 0)
  const eye = new Vector3()
  let seat, intermediate, exit
  for (let i = 0; i < 150 * 30; i++) {
    t.tick(1 / 30, eye.copy(bus.p))
    const rider = f.loads.get(bus)?.find((p) => p.id === waiting.id)
    if (rider) {
      seat ??= rider.seat
      assert.equal(rider.seat, seat)
      assert.ok(f.seatMask(bus) & (1 << seat))
      if (rider.intermediate) intermediate = rider.intermediate
    }
    if (intermediate && f.exchanges.get(bus)?.passenger.id === waiting.id) {
      exit = 'N07/' + bus.lane.key
      assert.notEqual(exit, intermediate)
      assert.equal(f.seatMask(bus) & (1 << seat), 0)
    }
    if (exit && !f.exchanges.has(bus)) break
  }
  assert.ok(intermediate && exit)
  const walker = f.walkers.find((w) => w.id === waiting.id)
  assert.equal(walker.from.platform.id, exit)
  assert.ok(walker.from.exitOnly && walker.next)
  assert.equal(walker.variant, waiting.variant)
})

test('a real neighbourhood feeds multiple services without duplicating people or parking reservations', () => {
  const g = new Game()
  g.position.set(160, 0, 160)
  g.tick(1 / 60)
  const t = g.street.traffic,
    f = t.foot
  const destinations = new Set(),
    services = new Set()
  let pairs = 0,
    parked = 0
  for (let i = 0; i < 1800; i++) {
    t.tick(1 / 30, g.position)
    if (i % 10) continue
    const ids = f.walkers.map((w) => w.id)
    for (const [v, load] of f.loads) {
      for (const p of load) ids.push(p.id)
      if (load.length) services.add(v.shuttle ? 'shuttle' : v.kind)
    }
    for (const e of f.exchanges.values()) ids.push(e.passenger.id)
    assert.equal(ids.length, new Set(ids).size)
    for (const w of f.walkers) {
      destinations.add(w.intention)
      if (w.companion !== undefined) pairs++
    }
    const bays = t.cars.filter((v) => v.bay).map((v) => v.bay)
    assert.equal(new Set(bays).size, bays.length)
    for (const key of bays)
      assert.ok(!t.bays.some((b) => b.lane.key === key) && !t.transit.pads.has(key))
    parked += t.cars.filter((v) => v.kind === 'coupe' && v.dwell > 0).length
  }
  assert.ok(f.boarded > 0 && f.alighted > 0)
  assert.ok(pairs && parked)
  assert.ok(services.has('shuttle'))
  assert.ok(services.has('bus'))
  for (const venue of ['N07', 'A02', 'work', 'home', 'shop'])
    assert.ok(destinations.has(venue), venue)
})

test('jetty transfers only step onto a stationary passenger ferry', () => {
  const r = { ...ferryRoute(0, 0), phase: 0.7 }
  let count = 0
  for (let t = 0; t < 2 * scenery.blocks.ferry_seconds; t += 0.2)
    for (const low of [false, true]) {
      const p = jettyPassenger(r, t, low)
      if (!p) continue
      const dock = pierLanding(r, low)
      const x = p.x - r.x
      if (x >= pierOffset - pierHalfWidth) {
        const along = (p.z - dock.shore) * dock.sign
        assert.ok(Math.abs(p.y - dock.top(along)) < 1e-8)
      }
      if (!p.deck) continue
      const boat = sailing(r, t)
      assert.ok(Math.abs(boat.z + (low ? -1 : 1) * doorOffset - p.z) < 1e-8)
      if (x <= 2.12) assert.equal(p.y, boat.y + passengerDeck)
      assert.equal(Math.abs(boat.speed), 0)
      count++
    }
  assert.ok(count)
  assert.equal(jettyPassenger({ ...r, cargo: true }, 0, false), undefined)
})

test('a trip outside the pavement graph returns on a later inbound service', () => {
  const t = new MotorTraffic()
  t.stream(new Vector3())
  const f = t.foot
  const s = t.transit.shuttles.find((v) => v.at?.id === 'A02/0,0/0')
  const id = 321
  f.walkers = []
  f.loads.set(s, [{ id, trips: 5, origin: s.at.id, workplace: 'office' }])
  f.queues.delete(s.next.id)
  const period = roadTraffic.shuttle_interval_seconds
  function visit(time) {
    for (let i = 0; i < 240; i++) {
      const clock = time + i / 60
      s.update(clock)
      f.tick(1 / 60, clock, [], undefined, [], 0, [s])
    }
  }
  visit(period / 2)
  assert.equal(f.loads.has(s), false)
  visit(period)
  assert.equal(f.walkers.length, 0)
  visit(2 * period)
  assert.equal(f.walkers.length, 1)
  assert.equal(f.walkers[0].id, id)
  assert.equal(f.walkers[0].workplace, 'office')
})
