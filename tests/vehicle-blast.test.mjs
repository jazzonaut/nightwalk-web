// Splash damage against real traffic, cover and player health across the two city sessions.
import assert from 'node:assert/strict'
import test from 'node:test'
import { Box3, Vector3 } from 'three'
import { Game, timestep } from '../src/core/game.ts'
import { blacklist, roadTraffic } from '../src/core/config.ts'
import { opening } from '../src/core/contracts.ts'
import { applyVehicleBlast } from '../src/core/vehicle-blast.ts'
import { damageLabel } from '../src/ui/health.ts'

const { driving } = roadTraffic
function district(mode) {
  const g = mode === 'active' ? new Game(1, 'deployment', { fixed: opening() }) : new Game(1, mode)
  g.position.set(0, 0, 0)
  g.tick(timestep)
  const t = g.street.traffic
  const [source, other] = t.parked.filter((v) => v.kind === 'coupe')
  t.cars = []
  t.express.cars = []
  t.parked = [source, other]
  t.walkers = []
  source.p.set(0, 0, 0)
  other.p.set(0, 0, 20)
  source.prev.copy(source.p)
  other.prev.copy(other.p)
  source.yaw = other.yaw = 0
  const origin = new Vector3(0, source.height / 2, 0)
  return { g, t, source, other, origin }
}

function ignite(source) {
  source.hit(driving.wreck_mps, 0)
  source.burn = driving.burn_s - timestep / 2
}

for (const mode of ['city', 'deployment', 'active']) {
  test(mode + ' explosion hits cars and player once, then propagates on a separate timer', () => {
    const { g, t, source, other } = district(mode)
    g.position.set(0, 0, 6)
    other.p.set(3, 0, 0)
    ignite(source)
    g.tick(timestep)
    assert.equal(t.explosions.length, 1)
    assert.ok(other.burning)
    assert.equal(other.burn, 0)
    assert.equal(other.dents[2], 1)
    const hp = g.range.health.hp
    assert.ok(hp > 0 && hp < blacklist.max_hp)
    assert.equal(damageLabel(g.range), 'Vehicle explosion')
    g.tick(timestep)
    assert.equal(g.range.health.hp, hp)
    g.position.set(0, 0, 15)
    for (let i = 0; i <= Math.ceil(driving.burn_s / timestep); i++) g.tick(timestep)
    assert.ok(other.destroyed)
    assert.equal(g.cues.filter((c) => c === 'Explosion').length, 2)
    assert.equal(g.range.health.hp, hp)
  })

  test(mode + ' lethal damage releases vehicle controls and restarts in the correct mode', () => {
    const { g, source } = district(mode)
    g.score = 91
    g.street.seat = { car: source, drive: false, keys: g.keys }
    ignite(source)
    g.tick(timestep)
    assert.ok(g.range.health.dead)
    assert.equal(g.street.aboard, undefined)
    if (mode === 'active') assert.equal(g.range.deployment.phase, 'failure')
    g.key('KeyR')
    assert.equal(g.session, mode === 'city' ? 'city' : 'deployment')
    if (mode === 'city') assert.equal(g.score, 91)
    g.tool = 'Rifle'
    assert.equal(g.range.health.hp, blacklist.max_hp)
  })
}

test('simultaneous blasts stack once each and do not repeat during the fireball', () => {
  const { g, source, other } = district('deployment')
  other.p.set(0, 0, 16)
  g.position.set(0, 0, 8)
  ignite(source)
  ignite(other)
  g.tick(timestep)
  const health = g.range.health
  assert.equal(health.hp, blacklist.max_hp - 2 * health.loss)
  assert.ok(health.loss > 0)
  const hp = health.hp
  for (let i = 0; i < 30; i++) g.tick(timestep)
  assert.equal(health.hp, hp)
})

test('exposure falls with distance, vanishes at the radius and uses the nearest vehicle panel', () => {
  const { g, t, origin, other } = district('deployment')
  t.parked = [other]
  const half = (driving.blast_radius_m + driving.blast_core_m) / 2
  other.p.set(half + other.width / 2, 0, 0)
  g.position.set(0, origin.y - g.eyeHeight / 2, driving.blast_radius_m)
  applyVehicleBlast(g, origin)
  assert.equal(g.range.health.hp, blacklist.max_hp)
  assert.ok(Math.abs(other.damage - 0.5) < 1e-6)
  g.position.z = half
  applyVehicleBlast(g, origin)
  assert.equal(g.range.health.hp, blacklist.max_hp / 2)
})

