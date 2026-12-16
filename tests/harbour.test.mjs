import { test } from 'node:test'
import assert from 'node:assert/strict'
import { harbour, sailing, berth } from '../src/render/harbour.ts'
import { banksAt } from '../src/core/waterways.ts'
import { landform } from '../src/core/terrain.ts'
import { scenery, validateVisualSettings } from '../src/core/config.ts'

test('river services stay clear of islands, banks and confluences across signed chunks', () => {
  let services = 0
  for (let id = -8; id <= 8; id++) {
    for (let n = -15; n <= 15; n++) {
      const r = harbour(id, n)
      if (!r) continue
      services++
      assert.equal(Math.abs(id % 4), 0)
      assert.ok(landform(id, n).hill.isEmpty())
      for (const dx of [-2.2, 0, 2.2]) {
        const { low, high } = banksAt(id, r.x + dx)
        assert.ok(high < banksAt(id + 1, r.x + dx).low)
        assert.ok(r.low + berth - 8.4 > low && r.high - berth + 8.4 < high)
      }
      const cycle = scenery.blocks.ferry_seconds
      for (let t = 0; t < cycle; t++) {
        const a = sailing(r, t)
        assert.ok(a.z >= r.low + berth && a.z <= r.high - berth && Math.abs(a.speed) <= 1)
        assert.ok(Math.abs(sailing(r, t + cycle).z - a.z) < 1e-8)
      }
    }
  }
  assert.ok(services > 10)
  assert.equal(harbour(0, 0).cargo, false)
  assert.equal(harbour(0, -2).cargo, true)
})
test('invalid cloud spans, activity cycles and fractions fail before shader setup', () => {
  for (const bad of [
    { night_cycle_seconds: 0 },
    { ferry_seconds: Infinity },
    { terrace_chance: 1.5 },
    { runoff_strength: -1 },
    { cloud_cover: NaN },
    { masonry_detail: 2 },
  ]) {
    assert.throws(
      () => validateVisualSettings(undefined, undefined, undefined, { ...scenery.blocks, ...bad }),
      RangeError,
    )
  }
  for (const layer of [
    [70, 70],
    [121, 90],
    [0, Infinity],
  ])
    assert.throws(
      () => validateVisualSettings(undefined, undefined, undefined, undefined, layer),
      RangeError,
    )
})
