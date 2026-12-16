import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 } from 'three'
import { FootTraffic, footways, safeToCross, validateCrowd } from '../src/core/footTraffic.ts'
import { cycleLinks, cycles } from '../src/core/cycles.ts'
import { sidewalkTop } from '../src/core/crosswalks.ts'
import { scenery, roadTraffic, worldgen } from '../src/core/config.ts'
import { aspect, Node } from '../src/core/lanes.ts'
import { touchesChannel } from '../src/core/waterways.ts'

test('cyclist slots are repeatable, separated, face along their travel and honour density', () => {
  const links = [...cycleLinks(0, 0, 140)]
  const riders = () =>
    links.flatMap((l) => [...cycles(l, 0)]).filter((p) => !p.robot && Math.hypot(p.x, p.z) < 90)
  const count = riders().length
  assert.ok(count >= 10)
  assert.ok(links.some((l) => !l.avenue && [...cycles(l, 0)].filter((p) => !p.robot).length >= 2))
  for (const link of links)
    for (let t = 0; t < roadTraffic.cycle_seconds; t += 0.37) {
      const a = [...cycles(link, t)],
        b = [...cycles(link, t + 0.001)]
      for (const [i, p] of a.entries()) {
        const q = b[i]
        assert.ok((q.x - p.x) * Math.sin(p.yaw) + (q.z - p.z) * Math.cos(p.yaw) > 0)
        for (const r of a.slice(i + 1)) assert.ok(Math.hypot(r.x - p.x, r.z - p.z) > 1.2)
      }
    }
  const original = scenery.street.cyclist_density
  try {
    scenery.street.cyclist_density = 0
    assert.equal(riders().length, 0)
    scenery.street.cyclist_density = 2
    assert.ok(riders().length > count)
  } finally {
    scenery.street.cyclist_density = original
  }
  for (const edit of [
    { cycle_spacing_m: 0 },
    { pavement_spacing_m: -1 },
    { cyclist_density: Infinity },
  ]) {
    assert.throws(() => validateCrowd({ ...scenery.street, ...edit }), RangeError)
  }
})

test('frontage routes turn corners, cross on stripes and retain their state across a chunk step', () => {
  const origin = new Vector3()
  const { points } = footways(origin, 150)
  let crossings = 0
  for (const p of points.values())
    for (const { to, cross, length } of p.edges) {
      assert.ok(length > 0)
      assert.ok(to.edges.some((e) => e.to === p))
      assert.equal(
        touchesChannel(
          Math.min(p.x, to.x),
          Math.min(p.z, to.z),
          Math.max(p.x, to.x),
          Math.max(p.z, to.z),
        ),
        false,
      )
      if (cross) {
        crossings++
        assert.equal((p.x + to.x) / 2, cross.walk.x)
        assert.equal((p.z + to.z) / 2, cross.walk.z)
      }
    }
  assert.ok(crossings > 0)
  const sim = new FootTraffic()
  sim.stream(origin)
  const population = sim.walkers.map((w) => w.id)
  assert.equal(new Set(population).size, population.length)
  let turns = 0,
    steps = 0,
    paused = 0
  for (let i = 0; i < 900; i++) {
    sim.tick(0.1, i * 0.1, [])
    for (const w of sim.walkers) {
      assert.ok(Number.isFinite(w.yaw + w.p.x + w.p.z + w.lift + w.reach))
      if (w.edge?.cross && w.p.y === worldgen.roads.road_height) steps++
      else if (!w.edge?.cross) assert.equal(w.p.y, sidewalkTop)
      if (!w.next && w.rest > 0) paused++
      if (w.previous && w.next && w.previous.x !== w.next.x && w.previous.z !== w.next.z) turns++
    }
  }
  assert.ok(turns && steps && paused)
  const near = sim.walkers.filter((w) => w.p.length() < 50).map((w) => [w, w.p.clone(), w.next?.id])
  assert.ok(near.length)
  sim.stream(new Vector3(33, 0, 0))
  for (const [w, p, to] of near) {
    assert.ok(sim.walkers.includes(w))
    assert.ok(w.p.equals(p))
    assert.equal(w.next?.id, to)
  }
})
test('walkers wait for green and a gap in approaching traffic', () => {
  const signal = new Node(0, 0)
  const gate = { walk: { x: 0, z: 13.45, alongX: true, half: 7.5 }, signal }
  const times = Array.from({ length: 60 }, (_, i) => i)
  const green = times.find((t) => aspect(signal, 0, t) === 'green')
  const red = times.find((t) => aspect(signal, 0, t) === 'red')
  assert.ok(signal.signal)
  assert.equal(safeToCross(gate, red, []), false)
  assert.equal(safeToCross(gate, green, []), true)
  const car = { p: new Vector3(2, 0, 3), yaw: 0, width: 2, length: 4, speed: 10 }
  assert.equal(safeToCross(gate, green, [car]), false)
  car.yaw = Math.PI
  assert.equal(safeToCross(gate, green, [car]), true)
})
