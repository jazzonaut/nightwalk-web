// Controlled street impacts with actual player controls, streamed pedestrians and chassis physics.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Game, timestep } from '../src/core/game.ts'
import { opening } from '../src/core/contracts.ts'
import { blacklist, worldgen } from '../src/core/config.ts'
import { PedestrianContacts } from '../src/core/pedestrian-contacts.ts'
import { pedestrianSize } from '../src/core/wardrobe.ts'
import { Vector3 } from 'three'

function street(mode = 'city', speed = 14, offset = 0) {
  const g = mode === 'active' ? new Game(1, 'deployment', { fixed: opening() }) : new Game(1, mode)
  g.position.set(0, 0, 0)
  g.tick(timestep)
  const t = g.street.traffic,
    foot = t.foot
  const car = t.parked.find((v) => v.kind === 'coupe')
  t.cars = []
  t.express.cars = []
  t.parked = [car]
  t.walkers = []
  car.p.set(0, worldgen.roads.road_height, 0)
  car.prev.copy(car.p)
  car.yaw = car.lastYaw = car.pitch = 0
  car.speed = Math.abs(speed)
  const w = foot.walkers.find((v) => !v.indoors && !v.threshold && !v.car && !v.visitDuration)
  foot.walkers = [w]
  const radius = (blacklist.width_m * pedestrianSize(w.variant, new Vector3()).x) / 2
  w.rest = 8
  w.p.set(offset, car.p.y, (speed < 0 ? -1 : 1) * (car.length / 2 + radius + 0.005))
  w.beforeStep.copy(w.p)
  g.street.seat = { car, keys: g.keys, drive: false }
  g.key('KeyG')
  car.free.velocity.z = speed
  return { g, t, foot, car, w, radius }
}

for (const mode of ['city', 'deployment', 'active']) {
  test(mode + ' driven bumper transfers momentum and a walker lands without repeat hits', () => {
    const { g, car, w, foot } = street(mode)
    const before = w.p.clone()
    g.tick(timestep)
    assert.equal(foot.fallen.length, 1)
    assert.equal(g.street.traffic.sprays.length, 1)
    const body = foot.fallen[0]
    assert.ok(body.motion.velocity.z > 10 && body.motion.velocity.y > 0)
    assert.ok(car.speed < 13.8 && car.speed > 10)
    assert.ok(!foot.walkers.includes(w))
    for (let i = 0; i < 15; i++) g.tick(timestep)
    assert.ok(body.p.z > before.z + 1 && body.p.y > before.y)
    assert.equal(g.score, 0)
    assert.equal(g.range?.deployment?.victim, undefined)
    g.keys.add('KeyS')
    for (let i = 0; i < 61; i++) g.tick(timestep)
    g.keys.clear()
    for (let i = 0; i < 130; i++) g.tick(timestep)
    assert.equal(body.motion, undefined)
    assert.equal(g.cues.filter((c) => c === 'FallPenalty').length, 1)
  })
}

test('a separate pass over a fallen pedestrian pushes the body once', () => {
  const { g, car, w, foot } = street('city', 8)
  w.p.z += 1
  w.yaw = 0
  const body = foot.knockDown(w)
  body.elapsed = blacklist.pedestrian_fall_s
  for (let i = 0; i < 15; i++) g.tick(timestep)
  assert.ok(body.motion && body.motion.velocity.z > 0)
  assert.equal(g.cues.filter((c) => c === 'FallPenalty').length, 1)
  for (let i = 0; i < 60; i++) g.tick(timestep)
  assert.ok(car.p.z > body.p.z)
  assert.equal(g.cues.filter((c) => c === 'FallPenalty').length, 1)
})

test('corner impacts deflect to opposite sides, and faster hits carry more momentum', () => {
  function hit(side, speed) {
    const { g, w, car, foot, radius } = street('city', speed)
    w.p.x = side * (car.width / 2 + radius * 0.8)
    for (let i = 0; i < 6 && !foot.fallen.length; i++) g.tick(timestep)
    return foot.fallen[0].motion.velocity
  }
  const left = hit(-1, 16),
    right = hit(1, 16),
    direct = hit(0, 16),
    slow = hit(0, 6)
  assert.ok(left.x < -1 && right.x > 1 && Math.abs(left.x + right.x) < 0.01)
  assert.ok(right.z < direct.z && direct.z > slow.z)
})

test('reverse hits launch backwards and crawling pushes without a takedown', () => {
  const back = street('city', -7)
  back.g.tick(timestep)
  assert.ok(back.foot.fallen[0].motion.velocity.z < 0)
  const slow = street('city', 1)
  const z = slow.w.p.z
  slow.g.tick(timestep)
  assert.ok(slow.w.p.z > z && slow.w.alarm > 0)
  assert.equal(slow.foot.fallen.length, 0)
  assert.equal(slow.t.sprays.length, 0)
})

test('stationary cars, near misses, high jumps and passengers do not knock walkers down', () => {
  for (const kind of ['stationary', 'miss', 'high', 'passenger']) {
    const { g, car, w, foot, radius } = street('city', kind === 'stationary' ? 0 : 16)
    if (kind === 'miss') w.p.x = car.width / 2 + radius + 0.02
    if (kind === 'high') car.p.y = 4
    if (kind === 'passenger') g.street.seat.drive = false
    g.tick(timestep)
    assert.equal(foot.fallen.length, 0, kind)
  }
})

test('guided driving transfers momentum and a receding walker avoids contact', () => {
  for (const receding of [false, true]) {
    const { g, car, w, foot } = street()
    car.free = undefined
    car.p.z += car.speed * timestep
    if (receding) w.p.z += 2 * car.speed * timestep
    new PedestrianContacts().resolve(g, car, timestep)
    assert.equal(foot.fallen.length, receding ? 0 : 1)
    if (!receding) assert.ok(car.speed < 14 && foot.fallen[0].motion.velocity.z > 0)
  }
})

test('a rotating chassis sweeps a pedestrian sideways even without forward travel', () => {
  const { g, car, w, foot, radius } = street('city', 0)
  w.p.set(car.width / 2 + radius + 0.04, car.p.y, car.length * 0.4)
  w.beforeStep.copy(w.p)
  car.free.orientation.setFromAxisAngle(new Vector3(0, 1, 0), 0.2)
  new PedestrianContacts().resolve(g, car, timestep)
  assert.ok(foot.fallen[0].motion.velocity.x > 0)
})

test('a swept pass through a crossing cannot tunnel or hit twice', () => {
  const { g, t, foot, car } = street()
  foot.walkers = []
  t.walkers = [{ x: 2.4, z: 0, half: 1, alongX: true, offset: 0, raised: true }]
  car.prev.z = -5
  car.p.z = 5
  const contacts = new PedestrianContacts()
  contacts.resolve(g, car, 0.4)
  assert.equal(foot.fallen.length, 1)
  assert.ok(foot.crossingDown(t.walkers[0]))
  const velocity = foot.fallen[0].motion.velocity.clone()
  contacts.resolve(g, car, 0.4)
  assert.ok(foot.fallen[0].motion.velocity.equals(velocity))
})
