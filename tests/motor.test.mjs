import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 as V } from 'three'
import { Game } from '../src/core/game.ts'
import { Motor, MotorTraffic, validateTraffic } from '../src/core/motor.ts'
import { aspect, Network, Turn } from '../src/core/lanes.ts'
import { onStreet, junction } from '../src/core/streetPlan.ts'
import { roadTraffic as c } from '../src/core/config.ts'
const dt = 1 / 60
test('traffic rejects invalid timing, dimensions and streaming budgets', () => {
  for (const options of [
    { capacity: Infinity },
    { street_lane_change_m: 3 },
    { pull_in_fraction: 0.5 },
    { spawn_cutoffs: { ...c.spawn_cutoffs, north_south_taxi: 1.1 } },
    { spawn_cutoffs: { ...c.spawn_cutoffs, minor: { ...c.spawn_cutoffs.minor, van: 0.1 } } },
    { shuttle_body: { ...c.shuttle_body, width_m: 0 } },
    { shelter_target: { ...c.shelter_target, height_m: NaN } },
    { spawn_buffer_m: c.radius - c.fade_end },
    { stop_arrival_tolerance_m: 2 * c.platform_tolerance_m },
    { hint_range: c.boarding_range - 1 },
    { hint_range: c.fade_end },
    { race_blocks: 1.5 },
    { feed_seconds: 0 },
    { fade_start: 300 },
    { green_seconds: -1 },
    { radius: c.fade_end },
    { fleet: { ...c.fleet, bus: [8, 4, 3] } },
  ])
    assert.throws(() => validateTraffic({ ...c, ...options }), RangeError)
})
test('legal turns are continuous through the intersection and lights never conflict', () => {
  const net = new Network(),
    n = net.node(0, 0)
  for (let t = 0; t < 64; t += 0.1)
    assert.ok(aspect(n, 0, t) !== 'green' || aspect(n, 1, t) !== 'green')
  for (let d = 0; d < 4; d++) {
    const l = net.lane(n, d)
    for (const exit of net.exits(l)) {
      const curve = new Turn(l, exit)
      assert.deepEqual(curve.point(0, new V()), l.point(l.length))
      assert.deepEqual(curve.point(curve.length, new V()), exit.point(0))
      for (let s = 0; s < curve.length; s += 0.25) {
        const p = curve.point(s, new V())
        assert.ok(onStreet(p.x, p.z))
        assert.ok(p.distanceTo(curve.point(s + 0.25, new V())) <= 0.251)
      }
    }
  }
})
// Separating axis test on oriented body footprints, excluding mirrors.
function overlap(a, b) {
  if (a.p.distanceToSquared(b.p) > ((a.length + b.length) / 2 + 1) ** 2) return false
  for (const axis of [a.yaw, b.yaw, a.yaw + Math.PI / 2, b.yaw + Math.PI / 2]) {
    const radius = (v) =>
      0.5 *
      (Math.abs(Math.sin(axis - v.yaw)) * v.width + Math.abs(Math.cos(axis - v.yaw)) * v.length)
    if (
      Math.abs((a.p.x - b.p.x) * Math.sin(axis) + (a.p.z - b.p.z) * Math.cos(axis)) >
      radius(a) + radius(b) - 0.04
    )
      return false
  }
  return true
}
test('three minutes downtown keeps lanes moving, honours stop lines and clears parked vehicles', () => {
  const sim = new MotorTraffic(),
    eye = new V()
  let entries = 0,
    stops = 0
  for (let i = 0; i < 180 * 60; i++) {
    sim.tick(dt, eye)
    assert.ok(sim.cars.length <= c.capacity)
    for (const [j, v] of sim.cars.entries()) {
      const { lane: l } = v
      const nose = v.s + v.length / 2
      if (
        !v.turn &&
        nose > l.length + 1e-6 &&
        nose - v.step <= l.length + 1e-6 &&
        v.kind !== 'rescue'
      ) {
        assert.notEqual(aspect(l.b, l.d, sim.time), 'red')
        entries++
      }
      if (v.waiting > 1) stops++
      if (i % 12) continue
      assert.ok(Number.isFinite(v.yaw) && onStreet(v.p.x, v.p.z))
      assert.equal(junction(l.a.col, l.a.row), l.a.mask)
      for (const b of sim.cars.slice(j + 1).concat(sim.parked))
        assert.ok(!overlap(v, b), 'overlap ' + v.id + ' / ' + b.id + ' at ' + sim.time)
    }
  }
  assert.ok(entries > 500 && stops > 0)
})
test('aim selects a visible vehicle over a closer car behind the player', () => {
  const g = new Game(1)
  g.tick(dt)
  const s = g.street,
    t = s.traffic
  const [front, back] = t.cars.filter((v) => v.kind === 'coupe')
  t.cars = [front, back]
  t.parked = []
  g.p.set(0, 0, 0)
  g.yaw = 0
  front.yaw = back.yaw = 0
  front.p.set(0, 0, -6)
  back.p.set(0, 0, 3)
  const aimAtFront = () => {
    g.pitch = Math.atan2(front.roof / 2 - g.eye.y, -front.p.z)
  }
  aimAtFront()
  assert.equal(s.nearest(g.p), back)
  assert.equal(s.focus(g).car, front)
  g.yaw = Math.PI / 2
  assert.equal(s.focus(g), undefined)
  g.yaw = 0
  front.p.z = -12
  aimAtFront()
  assert.equal(s.focus(g).inRange, false)
  g.key('KeyF')
  assert.ok(!s.aboard)
  front.p.z = -6
  aimAtFront()
  g.key('KeyF')
  assert.equal(s.aboard, front)
  assert.equal(s.focus(g), undefined)
})
test('boarding, driving, roof travel, jump and moving cargo rewards', () => {
  const g = new Game(1)
  g.tick(dt)
  const street = g.street
  g.key('KeyC')
  const car = street.courier
  assert.ok(car)
  g.p.copy(car.p)
  g.key('KeyF')
  assert.equal(street.seat.car, car)
  assert.ok(!street.courier && !car.cargo && g.score > 0)
  const score = g.score
  g.key('KeyG')
  g.keys.add('KeyW')
  const start = car.distance
  for (let i = 0; i < 180; i++) g.tick(dt)
  assert.ok(car.distance > start)
  assert.equal(g.p.y, car.roof)
  g.keys.clear()
  g.key('KeyF')
  for (let i = 0; i < 60; i++) g.tick(dt)
  assert.equal(street.surf, car)
  assert.equal(g.score, score)
  g.key('Space')
  g.tick(dt)
  assert.ok(!street.surf && g.velocity.y > 0)
  g.key('KeyR')
  assert.equal(street.race.length, c.race_blocks)
  for (const p of street.race.slice()) {
    g.p.copy(p)
    street.update(g)
  }
  assert.ok(!street.goal && g.score > score)
})
test('large vehicles occlude a segment and streaming preserves occupied routes across chunks', () => {
  const t = new MotorTraffic()
  t.stream(new V())
  const bus = t.cars.find((v) => v.kind === 'bus')
  const p = bus.p.clone().add(new V(-4, 1, 0))
  assert.ok(t.occludes(p, p.clone().add(new V(8, 0, 0))))
  assert.ok(!t.occludes(p, p.clone().add(new V(0.5, 0, 0))))
  t.stream(new V(-67, 0, 38))
  assert.ok(t.cars.includes(bus))
})

