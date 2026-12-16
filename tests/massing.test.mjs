import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { generate } from '../src/core/buildings.ts'
import { worldgen } from '../src/core/config.ts'
import { validateMassing } from '../src/core/massing.ts'
import { World } from '../src/core/world.ts'

test('new footprints preserve site order, beacon positions and all existing clear beam paths', () => {
  let courts = 0,
    steps = 0,
    slim = 0,
    thinBothWays = 0,
    oldThinBothWays = 0,
    oldSlim = 0
  const heights = []
  for (let i = -8; i <= 8; i++)
    for (let j = -8; j <= 8; j++) {
      const original = generate(i, j, false, false),
        city = generate(i, j)
      assert.deepEqual(
        city.sites.map((s) => s.id),
        original.sites.map((s) => s.id),
      )
      for (const [index, site] of city.sites.entries()) {
        const previous = original.sites[index]
        assert.equal(site.frequency, previous.frequency)
        assert.equal(site.shape, previous.shape)
        if (site.frequency >= 0 || !site.p.y) assert.deepEqual(site, previous)
        if (!site.p.y) continue
        const old = original.blocks.filter((b) => b.id === site.id)
        const current = city.blocks.filter((b) => b.id === site.id)
        const top = current.at(-1).box
        assert.deepEqual(site.p, top.getCenter(new Vector3()).setY(top.max.y))
        const short = ({ min, max }) => Math.min(max.x - min.x, max.z - min.z)
        heights.push(site.p.y)
        const long = ({ min, max }) => Math.max(max.x - min.x, max.z - min.z)
        thinBothWays += Number(site.p.y > long(current[0].box) * 12)
        oldThinBothWays += Number(previous.p.y > long(old[0].box) * 12)
        oldSlim += Number(previous.p.y > short(old[0].box) * 12)
        slim += Number(site.p.y > short(current[0].box) * 12)
        if (!current[0].box.min.equals(old[0].box.min) || short(current[0].box) < short(old[0].box))
          courts++
        if (current.length > old.length) steps++
        let y = 0
        for (const { box, seed } of current) {
          assert.equal(seed, old[0].seed)
          assert.equal(box.min.y, y)
          assert.ok(box.max.y > y && short(box) > 0)
          // If no new volume extends past the former solids, a clear ray stays clear.
          assert.ok(
            old.some((b) => b.box.clone().expandByScalar(0.001).containsBox(box)),
            site.id + ' extends outside original envelope',
          )
          y = box.max.y
        }
      }
    }
  assert.ok(courts > 0 && steps > 0)
  // A slab can look narrow end-on. Bound that population separately
  // from towers that also look thin across their broadest elevation.
  assert.ok(slim < oldSlim / 2)
  assert.ok(thinBothWays < oldThinBothWays / 8)
  const median = heights.sort((a, b) => a - b)[Math.floor(heights.length / 2)]
  assert.ok(
    Math.abs(median - worldgen.buildings.massing.highrise_height) <= worldgen.facades.floor_height,
  )
})
test('an offset terrace is solid locally and after cell eviction', () => {
  const world = new World()
  world.update(new Vector3())
  const cell = world.cells.get('1,1')
  const [base, upper] = cell.blocks
  assert.equal(base.id, upper.id)
  const x = (base.box.max.x + upper.box.max.x) / 2
  assert.ok(x > upper.box.max.x)
  const eye = new Vector3(x, base.box.max.y + 1, base.box.getCenter(new Vector3()).z)
  const down = new Vector3(0, -1, 0)
  assert.equal(world.hit(eye, down, 3).y, base.box.max.y)
  world.update(new Vector3(2000, 0, 2000))
  assert.equal(world.hit(eye, down, 3).y, base.box.max.y)
})
test('reject invalid podium and setback dimensions', () => {
  for (const change of [
    { podium_floors: 0 },
    { podium_floors: 3.5 },
    { highrise_height: 0 },
    { highrise_height: Infinity },
    { highrise_height: worldgen.buildings.massing.slab_max_height + 1 },
    { slab_min_aspect: 1 },
    { slab_max_height: 0 },
    { slab_max_height: Infinity },
    { tower_ratio: NaN },
    { tower_min_span: 2 },
    { terrace_fraction: 0.6 },
    { court_fraction: -0.1 },
  ]) {
    assert.throws(() => validateMassing({ ...worldgen.buildings.massing, ...change }), RangeError)
  }
})