test('cover shields walkers, vehicles and player while exposed pedestrians and crossings fall', () => {
  const { g, t, origin, other } = district('active')
  t.parked = [other]
  g.position.set(0, 0, 4)
  other.p.set(0, 0, 5)
  const [safe, a, b, far] = t.foot.walkers.filter((w) => !w.indoors && !w.threshold)
  t.foot.walkers = [safe, a, b, far]
  safe.p.set(0, 0, 3)
  a.p.set(0, 0, -3)
  b.p.set(-2, 0, 0)
  far.p.set(0, 0, -driving.blast_knockdown_m - 1)
  g.range.deployment.solids.push(new Box3(new Vector3(-5, 0, 1), new Vector3(5, 5, 1.5)))
  t.walkers = [{ x: 0, z: -1, half: 1, alongX: true, offset: 0, raised: true }]
  applyVehicleBlast(g, origin)
  assert.equal(g.range.health.hp, blacklist.max_hp)
  assert.equal(other.damage, 0)
  assert.equal(other.free, undefined)
  assert.equal(g.velocity.lengthSq(), 0)
  assert.deepEqual(
    t.foot.walkers.map((w) => w.id),
    [safe.id, far.id],
  )
  assert.equal(t.foot.fallen.length, 3)
  assert.ok(t.foot.fallen.every((body) => body.motion.velocity.y > 0))
  assert.ok(t.foot.crossingDown(t.walkers[0]))
  assert.equal(g.range.deployment.victim, undefined)
})

test('a side blast rolls a parked car, launches a pedestrian and pushes the player away', () => {
  const { g, t, source, other } = district('city')
  g.position.set(0, 0, 6)
  other.p.set(3, 0, 0)
  const person = t.foot.walkers.find((w) => !w.indoors && !w.threshold)
  t.foot.walkers = [person]
  person.p.set(0, 0.05, -2)
  person.rest = 1
  ignite(source)
  g.tick(timestep)
  assert.ok(other.free && other.free.spin.length() > 0)
  assert.ok(t.cars.includes(other) && !t.parked.includes(other))
  assert.ok(g.velocity.z > 0 && g.velocity.y > 0)
  const body = t.foot.fallen.find((b) => b.id === person.id)
  assert.ok(body.motion.velocity.z < 0 && body.motion.velocity.y > 0)
  for (let i = 0; i < 20; i++) g.tick(timestep)
  assert.ok(body.p.y > 1 && body.p.z < -4)
  assert.ok(other.p.x > 4 && other.p.y > 0.4 && Math.abs(other.free.roll) > 1)
  for (let i = 0; i < 100; i++) g.tick(timestep)
  assert.equal(body.motion, undefined)
  const end = body.p.clone()
  g.tick(timestep)
  assert.ok(body.p.equals(end))
  assert.ok(g.ground && g.position.z > 6)
})

test('an airborne pedestrian hits a wall, settles and can be thrown again', () => {
  const { g, t, origin } = district('city')
  g.position.set(0, 0, 16)
  t.parked = []
  const person = t.foot.walkers.find((w) => !w.indoors && !w.threshold)
  person.p.set(0, 0.05, -2)
  t.foot.walkers = [person]
  g.world.near.push({ box: new Box3(new Vector3(-3, 0, -6), new Vector3(3, 6, -5)) })
  applyVehicleBlast(g, origin)
  const body = t.foot.fallen[0]
  for (let i = 0; i < 120; i++) {
    g.tick(timestep)
    assert.ok(body.p.z > -5)
  }
  assert.equal(body.motion, undefined)
  applyVehicleBlast(g, origin)
  assert.ok(body.motion.velocity.y > 0)
  assert.equal(t.foot.fallen.length, 1)
})

test('vehicle weight and exposure reduce launch speed without resetting the fire timer', () => {
  const { g, t, origin, other } = district('city')
  g.position.set(0, 0, 18)
  const bus = t.parked[0]
  bus.kind = 'bus'
  ;[bus.length, bus.width, bus.height] = roadTraffic.fleet.bus
  bus.p.set(-3, 0, 0)
  other.p.set(3, 0, 0)
  applyVehicleBlast(g, origin)
  assert.ok(bus.free.velocity.x < 0 && bus.free.vertical > 0)
  assert.ok(bus.free.vertical < other.free.vertical)
  const before = other.free.velocity.x
  other.burn = 0.7
  applyVehicleBlast(g, origin)
  assert.ok(other.free.velocity.x > before)
  assert.equal(other.burn, 0.7)
  assert.equal(t.cars.filter((c) => c === other).length, 1)
})

test('a motorway vehicle can leave its route under blast momentum and detonate', () => {
  const g = new Game(1)
  g.position.set(1600, 0, 0)
  g.tick(timestep)
  const t = g.street.traffic
  const car = t.express.cars.find((v) => v.journey.edge.kind === 'main')
  assert.ok(car)
  const p = car.p.clone()
  p.y += car.height / 2
  applyVehicleBlast(g, p)
  assert.ok(car.free && car.free.vertical > 0)
  assert.ok(!car.journey && !t.express.cars.includes(car))
  assert.equal(t.cars.filter((v) => v === car).length, 1)
  ignite(car)
  g.tick(timestep)
  assert.ok(car.destroyed && !t.cars.includes(car))
})
