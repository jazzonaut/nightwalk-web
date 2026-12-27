import test from 'node:test'
import assert from 'node:assert/strict'
import { scenery, sceneryEditor, worldgen } from '../src/core/config.ts'
import { landform, groundHeight } from '../src/core/terrain.ts'
import {
  islandSurface,
  scatterIsland,
  validateIslandDetail,
  outcrop,
} from '../src/render/island-ground.ts'

test('island controls stay inside bounded placement ranges', () => {
  const settings = scenery.islands
  for (const [key, value] of Object.entries(settings)) {
    const [low, high, step] = sceneryEditor.ranges[key]
    assert.ok(low <= value && value <= high && step > 0)
    for (const bound of [low, high]) validateIslandDetail({ ...settings, [key]: bound })
  }
  for (const invalid of [
    { grass_patches_per_m2: -1 },
    { grass_patches_per_m2: Infinity },
    { lake_groves: 0 },
    { lake_groves: 1.5 },
    { lake_groves: Infinity },
    { lake_plank_width_m: 0 },
    { lake_plank_width_m: NaN },
    { shore_rock_spacing_m: 0 },
    { shore_rock_spacing_m: NaN },
    { trail_width_m: worldgen.waterways.sample_step },
  ]) {
    assert.throws(() => validateIslandDetail({ ...settings, ...invalid }), RangeError)
  }
})

test('shore stones and rooted grasses repeat after eviction without moving trees or trail lights', () => {
  function decor() {
    const land = landform(0, 1)
    const layout = () => [...land.trees, ...land.trail].map((p) => p.toArray())
    const before = layout()
    const { offset, slopes } = islandSurface(land)
    for (const lamp of land.trail)
      assert.ok(Math.abs(offset(lamp)) < scenery.islands.trail_width_m / 2)
    for (const normal of slopes.values()) assert.ok(normal.y >= 0)
    const rocks = [],
      plants = []
    scatterIsland(
      land,
      0,
      1,
      (p, ...shape) => rocks.push([...p.toArray(), ...shape]),
      (p, ...shape) => {
        assert.ok(Math.abs(groundHeight(p.x, p.z) - p.y) < 1e-5)
        plants.push([...p.toArray(), ...shape])
      },
    )
    assert.deepEqual(layout(), before)
    assert.ok(rocks.some(([x, y]) => Number.isFinite(x) && y < 0) && plants.length > 0)
    return { rocks, plants }
  }
  const first = decor()
  for (let i = 20; i < 160; i++) landform(-2, i)
  assert.deepEqual(decor(), first)
})
test('outcrops have shared vertices and unit normals', () => {
  const rock = outcrop()
  const { normal } = rock.attributes
  assert.ok(rock.index.count > normal.count)
  for (let i = 0; i < normal.count; i++)
    assert.ok(Math.abs(Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i)) - 1) < 1e-5)
})
