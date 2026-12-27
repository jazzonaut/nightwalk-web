// End-to-end lake siting, footway and walking checks in the default city.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Game } from '../src/core/game.ts'
import { actions } from '../src/core/actions.ts'
import { move } from '../src/core/movement.ts'
import { worldgen } from '../src/core/config.ts'
import { footways } from '../src/core/foot-traffic.ts'
import { streetElevation } from '../src/core/street-elevation.ts'
import { lakePoint, lakeLevel, lakeFloor, validateLakes, lakeWalk } from '../src/core/lakes.ts'

test('lake bounds reserve the bank, sidewalk and a clear crossing', () => {
  for (const bad of [
    { walk_width_m: 0 },
    { walk_width_m: undefined },
    { shore_setback_m: 4 },
    { max_relief_m: Infinity },
    { max_relief_m: -1 },
  ])
    assert.throws(() => validateLakes({ ...worldgen.lakes, ...bad }), RangeError)
})

test('level water, connected paths, walkable bridge and sheltered seats across four districts', () => {
  const g = new Game(0)
  const p = g.position
  const traffic = g.street.traffic
  function start(q) {
    p.copy(q)
    g.velocity.setScalar(0)
    g.ground = true
    g.flight = false
  }
  function walk(q) {
    g.keys.add(actions.forward)
    for (let i = 0; i < 600 && Math.hypot(p.x - q.x, p.z - q.z) > 0.22; i++) {
      g.yaw = Math.atan2(p.x - q.x, p.z - q.z)
      move(g, 1 / 60)
    }
    g.keys.clear()
    assert.ok(p.distanceTo(q) < 0.4, JSON.stringify({ p, q }))
  }
  for (const [x, z] of [
    [-125.25, 72],
    [-453.25, -26.75],
    [-72, -1368],
    [-1893.25, -453.25],
  ]) {
    p.set(x, 1, z)
    g.world.update(p)
    const l = g.world.lakes.find((l) => l.x === x && l.z === z)
    assert.ok(l)
    traffic.tick(1 / 60, p)
    const { points } = footways(p, 152, traffic.obstacles, traffic.kerbStops, g.world)
    const loop = [...points.values()].filter((q) => q.lake === l)
    assert.ok(loop.length >= 35, loop.length)
    const connected = new Set([...points.values()].filter((q) => q.edges.some((e) => e.cross)))
    for (const q of connected) for (const e of q.edges) connected.add(e.to)
    assert.ok(loop.every((q) => connected.has(q)))
    start(lakePoint(l, 0))
    for (let i = 1; i <= 64; i++) {
      const angle = (i * Math.PI) / 32
      const q = lakePoint(l, angle, -lakeWalk)
      assert.ok(Math.abs(streetElevation(q.x, q.z) + lakeLevel(l, q.x, q.z) - l.level) < 1e-6)
      walk(lakePoint(l, angle))
    }
    const gate = l.rz + worldgen.lakes.shore_setback_m - 0.1
    for (const side of [-1, 1]) {
      const z = l.z + side * gate
      assert.equal(g.world.lakeGround(x, z), lakeFloor(l, x, z))
      start(p.clone().set(x, lakeFloor(l, x, z), z))
      walk(lakePoint(l, (side * Math.PI) / 2))
    }
    start(lakePoint(l, Math.PI / 2))
    walk(p.clone().set(x, lakeFloor(l, x, z), z))
    walk(lakePoint(l, -Math.PI / 2))
    for (const seat of l.seats) {
      const q = seat.clone()
      q.x -= Math.sign(q.x - x) * 0.95
      q.y = lakeFloor(l, q.x, q.z)
      start(q)
      g.key(actions.rest)
      assert.equal(g.resting, seat)
      assert.ok(g.world.passageCover(g.resting))
      assert.ok(g.dir.x * (x - seat.x) > 0)
      g.key(actions.rest)
      assert.equal(g.resting, undefined)
    }
  }
})
