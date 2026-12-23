import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 as V } from 'three'
import { deckProfile } from '../src/core/terrain.ts'
import { Game } from '../src/core/game.ts'
import { garage, isGarageVehicle, Motor, MotorTraffic, validateTraffic } from '../src/core/motor.ts'
import { signalAspect, Network, Turn } from '../src/core/lanes.ts'
import { onStreet, junction } from '../src/core/street-plan.ts'
import { roadTraffic as c, scenery } from '../src/core/config.ts'
const dt = 1 / 60
test('street density follows the city clock through the night', () => {
  const count = (cityOffset) => {
    const t = new MotorTraffic()
    t.cityOffset = cityOffset
    t.stream(new V())
    return t.cars.filter((car) => car.kind !== 'bus').length
  }
  // Halfway through the night cycle the density is lowest.
  const dusk = count(0),
    midnight = count(scenery.blocks.night_cycle_seconds / 2)
  assert.ok(midnight < dusk, midnight + ' cars at midnight vs ' + dusk + ' at dusk')
})
test('all garage builds appear in moving street and motorway traffic', () => {
  const streets = new Set(),
    motorways = new Set()
  for (let x = 0; x <= 6400; x += 640) {
    const t = new MotorTraffic()
    t.stream(new V(x, 0, 0))
    for (const car of t.cars) {
      if (car.kind === 'monster') assert.ok(car.lane.major && car.heavy)
      if (isGarageVehicle(car.kind)) streets.add(car.kind)
    }
    for (const car of t.express.cars) {
      if (car.id % 4 === 0) assert.equal(car.kind, 'van')
      if (isGarageVehicle(car.kind)) motorways.add(car.kind)
    }
  }
  assert.deepEqual(streets, new Set(garage))
  assert.deepEqual(motorways, new Set(garage))
})
test('boarding a moving custom vehicle keeps its build when taking the wheel', () => {
  const g = new Game(1)
  g.tick(dt)
  const v = g.street.traffic.cars.find((v) => isGarageVehicle(v.kind) && v.speed > 0)
  const kind = v.kind
  g.position.copy(v.p)
  g.pitch = 1.5
  g.key('KeyF')
  assert.ok(g.street.seat?.car === v)
  g.key('KeyG')
  assert.ok(v.free)
  assert.equal(v.kind, kind)
})
test('passenger cycling wraps on a custom spawn and works again after driving', () => {
  const g = new Game(1)
  g.tick(dt)
  const v = g.street.traffic.cars.find((v) => isGarageVehicle(v.kind) && v.speed > 0)
  g.position.copy(v.p)
  g.pitch = 1.5
  g.key('KeyF')
  assert.ok(g.street.seat?.car === v)
  const start = garage.indexOf(v.kind)
  for (let i = 1; i <= garage.length * 2; i++) {
    g.key('KeyE')
    g.tick(dt)
    assert.equal(v.kind, garage[(start + i) % garage.length])
  }
  g.key('KeyG')
  g.key('KeyE')
  assert.equal(v.kind, garage[start])
  g.tick(dt)
  g.key('KeyF')
  g.key('KeyF')
  assert.ok(g.street.seat?.car === v)
  g.key('KeyE')
  assert.equal(v.kind, garage[(start + 1) % garage.length])
  assert.ok(Math.abs(v.free.width - v.width) < 0.01)
})
test('traffic rejects invalid timing, dimensions and streaming budgets', () => {
  for (const options of [
    { capacity: Infinity },
    { driver_follow_s: 0 },
    { driver_return_s: -1 },
    { driver_look_down_rad: c.driver_pitch_radians },
    { driver_look_up_rad: Math.PI / 2 },
    { spawn_cutoffs: { ...c.spawn_cutoffs, garage: { ...c.spawn_cutoffs.garage, superbike: 0 } } },
    {
      spawn_cutoffs: { ...c.spawn_cutoffs, garage: { ...c.spawn_cutoffs.garage, monowheel: 1.1 } },
    },
    { driving: { ...c.driving, smoke_damage_fraction: 1 } },
    { driving: { ...c.driving, burn_s: 0 } },
    { driving: { ...c.driving, explosion_s: -1 } },
    { driving: { ...c.driving, blast_car_mps: 0 } },
    { driving: { ...c.driving, blast_person_mps: c.driving.top_speed_mps + 1 } },
    { driving: { ...c.driving, blast_lift_ratio: 1.1 } },
    { driving: { ...c.driving, pedestrian_mass_ratio: 0 } },
    { driving: { ...c.driving, pedestrian_lift_ratio: 1.1 } },
    { driving: { ...c.driving, pedestrian_trip_mps: c.stopped_mps } },
    { driving: { ...c.driving, blast_core_m: c.driving.blast_radius_m } },
    { driving: { ...c.driving, blast_knockdown_m: c.driving.blast_radius_m + 1 } },
    { driving: { ...c.driving, drift_grip: 1 } },
    { driving: { ...c.driving, drift_charge_seconds: 0 } },
    { driving: { ...c.driving, superbike_pitch_rad: Math.PI / 4 } },
    { driving: { ...c.driving, rocket_lift_mps2: 100 } },
    { driving: { ...c.driving, monster_jump_mps: 100 } },
    { driving: { ...c.driving, nitro_ramp_seconds: 0 } },
    { driving: { ...c.driving, nitro_launch_multiplier: 0.5 } },
    { driving: { ...c.driving, nitro_launch_multiplier: 8 } },
    { driving: { ...c.driving, nitro_top_speed_mps: c.driving.top_speed_mps } },
    { driving: { ...c.driving, nitro_acceleration_mps2: c.driving.acceleration_mps2 } },
    { driving: { ...c.driving, stunt_jump_mps: 0 } },
    { driving: { ...c.driving, body_friction: 1.01 } },
    { driving: { ...c.driving, stunt_torque_rad_s2: Infinity } },
    { driving: { ...c.driving, damping_ratio: 0 } },
    { driving: { ...c.driving, spring_hz: 100 } },
    { driving: { ...c.driving, travel_m: 2 } },
    { driving: { ...c.driving, wreck_mps: c.driving.damage_start_mps } },
    { driving: { ...c.driving, limp_power: 1.1 } },
    { driving: { ...c.driving, steer_angle_rad: Math.PI / 2 } },
    { driving: { ...c.driving, corner_grip_multiplier: 0.9 } },
    { driving: { ...c.driving, steer_return_seconds: c.driving.steer_seconds + 1 } },
    { driving: { ...c.driving, steer_fast_seconds: c.driving.steer_seconds / 2 } },
    { driving: { ...c.driving, steer_falloff_mps: c.driving.top_speed_mps } },
    { driving: { ...c.driving, handbrake_grip: 1.1 } },
    { driving: { ...c.driving, grip_seconds: 0 } },
    { driving: { ...c.driving, restitution: 2 } },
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
    assert.ok(signalAspect(n, 0, t) !== 'green' || signalAspect(n, 1, t) !== 'green')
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
      const nose = v.distanceAlong + v.length / 2
      if (
        !v.turn &&
        nose > l.length + 1e-6 &&
        nose - v.step <= l.length + 1e-6 &&
        v.kind !== 'rescue'
      ) {
        assert.notEqual(signalAspect(l.b, l.direction, sim.time), 'red')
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
  g.position.set(0, 0, 0)
  g.yaw = 0
  front.yaw = back.yaw = 0
  front.p.set(0, 0, -6)
  back.p.set(0, 0, 3)
  const aimAtFront = () => {
    g.pitch = Math.atan2(front.roof / 2 - g.eye.y, -front.p.z)
  }
  aimAtFront()
  assert.equal(s.nearest(g.position), back)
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
  g.position.copy(car.p)
  g.key('KeyF')
  assert.equal(street.seat.car, car)
  assert.ok(!street.courier && !car.cargo && g.score > 0)
  const score = g.score
  g.key('KeyG')
  g.keys.add('KeyW')
  const start = car.distance
  for (let i = 0; i < 180; i++) g.tick(dt)
  assert.ok(car.distance > start)
  assert.equal(g.position.y, car.roof)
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
    g.position.copy(p)
    street.update(g)
  }
  assert.ok(!street.goal && g.score > score)
})
test('streaming preserves occupied routes across chunks', () => {
  const t = new MotorTraffic()
  t.stream(new V())
  const bus = t.cars.find((v) => v.kind === 'bus')
  t.stream(new V(-67, 0, 38))
  assert.ok(t.cars.includes(bus))
})

test('driver can request legal turns, brake and reverse with clearance', () => {
  const g = new Game(1)
  g.street.traffic.stream(g.position)
  const sim = g.street.traffic
  const v = sim.cars.find((car) => car.kind === 'coupe' && car.lane.key === '0,0/3')
  sim.cars = [v]
  sim.parked = []
  const l = v.lane
  v.distanceAlong = l.length / 2
  v.speed = 0
  v.pose()
  g.position.copy(v.p)
  g.key('KeyF')
  g.keys.add('ShiftLeft')
  g.key('KeyG')
  g.keys.clear()
  assert.equal(g.street.seat.car, v)
  g.key('KeyD')
  assert.equal(v.indicator, 1)
  g.keys.add('KeyS')
  g.tick(dt)
  assert.ok(v.distanceAlong < l.length / 2)
  for (let i = 1; i < 90; i++) g.tick(dt)
  g.keys.clear()
  g.keys.add('KeyW')
  for (let i = 0; i < 1800 && v.lane === l; i++) g.tick(dt)
  assert.equal(v.lane.direction, (l.direction + 1) % 4)
  assert.ok(onStreet(g.position.x, g.position.z))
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
  g.position.set(112, 0, 0)
  t.stream(g.position)
  const l = t.network.lane(t.network.node(96, 0), 0)
  t.cars = []
  t.walkers = []
  function add(s, inner, kind = 'coupe') {
    const car = new Motor(1000 + t.cars.length, kind, l, s, t.network)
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
    t.tick(dt, g.position)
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
    t.tick(dt, g.position)
    if (a.turn && b.turn) parallel = true
    assert.ok(!overlap(a, b))
  }
  assert.ok(parallel)
  assert.ok(!a.inner && b.inner)
})

function freeCar(speed = 0, kind = 'coupe') {
  const { g, t, add } = avenue()
  const v = add(10, false, kind)
  v.speed = speed
  g.position.copy(v.p)
  g.street.seat = { car: v, drive: false, keys: g.keys }
  g.key('KeyG')
  assert.ok(v.free)
  t.parked = []
  const run = (ticks, ...actions) => {
    const keys = new Set(actions)
    for (let i = 0; i < ticks; i++) v.free.advance(v, keys, t, g.world, dt)
  }
  return { v, t, g, add, run }
}
test('a parked car can be boarded and reversed out without respawning in its bay', () => {
  const g = new Game(1)
  g.tick(dt)
  const t = g.street.traffic
  const v = t.parked.find((car) => car.kind === 'coupe')
  const bay = v.lane.key
  const origin = v.p.clone()
  g.position.copy(origin).add(new V(0, 0, v.lane.X * 2))
  const d = origin
    .clone()
    .setY(origin.y + v.height / 2)
    .sub(g.eye)
  g.yaw = Math.atan2(-d.x, -d.z)
  g.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z))
  assert.equal(g.street.focus(g)?.car, v)
  assert.equal(g.street.nearest(g.position), v)
  g.key('KeyF')
  assert.equal(g.street.seat.car, v)
  t.stream(origin.clone().add(new V(65, 0, 0)))
  g.tick(dt)
  assert.ok(t.parked.includes(v))
  g.key('KeyG')
  assert.ok(v.free && g.street.seat.drive && !v.parked)
  assert.ok(t.cars.includes(v))
  g.keys.add('KeyS')
  g.tick(dt)
  assert.ok(v.step < 0 && v.p.distanceTo(origin) > 0)
  assert.ok(!t.parked.includes(v))
  t.stream(origin.clone().add(new V(c.radius * 2, 0, 0)))
  t.stream(origin)
  assert.ok(t.bays.some((b) => b.lane.key === bay))
  assert.ok(!t.parked.some((car) => car.lane.key === bay))
})
test('free driving accelerates, coasts, brakes, then reverses immediately', () => {
  const { v, run } = freeCar()
  const x = v.p.x
  run(60, 'KeyW')
  assert.ok(v.speed > 7 && v.speed < 8 && v.p.x > x + 3)
  const peak = v.speed
  run(30)
  assert.ok(v.speed < peak && v.speed > peak - 1)
  for (let i = 0; i < 60 && v.speed > 0; i++) run(1, 'KeyS')
  assert.equal(v.speed, 0)
  const stop = v.p.x
  run(1, 'KeyS')
  assert.ok(v.p.x < stop && v.step < 0)
})
test('Nitro launches from rest, builds thrust, then coasts above normal top speed', () => {
  const { v, g, run } = freeCar()
  g.key('ShiftLeft')
  run(1, 'ShiftLeft')
  assert.ok(v.speed / dt > 15.6 && v.speed / dt < 16)
  run(59, 'ShiftLeft')
  const first = v.speed
  assert.ok(v.free.ready && first > c.driving.acceleration_mps2)
  run(60, 'ShiftLeft', 'KeyW')
  assert.ok(v.speed - first > first)
  run(120, 'ShiftLeft')
  const peak = v.speed
  assert.ok(peak > c.driving.top_speed_mps && peak <= c.driving.nitro_top_speed_mps)
  run(1, 'KeyW')
  assert.ok(v.speed < peak && v.speed > c.driving.top_speed_mps)
  run(30, 'ShiftLeft', 'KeyS')
  assert.ok(v.speed < peak - 5)
})
test('braking interrupts the Nitro ramp and airborne cars cannot boost', () => {
  const { v, g, run } = freeCar()
  run(60, 'ShiftLeft')
  run(1, 'ShiftLeft', 'KeyS')
  const speed = v.speed
  run(1, 'ShiftLeft')
  assert.equal(v.free.nitro, dt / c.driving.nitro_ramp_seconds)
  assert.ok(
    v.speed > speed &&
      v.speed - speed < (c.driving.acceleration_mps2 * c.driving.nitro_launch_multiplier + 1) * dt,
  )
  g.key('Space')
  const launch = v.speed
  run(15, 'ShiftLeft')
  assert.ok(!v.free.touching && Math.abs(v.speed - launch) < 1e-6)
})
test('the chase camera smooths turns across the yaw seam and interpolates the camera step', () => {
  const { g, v } = freeCar(10)
  const { seat, driverCamera: camera } = g.street
  v.yaw = -0.01
  camera.advance(g, seat, dt)
  const before = g.yaw
  v.yaw = 0.03
  camera.advance(g, seat, dt)
  assert.ok(camera.yawStep > 0 && camera.yawStep < 0.01)
  assert.ok(Math.abs(g.yaw - before - camera.yawStep) < 1e-6)
  for (let i = 0; i < 90; i++) camera.advance(g, seat, dt)
  assert.ok(Math.abs(g.yaw + Math.PI - 0.03) < 1e-5)
})

