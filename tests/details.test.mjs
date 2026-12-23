import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { touchesChannel } from '../src/core/waterways.ts'
import fixtures from './fixtures/regional-details.json' with { type: 'json' }
import { generate, World } from '../src/core/world.ts'
import { worldgen } from '../src/core/config.ts'

test('Regional neon, intersection corners and manholes agree within 1 mm', () => {
  const kinds = new Set()
  for (const { i, j, lamps, covers, lights } of fixtures) {
    const { neons, street } = generate(i, j, true)
    if (lamps && covers)
      for (const [key, original] of Object.entries({ lamps, covers })) {
        const list = original.filter(([x, z]) => !touchesChannel(x, z))
        assert.equal(street[key].length, list.length)
        for (const [k, [x, z]] of list.entries()) {
          const p = street[key][k]
          assert.ok(Math.hypot(p.x - x, p.z - z) < 0.001)
          if (key === 'covers') assert.equal(p.smoke, true)
        }
      }
    const retained = lights
    assert.equal(neons.length, retained.length)
    for (const [k, expected] of retained.entries()) {
      kinds.add(expected.kind)
      for (const [field, value] of Object.entries(expected)) {
        const actual = neons[k][field]
        if (typeof value === 'number')
          assert.ok(
            Math.abs(actual - value) < 0.001,
            `${i},${j} neon ${k} ${field} expected ${value}, got ${actual}`,
          )
        else assert.equal(actual, value)
      }
    }
  }
  assert.equal(kinds.size, 9)
})
