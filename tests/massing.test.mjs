import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { generate } from '../src/core/buildings.ts'
import { worldgen } from '../src/core/config.ts'
import { validateMassing } from '../src/core/massing.ts'
import { World } from '../src/core/world.ts'

test('new footprints preserve site order, park positions and clear paths', () => {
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
        assert.equal(site.shape, previous.shape)
        if (!site.p.y) assert.deepEqual(site, previous)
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
  const blocks = [...world.cells.values()].flatMap((c) => c.blocks)
  const base = blocks.find((b) =>
    blocks.some(
      (u) => u.id === b.id && !u.roof && u.box.min.y === b.box.max.y && u.box.max.x < b.box.max.x,
    ),
  )
  const upper = blocks.find((u) => u.id === base.id && u.box.min.y === base.box.max.y)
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
    { gallery_chance: NaN },
    { rail_gallery_chance: 1.2 },
    { gallery_chance: -0.1 },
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

test('inhabited setbacks return to their parent footprint without moving roofs', () => {
  let count = 0
  for (let i = -3; i <= 3; i++)
    for (let j = -3; j <= 3; j++) {
      const cell = generate(i, j),
        decorated = generate(i, j, true)
      assert.deepEqual(cell.sites, decorated.sites)
      for (const [k, b] of cell.blocks.entries()) {
        if (!b.gallery) continue
        count++
        const below = cell.blocks[k - 1],
          above = cell.blocks[k + 1]
        assert.equal(b.id, below.id)
        assert.equal(b.id, above.id)
        assert.equal(b.box.min.y, below.box.max.y)
        assert.equal(b.box.max.y, above.box.min.y)
        for (const axis of ['x', 'z']) {
          assert.equal(above.box.min[axis], below.box.min[axis])
          assert.equal(above.box.max[axis], below.box.max[axis])
          assert.ok(
            b.box.min[axis] >= above.box.min[axis] && b.box.max[axis] <= above.box.max[axis],
          )
        }
        assert.ok(b.box.equals(decorated.blocks[k].box))
      }
    }
  assert.ok(count > 0)
})
