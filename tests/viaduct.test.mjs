import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 as V } from 'three'
import { Game } from '../src/core/game.ts'
import { World, generate } from '../src/core/world.ts'
import { physics, worldgen } from '../src/core/config.ts'
import { AirTraffic } from '../src/core/traffic.ts'
import { landing } from '../src/core/flight-height.ts'
import {
  fixtures,
  markets,
  motorwayCars,
  pierOffset,
  expresswaySection,
  spans,
  supports,
  validateMotorway,
} from '../src/core/viaduct.ts'
const step = 1 / 60,
  m = worldgen.motorway

test('motorway profile leaves clearance and traffic can cross a chunk seam', () => {
  for (const overrides of [
    { wave_m: 0 },
    { width_m: [17, 13] },
    { bend_m: 8 },
    { height_m: 23 },
    { pier_radius_m: -1 },
    { rise_m: NaN },
  ])
    assert.throws(() => validateMotorway({ ...m, ...overrides }), RangeError)
  assert.throws(() => validateMotorway(m, 0), RangeError)
  assert.ok(supports(0).length)
  for (const x of [-64, 0, 64, 128]) {
    const a = expresswaySection(x - 0.001),
      b = expresswaySection(x + 0.001)
    assert.ok(Math.abs(a.y - b.y) + Math.abs(a.z - b.z) < 0.001)
    const cars = []
    motorwayCars(x, 70, 22, (p, yaw, pitch) => {
      cars.push(p)
      assert.ok(Number.isFinite(yaw + pitch))
      assert.equal(p.y, expresswaySection(p.x).y)
      assert.ok(Math.abs(p.z - expresswaySection(p.x).z) < expresswaySection(p.x).half - 2)
    })
    assert.ok(cars.length >= 4)
  }
})

test('staggered counters keep the walk from spawn to the first pickup open', () => {
  const g = new Game(1)
  assert.equal(markets(generate(0, 0)).length, 2)
  g.yaw = -Math.PI / 2
  g.keys.add('KeyW')
  while (g.time < 6 && g.position.x < 25.5) g.tick(step)
  g.keys.clear()
  g.keys.add('KeyD')
  while (g.time < 12 && !g.collected.size) g.tick(step)
  assert.ok(g.collected.has('0/0/r2/0/0/park'))
  assert.equal(g.score, 150)
  const { x, z } = markets(generate(0, 0))[0]
  g.keys.clear()
  g.flight = true
  g.position.set(x - 3, 1, z)
  g.velocity.set(75, 0, 0)
  g.tick(step)
  assert.ok(g.position.x <= x - 1.67 - physics.body.radius)
})

test('flight stops on the deck, under the soffit and against a pier, including after streaming', () => {
  const g = new Game(0)
  g.flight = true
  const x = supports(0)[0]
  g.position.set(x - 2, 10, pierOffset)
  g.velocity.set(75, 0, 0)
  g.tick(step)
  assert.ok(g.position.x <= x - m.pier_radius_m - physics.body.radius + 1e-6)
  for (const x of [0, 64, -64]) {
    const a = expresswaySection(x)
    const p = new V(x, a.y + 5, a.z)
    const hit = () => g.world.hit(p, new V(0, -1, 0), 10).y
    const top = hit()
    assert.ok(Math.abs(top - a.y) < 0.05)
    g.world.update(new V(3000, 0, -4800))
    assert.equal(hit(), top)
    g.position.copy(p)
    g.velocity.set(0, -75, 0)
    for (let i = 0; i < 6; i++) g.tick(step)
    assert.ok(Math.abs(g.position.y - a.y) < 0.1)
    assert.equal(g.climbed.size, 0)
    g.position.set(x, a.y - m.deck_m - physics.body.height - 0.7, a.z)
    g.velocity.set(0, 75, 0)
    g.tick(step)
    assert.ok(g.eye.y <= a.y - m.deck_m)
    assert.equal(g.velocity.y, 0)
  }
})

test('three minutes of visible air traffic clear the downtown structures and rooftop rooms', () => {
  const w = new World(),
    p = new V(),
    t = new AirTraffic()
  w.update(p)
  const obs = new Map()
  for (const cell of w.cells.values())
    obs.set(cell, fixtures(cell).concat(Math.abs(cell.j + 0.5) < 1 ? spans(cell.i) : []))
  const size = worldgen.chunks.size,
    range = (worldgen.chunks.load_radius - 1) * size
  let count = 0
  for (let i = 0; i < 1800; i++) {
    t.update(p, 0.1, w)
    for (const c of t.pool) {
      const { x, z } = c.p,
        y = c.p.y - landing(c).drop
      if (Math.abs(x) > range || Math.abs(z) > range) continue
      count++
      const extent = c.profile === 'express' ? 4.5 : c.profile === 'commuter' ? 3 : 2.58
      const si = Math.abs(Math.sin(c.yaw)),
        co = Math.abs(Math.cos(c.yaw))
      const rx = (si * extent + co * 1.19) * c.scale,
        rz = (co * extent + si * 1.19) * c.scale
      for (let a = Math.floor((x - rx) / size); a <= Math.floor((x + rx) / size); a++)
        for (let b = Math.floor((z - rz) / size); b <= Math.floor((z + rz) / size); b++) {
          const cell = w.cells.get(a + ',' + b)
          for (const group of [obs.get(cell), cell.blocks])
            for (const {
              box: { min: l, max: h },
            } of group) {
              if (
                x + rx < l.x ||
                x - rx > h.x ||
                z + rz < l.z ||
                z - rz > h.z ||
                y + c.scale < l.y ||
                y - 0.88 * c.scale > h.y
              )
                continue
              assert.fail(
                c.profile +
                  ' ' +
                  c.phase +
                  ' at ' +
                  [x, y, z] +
                  ' overlaps ' +
                  l.toArray() +
                  ' to ' +
                  h.toArray(),
              )
            }
        }
    }
  }
  assert.ok(count > 10000)
})
