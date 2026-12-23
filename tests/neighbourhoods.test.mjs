// Regional street hierarchy, civic sites and ground-floor uses.
import test from 'node:test'
import assert from 'node:assert/strict'
import { worldgen, roadTraffic } from '../src/core/config.ts'
import {
  centreAt,
  validateNeighbourhoods,
  laneRole,
  streetSpeed,
  junctionActivity,
  blockUse,
} from '../src/core/neighbourhoods.ts'
import { generate } from '../src/core/world.ts'
import { Network } from '../src/core/lanes.ts'
import { roadsBetween, chunkSize } from '../src/core/roads.ts'
import { markets } from '../src/core/viaduct.ts'
import { spaces } from '../src/core/places.ts'
import { frontage } from '../src/core/frontage.ts'
import { shopBay } from '../src/core/city-life.ts'
import { touchesChannel } from '../src/core/waterways.ts'

test('reject invalid search periods, walking budgets and traffic fractions', () => {
  for (const bad of [
    { centre_spacing_avenues: 1 },
    { centre_spacing_avenues: 4 },
    { main_street_m: 0 },
    { centre_reach_m: 200 },
    { local_density_fraction: 0 },
    { local_speed_fraction: 1.1 },
  ]) {
    assert.throws(() => validateNeighbourhoods({ ...worldgen.planner, ...bad }), RangeError)
  }
})

test('dry civic sites reserve their block and only markets have stalls', () => {
  const origin = centreAt(-1, -1)
  assert.equal(origin.station, true)
  assert.equal(junctionActivity(origin.left, origin.top), 'rail')
  const seen = new Set(),
    kinds = new Set()
  for (let i = -5; i < 5; i++)
    for (let j = -5; j < 5; j++) {
      const c = centreAt(i, j)
      if (!c) continue
      assert.ok(!seen.has(c.id))
      seen.add(c.id)
      assert.equal(blockUse(c.left, c.top, c.right, c.bottom, c.x, c.z).use, 'square')
      const cell = generate(Math.floor(c.x / chunkSize), Math.floor(c.z / chunkSize))
      const plot = cell.plots.find(([x, z, X, Z]) => x < c.x && X > c.x && z < c.z && Z > c.z)
      assert.ok(cell.civicSpaces.has(plot))
      assert.equal(touchesChannel(...plot), false)
      const kind = spaces[cell.civicSpaces.get(plot)]
      kinds.add(kind)
      if (c.station) assert.equal(kind, 'Compass plaza')
      const [x, z, X, Z] = plot
      assert.equal(
        markets(cell).filter((m) => m.x > x && m.x < X && m.z > z && m.z < Z).length,
        kind === 'Lantern market' ? 2 : 0,
      )
    }
  assert.ok(kinds.has('Lantern market') && kinds.size >= 4)
})

test('traffic in both directions agrees on each street across region boundaries', () => {
  const net = new Network(),
    roles = new Set()
  const roads = roadsBetween(-1050, 1050)
  for (const a of roads)
    for (const b of roads)
      for (const d of [0, 1]) {
        const lane = net.lane(net.node(a.position, b.position), d)
        if (!lane) continue
        const back = net.lane(lane.b, d + 2)
        const role = laneRole(lane)
        roles.add(role)
        assert.equal(laneRole(back), role)
        assert.equal(streetSpeed(lane), streetSpeed(back))
        if (role === 'local') assert.ok(streetSpeed(lane) < roadTraffic.local_mps)
      }
  assert.deepEqual(roles, new Set(['arterial', 'main', 'collector', 'local']))
})

test('workplaces exclude apartments and anchor shops use the planned front bay', () => {
  const uses = new Set()
  for (let i = -10; i < 10; i++)
    for (let j = -10; j < 10; j++)
      for (const b of generate(i, j).blocks) {
        if (b.box.min.y !== 0) continue
        const plan = frontage(b)
        const use = b.landUse.use
        if (use === 'employment' || use === 'workshops') assert.equal(plan.apartments, false)
        if (plan.anchorTile < 0) continue
        uses.add(use)
        assert.equal(shopBay(0, 0, plan, plan.front).tile, plan.anchorTile)
        assert.deepEqual(shopBay(0, 1, plan, plan.front), shopBay(0, 1))
      }
  assert.deepEqual(uses, new Set(['mixed', 'workshops']))
})
