import test from 'node:test'
import assert from 'node:assert/strict'
import { worldgen } from '../src/core/config.ts'
import { dryLot } from '../src/core/waterways.ts'
import reference from './fixtures/godot-chunks.json' with { type: 'json' }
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

// Exported by .NET from the Godot project's RoadGenerator and BuildingGenerator.
// Section geometry excludes rooftop details, which Godot adds at render time.
for (const { i, j, roads, plots, empty, buildings } of reference) {
  test('Godot seed 12345, chunk ' + i + ',' + j, () => {
    const axis = (k, dir) =>
      roadsBetween(k * chunkSize, (k + 1) * chunkSize).map((q) => [dir, q.position, q.half])
    assert.deepEqual([...axis(j, 0), ...axis(i, 1)].sort(), roads.slice().sort())
    const chunk = generate(i, j, false, false)
    const land = plots.map(([x, z, X, Z]) => dryLot(x, z, X, Z))
    const dry = plots.flatMap(([x, , X], k) => (land[k] ? [[x, land[k].min, X, land[k].max]] : []))
    assert.deepEqual(chunk.plots, dry)
    assert.deepEqual(
      chunk.empty,
      empty.filter((i) => land[i]).map((i) => land.slice(0, i).filter(Boolean).length),
    )
    const main = chunk.blocks.filter((q) => !q.roof)
    let retained = 0
    for (const [idx, b] of buildings.entries()) {
      const k = plots.findIndex(([x, z, X, Z]) => x <= b.X && X >= b.X && z <= b.Z && Z >= b.Z)
      if (!land[k]) continue
      const pad = worldgen.roads.sidewalk_width
      const front = Math.max(
        b.Z - b.Depth / 2,
        land[k].min === plots[k][1] ? -Infinity : land[k].min + pad,
      )
      const back = Math.min(
        b.Z + b.Depth / 2,
        land[k].max === plots[k][3] ? Infinity : land[k].max - pad,
      )
      if (back - front < 4) continue
      retained++
      const scale = (back - front) / b.Depth
      const id = [i, j, idx].join('/')
      const blocks = main.filter((q) => q.id === id)
      const expected = b.sections ?? [[b.Width, b.Depth, 0, b.Height, 0, 0]]
      assert.equal(blocks.length, expected.length)
      close(blocks.at(-1).box.max.y, b.Height, id)
      for (const [n, block] of blocks.entries()) {
        assert.equal(block.seed, b.Seed)
        const { min: a, max: z } = block.box
        const actual = [
          z.x - a.x,
          z.z - a.z,
          a.y,
          z.y,
          (z.x + a.x) / 2 - b.X,
          (z.z + a.z) / 2 - (front + back) / 2,
        ]
        actual.forEach((value, k) =>
          close(value, expected[n][k] * ([1, 5].includes(k) ? scale : 1), id + ' section ' + n),
        )
      }
      const top = chunk.blocks.findLast((q) => q.id === id).box
      const point = chunk.sites.find((q) => q.id === id).p
      assert.deepEqual(point, top.getCenter(new V()).setY(top.max.y))
    }
    assert.equal(main.filter((q) => q.box.min.y === 0).length, retained)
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
test('downtown has 961 buildings, and roofs block rays even after eviction', () => {
  const world = new World()
  world.update(new V())
  assert.equal(world.cells.size, 289)
  assert.equal(world.sites.filter((q) => q.p.y > 0).length, 961)
  const top = world.sites.find((q) => q.id === '0/0/0').p
  close(top.y, 198.91547, 'roof feature')
  const from = top.clone().add(new V(0, 10, 0))
  world.update(new V(2048, 0, 2048))
  close(world.hit(from, new V(0, -1, 0), 20).y, top.y, 'remote collision')
})
