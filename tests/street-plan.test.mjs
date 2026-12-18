import test from 'node:test'
import assert from 'node:assert/strict'
import { worldgen } from '../src/core/config.ts'
import { roadsBetween, nearestRoad } from '../src/core/roads.ts'
import { bankExtent, crossingHalf, touchesChannel } from '../src/core/waterways.ts'
import {
  junction,
  dryJunction,
  bend,
  approachClearance,
  laneShape,
  validateStreets,
  localLinks,
  streetOffset,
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
} from '../src/core/street-plan.ts'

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

test('every pedestrian link retains a local road detour and both ends agree on bends', () => {
  const spacing = worldgen.roads.major_spacing
  let filtered = 0,
    diagonals = 0
  for (let x = -4 * spacing; x < 4 * spacing; x += spacing)
    for (let z = -4 * spacing; z < 4 * spacing; z += spacing) {
      const cols = roadsBetween(x, x + spacing),
        rows = roadsBetween(z, z + spacing)
      const graph = Array.from({ length: cols.length * rows.length }, () => [])
      const missing = []
      for (const [i, col] of cols.entries())
        for (const [j, row] of rows.entries()) {
          const mask = junction(col, row),
            dry = dryJunction(col, row)
          const a = i + j * cols.length
          for (const dir of [east, south]) {
            const horizontal = dir === east
            const X = horizontal ? cols[i + 1] : col,
              Z = horizontal ? row : rows[j + 1]
            if (!X || !Z) continue
            const b = a + (horizontal ? 1 : cols.length)
            const span = bend(col, row, dir)
            assert.ok(span === -bend(X, Z, horizontal ? west : north))
            if (mask & dir) {
              graph[a].push(b)
              graph[b].push(a)
            } else if (dry & dir) {
              assert.equal((horizontal ? row : col).half, worldgen.roads.minor_width / 2)
              missing.push([a, b])
              filtered++
            }
            if (!span) continue
            assert.ok(mask & dir)
            diagonals++
            const road = horizontal ? row : col
            assert.equal(road.half, worldgen.roads.minor_width / 2)
            for (const t of [0.125, 0.25, 0.5, 0.75, 0.875]) {
              const distance = t * Math.abs(span)
              const along = horizontal ? col : row
              const u = along.position + along.half + approachClearance + distance
              const { offset, inset } = laneShape(span, distance)
              const v = road.position + offset
              const at = (d) => (horizontal ? onStreet(u, v + d) : onStreet(v + d, u))
              const { offset: shift } = streetOffset(
                horizontal ? u : v,
                horizontal ? v : u,
                horizontal,
              )
              assert.ok(Math.abs(shift - offset) < 1e-6)
              for (const s of [-1, 1]) {
                assert.ok(at(s * (road.half - inset - 0.02)))
                assert.ok(!at(s * (road.half - inset + 0.02)))
              }
            }
          }
        }
      for (const [a, b] of missing) {
        const reached = new Set([a])
        for (const node of reached) for (const next of graph[node]) reached.add(next)
        assert.ok(reached.has(b))
      }
    }
  assert.ok(filtered > 0 && diagonals > 0)
})
test('street layout survives cache eviction and rejects unsafe widths and probabilities', () => {
  const snapshot = () => [...localLinks(-100, 40, 180)]
  const before = snapshot()
  for (let i = 1; i <= 45; i++) Array.from(localLinks(i * 460, -i * 590, 180))
  assert.deepEqual(snapshot(), before)
  for (const override of [
    { curb_extension: 0 },
    { curb_extension: worldgen.roads.minor_width / 2 },
    { pedestrian_link_chance: NaN },
    { angled_link_chance: 1.1 },
  ])
    assert.throws(() => validateStreets({ ...worldgen.roads, ...override }), RangeError)
})

test('the camera tour turns around pedestrian links without reversing', async () => {
  const { Tour } = await import('../src/render/tour.ts')
  const tour = new Tour()
  for (let i = 0; i < 500; i++) {
    tour.extend()
    const [prev, p, next] = tour.curve.points.slice(-3)
    const col = nearestRoad(p.x),
      row = nearestRoad(p.z)
    const direction = next.x > p.x ? east : next.x < p.x ? west : next.z > p.z ? south : north
    assert.equal(dryJunction(col, row) & ~junction(col, row) & direction, 0)
    assert.ok(prev.x !== next.x || prev.z !== next.z)
    tour.curve.points.shift()
  }
})
