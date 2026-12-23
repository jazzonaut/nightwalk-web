// Survey the actual streamed route graph, including obstacles, on both sides of the origin.
import assert from 'node:assert/strict'
import test from 'node:test'
import { Game } from '../src/core/game.ts'
import { generate } from '../src/core/buildings.ts'
import { shelterAt } from '../src/core/crosswalks.ts'
import { clearShelterAt } from '../src/core/reservations.ts'
import { footways } from '../src/core/foot-traffic.ts'
import { localLinks } from '../src/core/street-plan.ts'
import { marketLayout, markets } from '../src/core/viaduct.ts'

function connected(points) {
  const reachable = new Set(
    points.filter((p) => p.visit === 'frontage' || p.edges.some((e) => e.cross)),
  )
  for (const p of reachable) for (const { to } of p.edges) reachable.add(to)
  return reachable
}

test('shopping streets, civic stops and queues connect to ordinary pavements across streamed districts', () => {
  const game = new Game()
  const traffic = game.street.traffic
  const streets = new Set(),
    visits = new Set(),
    platforms = new Set()
  for (let x = -320; x <= 320; x += 160)
    for (let z = -320; z <= 320; z += 160) {
      game.position.set(x, 1, z)
      game.world.update(game.position)
      traffic.tick(1 / 60, game.position)
      const { points, queues } = footways(
        game.position,
        152,
        traffic.obstacles,
        traffic.kerbStops,
        game.world,
      )
      const all = [...points.values()]
      const reachable = connected(all)
      for (const link of localLinks(x, z, 80)) {
        const { axis, across, start, end, span } = link
        const id = JSON.stringify(link)
        if (span || streets.has(id)) continue
        streets.add(id)
        assert.ok(
          all.some(
            (p) =>
              reachable.has(p) &&
              Math.abs((across ? p.z : p.x) - axis) < 2 &&
              (across ? p.x : p.z) > start + 2 &&
              (across ? p.x : p.z) < end - 2,
          ),
          id,
        )
      }
      for (const stop of traffic.kerbStops) {
        if (stop.kerb.distanceTo(game.position) > 120) continue
        platforms.add(stop.id)
        assert.ok(
          queues.get(stop.id)?.some((p) => reachable.has(p)),
          stop.id,
        )
      }
      for (const p of all) {
        if (
          !['stall', 'square'].includes(p.visit) ||
          Math.abs(p.x - x) >= 80 ||
          Math.abs(p.z - z) >= 80
        )
          continue
        visits.add(p.visit)
        assert.ok(reachable.has(p), p.id)
        assert.ok(traffic.obstacles.clear(p.x, p.z, 0.33))
        assert.ok(!traffic.obstacles.hit(p, p.edges[0].to, 0.33))
      }
    }
  assert.ok(streets.size > 0 && platforms.size > 0 && visits.has('stall') && visits.has('square'))
})

test('the starting market has six separate customer positions facing the serving counters', () => {
  const g = new Game()
  g.tick(1 / 60)
  const { points } = footways(g.position, 152, g.street.traffic.obstacles, [], g.world)
  const stalls = [...points.values()].filter((p) => p.visit === 'stall')
  const rows = markets(g.world.cells.get('0,0'))
  assert.equal(rows.length, 2)
  for (const { x, z, side } of rows)
    for (const k of [-1, 0, 1]) {
      const target = z + k * marketLayout.pitch
      assert.ok(
        stalls.some(
          (p) =>
            Math.abs(p.z - target) < 0.2 &&
            Math.sign(p.face) === side &&
            (x - p.x) * side > marketLayout.counter &&
            (x - p.x) * side < marketLayout.row,
        ),
      )
    }
})

test('a shelter rejected by the street layout is absent from navigation', () => {
  const cell = generate(13, 0, true)
  const lot = cell.plots.find(
    (plot) => shelterAt(...plot, cell.chunkSeed) && !clearShelterAt(...plot, cell),
  )
  assert.ok(lot)
  const spot = shelterAt(...lot, cell.chunkSeed)
  const g = new Game()
  g.position.copy(spot)
  g.world.update(g.position)
  const { points } = footways(g.position, 100, undefined, [], g.world)
  assert.ok(
    ![...points.values()].some(
      (p) => p.visit === 'shelter' && Math.hypot(p.x - spot.x, p.z - spot.z) < 2,
    ),
  )
})
