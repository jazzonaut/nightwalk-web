import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Box3, Vector3 } from 'three'
import { frontage } from '../src/core/frontage.ts'
import { relief, addFacadeRelief } from '../src/render/relief.ts'
import { bankExtent } from '../src/core/waterways.ts'
import { generate } from '../src/core/buildings.ts'
import { scenery, worldgen } from '../src/core/config.ts'

const palette = addFacadeRelief()
test('a waterfront parcel protects the full bend from wall plant', () => {
  const z =
    bankExtent(0, 76, 84).high + worldgen.waterways.quay_width + worldgen.roads.sidewalk_width
  const ground = { seed: 4, box: new Box3(new Vector3(76, 0, z), new Vector3(84, 80, z + 14)) }
  const plan = frontage(ground)
  assert.ok(plan.streetMask & (1 << 3))
  assert.notEqual(plan.service, 3)
})
function surfaces(block, plan) {
  const vents = [],
    parts = []
  relief(
    block,
    (x, y, z, w, h, d, color, fine, kind) => {
      if (kind === 5 || kind === 6 || kind === 7) parts.push({ x, y, z, w, d, kind })
    },
    palette,
    vents,
    plan,
  )
  assert.equal(vents.length, parts.filter((p) => p.kind === 5).length)
  return parts
}
test('the wider street takes precedence at a corner and the service riser avoids both streets', () => {
  const block = { seed: 1, box: new Box3(new Vector3(14.5, 0, 19), new Vector3(39, 64, 39)) }
  const plan = frontage(block)
  assert.equal(plan.front, 1)
  assert.equal(plan.streetMask, 0b0111)
  assert.equal(plan.service, 3)
})
test('commercial equipment and home balconies stay in separate vertical bays across signed chunks', () => {
  const seen = new Set()
  let stacks = 0
  for (let i = -2; i <= 2; i++)
    for (let j = -2; j <= 2; j++) {
      const { blocks } = generate(i, j, true)
      let plan
      for (const block of blocks) {
        if (block.roof) continue
        if (block.box.min.y === 0) plan = frontage(block)
        const { min, max } = block.box
        assert.notEqual(plan.front, plan.service)
        if (plan.service !== -1) assert.equal(plan.streetMask & (1 << plan.service), 0)
        const runs = new Map()
        for (const part of surfaces(block, plan)) {
          const { x, y, z, kind } = part
          const face = x > max.x ? 0 : x < min.x ? 1 : z > max.z ? 2 : z < min.z ? 3 : -1
          assert.notEqual(face, -1)
          assert.equal(face, kind === 7 ? plan.front : plan.service)
          assert.equal(plan.apartments, kind !== 5)
          seen.add(kind)
          const last = runs.get(kind)
          if (last) {
            stacks++
            assert.equal(last.x, x)
            assert.equal(last.z, z)
            const interval =
              kind === 7
                ? scenery.facades.balcony_interval_floors
                : kind === 5
                  ? scenery.facades.vent_interval_floors
                  : 1
            const steps = (y - last.y) / (worldgen.facades.floor_height * interval)
            assert.ok(
              Math.round(steps) >= 1 && Math.abs(steps - Math.round(steps)) < 1e-6,
              JSON.stringify({ steps, last, part }),
            )
          }
          runs.set(kind, part)
        }
      }
    }
  assert.deepEqual(seen, new Set([5, 6, 7]))
  assert.ok(stacks > 100)
})
test('invalid spacing cannot stall the facade generator', () => {
  const block = { seed: 1, box: new Box3(new Vector3(14.5, 0, 19), new Vector3(39, 64, 39)) }
  const settings = scenery.facades
  const original = settings.vent_interval_floors
  try {
    for (const invalid of [0, -1, NaN, 1.5]) {
      settings.vent_interval_floors = invalid
      assert.throws(() => surfaces(block, { ...frontage(block), apartments: false }), RangeError)
    }
  } finally {
    settings.vent_interval_floors = original
  }
})

test('street blocks keep one quarter across streaming cells and reserve marquees for public roads', () => {
  const districts = new Map()
  const cells = new Map()
  let avenues = 0
  for (let i = -3; i <= 3; i++)
    for (let j = -3; j <= 3; j++) {
      for (const b of generate(i, j).blocks) {
        if (b.box.min.y !== 0) continue
        const { quarter, streetBlock, streetMask, boulevardMask, service } = frontage(b)
        if (districts.has(streetBlock)) assert.equal(districts.get(streetBlock), quarter)
        districts.set(streetBlock, quarter)
        if (!cells.has(streetBlock)) cells.set(streetBlock, new Set())
        cells.get(streetBlock).add(i + ',' + j)
        assert.equal(boulevardMask & ~streetMask, 0)
        if (service >= 0) assert.equal((boulevardMask >> service) & 1, 0)
        if (boulevardMask) avenues++
      }
    }
  assert.ok(avenues > 0)
  assert.ok([...cells.values()].some((set) => set.size > 1))
  assert.ok(new Set(districts.values()).size > 1)
})