test('mouse orbit stays independent of steering, holds at rest and returns on the move', () => {
  const { g, v } = freeCar()
  g.tick(dt)
  const initial = g.yaw,
    heading = v.yaw
  g.look(1.2, 0.4)
  assert.ok(Math.abs(g.yaw - initial + 1.2) < 1e-6)
  assert.equal(v.yaw, heading)
  assert.equal(v.free.steering, 0)
  g.look(0, 10)
  assert.equal(g.pitch, -c.driver_look_down_rad)
  g.look(0, -10)
  assert.equal(g.pitch, c.driver_look_up_rad)
  for (let i = 0; i < 120; i++) g.tick(dt)
  assert.ok(Math.abs(g.yaw - initial + 1.2) < 1e-6)
  g.look(-0.2, 0)
  g.keys.add('KeyW')
  for (let i = 0; i < 45; i++) g.tick(dt)
  assert.ok(Math.abs(g.yaw - initial + 1) < 1e-6)
  for (let i = 0; i < 120; i++) g.tick(dt)
  assert.ok(Math.abs(g.yaw - initial) < 0.01)
  assert.ok(Math.abs(g.pitch + c.driver_pitch_radians) < 0.05)
})

test('a fresh road seat clears the previous orbit and dismount restores walking look', () => {
  const { g, v } = freeCar()
  g.tick(dt)
  const initial = g.yaw
  g.look(1, 0)
  g.key('KeyF')
  assert.equal(g.street.seat, undefined)
  g.look(0.3, 0)
  assert.ok(Math.abs(g.yaw - initial + 1.3) < 1e-6)
  g.street.seat = { car: v, keys: g.keys, drive: false }
  g.tick(dt)
  assert.ok(Math.abs(g.yaw - initial) < 1e-6)
})

