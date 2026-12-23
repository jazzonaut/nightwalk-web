// Rifle contacts against the real streamed fleet, walkers and building cover.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ImpactSpray } from '../src/render/impact-spray.ts'
import { Box3, Scene, Vector3 } from 'three'
import { Game, timestep } from '../src/core/game.ts'
import { validateCityCombat, cityCombat, scenery, roadTraffic } from '../src/core/config.ts'
import { StreetShots } from '../src/core/street-shots.ts'

function spawn() {
  const g = new Game(1)
  g.position.set(0, 0, 0)
  g.tick(timestep)
  g.tool = 'Rifle'
  return g
}
function nearest(list) {
  return list.reduce((a, b) => (a.p.lengthSq() < b.p.lengthSq() ? a : b))
}
function shoot(g, v) {
  const direction = v.p.clone().sub(g.eye)
  direction.y += (v.height ?? cityCombat.height_m) / 2
  g.yaw = Math.atan2(-direction.x, -direction.z)
  g.pitch = Math.asin(direction.y / direction.length())
  if (!g.range.scoped) g.click(true)
  g.click()
  assert.equal(g.range.state, 'flight')
  for (let i = 0; i < 600 && g.range.state === 'flight'; i++) g.tick(timestep)
  assert.equal(g.range.state, 'complete')
}

test('city rifle dents a moving vehicle and the driver reacts', () => {
  const g = spawn()
  const car = nearest(g.street.traffic.cars)
  g.street.traffic.cars = [car]
  g.street.traffic.parked = []
  const speed = car.speed
  shoot(g, car)
  assert.equal(g.range.streetHit, 'vehicle')
  assert.equal(g.range.contactEffect.kind, 'vehicle')
  assert.equal(car.damage, cityCombat.vehicle_damage_fraction)
  assert.ok(car.dents.includes(car.damage))
  assert.ok(car.brake && car.honking)
  for (let i = 0; i < 20; i++) g.tick(timestep)
  assert.ok(car.speed < speed)
  assert.equal(g.score, 0)
})
test('city rifle drops a pedestrian, alarms neighbours', () => {
  const g = spawn()
  const foot = g.street.traffic.foot
  const person = nearest(foot.walkers)
  shoot(g, person)
  assert.equal(g.range.streetHit, 'pedestrian')
  assert.ok(!foot.walkers.includes(person))
  assert.equal(foot.fallen[0].id, person.id)
  assert.ok(foot.walkers.some((w) => w.alarm > 0))
  assert.equal(g.score, 0)
  for (let i = 0; i < 60; i++) g.tick(timestep)
  assert.equal(foot.fallen[0].elapsed, cityCombat.pedestrian_fall_s)
  foot.stream(new Vector3(4000, 0, 4000))
  assert.equal(foot.fallen.length, 0)
})

test('blood spray settles, survives a second hit, then clears on expiry or session change', () => {
  const g = spawn()
  const scene = new Scene()
  const spray = new ImpactSpray(scene)
  const batch = scene.children[0]
  shoot(g, nearest(g.street.traffic.foot.walkers))
  const hit = g.range.contactEffect
  assert.equal(hit.kind, 'blood')
  assert.equal(hit.floor, g.street.traffic.foot.fallen[0].p.y)
  spray.draw(g.range, g.time + 0.15)
  const count = batch.count
  assert.ok(count > 0)
  spray.draw(g.range, g.time + 0.15)
  assert.equal(batch.count, count)
  for (let i = 0; i < 90; i++) g.tick(timestep)
  spray.draw(g.range, g.time)
  assert.ok(batch.instanceMatrix.array[13] < hit.point.y)
  shoot(g, nearest(g.street.traffic.parked))
  spray.draw(g.range, g.time)
  assert.ok(batch.count > count)
  spray.draw(g.range, g.time + cityCombat.splatter_s + 1)
  assert.equal(batch.visible, false)
  spray.draw(undefined, 0)
  assert.equal(batch.count, 0)
})

test('Thread can hit a parked car and returns control after impact', () => {
  const g = spawn()
  g.click(true)
  g.key('KeyF')
  const car = nearest(g.street.traffic.parked)
  shoot(g, car)
  assert.equal(g.range.streetHit, 'vehicle')
  assert.ok(!g.range.tracking)
})

test('distant walkers only intercept once the Thread camera comes within draw range', () => {
  const traffic = spawn().street.traffic
  const walker = nearest(traffic.foot.walkers)
  const end = Math.min(scenery.visibility.model_end, scenery.blocks.activity_range)
  walker.p.set(0, 0, -end - 5)
  walker.beforeStep.copy(walker.p)
  const street = {
    cars: [],
    parked: [],
    express: { cars: [] },
    foot: { walkers: [walker] },
    walkers: [],
  }
  const query = new StreetShots(),
    segment = new Vector3(0, 1, -end),
    axis = new Vector3(0, 0, -1)
  assert.equal(query.trace(street, segment, axis, 10, 1, timestep, new Vector3(0, 1, 0)), Infinity)
  assert.ok(query.trace(street, segment, axis, 10, 1, timestep, segment) < 5)
})

