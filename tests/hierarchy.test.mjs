import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { World } from '../src/core/world.ts'
import { worldgen } from '../src/core/config.ts'
import { landmarks, civicPlots, validateHierarchy } from '../src/render/hierarchy.ts'

test('local skyline choices survive reversed streaming order and travel across the origin', () => {
  const w = new World()
  const sample = (x) => {
    w.update(new Vector3(x, 0, 0))
    const extract = (cells) => [...landmarks(cells)].map(([b, kind]) => [b.id, kind]).sort()
    const selected = extract(w.cells)
    assert.deepEqual(extract(new Map([...w.cells].reverse())), selected)
    for (const [id] of selected) {
      const [i, j] = id.split('/').map(Number)
      for (const [other] of selected) {
        if (id === other) continue
        const [a, b] = other.split('/').map(Number)
        assert.ok(Math.max(Math.abs(i - a), Math.abs(j - b)) > 1)
      }
    }
    return selected.filter(([id]) => Math.abs(Number(id.split('/')[0])) < 6)
  }
  const near = sample(0)
  assert.deepEqual(new Set(near.map(([, kind]) => kind)), new Set(['frame', 'clock', 'terraces']))
  assert.deepEqual(sample(-1), near)
  assert.deepEqual(sample(65), near)
  sample(3000)
  assert.deepEqual(sample(0), near)
})
test('squares reserve open sites with a clear centre and no tower footprint', () => {
  const w = new World()
  w.update(new Vector3())
  let count = 0
  for (const cell of w.cells.values())
    for (const plot of civicPlots(cell)) {
      count++
      const [x, z, X, Z] = plot
      assert.ok(cell.empty.includes(cell.plots.indexOf(plot)))
      assert.ok(cell.sites.some(({ p }) => p.y === 0 && p.x === (x + X) / 2 && p.z === (z + Z) / 2))
      for (const { box } of cell.blocks)
        assert.ok(box.min.x >= X || box.max.x <= x || box.min.z >= Z || box.max.z <= z)
    }
  assert.ok(count > 0)
  for (const invalid of [
    { landmark_min_span: 0 },
    { square_min_span: 10 },
    { landmark_min_height: NaN },
  ]) {
    assert.throws(() => validateHierarchy({ ...worldgen.buildings, ...invalid }), RangeError)
  }
})