test('a coupe turns promptly in town, settles on release and softens motorway corrections', () => {
  function tap(speed, key) {
    const { v, run } = freeCar(speed)
    const start = v.yaw
    run(12, key)
    const change = v.yaw - start
    run(12)
    assert.equal(v.free.steering, 0)
    assert.ok(Math.abs(v.free.yawRate) < 0.16)
    return change
  }
  const town = tap(20, 'KeyA')
  assert.ok(town > (4 * Math.PI) / 180)
  assert.ok(Math.abs(town + tap(20, 'KeyD')) < 0.001)
  const motorway = tap(c.driving.top_speed_mps, 'KeyA')
  assert.ok(motorway > 0 && motorway < town / 2)
})

test('countersteering crosses centre promptly without snapping straight to opposite lock', () => {
  const { v, run } = freeCar(10)
  run(12, 'KeyA')
  assert.equal(v.free.steering, 1)
  run(5, 'KeyD')
  assert.ok(v.free.steering < 0 && v.free.steering > -0.15)
  run(6, 'KeyD')
  assert.ok(v.free.yawRate < 0)
})

test('steering leaves the lane, handbrake increases slip and tyres recover', () => {
  const slip = (v) =>
    Math.abs(v.free.velocity.x * Math.cos(v.yaw) - v.free.velocity.z * Math.sin(v.yaw))
  function corner(rain, hand) {
    const { g, t, v, run } = freeCar(20)
    g.world.obstacles = []
    g.world.near = []
    t.rain = rain
    const z = v.p.z
    run(36, 'KeyD', ...(hand ? ['KeyQ'] : []))
    assert.ok(v.p.z > z && v.yaw < Math.PI / 2)
    const slide = slip(v)
    run(120)
    assert.ok(slip(v) < 0.2)
    return slide
  }
  const dry = corner(0, false)
  assert.ok(corner(1, false) > dry)
  assert.ok(corner(0, true) > dry * 2)
})
test('a thin wall stops a fast coupe, and a glancing hit preserves lateral movement', () => {
  const { g, v, run } = freeCar(c.driving.top_speed_mps)
  const wall = v.p.x + v.length / 2 + 0.1
  g.world.obstacles = [{ box: { min: new V(wall, 0, -20), max: new V(wall + 0.01, 4, 20) } }]
  v.free.velocity.z = 4
  run(1)
  assert.ok(v.p.x + v.length / 2 <= wall + 1e-8)
  assert.ok(v.free.velocity.x < 0 && v.free.velocity.z > 3)
})
test('rear impact transfers forward momentum while a parked car stays fixed', () => {
  for (const parked of [false, true]) {
    const { v, run, add } = freeCar(20)
    const other = add(10 + v.length + 0.05, false)
    other.speed = 0
    other.parked = parked
    run(1)
    if (parked) {
      assert.equal(other.speed, 0)
      assert.ok(v.free.velocity.x < 0)
    } else {
      assert.ok(other.speed > v.speed)
      assert.ok(Math.abs(v.speed + other.speed - 20) < 0.1)
    }
  }
})
test('oriented traffic bodies block the driver, including parked cars', () => {
  for (const parked of [true, false]) {
    const { t, v, run, add } = freeCar(25)
    const other = add(18, false)
    other.yaw = Math.PI / 4
    other.parked = parked
    if (parked) t.parked.push(t.cars.pop())
    run(12, 'KeyW')
    assert.ok(v.speed < 10)
    assert.ok(v.p.x + v.length / 2 < other.p.x)
  }
})
test('rejoining traffic requires alignment and an open lane', () => {
  const { g, t, v, add } = freeCar()
  const heading = v.yaw
  v.yaw += Math.PI / 2
  g.key('KeyG')
  assert.ok(v.free && g.street.seat.drive)
  v.yaw = heading
  add(11, false)
  g.key('KeyG')
  assert.ok(v.free)
  t.cars.pop()
  g.key('KeyG')
  assert.ok(!v.free && !g.street.seat.drive)
})