test('driver can request legal turns, brake and reverse with clearance', () => {
  const g = new Game(1)
  g.street.traffic.stream(g.p)
  const sim = g.street.traffic
  const v = sim.cars.find((car) => car.kind === 'coupe' && car.lane.b.key === '0,0')
  const l = v.lane
  v.s = l.length / 2
  v.speed = 0
  v.pose()
  g.p.copy(v.p)
  g.key('KeyF')
  g.key('KeyG')
  assert.equal(g.street.seat.car, v)
  g.key('KeyD')
  assert.equal(v.indicator, 1)
  g.keys.add('KeyS')
  for (let i = 0; i < 90; i++) g.tick(dt)
  assert.ok(v.s < l.length / 2)
  g.keys.clear()
  g.keys.add('KeyW')
  for (let i = 0; i < 1800 && v.lane === l; i++) g.tick(dt)
  assert.equal(v.lane.d, (l.d + 1) % 4)
  assert.ok(onStreet(g.p.x, g.p.z))
})
test('rain reduces cruising speed and seeded sessions repeat', () => {
  function sample(rain) {
    const t = new MotorTraffic(),
      p = new V()
    t.rain = rain
    for (let i = 0; i < 360; i++) t.tick(dt, p)
    return t.cars.map((v) => v.speed)
  }
  const dry = sample(0)
  assert.deepEqual(dry, sample(0))
  assert.ok(Math.max(...dry) > Math.max(...sample(1)))
})

function avenue() {
  const g = new Game(0),
    t = g.street.traffic
  g.p.set(112, 0, 0)
  t.stream(g.p)
  const l = t.network.lane(t.network.node(96, 0), 0)
  t.cars = []
  t.walkers = []
  function add(s, inner) {
    const car = new Motor(1000 + t.cars.length, 'coupe', l, s, t.network)
    car.inner = inner
    car.next = t.network.lane(l.b, 0)
    car.speed = c.turn_mps
    car.pose()
    t.cars.push(car)
    return car
  }
  return { g, t, l, add }
}
test('driver waits for a free lane and steers smoothly into it without requesting a turn', () => {
  const { g, t, add } = avenue()
  const car = add(5, false),
    other = add(4, true)
  g.street.seat = { car, drive: true, keys: g.keys }
  g.keys.add('ShiftLeft')
  g.keys.add('KeyW')
  g.street.key(g, 'KeyA')
  g.street.advance(g, dt)
  assert.equal(car.changingAt, undefined)
  assert.equal(car.indicator, 0)
  assert.ok(!overlap(car, other))
  t.cars = t.cars.filter((v) => v !== other)
  const start = car.p.z
  let crossed = false
  for (let i = 0; i < 180 && !car.inner; i++) {
    const before = car.p.z
    g.street.advance(g, dt)
    assert.ok(before - car.p.z >= 0 && before - car.p.z < 0.1)
    if (car.changingAt !== undefined) {
      assert.ok(car.occupies(true) && car.occupies(false))
      crossed = true
    }
  }
  assert.ok(crossed && car.inner && !car.occupies(false))
  assert.equal(car.p.z, start / 3)
})
test('surface traffic passes a stopped vehicle on a clear avenue', () => {
  const { g, t, add } = avenue()
  const car = add(2, false),
    stopped = add(30, false)
  stopped.speed = 0
  stopped.dwell = 10
  for (let i = 0; i < 360; i++) {
    t.tick(dt, g.p)
    assert.ok(!overlap(car, stopped))
    if (car.p.x > stopped.p.x) break
  }
  assert.ok(car.inner && car.p.x > stopped.p.x)
})
test('straight traffic can cross an avenue junction side by side', () => {
  const { g, t, l, add } = avenue()
  const a = add(l.length - 4, false),
    b = add(l.length - 4, true)
  let parallel = false
  for (let i = 0; i < 1800 && b.lane === l; i++) {
    t.tick(dt, g.p)
    if (a.turn && b.turn) parallel = true
    assert.ok(!overlap(a, b))
  }
  assert.ok(parallel)
  assert.ok(!a.inner && b.inner)
})
