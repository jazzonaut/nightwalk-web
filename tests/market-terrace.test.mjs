import test from 'node:test'
import assert from 'node:assert/strict'
import { worldgen } from '../src/core/config.ts'
import { Game } from '../src/core/game.ts'
import { move } from '../src/core/movement.ts'
import { actions } from '../src/core/actions.ts'
import {
  marketFloor,
  marketBase,
  marketLayout,
  validateMarketSteps,
} from '../src/core/market-terrace.ts'
import { streetElevation } from '../src/core/street-elevation.ts'

test('market stairs must fit the aisle and reach the pavement', () => {
  for (const bad of [
    { tread_m: 0 },
    { stair_width_m: 5 },
    { riser_m: NaN },
    { tread_m: 0.4, riser_m: 0.12 },
  ])
    assert.throws(() => validateMarketSteps({ ...worldgen.market_terraces, ...bad }), RangeError)
})
test('walk up and down both sides of inclined markets across districts', () => {
  let climbed = 0
  const g = new Game(0),
    p = g.position
  for (const [x, z] of [
    [354.75, 354.75],
    [-506.75, -408],
    [-408, 72],
    [72, 354.75],
  ]) {
    p.set(x, 0, z)
    g.world.update(p)
    for (const m of g.world.marketRows.filter((q) => Math.abs(q.x - x) < 9)) {
      for (const k of [-1, 0, 1]) {
        p.set(x, marketBase, m.z + k * marketLayout.pitch)
        g.velocity.setScalar(0)
        g.ground = true
        g.flight = false
        g.yaw = (-m.side * Math.PI) / 2
        g.keys.add(actions.forward)

        assert.equal(marketFloor(m, x + m.side * 0.95, p.z), marketBase)
        for (const dz of [-0.82, 0.82]) {
          const sx = m.x - m.side * 3.15,
            sz = p.z + dz
          assert.ok(
            Math.abs(
              marketFloor(m, sx, sz) + streetElevation(sx, sz) - marketBase - m.levels[k + 1],
            ) < 1e-5,
          )
        }
        let jump = 0
        for (let i = 0; i < 180 && Math.abs(p.x - x) < 3.54; i++) {
          const y = p.y + streetElevation(p.x, p.z)
          move(g, 1 / 60)
          jump = Math.max(jump, Math.abs(y - p.y - streetElevation(p.x, p.z)))
        }
        assert.ok(Math.abs(p.x - x) >= 3.54)
        assert.ok(Math.abs(p.y - marketFloor(m, p.x, p.z)) < 1e-5)
        assert.ok(jump <= worldgen.market_terraces.riser_m + 1e-5)
        g.velocity.setScalar(0)
        g.yaw += Math.PI
        for (let i = 0; i < 180 && Math.abs(p.x - x) > 0.12; i++) move(g, 1 / 60)
        assert.ok(Math.abs(p.x - x) <= 0.12)
        assert.ok(Math.abs(p.y - marketBase) < 1e-5)
        assert.ok(g.ground)
        climbed++
      }
    }
  }
  assert.equal(climbed, 24)
})

test('the downhill backs of the hillside market meet the pavement without blocking the walkway', () => {
  const g = new Game(0)
  const p = g.position
  p.set(354.75, 0, 354.75)
  g.world.update(p)
  const row = g.world.marketRows.find((m) => m.x === 347.25 && Math.abs(m.z - 350) < 1)
  assert.ok(row?.stepped)
  for (const k of [-1, 0, 1]) {
    const z = row.z + k * marketLayout.pitch
    p.set(row.x + row.side * 1.8, marketBase, z)
    assert.ok(row.levels[k + 1] - streetElevation(p.x, p.z) > 1)
    assert.ok(g.world.obstacles.some(({ box }) => box.containsPoint(p)))
    p.x += row.side * 0.8
    assert.ok(!g.world.obstacles.some(({ box }) => box.containsPoint(p)))
  }
})