test('spring load moves between wheels, unloads on launch and settles after landing', () => {
  const { v, g, run } = freeCar(12)
  const f = v.free
  run(12, 'KeyS', 'KeyD')
  assert.ok(v.pitch > 0 && f.roll < 0)
  assert.ok(f.wheels[2] > f.wheels[0] && f.wheels[3] > f.wheels[2])
  run(90)
  const speed = v.speed,
    road = v.p.y
  g.key('Space')
  run(20, 'KeyS')
  assert.equal(f.grounded, 0)
  assert.ok(v.p.y > road + 1.4)
  assert.ok(Math.abs(v.speed - speed) < 1e-6)
  const vertical = f.vertical
  g.key('Space')
  g.key('KeyG')
  assert.equal(f.vertical, vertical)
  assert.ok(g.street.seat.drive)
  let compression = 0
  for (let i = 0; i < 100; i++) {
    run(1)
    compression = Math.max(compression, ...f.wheels)
  }
  assert.ok(compression > 0.05 && compression <= c.driving.travel_m)
  assert.ok(f.ready && Math.abs(v.p.y - road) < 0.001)
  assert.equal(v.damage, 0)
})

test('speed alone carries a coupe off the crest of a raised bridge', () => {
  const { v, run } = freeCar(36)
  const deck = deckProfile(0, 1)
  v.p.set(160, 0.05, deck.low - 10)
  v.yaw = 0
  v.free.velocity.set(0, 0, 36)
  let flew = false
  for (let i = 0; i < 170; i++) {
    run(1, 'KeyW')
    if (v.p.y > deck.rise + 0.5 && !v.free.touching) flew = true
  }
  assert.ok(flew && v.free.ready)
  assert.ok(Math.abs(v.p.y - deck.rise - 0.05) < 0.01)
})

