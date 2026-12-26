// Kinesis tests exercise the normal registry, street physics and streamed contacts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Box3, Vector3 } from 'three'
import { fallenCentre } from '../src/core/pedestrian-motion.ts'
import { KineticFlight } from '../src/core/kinetic-flight.ts'
import { Game, timestep } from '../src/core/game.ts'
import { tools, validateKinesis } from '../src/core/config.ts'
import { actions } from '../src/core/actions.ts'
import { canStand } from '../src/core/movement.ts'

function city() {
  const g = new Game(0)
  g.position.set(0, 0, 0)
  g.selectToolSlot(1)
  g.tick(timestep)
  return g
}
function tick(g, n) {
  for (let i = 0; i < n; i++) g.tick(timestep)
}
function aim(g, p, height = 0) {
  const d = p
    .clone()
    .setY(p.y + height)
    .sub(g.eye)
  g.yaw = Math.atan2(-d.x, -d.z)
  g.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z))
}

test('a grabbed bus leaves service, follows the tether and launches on the free chassis', () => {
  const g = city()
  const traffic = g.street.traffic
  const bus = traffic.cars.find((c) => c.kind === 'bus' && c.p.distanceTo(g.eye) < 30)
  aim(g, bus.p, bus.height / 2)
  g.click()
  assert.ok(g.kinesis.holding && bus.free)
  assert.equal(bus.dwell, 0)
  assert.ok(!traffic.committed(bus))
  assert.ok(traffic.transit.platforms.every((s) => g.street.bus(s) !== bus))
  g.pitch = 0.46
  tick(g, 60)
  assert.ok(bus.p.y > 3)
  g.click()
  assert.ok(!g.kinesis.holding)
  const start = bus.p.clone()
  tick(g, 4)
  assert.ok(bus.p.distanceTo(start) > 3 && bus.free.vertical > 0)
})

test('lift a car, reel it in and throw it along the new aim', () => {
  const g = city()
  const traffic = g.street.traffic
  const car = traffic.cars.find((c) => c.kind !== 'bus' && c.p.distanceTo(g.eye) < 30)
  aim(g, car.p, car.height / 2)
  g.click()
  assert.ok(g.kinesis.holding && car.free)
  g.pitch = 0.17
  tick(g, 60)
  assert.ok(car.p.y > 1)
  const distance = g.kinesis.centre.distanceTo(g.eye)
  g.wheel(-1)
  tick(g, 40)
  assert.equal(g.tool, 'Kinesis')
  assert.ok(g.kinesis.centre.distanceTo(g.eye) < distance - 1)
  g.pitch = 0.34
  g.click()
  assert.equal(g.kinesis.holding, false)
  assert.ok(
    car.free.velocity
      .clone()
      .setY(car.free.vertical)
      .distanceTo(g.dir.multiplyScalar(tools.kinesis.throw_mps)) < 1e-5,
  )
})

function skyCity() {
  const g = city()
  tick(g, 60)
  const craft = g.aircraft.pool.find(
    (c) => c.profile === 'drifter' && c.p.z < 0 && c.p.distanceTo(g.eye) < 35,
  )
  assert.ok(craft)
  return { g, craft }
}

test('reel in live air traffic, throw it, catch it again and release into a stable hover', () => {
  const { g, craft } = skyCity()
  const original = craft.p.clone()
  aim(g, craft.p, craft.roof - craft.height / 2 - craft.p.y)
  g.click()
  assert.equal(g.kinesis.aircraft, craft)
  assert.equal(craft.phase, 'hover')
  g.pitch = 0.46
  tick(g, 60)
  assert.ok(craft.p.distanceTo(g.eye) < 10 && original.distanceTo(craft.p) > 10)
  g.wheel(-1)
  tick(g, 30)
  assert.ok(craft.p.distanceTo(g.eye) < 8)
  const start = craft.p.clone()
  g.click()
  tick(g, 5)
  assert.ok(craft.p.clone().sub(start).dot(g.dir) > 5)
  aim(g, craft.p)
  g.click()
  assert.equal(g.kinesis.aircraft, craft)
  g.click(true)
  const released = craft.p.clone()
  tick(g, 90)
  assert.deepEqual(craft.p, released)
  assert.equal(craft.speed, 0)
})

test('Kinesis targets the lifted hull with cover and nearest-hit priority', () => {
  const { g, craft } = skyCity()
  craft.p.set(0, 6, -18)
  craft.lift = 12
  const centre = craft.p.clone().setY(craft.roof - craft.height / 2)
  aim(g, centre)
  g.world.ledges.push({ box: new Box3(new Vector3(-3, 0, -12), new Vector3(3, 30, -11)) })
  g.click()
  assert.ok(!g.kinesis.holding && craft.phase !== 'hover')
  g.world.ledges.pop()
  g.click()
  assert.equal(g.kinesis.aircraft, craft)
  assert.ok(craft.p.distanceTo(centre) < 1e-6)
  g.clearInput()
  assert.ok(!g.kinesis.holding)
  const car = g.street.traffic.parked[0]
  car.p.copy(g.eye).lerp(centre, 0.5)
  car.p.y -= car.height / 2
  car.prev.copy(car.p)
  g.click()
  assert.ok(car.free && !g.kinesis.aircraft)
})

