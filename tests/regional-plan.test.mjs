// Regional ownership, geometry and walking routes across signed chunk and region boundaries.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { worldgen } from '../src/core/config.ts'
import { generate, World } from '../src/core/world.ts'
import { ownerPadding, plotPlans, validatePlanner } from '../src/core/regional-plan.ts'
import { chunkSize } from '../src/core/roads.ts'
import { passages } from '../src/core/passages.ts'
import { Obstacles } from '../src/core/obstacles.ts'
import { footways } from '../src/core/foot-traffic-graph.ts'
import { auditCity } from './city-report.mjs'

const cfg = worldgen.planner
const period = cfg.region_m / chunkSize

test('regional settings reject misaligned periods, impossible parcels and unsafe gaps', () => {
  for (const bad of [
    { region_m: 0 },
    { region_m: cfg.region_m + chunkSize },
    { region_m: cfg.region_m * 1000 },
    { minimum_parcel_m: 1 },
    { court_m: 1000 },
    { passage_m: 0 },
    { alley_m: 2 },
    { split_jitter_fraction: 1.01 },
  ]) {
    assert.throws(() => validatePlanner({ ...cfg, ...bad }), RangeError)
  }
  assert.ok(ownerPadding() > 0 && ownerPadding() <= chunkSize)
})

test('street blocks belong to one owner and every building section fits its original parcel', () => {
  const seen = new Set(),
    ids = new Set()
  let crossings = 0
  for (let i = -period - 1; i <= period; i++)
    for (let j = -period - 1; j <= period; j++) {
      const lots = new Map()
      for (const { regional, x, z } of plotPlans(i, j)) {
        assert.equal(Math.floor((x.min + x.max) / (2 * chunkSize)), i)
        assert.equal(Math.floor((z.min + z.max) / (2 * chunkSize)), j)
        assert.ok(!seen.has(regional.address))
        seen.add(regional.address)
        for (const [k, p] of regional.parcels.entries()) {
          assert.ok(p.left >= x.from && p.right <= x.to && p.front >= z.from && p.back <= z.to)
          lots.set([i, j, regional.address, k].join('/'), p)
        }
      }
      const cell = generate(i, j)
      for (const site of cell.sites) {
        assert.ok(!ids.has(site.id))
        ids.add(site.id)
      }
      for (const {
        id,
        box: { min, max },
      } of cell.blocks) {
        const p = lots.get(id)
        assert.ok(ids.has(id) && p)
        assert.ok(
          min.x >= p.left - 0.001 &&
            max.x <= p.right + 0.001 &&
            min.z >= p.front - 0.001 &&
            max.z <= p.back + 0.001,
          id,
        )
        if (!min.y && Math.floor(min.x / chunkSize) !== Math.floor(max.x / chunkSize)) crossings++
      }
    }
  assert.ok(crossings > 0)
})

test('decoration and regional cache eviction preserve geometry, ids and pickup positions', () => {
  const sample = (i, j, decorated) => {
    const { blocks, sites, plots } = generate(i, j, decorated)
    return { blocks: blocks.map((b) => [b.id, b.box, b.seed]), sites, plots }
  }
  const cells = [
    [-period, -1],
    [-period - 1, 0],
    [0, 0],
    [-2, -2],
    [period, 1],
  ]
  const before = cells.map(([i, j]) => sample(i, j, false))
  for (let i = 1; i <= 24; i++) plotPlans(i * period, i * period)
  assert.deepEqual(
    cells.reverse().map(([i, j]) => sample(i, j, true)),
    before.reverse(),
  )
})

test('a remote vertical ray finds an overhanging section after its owner streams out', () => {
  const world = new World()
  world.update(new Vector3())
  for (const cell of world.cells.values())
    for (const {
      box: { min, max },
    } of cell.blocks) {
      const edge = (cell.i + 1) * chunkSize
      if (min.x >= edge || max.x < edge + 1 || max.y - min.y < 3 || min.y < 20) continue
      const p = new Vector3(edge + 0.5, (min.y + max.y) / 2, (min.z + max.z) / 2)
      const down = new Vector3(0, -1, 0)
      assert.equal(world.hit(p, down, max.y - min.y).y, min.y)
      world.update(new Vector3(3 * cfg.region_m, 0, 3 * cfg.region_m))
      assert.ok(!world.cells.has(cell.i + ',' + cell.j))
      assert.equal(world.hit(p, down, max.y - min.y).y, min.y)
      return
    }
  assert.fail('Expected a section spanning two chunks')
})

test('the 3 m alley beside the west shelter connects both pavements around the obstruction', () => {
  const world = new World(),
    eye = new Vector3()
  world.update(eye)
  const obstacles = new Obstacles()
  obstacles.update(world)
  const { points } = footways(eye, 220, obstacles, [], world)
  const lanes = [...world.cells.values()]
    .flatMap((c) => passages(c.blocks))
    .filter(
      (l) =>
        l.across &&
        l.start > -160 &&
        l.start < -140 &&
        l.line > 25 &&
        l.line < 28 &&
        Math.abs(l.width - cfg.alley_m) < 0.001,
    )
  assert.ok(lanes.length)
  for (const lane of lanes) {
    const entry = [...points.values()].find(
      (p) =>
        Math.abs(p.z - lane.line) < 0.01 &&
        p.x < lane.start &&
        p.edges.some((e) => Math.abs(e.to.z - lane.line) < 0.01 && e.to.x > lane.end),
    )
    assert.ok(entry)
    const exit = entry.edges.find((e) => e.to.x > lane.end).to
    assert.ok(exit.edges.some((e) => e.to === entry))
    assert.ok(entry.edges.length >= 2 && exit.edges.length >= 2)
    assert.equal(obstacles.hit(entry, exit, 0.65), undefined)
  }
})

test('regional audit counts intentional lanes separately from penetrations and chunk seams', () => {
  const report = auditCity(0, 0, worldgen.audit.radius_chunks)
  assert.equal(report.summary.overlaps, 0)
  assert.equal(report.summary.brokenLinks, 0)
  assert.equal(report.summary.gapPairs, 0)
  assert.ok(report.alleys.length > 0 && report.parcels.length >= report.summary.buildings)
})