for (const key of ['KeyA', 'KeyD']) {
  // With the nose along local +Z, local +X is the driver's left.
  const side = key === 'KeyA' ? 1 : -1
  test(`bike leans farther at speed and recovers with ${key}`, () => {
    let previous = 0
    for (const speed of [12, 24, c.driving.top_speed_mps, c.driving.nitro_top_speed_mps]) {
      const { v, g, run } = freeCar(speed, 'bike')
      // Start near the origin so even the longest Nitro run stays on dry ground.
      v.p.x = 0
      g.world.near = []
      g.world.obstacles = []
      const start = v.yaw
      for (let i = 0; i < 60; i++) {
        run(1, 'KeyW', key)
        assert.ok(v.free.ready, `lost tyre contact or tipped at tick ${i}`)
      }
      assert.ok((v.yaw - start) * side > 0)
      const lean = -v.free.roll * side
      if (speed <= c.driving.top_speed_mps) assert.ok(lean > previous)
      else assert.ok(Math.abs(lean - previous) < 0.01)
      previous = lean
      run(180, 'KeyW')
      assert.ok(v.free.ready && Math.abs(v.free.roll) < 0.01)
      assert.equal(v.damage, 0)
    }
  })
  test(`air roll lowers the side selected by ${key}`, () => {
    const { v, g, run } = freeCar()
    g.key('Space')
    run(12, key)
    assert.ok(!v.free.touching && v.free.roll * side < 0)
  })
}