test('city reticle follows damage through smoke, fire and a single explosion', () => {
  const g = spawn()
  const traffic = g.street.traffic
  const car = nearest(traffic.parked)
  for (let i = 0; i < 3; i++) {
    shoot(g, car)
    assert.equal(g.range.aimedVehicle(g), car)
    assert.equal(car.damagePercent, [34, 68, 100][i])
    if (i < 2) for (let j = 0; j < 75; j++) g.tick(timestep)
  }
  assert.ok(car.burning)
  assert.ok(traffic.parked.includes(car))
  const remaining = roadTraffic.driving.burn_s - car.burn
  for (let j = 0; j < Math.ceil(remaining / timestep) + 1; j++) g.tick(timestep)
  assert.equal(traffic.explosions.length, 1)
  assert.equal(g.cues.filter((cue) => cue === 'Explosion').length, 1)
  assert.ok(!traffic.parked.includes(car))
  assert.notEqual(g.range.aimedVehicle(g), car)
  assert.equal(g.score, 0)
  for (let j = 0; j <= Math.ceil(roadTraffic.driving.explosion_s / timestep); j++) g.tick(timestep)
  assert.equal(traffic.explosions.length, 0)
})

test('parked damage survives taking the wheel and a wreck releases the driver', () => {
  const g = spawn()
  const car = nearest(g.street.traffic.parked)
  for (let i = 0; i < 2; i++) {
    shoot(g, car)
    for (let j = 0; j < 75; j++) g.tick(timestep)
  }
  assert.equal(car.damagePercent, 68)
  assert.equal(car.dents[0], car.damage)
  g.position.copy(car.p)
  g.pitch = 1.5
  g.click(true)
  g.key('KeyF')
  g.key('KeyG')
  assert.ok(g.street.seat?.drive && car.free)
  assert.equal(car.damagePercent, 68)
  car.hit(roadTraffic.driving.wreck_mps, 0)
  for (let i = 0; i <= roadTraffic.driving.burn_s / timestep + 1; i++) g.tick(timestep)
  assert.equal(g.street.seat, undefined)
  assert.ok(!g.street.traffic.cars.includes(car))
})

test('a foreground solid prevents street damage and Thread returns on contact', () => {
  const g = spawn()
  const car = g.street.traffic.cars.find((v) => v.lane.key === '0,-48/1')
  g.street.traffic.cars = [car]
  g.street.traffic.parked = []
  g.world
    .contacts(g.world.cells.get('0,-1'))
    .push({ box: new Box3(new Vector3(-10, 0, -6), new Vector3(10, 5, -5)) })
  g.key('KeyF')
  shoot(g, car)
  assert.ok(!g.range.tracking)
  assert.equal(g.range.streetHit, undefined)
  assert.equal(car.damage, 0)
  assert.equal(g.range.aimedVehicle(g), undefined)
  assert.ok(Math.abs(g.range.impact.z + 5) < 1e-5)
})

test('swept car intercepts a shot in front of a pedestrian, respecting partial steps', () => {
  const g = spawn()
  const traffic = g.street.traffic
  const car = nearest(traffic.cars),
    walker = nearest(traffic.foot.walkers)
  traffic.cars = [car]
  traffic.foot.walkers = [walker]
  car.yaw = 0
  car.prev.set(-3, 0, -5)
  car.p.set(3, 0, -5)
  walker.beforeStep.set(0, 0, -8)
  walker.p.copy(walker.beforeStep)
  const ray = new StreetShots(),
    origin = new Vector3(0, 1, 0),
    axis = new Vector3(0, 0, -1)
  ray.trace(traffic, origin, axis, 10, 0.1)
  assert.equal(ray.kind, 'pedestrian')
  const distance = ray.trace(traffic, origin, axis, 10, 1)
  assert.ok(distance > 0 && distance < 5)
  ray.strike(traffic)
  assert.ok(car.damage > 0)
  assert.equal(traffic.foot.fallen.length, 0)
})

test('invalid shot speeds, dimensions, timers and optical limits are rejected', () => {
  for (const patch of [
    { range_m: Infinity },
    { speed_mps: 1 },
    { gravity_mps2: NaN },
    { width_m: 0 },
    { cycle_s: 0 },
    { overclock_scale: 1.2 },
    { thread_brake_fraction: 0 },
    { thread_wide_deg: 180 },
    { zoom_max: 1 },
    { max_hp: -1 },
  ])
    assert.throws(() => validateCityCombat({ ...cityCombat, ...patch }), RangeError)
})