test('launched craft rebounds at a thin wall, keeps simulating on tool switch, then stabilizes', () => {
  const { g, craft } = skyCity()
  craft.hover()
  craft.p.set(0, 24, -12)
  craft.yaw = 0
  g.flight = true
  g.position.set(0, 24 - g.eyeHeight, 0)
  g.yaw = g.pitch = 0
  g.world.ledges.push({ box: new Box3(new Vector3(-10, 12, -20.02), new Vector3(10, 30, -20)) })
  g.click()
  assert.equal(g.kinesis.aircraft, craft)
  g.click()
  g.selectToolSlot(2)
  let minZ = Infinity
  for (let i = 0; i < 16; i++) {
    tick(g, 1)
    minZ = Math.min(minZ, craft.p.z)
    assert.ok(craft.p.z - craft.length / 2 >= -20.0001)
  }
  assert.ok(minZ < -16 && craft.p.z > minZ + 1)
  assert.ok(g.street.traffic.crashes.some((c) => c.normal.z === 1))
  tick(g, 150)
  assert.equal(craft.speed, 0)
  const p = craft.p.clone()
  tick(g, 20)
  assert.deepEqual(craft.p, p)
})

test('an off-centre flying car impact pushes a parked car into a spin', () => {
  const { g, craft } = skyCity()
  const traffic = g.street.traffic
  const car = traffic.parked[0]
  traffic.parked = [car]
  traffic.cars = []
  traffic.express.cars = []
  car.p.set(0.65, 0.05, -14)
  car.prev.copy(car.p)
  car.lastYaw = car.yaw = Math.PI / 2
  craft.hover()
  craft.p.set(0, 1.3, -8)
  craft.yaw = 0
  const flight = new KineticFlight(craft)
  flight.coast = tools.kinesis.air_coast_s
  flight.velocity.set(0, 0, -tools.kinesis.throw_mps)
  for (let i = 0; i < 6 && !car.free; i++) flight.step(g, timestep, false)
  assert.ok(car.free && car.free.velocity.z < 0 && Math.abs(car.free.spin.y) > 0)
  assert.ok(flight.velocity.z > -tools.kinesis.throw_mps)
})

test('pedestrian tether hands off to existing falling physics when dropped', () => {
  const g = city()
  const foot = g.street.traffic.foot
  const walker = foot.walkers.find((w) => !w.indoors && w.p.distanceTo(g.eye) < 35)
  aim(g, walker.p, 0.95)
  g.click()
  g.pitch = 0.25
  tick(g, 60)
  const person = foot.fallen.find((f) => f.id === walker.id)
  assert.ok(person.motion.centre.y > 3)
  g.click(true)
  assert.ok(!g.kinesis.holding)
  tick(g, 20)
  assert.ok(person.motion.velocity.y < 0)
})

test('a near miss catches a walking pedestrian but cannot reach around cover', () => {
  const g = city()
  const foot = g.street.traffic.foot
  const walker = foot.walkers.find((w) => !w.indoors && !w.threshold)
  walker.p.set(0.45, 0.3, -4)
  g.pitch = g.yaw = 0
  // The reticle clears the panel. The sight line to the person's centre does not.
  g.world.ledges.push({ box: new Box3(new Vector3(0.1, 0, -2.2), new Vector3(0.5, 3, -1.8)) })
  g.click()
  assert.ok(!g.kinesis.holding && foot.walkers.includes(walker))
  g.world.ledges.pop()
  g.click()
  assert.ok(g.kinesis.holds(foot.fallen.find((p) => p.id === walker.id)))
  assert.ok(!foot.walkers.includes(walker))
})

test('regrab a landed pedestrian, reel in, throw and catch the same body in flight', () => {
  const g = city()
  const foot = g.street.traffic.foot
  const walker = foot.walkers.find((w) => !w.indoors && !w.threshold)
  walker.p.set(0, 0, -6)
  const person = foot.knockDown(walker)
  tick(g, 50)
  aim(g, fallenCentre(person, new Vector3()))
  g.click()
  assert.ok(g.kinesis.holds(person))
  g.pitch = 0.3
  g.wheel(-1)
  tick(g, 60)
  assert.ok(person.motion.centre.distanceTo(g.eye) < tools.kinesis.hold_m - 1)
  g.click()
  assert.ok(person.motion.velocity.distanceTo(g.dir.multiplyScalar(tools.kinesis.throw_mps)) < 1e-6)
  tick(g, 6)
  aim(g, person.motion.centre)
  g.click()
  assert.ok(g.kinesis.holds(person))
  assert.equal(foot.fallen.filter((p) => p.id === person.id).length, 1)
})

