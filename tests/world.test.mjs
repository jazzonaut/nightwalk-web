import test from 'node:test'
import assert from 'node:assert/strict'
import reference from './fixtures/regional-chunks.json' with { type: 'json' }
import { generate } from '../src/core/buildings.ts'
import { roadsBetween, nextRoad, chunkSize } from '../src/core/roads.ts'
import { World } from '../src/core/world.ts'
import { Vector3 as V } from 'three'

function close(actual, expected, context) {
  assert.ok(
    Math.abs(actual - expected) < 0.001,
    context + ' expected ' + expected + ' m, got ' + actual + ' m',
  )
}

// Signed regional snapshots pin ownership, road widths, seeded block order and roof geometry.
for (const { i, j, roads, plots, empty, blocks } of reference) {
  test('regional seed 12345, chunk ' + i + ',' + j, () => {
    const axis = (k, dir) =>
      roadsBetween(k * chunkSize, (k + 1) * chunkSize).map((q) => [dir, q.position, q.half])
    assert.deepEqual([...axis(j, 0), ...axis(i, 1)].sort(), roads.slice().sort())
    const cell = generate(i, j)
    assert.deepEqual(
      cell.plots.map((row) => row.map((v) => +v.toFixed(5))),
      plots,
    )
    assert.deepEqual(cell.empty, empty)
    assert.equal(cell.blocks.length, blocks.length)
    for (const [index, [id, seed, ...bounds]] of blocks.entries()) {
      const b = cell.blocks[index]
      assert.equal(b.id, id)
      assert.equal(b.seed, seed)
      ;[...b.box.min.toArray(), ...b.box.max.toArray()].forEach((value, k) =>
        close(value, bounds[k], id),
      )
    }
  })
}
test('street routing skips minor roads within the major road clearance', () => {
  assert.deepEqual(
    roadsBetween(0, 320).map((q) => q.position),
    [0, 48, 96, 160, 192, 240, 288, 320],
  )
  assert.equal(nextRoad(-96, -1), -160)
  assert.equal(nextRoad(160, -1), 96)
  assert.equal(nextRoad(160, 1), 192)
})
test('downtown has 805 buildings, and roofs block rays even after eviction', () => {
  const world = new World()
  world.update(new V())
  assert.equal(world.cells.size, 289)
  assert.equal(world.sites.filter((q) => q.p.y > 0).length, 805)
  const top = world.sites.find((q) => q.id === '0/-1/r2/0/-48/0').p
  close(top.y, 125, 'roof feature')
  const from = top.clone().add(new V(0, 10, 0))
  world.update(new V(2048, 0, 2048))
  close(world.hit(from, new V(0, -1, 0), 20).y, top.y, 'remote collision')
})
