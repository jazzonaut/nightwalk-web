import test from 'node:test'
import assert from 'node:assert/strict'
import { worldgen } from '../src/core/config.ts'
import { roadsBetween, nearestRoad } from '../src/core/roads.ts'
import { bankExtent, crossingHalf, touchesChannel } from '../src/core/waterways.ts'
import {
  junction,
  west,
  east,
  north,
  south,
  carriageway,
  onStreet,
  laneHalf,
  landings,
  crossingDepth,
  ramp,
} from '../src/core/streetPlan.ts'

test('road links agree across chunk boundaries and reserve both banks', () => {
  const lines = roadsBetween(-1100, 1100)
  let turns = 0,
    closed = 0
  for (const [i, col] of lines.entries())
    for (const [j, row] of lines.entries()) {
      const mask = junction(col, row),
        right = lines[i + 1],
        below = lines[j + 1]
      if (right) {
        assert.equal(!!(mask & east), !!(junction(right, row) & west))
        if (mask & east)
          assert.ok(
            !touchesChannel(
              col.position - col.half,
              row.position - row.half,
              right.position + right.half,
              row.position + row.half,
            ),
          )
        else closed++
      }
      if (below) {
        assert.equal(!!(mask & south), !!(junction(col, below) & north))
        if (col.half === crossingHalf) assert.equal(mask & (north | south), north | south)
        else if (mask & south)
          assert.ok(
            !touchesChannel(
              col.position - col.half,
              row.position - row.half,
              col.position + col.half,
              below.position + below.half,
            ),
          )
      }
      if ([7, 11, 13, 14].includes(mask)) turns++
    }
  assert.ok(turns && closed)
})

test('the narrow strip at the first waterfront becomes a plaza and the bridge stays open', () => {
  assert.equal(onStreet(-48, -60), false)
  assert.equal(onStreet(-48, -36), true)
  for (const z of [-66, -81, -152]) {
    assert.ok(onStreet(laneHalf - 0.01, z))
    assert.ok(!onStreet(laneHalf + 0.01, z))
  }
  for (const width of [0, -1, NaN, crossingHalf])
    assert.throws(() => carriageway(width), RangeError)
})

test('bridge crossing ramps clear the deck, tributaries and intersecting roads', () => {
  const span = crossingDepth / 2 + ramp
  let built = 0,
    omitted = 0
  for (let n = -10; n <= 10; n++) {
    const x = n * worldgen.roads.major_spacing,
      col = nearestRoad(x)
    for (let id = -3; id <= 3; id++) {
      const sites = landings(col, id)
      built += sites.length
      omitted += 2 - sites.length
      const banks = bankExtent(id, x - crossingHalf, x + crossingHalf)
      for (const z of sites) {
        assert.ok(z + span <= banks.low + 0.001 || z - span >= banks.high - 0.001)
        assert.ok(
          !touchesChannel(
            x - crossingHalf,
            z - span + 0.001,
            x + crossingHalf,
            z + span - 0.001,
            0,
          ),
        )
        for (const row of roadsBetween(z - 32, z + 32)) {
          if (junction(col, row) & (east | west))
            assert.ok(Math.abs(row.position - z) > span + row.half + crossingDepth)
        }
      }
    }
  }
  assert.ok(built && omitted)
})
