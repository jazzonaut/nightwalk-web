import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 as V } from 'three'
import { World, generate } from '../src/core/world.ts'
import { destinations } from '../src/core/destinations.ts'
import { AirTraffic } from '../src/core/traffic.ts'
import { AliveRoads } from '../src/core/aliveness.ts'
import { skycraft } from '../src/core/config.ts'

test('seeded destinations match the regional registry in a signed chunk', () => {
  const d = destinations(generate(0, -1))
  const points = [...d.rooftops, ...d.roads, ...d.express, ...d.commuter]
  const expected = [
    [26.75, 121.96, -19.95042],
    [30.098, 0, 0],
    [27.4227, 0, -48],
    [56.8995, 289.06084, -40.68036],
    [33.4235, 289.98152, -26.5888],
    [38.11051, 123.578, -43.19232],
    [27.3618, 139.09786, -24.23955],
  ]
  assert.equal(points.length, expected.length)
  expected.forEach((coordinates, i) => {
    assert.ok(points[i].point.distanceTo(new V(...coordinates)) < 0.001)
    assert.equal(points[i].landing, i < 3)
  })
})

test('traffic enters gradually, follows the profile mix and reuses its pool after a density change', () => {
  const w = new World(),
    p = new V(),
    traffic = new AirTraffic()
  w.update(p)
  traffic.update(p, 0.15, w)
  assert.equal(traffic.pool.length, 12)
  for (let i = 0; i < 10; i++) traffic.update(p, 0.15, w)
  const active = new Set(traffic.pool)
  assert.deepEqual(
    ['express', 'commuter', 'drifter'].map(
      (k) => traffic.pool.filter((s) => s.profile === k).length,
    ),
    [6, 24, 30],
  )
  const density = skycraft.density
  try {
    skycraft.density = 0
    traffic.update(p, 0.16, w)
    assert.equal(traffic.pool.length, 0)
  } finally {
    skycraft.density = density
  }
  traffic.update(p, 0.16, w)
  assert.ok(traffic.pool.length > 0 && traffic.pool.every((s) => active.has(s)))
})

test('traffic turns without position jumps and uses both road and rooftop stops', () => {
  const w = new World(),
    p = new V(),
    traffic = new AirTraffic(),
    stops = new Set()
  w.update(p)
  const prev = new Map()
  let curved = false
  for (let i = 0; i < 2400; i++) {
    traffic.update(p, 0.05, w)
    // A recycled instance starts a new flight at the spawn ring.
    for (const s of prev.keys()) if (!traffic.pool.includes(s)) prev.delete(s)
    for (const s of traffic.pool) {
      if (s.phase === 'rest') {
        stops.add(s.profile)
        if (s.profile === 'drifter') assert.equal(s.p.y, skycraft.landing.settle_altitude)
        else assert.ok(s.p.y > skycraft.landing.settle_altitude)
      }
      if (s.profile !== 'express' && s.phase === 'cruise' && Math.abs(Math.sin(s.yaw * 2)) > 0.25)
        curved = true
      const last = prev.get(s)
      if (last) assert.ok(last.distanceTo(s.p) <= skycraft[s.profile].speed * 0.05 + 0.01)
      prev.set(s, s.p.clone())
    }
  }
  assert.ok(curved)
  assert.deepEqual([...stops].sort(), ['commuter', 'drifter'])
})

test('a climb activates adjacent streets in both directions across the chunk boundary', () => {
  const w = new World(),
    roads = new AliveRoads(),
    climbed = new Set()
  w.update(new V())
  roads.update(w, climbed)
  assert.equal([...roads.values].length, 0)
  climbed.add('0/-1/r2/0/-48/0')
  roads.update(w, climbed)
  const first = [...roads.values]
  assert.equal(first.length, 4)
  for (const axis of [0, 1]) {
    const segments = first.filter((s) => s.axis === axis)
    assert.deepEqual(
      [...new Set(segments.map((s) => (axis ? s.x : s.z)))].sort(),
      axis ? [0, 48] : [-48],
    )
    assert.deepEqual(
      [...new Set(segments.map((s) => (axis ? s.z : s.x)))].sort(),
      axis ? [-32] : [-32, 32],
    )
  }
  w.update(new V(2000, 0, 3000))
  w.update(new V())
  roads.update(w, climbed)
  assert.deepEqual([...roads.values], first)
})

test('street traffic reaches the starting junction without a warmup', () => {
  const w = new World(),
    p = new V(),
    traffic = new AirTraffic()
  w.update(p)
  for (let i = 0; i < 20; i++) traffic.update(p, 0.05, w)
  const local = traffic.pool.filter((c) => c.profile === 'drifter' && c.p.distanceTo(p) < 80)
  assert.equal(local.length, 4)
  for (const c of local) assert.ok(c.p.y >= 7 && c.p.y <= 20)
  const closest = local.reduce((a, b) => (a.p.length() < b.p.length() ? a : b))
  for (let i = 0; i < 46; i++) traffic.update(p, 0.05, w)
  assert.ok(Math.hypot(closest.p.x, closest.p.z) < 5)
})
