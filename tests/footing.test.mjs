import test from 'node:test'
import assert from 'node:assert/strict'
import { footing } from '../src/render/footing.ts'
import { streetElevation } from '../src/core/street-elevation.ts'

test('rigid foundations meet the pavement across edges, corners and signed grade changes', () => {
  let interior = 0
  for (const [x, z, w, d] of [
    [-510, 127, 8, 2.7],
    [-198, -345, 0, 2.4],
    [197, 345, 1.59, 3.64],
    [354.75, 354.75, 8, 2.7],
    [-506, -408, 3.64, 1.59],
    [192, 320, 12, 0],
    [320, 320, 0, 0],
    [320, 352, 2, 4],
    [-192, -320, 35, 47],
    [192, 350, 55, 77],
  ]) {
    const { low, high } = footing(x, z, w, d)
    const corners = [-1, 1].flatMap((a) =>
      [-1, 1].map((b) => streetElevation(x + (a * w) / 2, z + (b * d) / 2)),
    )
    if (high > Math.max(...corners) + 0.001 || low < Math.min(...corners) - 0.001) interior++
    for (let i = 0; i <= 100; i++)
      for (let j = 0; j <= 100; j++) {
        const y = streetElevation(x + w * (i / 100 - 0.5), z + d * (j / 100 - 0.5))
        assert.ok(y >= low - 1e-6 && y <= high + 1e-6)
      }
  }
  assert.ok(interior > 0)
})