test('air roll lands roof down, prevents acceleration and allows recovery at rest', () => {
  const { v, g, run } = freeCar()
  g.key('Space')
  run(120, 'KeyD')
  assert.ok(v.free.overturned && v.free.touching)
  assert.equal(v.free.grounded, 0)
  run(60, 'KeyW')
  assert.equal(v.speed, 0)
  assert.ok(v.damage > 0)
  const damage = v.damage
  g.key('KeyE')
  assert.ok(v.free.ready)
  assert.equal(v.damage, damage)
  run(60, 'KeyW')
  assert.ok(v.speed > 0)
})

test('a hard collision emits a single detached crash at the struck face and then expires', () => {
  for (const speed of [3, 24]) {
    const { v, g, t } = freeCar()
    const wall = v.p.z + v.width / 2 + 0.015
    g.world.obstacles = [{ box: { min: new V(0, 0, wall), max: new V(200, 5, wall + 1) } }]
    v.free.velocity.z = speed
    g.tick(dt)
    const damaging = speed > c.driving.damage_start_mps
    assert.equal(t.crashes.length, Number(damaging))
    assert.equal(g.cues.includes('Crash'), damaging)
    if (!damaging) continue
    const hit = t.crashes[0]
    assert.ok(Math.abs(hit.p.z - wall) < 0.01 && hit.normal.z < -0.99)
    assert.ok(hit.power > 0 && hit.power <= 1)
    const point = hit.p.clone()
    for (let i = 0; i < 90; i++) g.tick(dt)
    assert.ok(hit.p.equals(point))
    assert.equal(t.crashes.length, 0)
  }
})

