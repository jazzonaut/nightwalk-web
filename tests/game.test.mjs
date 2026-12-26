import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 as V } from 'three'
import { tools } from '../src/core/config.ts'
import { Game } from '../src/core/game.ts'
import { World, generate } from '../src/core/world.ts'
import { cable, blocked } from '../src/core/routing.ts'
import { AirTraffic } from '../src/core/traffic.ts'
const advance = (g, n) => {
  for (let i = 0; i < n; i++) g.tick(0.01)
}
test('streaming reproduces negative cells and bounds memory', () => {
  const w = new World(),
    p = new V(-82, 0, -134)
  w.update(p)
  const first = w.sites,
    count = w.cells.size
  w.update(new V(13500, 0, 13222))
  assert.equal(w.cells.size, count)
  w.update(p)
  assert.deepEqual(w.sites, first)
})
test('walk, jump, jet drain, landing and recharge', () => {
  const g = new Game()
  advance(g, 100)
  assert.equal(g.ground, true)
  const start = g.position.clone()
  g.keys.add('KeyW')
  advance(g, 75)
  assert.ok(g.position.distanceTo(start) > 4)
  g.keys.clear()
  g.key('Space')
  g.keys.add('Space')
  advance(g, 100)
  assert.ok(g.position.y > 10)
  assert.ok(g.energy < 11)
  g.keys.clear()
  advance(g, 600)
  assert.equal(g.energy, 50)
  assert.equal(g.position.y, 0)
})
test('landing triggers climb, hard fall resets combo, building blocks walk', () => {
  const g = new Game(),
    site = g.world.sites.find((s) => s.id === '-1/0/r2/-48/0/1')
  g.score = 500
  g.combo = 3
  g.collected.add(site.id)
  g.position.copy(site.p)
  g.position.y += 20
  advance(g, 150)
  assert.ok(g.cues.includes('FallPenalty'))
  assert.ok(g.climbed.has(site.id))
  assert.equal(g.position.y, site.p.y)
  assert.ok(g.score < 500)
  assert.equal(g.combo, 1)
  g.position.set(0, 0, -21)
  g.yaw = 0
  g.keys.add('KeyD')
  advance(g, 400)
  assert.ok(g.position.x < 16 && g.position.x > 14)
})
test('starting pickup pays once and flight costs scale', () => {
  for (const [level, points, loss] of [
    [0, 0, 0],
    [1, 150, 100],
    [2, 113, 130],
    [3, 75, 200],
  ]) {
    const g = new Game(level)
    g.position.copy(generate(0, 0).sites.find((q) => q.p.y === 0).p)
    advance(g, 5)
    assert.equal(g.score, points)
    assert.equal(g.collected.size, 1)
    g.score = 500
    g.key('Tab')
    g.keys.add('KeyW')
    advance(g, 100)
    assert.ok(Math.abs(g.score - 500 + loss) < 0.01)
  }
})
test('zipline rejects obstructed path, attaches and detaches', () => {
  const g = new Game(),
    line = cable(new V(0, 8, 0), new V(30, 10, 0))
  assert.equal(blocked(g.world, line), false)
  assert.ok(blocked(g.world, cable(new V(0, 8, -21), new V(45, 10, -21))))
  g.cables = [line]
  g.position.set(0, 6, 0)
  advance(g, 1)
  assert.equal(g.riddenCable, line)
  g.key('Space')
  assert.equal(g.riddenCable, undefined)
  assert.ok(g.velocity.y > 0)
})
test('powered zipline riding slides fast downhill and slows on steep climbs', () => {
  const { zipline } = tools
  // Ride from the attaching anchor for two simulated seconds and return the final speed.
  const ride = (from, to) => {
    const g = new Game(),
      line = cable(from, to)
    g.cables = [line]
    g.position.set(from.x, from.y - 2, from.z)
    advance(g, 1)
    assert.equal(g.riddenCable, line)
    const towards = new V().subVectors(to, from)
    g.yaw = Math.atan2(-towards.x, -towards.z)
    g.keys.add('KeyW')
    advance(g, 200)
    return Math.abs(g.rideSpeed)
  }
  // A 16 m rise over 40 m climbs from the first anchor despite the cable sag.
  const downhill = ride(new V(0, 24, 0), new V(40, 8, 0))
  const steepClimb = ride(new V(0, 8, 0), new V(40, 24, 0))
  assert.ok(downhill > zipline.climb_speed * 1.5, 'downhill ' + downhill)
  assert.ok(steepClimb > 0 && steepClimb < zipline.climb_speed - 0.1, 'steep climb ' + steepClimb)
})
test('traffic retains pool and cycles through landing and takeoff', () => {
  const traffic = new AirTraffic(),
    w = new World(),
    p = new V()
  w.update(p)
  const phases = new Set()
  for (let i = 0; i < 1200; i++) {
    traffic.update(p, 0.1, w)
    for (const c of traffic.pool) phases.add(c.phase)
  }
  assert.equal(traffic.pool.length, 60)
  for (const phase of ['rest', 'rise', 'return']) assert.ok(phases.has(phase))
})

test('two surface clicks create a paid cable and cancel removes it', () => {
  const game = new Game()
  game.score = 30
  game.selectToolSlot(2)
  game.yaw = 0
  game.pitch = -0.65
  game.click()
  assert.ok(game.anchor)
  game.pitch = -0.2
  game.click()
  assert.deepEqual(game.cues, ['AnchorPlace', 'AnchorPlace', 'CableCreated'])
  assert.equal(game.cables.length, 1)
  assert.equal(game.score, 15)
  game.click(true)
  assert.equal(game.cables.length, 0)
})

test('zipline removes only the targeted cable', () => {
  const g = new Game(1)
  g.tool = 'Zipline'
  g.position.set(0, 420, 0)
  g.yaw = g.pitch = 0
  const span = (z) => cable(new V(-10, g.eye.y + 2.4, z), new V(10, g.eye.y + 2.4, z))
  const far = span(-35)
  g.cables = [far, span(-10)]
  g.click(true)
  assert.deepEqual(g.cables, [far])
})

test('rejected tools explain the target and keep pending anchors and points', () => {
  const g = new Game(1)
  g.score = 100
  g.position.set(0, 0, 0)
  g.yaw = 0
  g.pitch = 0.4
  g.tool = 'Zipline'
  g.click()
  assert.match(g.message, /Aim at .*within 50 m/)
  g.pitch = -0.65
  g.click()
  const first = g.anchor
  assert.ok(first)
  g.click()
  assert.match(g.message, /Anchors too close/)
  g.position.z += 55
  g.click()
  assert.match(g.message, /Cable too long .*50 m/)
  assert.equal(g.anchor, first)
  assert.equal(g.score, 100)
  assert.equal(g.cables.length, 0)
  g.click(true)
  assert.equal(g.anchor, undefined)
})
test('cable feedback uses the selected difficulty and reports a blocked span', () => {
  const g = new Game(0)
  g.tool = 'Zipline'
  g.anchor = { point: new V(0, 8, 21), normal: new V(0, 1, 0) }
  g.position.set(45, 10, 21)
  g.yaw = 0
  g.pitch = -1.5
  assert.equal(g.preview().range, 75)
  g.click()
  assert.equal(g.message, 'Cable obstructed')
})
