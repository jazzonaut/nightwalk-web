import test from 'node:test'
import assert from 'node:assert/strict'
import { Box3, Vector3 as V } from 'three'
import { Game } from '../src/core/game.ts'
import { World, generate, pickup } from '../src/core/world.ts'
import { route, cable, blocked, crystal } from '../src/core/routing.ts'
import { Traffic } from '../src/core/traffic.ts'
import { Resonance } from '../src/core/resonance.ts'
const sourceRoof = (game) => game.world.sites.find((q) => q.id === '0/-1/1')
const targetRoof = (game) => game.world.sites.find((q) => q.id === '-5/-5/1')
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
  g.keys.add('KeyW')
  advance(g, 75)
  assert.ok(g.p.length() > 4)
  g.keys.clear()
  g.key('Space')
  g.keys.add('Space')
  advance(g, 100)
  assert.ok(g.p.y > 10)
  assert.ok(g.energy < 11)
  g.keys.clear()
  advance(g, 600)
  assert.equal(g.energy, 50)
  assert.equal(g.p.y, 0)
})
test('landing triggers climb, hard fall resets combo, building blocks walk', () => {
  const g = new Game(),
    site = sourceRoof(g)
  g.score = 500
  g.combo = 3
  g.p.copy(site.p)
  g.p.y += 20
  advance(g, 150)
  assert.ok(g.cues.includes('FallPenalty'))
  assert.ok(g.climbed.has(site.id))
  assert.equal(g.p.y, site.p.y)
  assert.ok(g.score < 500)
  assert.equal(g.combo, 1)
  g.p.set(0, 0, 21)
  g.yaw = 0
  g.keys.add('KeyD')
  advance(g, 400)
  assert.ok(g.p.x < 16 && g.p.x > 14)
})
test('starting pickup pays once and flight costs scale', () => {
  for (const [level, points, loss] of [
    [0, 0, 0],
    [1, 150, 100],
    [2, 113, 130],
    [3, 75, 200],
  ]) {
    const g = new Game(level)
    g.p.copy(generate(0, -1).sites.find((q) => q.p.y === 0).p)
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
  g.lines = [line]
  g.p.set(0, 6, 0)
  advance(g, 1)
  assert.equal(g.ride, line)
  g.key('Space')
  assert.equal(g.ride, undefined)
  assert.ok(g.velocity.y > 0)
})
test('placement charges and refunds, POV changes direction, zoom clamps', () => {
  const g = new Game()
  g.p.copy(sourceRoof(g).p)
  g.key('KeyE')
  assert.ok(g.pov)
  const old = g.dir
  g.look(0.5, -0.4)
  assert.ok(old.distanceTo(g.dir) > 0.2)
  g.wheel(-20)
  assert.equal(g.zoom, 20)
  g.click()
  assert.equal(g.prisms.length, 1)
  g.score = 40
  g.click()
  assert.equal(g.prisms.length, 2)
  assert.deepEqual(g.cues, ['BeaconActivated', 'PrismPlace'])
  assert.equal(g.score, 30)
  g.click(true)
  g.yaw = -Math.PI / 4 - 0.5
  g.pitch = 0.4
  g.click(true)
  assert.equal(g.score, 40)
})
test('real seeded sync follows bent path, rewards and starts flyby', () => {
  const g = new Game()
  const source = sourceRoof(g)
  const target = targetRoof(g)
  assert.equal(target.frequency, source.frequency)
  assert.ok(target)
  g.p.copy(source.p)
  g.key('KeyE')
  const first = g.pov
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
    source = generate(0, 0).sites[0]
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
  const traffic = new Traffic(),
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

test('clicks alone can route a sync across streamed cells from the first roof', () => {
  const game = new Game(0)
  game.p.copy(sourceRoof(game).p)
  game.key('KeyE')
  function aim(dir) {
    const before = game.dir
    game.look(
      Math.atan2(-before.x, -before.z) - Math.atan2(-dir.x, -dir.z),
      Math.asin(before.y) - Math.asin(dir.normalize().y),
    )
    game.tick(0.01)
  }
  function place() {
    const count = game.prisms.length
    game.click()
    game.release()
    assert.equal(game.prisms.length, count + 1)
    game.tick(0.01)
  }
  aim(new V(0, 1, 0))
  for (let i = 0; i < 6; i++) place()
  const destination = crystal(targetRoof(game))
  while (
    game.eye.y > destination.y &&
    // Start descending one prism earlier to stay within the Godot pitch limit.
    game.eye.clone().setY(0).distanceTo(destination.clone().setY(0)) > 75
  ) {
    aim(destination.clone().sub(game.eye).setY(0))
    place()
    assert.ok(game.prisms.length < 20)
  }
  while (!game.flyby) {
    aim(destination.clone().sub(game.eye))
    if (game.flyby) break
    place()
    assert.ok(game.prisms.length < 25)
  }
  assert.equal(game.cues.at(-1), 'BeaconSync')
  assert.equal(game.completed.length, 1)
  assert.deepEqual(game.flyby.at(-1), destination)
})
test('two surface clicks create a paid cable and cancel removes it', () => {
  const game = new Game()
  game.score = 30
  game.wheel(1)
  game.yaw = 0
  game.pitch = -0.65
  game.click()
  game.release()
  assert.ok(game.anchor)
  game.pitch = -0.2
  game.click()
  game.release()
  assert.deepEqual(game.cues, ['AnchorPlace', 'AnchorPlace', 'CableCreated'])
  assert.equal(game.lines.length, 1)
  assert.equal(game.score, 15)
  game.click(true)
  assert.equal(game.lines.length, 0)
})
