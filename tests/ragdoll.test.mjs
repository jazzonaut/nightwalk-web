// Exercise articulated launches on the normal traffic clock and with controlled obstacles.
import assert from 'node:assert/strict'
import test from 'node:test'
import { Box3, Vector3 } from 'three'
import { Game, timestep } from '../src/core/game.ts'
import { physics, roadTraffic, tools, validateRagdoll } from '../src/core/config.ts'
import { Ragdoll } from '../src/core/ragdoll.ts'

function district() {
  const g = new Game(0)
  g.position.set(0, 0, 0)
  g.tick(timestep)
  const t = g.street.traffic
  const car = t.parked.find((c) => c.kind === 'coupe')
  t.cars = []
  t.parked = []
  t.express.cars = []
  g.world.near = []
  g.world.obstacles = []
  return { g, t, car }
}

function launch(g, y = 3) {
  const position = new Vector3(0, y, 0),
    velocity = new Vector3(0, 0, -tools.kinesis.throw_mps)
  const rig = new Ragdoll(position, velocity, 0, 0.39, 0.2)
  const tick = (dt = timestep) => rig.step(g, position, velocity, dt)
  return { rig, position, velocity, tick }
}

test('midair joints rotate about the falling mass without changing horizontal momentum', () => {
  const { g } = district()
  const { rig, velocity, tick } = launch(g, 25)
  const start = rig.orientation.clone()
  for (let i = 0; i < 24; i++) tick()
  assert.ok(rig.orientation.angleTo(start) > 0.6)
  assert.ok(Math.abs(velocity.z + tools.kinesis.throw_mps) < 1e-6)
  assert.ok(Math.abs(velocity.y + physics.movement.gravity * timestep * 24) < 1e-6)
  assert.ok(rig.joints[5].v.distanceTo(rig.joints[8].v) > 1)
})

test('all joints stop at a 2 cm wall, rebound and settle without losing bone lengths', () => {
  const { g, t } = district()
  g.world.near.push({ box: new Box3(new Vector3(-5, 0, -6.02), new Vector3(5, 18, -6)) })
  const { rig, velocity, tick } = launch(g)
  let settled = false,
    bounced = false
  for (let frame = 0; frame < 180; frame++) {
    t.time += timestep
    settled = tick()
    for (const node of rig.joints) {
      assert.ok(node.p.z - node.radius >= -6.0001)
      assert.ok(node.p.y >= node.radius)
    }
    for (const [a, b] of [
      [0, 6],
      [1, 7],
      [6, 8],
      [7, 9],
      [2, 10],
      [3, 11],
      [10, 12],
      [11, 13],
    ]) {
      const x = rig.joints[a],
        y = rig.joints[b]
      assert.ok(Math.abs(x.p.distanceTo(y.p) - x.rest.distanceTo(y.rest)) < 0.035)
    }
    if (velocity.z > 0) bounced = true
    if (settled) break
  }
  assert.ok(settled && bounced)
  const hit = t.crashes.find((hit) => hit.normal.z > 0.9)
  assert.ok(hit && hit.power > 0 && hit.power < 1)
  assert.ok(rig.joints.every((j) => j.v.lengthSq() === 0))
})

test('a sliding body catches the curb face instead of popping onto the pavement', () => {
  const { g } = district()
  const p = new Vector3(25, 0.25, 9)
  const v = new Vector3(0, 0, 20)
  const rig = new Ragdoll(p, v, Math.PI / 2, Math.PI / 2, 0.2)
  for (let i = 0; i < 20; i++) {
    rig.step(g, p, v, timestep)
    assert.ok(p.y < 0.4 && p.z < 10.5)
  }
  assert.ok(v.z < 0)
})

