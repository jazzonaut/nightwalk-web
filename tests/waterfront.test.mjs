import test from 'node:test'
import assert from 'node:assert/strict'
import { basin } from '../src/core/config.ts'
import { waterfront } from '../src/core/waterfront.ts'

test('the channel layout is reproducible and different seeds bend the banks', () => {
  const a = waterfront(basin.seed)
  assert.deepEqual(a.lots, waterfront(basin.seed).lots)
  assert.notDeepEqual(a.banks, waterfront(basin.seed + 1).banks)
})
test('both banks leave room for the span and every walkway joins two occupied floors', () => {
  for (let seed = basin.seed; seed < basin.seed + 20; seed++) {
    const { links, banks, lots, shore } = waterfront(seed)
    assert.ok(links.length > 0)
    assert.equal(banks.length, 4 * basin.blocks_each_side * basin.terraces)
    for (const { left, right } of banks) {
      for (const x of [left, right]) assert.ok(shore(x, 1) - shore(x, -1) > basin.river_width * 0.8)
    }
    for (const lot of lots) {
      const extent =
        (lot.width * Math.abs(Math.cos(lot.angle)) + lot.depth * Math.abs(Math.sin(lot.angle))) / 2
      assert.ok(Math.abs(lot.x) - extent > basin.bridge_width / 2)
    }
    for (const { a, b, y } of links) {
      assert.equal(a.side, b.side)
      assert.equal(a.x, b.x)
      assert.ok(Math.abs(Math.abs(a.z - b.z) - basin.block_depth) < 1e-6)
      for (const lot of [a, b]) {
        assert.ok(y - 2 > lot.y)
        assert.ok(y + 2 < lot.y + lot.height)
      }
    }
  }
})
test('invalid channel dimensions fail before mesh allocation', () => {
  const saved = { ...basin }
  try {
    for (const [key, value] of [
      ['blocks_each_side', 0],
      ['terraces', Infinity],
      ['river_width', 10],
      ['pylon_height', basin.deck_height],
    ]) {
      Object.assign(basin, saved, { [key]: value })
      assert.throws(() => waterfront(0), RangeError)
    }
  } finally {
    Object.assign(basin, saved)
  }
})
