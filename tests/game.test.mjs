import test from 'node:test'
import assert from 'node:assert/strict'
import { Box3, Vector3 as V } from 'three'
import { Game } from '../src/core/game.ts'
import { World, generate, pickup } from '../src/core/world.ts'
import { route, cable, blocked, crystal } from '../src/core/routing.ts'
import { AirTraffic } from '../src/core/traffic.ts'
import { Resonance } from '../src/core/resonance.ts'
import { tools } from '../src/core/config.ts'
const sourceRoof = (game) => game.world.sites.find((q) => q.id === '0/-1/1')
const targetRoof = (game) => game.world.sites.find((q) => q.id === '4/-7/4')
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
    site = sourceRoof(g)
  g.score = 500
  g.combo = 3
  g.position.copy(site.p)
  g.position.y += 20
  advance(g, 150)
  assert.ok(g.cues.includes('FallPenalty'))
  assert.ok(g.climbed.has(site.id))
  assert.equal(g.position.y, site.p.y)
  assert.ok(g.score < 500)
  assert.equal(g.combo, 1)
  g.position.set(0, 0, 21)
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
    g.position.copy(generate(0, -1).sites.find((q) => q.p.y === 0).p)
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
  assert.ok(blocked(g.world, cable(new V(0, 8, 21), new V(45, 10, 21))))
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
test('activation charges once, POV only aims and zooms, drag edits and removal does not refund', () => {
  const g = new Game()
  g.position.copy(sourceRoof(g).p)
  g.key('KeyE')
  assert.equal(g.source, undefined)
  g.score = 40
  g.key('KeyE')
  assert.equal(g.score, 30)
  const prism = g.viewPrism
  const old = g.dir
  g.look(0.5, -0.4)
  assert.ok(old.distanceTo(g.dir) > 0.2)
  g.wheel(-20)
  assert.equal(g.zoom, 20)
  g.click()
  assert.equal(g.prisms.length, 1)
  g.key('KeyE')
  g.position.z += 2
  g.yaw = 0
  g.pitch = Math.atan2(3 - g.eyeHeight, 2)
  assert.equal(g.hovered, prism)
  g.click()
  assert.equal(g.rotating, prism)
  const prior = prism.dir.clone()
  g.look(0.25, 0)
  assert.ok(prior.distanceTo(prism.dir) > 0.1)
  g.release()
  g.click(true)
  assert.equal(g.prisms.length, 0)
  assert.equal(g.score, 30)
})
test('real seeded sync follows bent path, rewards and starts flyby', () => {
  const g = new Game()
  const source = sourceRoof(g)
  const target = targetRoof(g)
  assert.equal(target.frequency, source.frequency)
  assert.ok(target)
  g.score = 50
  g.position.copy(source.p)
  g.key('KeyE')
  const first = g.viewPrism
  const path = [first.p]
  const a = first.p.clone(),
    b = crystal(target)
  a.y = b.y = 410
  for (const end of [a, b, crystal(target)]) {
    const start = path.at(-1),
      count = Math.ceil(start.distanceTo(end) / 90)
    for (let i = 1; i <= count; i++) path.push(start.clone().lerp(end, i / count))
  }
  g.prisms = path.slice(0, -1).map((p, i) => ({ p, dir: path[i + 1].clone().sub(p).normalize() }))
  assert.equal(route(g.world, source, g.prisms).target?.id, target.id)
  g.tick(0.01)
  assert.ok(g.flyby)
  assert.equal(g.source, undefined)
  assert.ok(g.score > 1200)
  assert.deepEqual(g.synced, new Set([source.id, target.id]))
  assert.equal(g.nearby, undefined)
  assert.equal(route(g.world, source, g.completed[0].lenses, g.synced).target, undefined)
})
test('obstruction stops a beam and a loop terminates', () => {
  const w = new World(),
    source = { ...generate(0, 0).sites[0], p: new V(0, -1, 0) }
  const a = { p: new V(0, 2, 0), dir: new V(1, 0, 0) },
    b = { p: new V(10, 2, 0), dir: new V(-1, 0, 0) }
  assert.equal(route(w, source, [a, b]).used.size, 2)
  w.cells.set('0,0', { blocks: [{ box: new Box3(new V(4, 0, 0), new V(6, 4, 1)) }], sites: [] })
  assert.equal(route(w, source, [a, b]).used.size, 1)
})
test('Warden dispatch, scanning, lure, exposed core, reward and calm', () => {
  const mode = new Resonance(),
    w = new World(),
    p = new V()
  let score = 1000
  const tick = (beam = []) => mode.tick(0.05, p, w, beam, (n) => (score += n))
  for (let i = 0; i < 10; i++) mode.ping(p)
  for (let i = 0; i < 400; i++) tick()
  assert.ok(mode.warden)
  assert.ok(mode.seekers.length)
  assert.ok(score < 1000)
  mode.ping(new V(40, 0, 0), true)
  tick()
  assert.ok(mode.seekers[0].aim.x > 30)
  mode.alert = 0.95
  mode.locked = false
  const before = score
  for (let i = 0; i < 86; i++) tick([new V(0, 400, 0), new V(0, 500, 0)])
  assert.ok(mode.calm > 0)
  assert.ok(score > before)
  assert.equal(mode.seekers.length, 0)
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

test('free prism placement requires a surface or a visible beam within reach', () => {
  const g = new Game(0)
  g.wheel(1)
  assert.ok(g.light)
  g.wheel(1)
  assert.equal(g.tool, 'Prism')
  assert.ok(!g.light)
  g.position.set(0, 0, 0)
  g.yaw = 0
  g.pitch = -0.3
  g.click()
  assert.equal(g.prisms[0].p.y, 3)
  g.position.set(0, 420, 0)
  g.pitch = 0
  g.click()
  assert.equal(g.prisms.length, 1)
  const start = new V(-10, g.eye.y + 1, -32)
  g.beam = [start, start.clone().setX(10)]
  g.click()
  assert.equal(g.prisms.length, 2)
  assert.ok(g.prisms[1].p.distanceTo(new V(0, start.y, -32)) < 1e-5)
  assert.deepEqual(g.prisms[1].dir, new V(1, 0, 0))
})
test('oblique wall placement uses the surface normal', () => {
  const g = new Game(0)
  g.tool = 'Prism'
  g.yaw = -0.25
  g.pitch = 0
  g.position.set(4, 5, 20)
  g.world.cells.set('0,0', {
    blocks: [{ box: new Box3(new V(2, 0, 5), new V(15, 10, 10)) }],
    sites: [],
  })
  const hit = g.world.hit(g.eye, g.dir, 50)
  const { point, valid } = g.preview()
  assert.ok(valid)
  assert.equal(point.z, 11.5)
  assert.equal(point.x, hit.x)
})
test('decoy needs steady surface aim and can be recalled', () => {
  const g = new Game(0, true)
  g.wheel(-1)
  g.position.set(0, 0, 0)
  g.pitch = 0.4
  g.yaw = 0
  g.click()
  for (let i = 0; i < 130; i++) g.tick(1 / 60)
  assert.equal(g.charge, 0)
  g.pitch = -0.3
  for (let i = 0; i < 130; i++) g.tick(1 / 60)
  assert.ok(g.mode.pings.some((p) => p.lure))
  g.click(true)
  assert.ok(!g.mode.pings.some((p) => p.lure))
})
test('two surface clicks create a paid cable and cancel removes it', () => {
  const game = new Game()
  game.score = 30
  game.wheel(-1)
  game.yaw = 0
  game.pitch = -0.65
  game.click()
  game.release()
  assert.ok(game.anchor)
  game.pitch = -0.2
  game.click()
  game.release()
  assert.deepEqual(game.cues, ['AnchorPlace', 'AnchorPlace', 'CableCreated'])
  assert.equal(game.cables.length, 1)
  assert.equal(game.score, 15)
  game.click(true)
  assert.equal(game.cables.length, 0)
})

test('activate, snap a second prism from the side, drag it to a matching beacon and lock only the route', () => {
  const g = new Game(0)
  const source = { ...sourceRoof(g), p: new V(0, 420, 40) }
  const target = { ...targetRoof(g), p: new V(35, 421, 10) }
  g.world.sites = [source, target]
  const unused = { p: new V(20, 420, 55), dir: new V(1, 0, 0) }
  g.prisms.push(unused)
  g.position.copy(source.p)
  g.flight = true
  g.key('KeyE')
  assert.ok(g.viewPrism)
  g.key('KeyE')
  g.position.set(8, 423 - g.eyeHeight, 10)
  g.yaw = Math.PI / 2
  g.pitch = 0
  g.click()
  assert.equal(g.prisms.length, 3)
  const second = g.prisms[2]
  assert.ok(second.p.distanceTo(new V(0, 423, 10)) < 1e-5)
  g.click()
  assert.equal(g.rotating, second)
  g.look(Math.PI / 2, 0)
  g.release()
  g.tick(0.02)
  assert.equal(g.completed.length, 1)
  assert.equal(g.completed[0].lenses.length, 2)
  assert.deepEqual(g.prisms, [unused])
})
test('cancel leaves an editable lens and the zipline tool removes only the targeted cable', () => {
  const g = new Game(0)
  g.position.copy(sourceRoof(g).p)
  g.key('KeyE')
  g.key('KeyE')
  g.key('KeyE')
  assert.equal(g.source, undefined)
  assert.equal(g.prisms.length, 1)
  g.wheel(1)
  g.position.set(0, 420, 0)
  g.yaw = g.pitch = 0
  const span = (z) => cable(new V(-10, g.eye.y + 2.4, z), new V(10, g.eye.y + 2.4, z))
  const far = span(-35)
  g.cables = [far, span(-10)]
  g.click(true)
  assert.deepEqual(g.cables, [far])
})

test('rejected tools explain the target and keep pending anchors and points', () => {
  const g = new Game(1, true)
  g.score = 100
  g.position.set(0, 0, 0)
  g.yaw = 0
  g.pitch = 0.4
  for (const tool of ['Decoy', 'Prism', 'Zipline']) {
    g.tool = tool
    g.click()
    assert.match(g.message, /Aim at .*within 50 m/)
    g.release()
  }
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