test('a side impact overturns the chassis and damaged panels survive recovery and handoff', () => {
  const { v, g, run } = freeCar()
  const wall = v.p.z + v.width / 2 + 0.1
  g.world.obstacles = [{ box: { min: new V(0, 0, wall), max: new V(200, 5, wall + 1) } }]
  v.free.velocity.z = 24
  run(150)
  assert.ok(v.free.overturned)
  assert.ok(v.dents[2] > 0 && v.dents[0] === 0)
  const loss = v.damage
  g.key('KeyE')
  assert.ok(v.free.ready)
  g.key('KeyG')
  assert.ok(!v.free)
  g.key('KeyG')
  assert.equal(v.damage, loss)
  run(60, 'KeyW')
  assert.ok(v.speed < 6 && v.speed > 0)
})

test('vertical impacts respect low ceilings, and a hard drop damages the car', () => {
  const { g, v, run } = freeCar()
  g.world.obstacles = [{ box: { min: new V(0, 2, -30), max: new V(200, 3, 30) } }]
  g.key('Space')
  run(6)
  assert.ok(v.roof <= 2 && v.free.vertical <= 0)
  g.world.obstacles = []
  v.p.y = 9
  run(120)
  assert.ok(v.damage > 0 && v.free.ready)
})

test('front flips, back flips and barrel rolls carry momentum through inversion and land upright', () => {
  for (const [input, opposite] of [
    ['KeyW', 'KeyS'],
    ['KeyS', 'KeyW'],
    ['KeyA', 'KeyD'],
    ['KeyD', 'KeyA'],
  ]) {
    const { g, v, run } = freeCar(10)
    const f = v.free
    const start = f.orientation.clone()
    g.keys.add('KeyQ')
    g.key('Space')
    run(15, 'KeyQ', input)
    if (input === 'KeyW') assert.ok(v.pitch > 0)
    if (input === 'KeyS') assert.ok(v.pitch < 0)
    if (input === 'KeyA') assert.ok(f.roll < 0)
    if (input === 'KeyD') assert.ok(f.roll > 0)
    run(16, 'KeyQ', input)
    assert.ok(f.overturned && !f.touching)
    assert.ok(start.angleTo(f.orientation) > 2.9)
    assert.ok(Math.abs(v.speed - 10) < 1e-6)
    run(31, 'KeyQ', opposite)
    assert.ok(f.spin.length() < 0.01 && !f.touching)
    run(70)
    assert.ok(f.ready && f.orientation.angleTo(start) < 0.005)
    assert.ok(Math.abs(v.p.y - 0.05) < 0.001)
  }
})
test('a half somersault preserves the reversed nose on a roof landing', () => {
  const { v, run } = freeCar()
  const f = v.free
  const forward = new V(0, 0, 1).applyQuaternion(f.orientation)
  f.launch(true)
  run(22, 'KeyQ', 'KeyW')
  run(22, 'KeyQ', 'KeyS')
  run(130)
  assert.ok(f.overturned && f.touching)
  assert.ok(forward.dot(new V(0, 0, 1).applyQuaternion(f.orientation)) < -0.95)
  assert.equal(f.spin.length(), 0)
})
test('combined-axis tumbling stays normalized and settles for each vehicle shape', () => {
  for (const kind of Object.keys(c.fleet)) {
    const { g, t, l } = avenue()
    const v = new Motor(3000, kind, l, 10, t.network)
    t.cars = [v]
    t.parked = []
    t.takeWheel(v)
    const f = v.free
    f.launch(true)
    const stunt = new Set(['KeyQ', 'KeyA', 'KeyW']),
      release = new Set()
    for (let i = 0; i < 600; i++) {
      f.advance(v, i < 60 ? stunt : release, t, g.world, dt)
      assert.ok(Math.abs(f.orientation.length() - 1) < 1e-6 && Number.isFinite(v.p.y), kind)
    }
    assert.ok(f.touching && (f.ready || f.overturned), kind)
    assert.ok(f.spin.length() < 0.1, kind)
    if (f.overturned) assert.ok(f.setUpright(v), kind)
    assert.ok(f.ready, kind)
  }
})