test('snag an orbiting pedestrian and retain the tether through well collapse', () => {
  const g = city()
  g.pitch = g.yaw = 0
  g.key(actions.gravity_well)
  tick(g, 100)
  const people = g.street.traffic.foot.fallen.filter((p) => p.motion?.centre.y > 4)
  const person = people.sort(
    (a, b) =>
      a.motion.centre.distanceToSquared(g.position) - b.motion.centre.distanceToSquared(g.position),
  )[0]
  aim(g, person.motion.centre)
  g.click()
  assert.ok(g.kinesis.holds(person))
  tick(g, 80)
  const before = person.motion.centre.clone()
  g.key(actions.gravity_well)
  tick(g, 4)
  assert.ok(g.kinesis.holds(person))
  assert.ok(person.motion.centre.distanceTo(before) < 0.01)
})

test('ledge supports a blink from below, survives streaming and can be retracted', () => {
  const g = city()
  g.pitch = 0.52
  g.yaw = 2
  g.click(false, true)
  const [ledge] = g.world.ledges
  assert.ok(ledge)
  const start = g.position.clone()
  g.click(true)
  tick(g, 3)
  assert.ok(g.ground)
  assert.equal(g.position.y, ledge.box.max.y)
  assert.ok(!canStand(g, ledge.box.getCenter(g.position.clone())))
  g.world.update(start.clone().setX(1200))
  g.world.update(start)
  g.position.copy(start)
  g.click(false, true)
  assert.equal(g.world.ledges.length, 0)
})

test('personal rewind consumes history across chunks while time, score and pickups persist', () => {
  const g = city()
  g.kinesis.reset()
  g.flight = true
  g.position.set(0, 65, -60)
  g.velocity.set(0, 0, -33)
  g.yaw = 0
  g.pitch = -0.42
  tick(g, 30)
  assert.equal(g.world.center.z, -2)
  const time = g.time
  const trafficTime = g.street.traffic.time
  g.score = 456
  g.collected.add('kept')
  g.click(true, true)
  tick(g, 9)
  assert.ok(g.kinesis.rewinding)
  assert.equal(g.world.center.z, -1)
  assert.ok(g.time > time && g.street.traffic.time > trafficTime)
  assert.equal(g.score, 456)
  assert.ok(g.collected.has('kept'))
  assert.ok(g.flight && g.velocity.z < -30)
  tick(g, 1)
  assert.ok(!g.kinesis.rewinding)
  assert.equal(g.kinesis.seconds, 0)
})

test('blink preserves momentum, stops at cover, and rewind cancels on pause or tool change', () => {
  const g = city()
  g.flight = true
  g.pitch = 0.52
  g.yaw = 2
  g.velocity.set(1, 2, 3)
  const start = g.position.clone()
  const distance = g.world.hit(g.eye, g.dir, tools.kinesis.reach_m).distanceTo(g.eye)
  g.click(true)
  assert.ok(g.position.distanceTo(start) < distance && g.position.distanceTo(start) > 1)
  assert.deepEqual(g.velocity.toArray(), [1, 2, 3])
  assert.ok(canStand(g, g.position))
  g.click(true, true)
  assert.ok(g.kinesis.rewinding)
  g.clearInput()
  assert.ok(!g.kinesis.rewinding)
  g.click(true, true)
  g.tool = 'Zipline'
  assert.ok(!g.kinesis.rewinding)
  g.tool = 'Kinesis'
  g.click(true, true)
  g.tick(timestep)
  assert.ok(g.position.distanceTo(start) < 0.01)
  g.flight = false
  g.ground = true
  g.key(actions.grounded)
  g.click(true)
  assert.ok(g.position.distanceTo(start) < 0.01)
})

test('the timeline wraps without replaying overwritten samples', () => {
  const g = city()
  const capacity = Math.ceil(tools.kinesis.rewind_s / timestep)
  for (let i = 0; i < capacity + 10; i++) {
    g.yaw = i
    g.kinesis.record(g)
  }
  assert.equal(g.kinesis.seconds, capacity * timestep)
  g.click(true, true)
  for (let i = 0; i < capacity; i += tools.kinesis.rewind_rate) g.kinesis.tick(g, timestep)
  assert.equal(g.yaw, 10)
  assert.equal(g.kinesis.seconds, 0)
  assert.ok(!g.kinesis.rewinding)
})

test('Kinesis bounds history, contact reach and instance allocation', () => {
  for (const patch of [
    { rewind_rate: 1.5 },
    { rewind_s: 1e6 },
    { ledge_limit: 0 },
    { reach_m: 100 },
    { hold_m: 2 },
    { grab_margin_m: 10 },
    { follow_s: 0 },
    { pulse_s: NaN },
    { air_coast_s: 0 },
    { air_coast_s: 11 },
  ]) {
    assert.throws(() => validateKinesis({ ...tools.kinesis, ...patch }), RangeError)
  }
})
