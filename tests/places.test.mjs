import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { worldgen, scenery, sceneryEditor, validateVisualSettings } from '../src/core/config.ts'
import {
  riverSites,
  monuments,
  validatePlaces,
  quarter,
  quarters,
  publicSpace,
  spaces,
  crowns,
  skylineStyle,
} from '../src/core/places.ts'
import { riverModel } from '../src/render/river-models.ts'
import { fountainOffset, furnitureAxis } from '../src/core/public-spaces.ts'
import { courtModel } from '../src/render/public-spaces.ts'
import { World } from '../src/core/world.ts'
import { marketLot } from '../src/core/viaduct.ts'
import { civicPlots, landmarks } from '../src/render/hierarchy.ts'

test('each fountain shares one grade anchor from its footing to its spouts', () => {
  const { position, pivot } = courtModel(spaces.indexOf('Cascade fountain')).attributes
  const bowls = new Set()
  for (let i = 0; i < position.count; i++) {
    const x = pivot.getX(i),
      z = pivot.getY(i)
    assert.equal(Math.abs(x), Math.fround(furnitureAxis))
    assert.equal(Math.abs(z), Math.fround(fountainOffset))
    assert.ok(Math.hypot(position.getX(i) - x, position.getZ(i) - z) < 2)
    bowls.add(x + ',' + z)
  }
  assert.equal(bowls.size, 4)
})

test('winter foliage coordinates remain separate from fountain anchors', () => {
  const { pivot } = courtModel(spaces.indexOf('Winter garden')).attributes
  assert.ok(pivot.array.some((value) => value !== 0))
  assert.ok(pivot.array.every((value) => Math.abs(value) <= 1))
})

test('river landmarks survive eviction and separate consecutive island sites', () => {
  const sites = riverSites(0, 0, 3100)
  assert.deepEqual(
    sites
      .filter((s) => Math.abs(s.z) < 300 && s.x >= -400 && s.x <= 2000)
      .map((s) => [s.x, monuments[s.kind]]),
    [
      [560, 'Tidewheel'],
      [1200, 'Meridian Observatory'],
      [1680, 'Floodlight Stadium'],
      [2000, 'Glasswater Twins'],
    ],
  )
  assert.equal(new Set(sites.map((s) => s.kind)).size, monuments.length)
  for (const site of sites) {
    assert.ok(site.y > 0)
    for (const other of sites)
      if (site !== other) {
        const d = Math.hypot(site.x - other.x, site.z - other.z)
        assert.ok(d >= 2 * worldgen.roads.major_spacing)
        if (site.kind === other.kind)
          assert.ok(d > worldgen.roads.major_spacing * worldgen.places.spans_per_region)
      }
  }
  riverSites(-9700, -6300, 1900)
  assert.deepEqual(riverSites(0, 0, 3100), sites)
  for (const x of [-65, -64, -1, 0, 63, 64]) {
    const near = riverSites(x, 0, 512)
    assert.deepEqual(
      near,
      sites.filter((s) => Math.abs(s.x - x) <= 512 && Math.abs(s.z) <= 512),
    )
  }
})
test('crane yards stay near rail or industrial activity', () => {
  let count = 0
  for (let x = -1200; x <= 1200; x += 32)
    for (let z = -1200; z <= 1200; z += 32) {
      if (spaces[publicSpace(x, z, false)] !== 'Crane yard') continue
      count++
      assert.ok(['Foundry', 'Northline Central'].includes(quarters[quarter(x, z)]))
    }
  assert.ok(count > 0)
})
test('all designs have valid indexed geometry and civic furniture stays inside the pavement', () => {
  for (const [names, build] of [
    [monuments, riverModel],
    [spaces, courtModel],
  ]) {
    for (const [kind, name] of names.entries()) {
      if (name === 'Compass plaza') continue // existing instanced arcade
      const g = build(kind)
      assert.ok(g.index.count > 0 && g.index.count % 3 === 0)
      assert.ok(g.index.array.every((i) => i < g.attributes.position.count))
      for (const attr of Object.values(g.attributes)) {
        assert.equal(attr.count, g.attributes.position.count)
        assert.ok(attr.array.every(Number.isFinite), name)
      }
      g.computeBoundingBox()
      const { min, max } = g.boundingBox
      const radius =
        names === spaces
          ? worldgen.buildings.square_min_span / 2 - worldgen.roads.sidewalk_width
          : worldgen.chunks.size
      assert.ok(Math.max(-min.x, max.x, -min.z, max.z) < radius, name)
      if (name === 'Tidewheel') {
        const { pivot } = g.attributes
        const cabins = new Set()
        for (let i = 0; i < pivot.count; i++)
          if (
            Math.hypot(pivot.getX(i), pivot.getY(i)) < 31 &&
            Math.hypot(pivot.getX(i), pivot.getY(i)) > 29
          )
            cabins.add(pivot.getX(i) + ',' + pivot.getY(i))
        assert.equal(cabins.size, 24)
      }
    }
  }
})
test('default preview catalog represents all designs at actual seeded sites', () => {
  const views = sceneryEditor.landmarks
  assert.deepEqual(Object.keys(views).sort(), [...monuments, ...spaces, ...crowns].sort())
  const w = new World(),
    seen = new Set()
  for (const name of Object.keys(views)) {
    const [x, y, z, yaw, pitch] = views[name]
    const eye = new Vector3(x, y, z)
    const candidates = []
    if (monuments.includes(name)) {
      for (const site of riverSites(x, z, 230))
        if (monuments[site.kind] === name) candidates.push(new Vector3(site.x, site.y + 36, site.z))
    } else {
      w.update(eye)
      for (const cell of w.cells.values()) {
        for (const plot of civicPlots(cell)) {
          const [a, b, c, d] = plot,
            u = (a + c) / 2,
            v = (b + d) / 2
          if (spaces[cell.civicSpaces.get(plot) ?? publicSpace(u, v, marketLot(...plot))] === name)
            candidates.push(new Vector3(u, 2, v))
        }
      }
      for (const [block] of landmarks(w.cells)) {
        const center = block.box.getCenter(new Vector3())
        const q = quarter(center.x, center.z)
        seen.add(q)
        if (block.seed % 4 && crowns[skylineStyle(block.seed, q)] === name)
          candidates.push(center.setY(block.box.max.y + 8))
      }
    }
    const direction = new Vector3(
      -Math.sin(yaw) * Math.cos(pitch),
      Math.sin(pitch),
      -Math.cos(yaw) * Math.cos(pitch),
    )
    assert.ok(
      candidates.some((p) => p.distanceTo(eye) < 150 && p.sub(eye).angleTo(direction) < 0.56),
      name,
    )
  }
  assert.equal(seen.size, quarters.length)
})
test('invalid regional settings and optical controls fail early', () => {
  for (const bad of [
    { waterfront_fraction: 1.1 },
    { station_fraction: -1 },
    { promenade_fraction: NaN },
    { quarter_m: NaN },
    { quarter_m: 0 },
    { spans_per_region: 0 },
    { spans_per_region: 3.5 },
    { spans_per_region: Infinity },
  ]) {
    assert.throws(() => validatePlaces({ ...worldgen.places, ...bad }), RangeError)
  }
  for (const bad of [
    { crown_span_fraction: 0 },
    { wheel_period_s: 0 },
    { quarter_colors: [] },
    { quarter_colors: Array(8).fill('bad') },
  ]) {
    assert.throws(
      () => validateVisualSettings(undefined, undefined, undefined, { ...scenery.blocks, ...bad }),
      RangeError,
    )
  }
})