test('a parked garage cycles back to stock and hands each chassis to free driving', () => {
  const kinds = ['drift', 'superbike', 'lowrider', 'rocket', 'monster', 'monowheel']
  for (const [i, kind] of kinds.entries()) {
    const g = new Game(1)
    g.tick(dt)
    const t = g.street.traffic,
      v = t.parked.find((v) => v.kind === 'coupe')
    g.position.copy(v.p)
    g.pitch = 1.5
    g.key('KeyF')
    assert.equal(g.street.seat.car, v)
    for (let j = 0; j <= kinds.length; j++) g.key('KeyE')
    assert.equal(v.kind, 'coupe')
    for (let j = 0; j <= i; j++) g.key('KeyE')
    assert.equal(v.kind, kind)
    assert.deepEqual([v.length, v.width, v.height], c.fleet[kind])
    g.key('KeyG')
    assert.ok(v.free && t.cars.includes(v) && !t.parked.includes(v))
    g.keys.add('KeyW')
    for (let j = 0; j < 12; j++) g.tick(dt)
    assert.ok(v.speed > 0, kind)
  }
})
test('the drift coupe stores slide energy and spends it for immediate thrust', () => {
  const { v, run } = freeCar(12, 'drift')
  run(50, 'KeyW', 'KeyA')
  const charge = v.free.driftCharge
  assert.ok(v.free.slipping && charge > 0)
  run(1, 'ShiftLeft')
  assert.equal(v.free.nitro, 1)
  assert.ok(v.free.driftCharge < charge)
})
test('superbike lifts either axle then comes down safely', () => {
  for (const key of ['KeyW', 'KeyS']) {
    const { v, run } = freeCar(12, 'superbike')
    run(24, 'KeyE', key)
    assert.equal(v.free.grounded, 2)
    assert.ok((key === 'KeyW' ? -v.pitch : v.pitch) > 0.2)
    run(90)
    assert.ok(v.free.ready && Math.abs(v.pitch) < 0.01 && !v.damage)
  }
})
test('hydraulics hop sideways without turning held steering into a barrel roll', () => {
  for (const key of ['KeyA', 'KeyD']) {
    const { v, g, run } = freeCar(0, 'lowrider')
    const z = v.p.z
    g.keys.add(key)
    g.key('KeyE')
    run(14, key)
    assert.ok(!v.free.touching && Math.abs(v.free.roll) > 0.1)
    assert.ok((v.p.z - z) * (key === 'KeyA' ? -1 : 1) > 0.5)
    run(90, key)
    assert.ok(v.free.ready && !v.damage)
  }
})
test('hydraulic valves select each corner while the other three wheels drive', () => {
  for (let i = 0; i < 4; i++) {
    const { v, run } = freeCar(0, 'lowrider')
    run(24, 'KeyQ', 'KeyW', i % 2 ? 'KeyA' : 'KeyD', ...(i < 2 ? ['KeyS'] : []))
    assert.equal(v.free.grounded, 3)
    assert.equal(v.free.wheels[i], c.driving.travel_m)
    assert.ok(v.speed > 0)
    run(60)
    assert.ok(v.free.ready)
  }
})
test('rocket thrust adds speed and extends the jump while held', () => {
  const { v, g, run } = freeCar(0, 'rocket')
  g.key('Space')
  run(60, 'ShiftLeft')
  assert.ok(!v.free.touching && v.free.nitro === 1 && v.speed > 30)
  run(90)
  assert.ok(v.free.touching && !v.free.nitro)
})
test('monowheel can jump a second time but cannot chain indefinitely', () => {
  const { v, g, run } = freeCar(0, 'monowheel')
  g.key('Space')
  run(30)
  assert.ok(v.free.vertical < 0)
  g.key('Space')
  assert.ok(v.free.vertical > 0)
  run(10)
  const before = v.free.vertical
  g.key('Space')
  assert.equal(v.free.vertical, before)
  run(90)
  assert.ok(v.free.ready)
})
test('monster truck can slam down and dent a parked car under it', () => {
  const { v, g, t, run, add } = freeCar(0, 'monster')
  g.key('Space')
  run(32)
  assert.ok(v.p.y > 3)
  const target = add(10, false)
  target.parked = true
  t.parked.push(t.cars.pop())
  target.speed = 0
  g.key('KeyE')
  assert.ok(v.free.vertical <= -c.driving.monster_slam_mps)
  run(14)
  assert.ok(target.damage > 0 && !v.damage)
})