test('straddling a post cannot add kinetic energy to the skeleton', () => {
  const { g } = district()
  g.world.obstacles.push({
    box: new Box3(new Vector3(11.74, 0, 11.74), new Vector3(12.06, 10, 12.06)),
  })
  const yaw = Math.PI / 4 + 0.02
  const p = new Vector3(0, 5 + 1 / 3, 0)
  const v = new Vector3(Math.sin(yaw), 0.04, Math.cos(yaw))
    .normalize()
    .multiplyScalar(tools.kinesis.throw_mps)
  const rig = new Ragdoll(p, v, yaw, Math.PI / 8, 0.125)
  const energy = () => rig.joints.reduce((sum, j) => sum + j.mass * j.v.lengthSq(), 0)
  for (let i = 0; i < 25; i++) {
    const budget = Math.sqrt(energy()) + physics.movement.gravity * timestep
    rig.step(g, p, v, timestep)
    assert.ok(energy() <= budget ** 2 + 1e-6)
  }
  assert.ok(g.street.traffic.crashes.length)
})

test('a broadside hit kicks a parked coupe sideways and opposite ends spin opposite ways', () => {
  for (const sign of [-1, 1]) {
    const { g, t, car } = district()
    t.parked.push(car)
    car.p.set(sign * 0.85, 0.05, -8)
    car.prev.copy(car.p)
    car.lastYaw = car.yaw = Math.PI / 2
    const { velocity, tick } = launch(g, 1.1)
    for (let i = 0; i < 7; i++) tick()
    assert.ok(car.free && t.cars.includes(car) && !t.parked.includes(car))
    assert.ok(velocity.z > 0 && car.free.velocity.z < 0)
    assert.ok(car.free.spin.y * sign < 0)
    const expected =
      -(velocity.z + tools.kinesis.throw_mps) * roadTraffic.driving.pedestrian_mass_ratio
    assert.ok(Math.abs(car.free.velocity.z - expected) < 0.3)
  }
})

test('a bus moving across the flight path deflects the skeleton without leaving its route', () => {
  const { g, t, car } = district()
  t.cars.push(car)
  car.kind = 'bus'
  ;[car.length, car.width, car.height] = roadTraffic.fleet.bus
  car.yaw = car.lastYaw = Math.PI / 2
  car.p.set(0, 0, -2.35)
  car.prev.copy(car.p)
  car.prev.z -= 20 * timestep
  const { rig, velocity, tick } = launch(g, 1.2)
  tick()
  assert.ok(!car.free)
  assert.ok(velocity.z > -tools.kinesis.throw_mps)
  for (const node of rig.joints) assert.ok(node.p.z - node.radius >= car.p.z + car.width / 2 - 1e-4)
})

test('Kinesis can catch a wrist after a throw and release the same person twice', () => {
  const { g, t } = district()
  g.selectToolSlot(1)
  const person = t.foot.walkers.find((w) => !w.indoors && !w.threshold)
  person.p.set(0, 0.3, -5)
  g.pitch = -0.14
  g.yaw = 0
  g.click()
  const body = t.foot.fallen.find((b) => b.id === person.id)
  g.pitch = 0.3
  for (let i = 0; i < 60; i++) g.tick(timestep)
  g.click()
  for (let i = 0; i < 9; i++) g.tick(timestep)
  const d = body.ragdoll.joints[13].p.clone().sub(g.eye)
  g.yaw = Math.atan2(-d.x, -d.z)
  g.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z))
  g.click()
  assert.ok(g.kinesis.holds(body) && !body.ragdoll)
  g.click(true)
  assert.ok(body.ragdoll && !g.kinesis.holding)
  assert.equal(t.foot.fallen.filter((b) => b.id === person.id).length, 1)
})

test('ragdoll solver budgets and launch limits reject invalid configurations', () => {
  for (const patch of [
    { solver_passes: 2.5 },
    { solver_passes: 0 },
    { max_substeps: 100 },
    { sleep_s: 0 },
    { launch_spin_rad_s: Infinity },
    { joint_damping_per_s: NaN },
  ])
    assert.throws(() => validateRagdoll({ ...physics.ragdoll, ...patch }), RangeError)
})
