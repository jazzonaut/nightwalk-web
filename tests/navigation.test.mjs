import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { Game } from '../src/core/game.ts'
import { Walker } from '../src/core/foot-traffic.ts'
import { Network } from '../src/core/lanes.ts'
import { Obstacles } from '../src/core/obstacles.ts'
import { sidewalkTop } from '../src/core/crosswalks.ts'
import { drivePlan, validateLife } from '../src/core/city-life.ts'
import { cityLife } from '../src/core/config.ts'

const dt = 1 / 60
function node(x, z, visit) {
  return { x, z, id: x + ',' + z, edges: [], visit }
}
function link(a, b) {
  const length = Math.hypot(a.x - b.x, a.z - b.z)
  a.edges.push({ to: b, length })
  b.edges.push({ to: a, length })
}
test('a blocked walker backs out of a narrow passage and releases the unreachable destination', () => {
  const start = node(0, 0),
    end = node(0, 10, 'kiosk'),
    detour = node(-4, 0, 'frontage')
  link(start, end)
  const w = new Walker(912, start)
  link(start, detour)
  const obstacles = new Obstacles()
  obstacles.add(0.8, 5, 0.32, 3)
  obstacles.add(-0.8, 5, 0.32, 3)
  const player = new Vector3(0, sidewalkTop, 5)
  let furthest = 0
  for (let i = 0; i < 1200 && w.from !== detour; i++) {
    const before = w.p.clone()
    w.tick(dt, i * dt, [], [], player, obstacles)
    furthest = Math.max(furthest, w.p.z)
    assert.ok(before.distanceTo(w.p) < 0.06)
    assert.ok(w.p.distanceTo(player) > 0.7)
    assert.ok(obstacles.clear(w.p.x, w.p.z, 0.3))
    if (w.from === end) assert.ok(w.next, 'cannot claim a visit on the wrong side of a barrier')
  }
  assert.ok(furthest > 3 && furthest < 5)
  assert.equal(end.booked, false)
  assert.equal(w.from, detour)
  assert.ok(w.p.x < -3.5)
})
test('a pedestrian leaving a frontage joins a clear pavement beside a stopped bicycle', () => {
  const door = node(0, 0, 'frontage'),
    corner = node(0, 1),
    next = node(-5, 1),
    shop = node(-5, 2, 'kiosk')
  link(door, corner)
  link(corner, next)
  link(next, shop)
  const w = new Walker(921, door)
  const rider = { x: -0.5, z: 1.31 }
  for (let i = 0; i < 900 && w.from !== shop; i++) {
    w.tick(dt, i * dt, [], [], undefined, undefined, [rider])
    assert.ok(Math.hypot(w.p.x - rider.x, w.p.z - rider.z) > 0.9)
  }
  assert.equal(w.from, shop)
})
function eastboundRider() {
  const g = new Game()
  g.tick(dt)
  const bikes = g.street.traffic.cycles
  const r = bikes.riders
    .filter((r) => Math.abs(r.yaw - Math.PI / 2) < 0.01)
    .sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))[0]
  const group = bikes.groups.find((a) => a.riders.includes(r))
  const p = new Vector3(r.x + 4, sidewalkTop, r.z)
  return { g, bikes, group, r, p }
}
test('riders wait in a narrow gap until the obstruction clears', () => {
  const { g, bikes, r, p } = eastboundRider()
  for (const side of [-1, 1])
    g.street.traffic.obstacles.add(p.x, p.z + side * cityLife.cycle_pass_m, 0.5, 0.65)
  for (let i = 0; i < 600; i++) {
    bikes.tick(dt, [], p)
    assert.ok(r.x < p.x - 0.86)
    assert.equal(r.pass, undefined)
  }
  assert.ok(r.speed < 0.15)
  for (let i = 0; i < 240; i++) bikes.tick(dt, [], new Vector3(500, 0, 500))
  assert.ok(r.x > p.x + 2)
})
test('bicycles wait, take a clear line around a blocker, and rejoin without clipping the kerb', () => {
  const { g, bikes, group, r, p } = eastboundRider()
  let passed = false
  for (let i = 0; i < 660; i++) {
    const { x, z, wheelDistance } = r
    bikes.tick(dt, [], p)
    if (i === 240) assert.ok(r.speed < 0.15)
    if (i === 360) bikes.stream(new Vector3(36, 0, 0), i * dt, g.street.traffic.obstacles)
    assert.ok(bikes.riders.includes(r))
    assert.ok(Math.hypot(r.x - p.x, r.z - p.z) > 0.86)
    assert.ok(r.z >= group.link.minZ && r.z <= group.link.maxZ)
    assert.ok(g.street.traffic.obstacles.clear(r.x, r.z, 0.25))
    assert.ok(Math.abs(r.wheelDistance - wheelDistance - Math.hypot(r.x - x, r.z - z)) < 1e-9)
    if (r.pass) passed = true
  }
  assert.ok(passed && r.x > p.x + 2 && !r.pass)
})
test('a legal alternative can reconnect to the intended lane while avoiding a blocked exit', () => {
  const net = new Network(),
    start = net.lane(net.node(0, 96), 0)
  const blocked = '48,96/0',
    destination = '96,96/0'
  const path = drivePlan(
    net,
    start,
    'coupe',
    45,
    0,
    0,
    () => false,
    () => 0,
    { blocked, destination },
  )
  assert.equal(path[0], destination)
  assert.ok(!path.includes(blocked))
  let lane = start
  for (const key of path.reverse()) {
    lane = net.exits(lane).find((l) => l.key === key)
    assert.ok(lane)
  }
  for (const change of [
    { obstruction_seconds: 0 },
    { cycle_pass_m: 0.25 },
    { cycle_pass_m: Infinity },
  ])
    assert.throws(() => validateLife({ ...cityLife, ...change }), RangeError)
})

test('long pavement segments keep the first contact in travel order across signed bins', () => {
  const field = new Obstacles()
  for (const x of [19, -17]) field.add(x, -8, 0.3, 0.3)
  const west = { x: -40, z: -8.1 },
    east = { x: 40, z: -7.9 }
  assert.equal(field.hit(west, east, 0.3)?.x, -17)
  assert.equal(field.hit(east, west, 0.3)?.x, 19)
  assert.equal(field.hit({ x: -40, z: -10 }, { x: 40, z: -10 }, 0.3), undefined)
  field.add(-8, 24, 0.3, 0.3)
  assert.equal(field.hit({ x: -8, z: -32 }, { x: -8, z: 32 }, 0.3)?.z, 24)
})
