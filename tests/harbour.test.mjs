import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  ferryRoute,
  sailing,
  berth,
  pierLanding,
  passengerDeck,
  freightDeck,
  pierOffset,
  pierHalfWidth,
} from '../src/render/harbour.ts'
import { ferryModel, finishId } from '../src/render/ferry-model.ts'
import { banksAt, waterY } from '../src/core/waterways.ts'
import { landform } from '../src/core/terrain.ts'
import { sidewalkTop } from '../src/core/crosswalks.ts'
import { scenery, validateVisualSettings } from '../src/core/config.ts'

test('Night Line hull and fittings fit the berth and have complete shader attributes', () => {
  for (const cargo of [true, false]) {
    const { main, fittings } = ferryModel(cargo)
    const kinds = new Set(Object.values(finishId))
    for (const mesh of [main, fittings]) {
      const count = mesh.attributes.position.count
      assert.ok(count > 0 && count % 3 === 0)
      for (const name of ['position', 'normal', 'color', 'uv', 'kind']) {
        const attribute = mesh.attributes[name]
        assert.equal(attribute.count, count)
        assert.ok(attribute.array.every(Number.isFinite))
      }
      for (const id of mesh.attributes.kind.array) assert.ok(kinds.has(id))
      mesh.computeBoundingBox()
      const { min, max } = mesh.boundingBox
      // The inner edge of the pontoon sits 2.30 m from the crossing axis.
      const clearance = pierOffset - pierHalfWidth - 0.04
      assert.ok(min.x > -clearance && max.x < clearance)
      assert.ok(min.z > -berth + 2 && max.z < berth - 2)
      mesh.dispose()
    }
    const route = ferryRoute(0, cargo ? -2 : 0)
    for (let i = 0; i < 160; i++) {
      const p = sailing(route, i * 0.1)
      assert.ok(main.boundingBox.min.y + p.y < waterY)
      assert.ok(p.y + (cargo ? freightDeck : passengerDeck) > waterY)
      assert.ok(Math.abs(main.boundingBox.max.z - p.length / 2) < 1e-5)
    }
    assert.ok(main.attributes.position.count < fittings.attributes.position.count)
  }
})

test('Night Line eases out of the berth and the wake follows actual travel speed', () => {
  const route = ferryRoute(0, 0)
  const cycle = scenery.blocks.ferry_seconds
  const start = sailing(route, 0),
    middle = sailing(route, cycle / 4),
    back = sailing(route, cycle * 0.75)
  assert.equal(start.z, sailing(route, 10).z)
  assert.ok(middle.velocityMps < -4 && middle.velocityMps > -4.5)
  assert.equal(back.velocityMps, -middle.velocityMps)
  assert.ok(Math.abs(middle.speed) < 1)
  const dt = 0.01
  const measured = (sailing(route, cycle / 4 + dt).z - sailing(route, cycle / 4 - dt).z) / (2 * dt)
  assert.ok(Math.abs(measured - middle.velocityMps) < 1e-5)
})
test('river services stay clear of islands, banks and confluences across signed chunks', () => {
  let services = 0
  for (let id = -8; id <= 8; id++) {
    for (let n = -15; n <= 15; n++) {
      const r = ferryRoute(id, n)
      if (!r) continue
      services++
      assert.equal(Math.abs(id % 4), 0)
      assert.ok(landform(id, n).hill.isEmpty())
      for (const dx of [-2.2, 0, 2.2]) {
        const { low, high } = banksAt(id, r.x + dx)
        assert.ok(high < banksAt(id + 1, r.x + dx).low)
        assert.ok(r.low + berth - 8.4 > low && r.high - berth + 8.4 < high)
      }
      for (const low of [false, true]) {
        const dock = pierLanding(r, low)
        assert.equal(dock.top(0), sidewalkTop + 0.04)
        assert.ok(dock.rampStart < dock.rampEnd && dock.rampEnd < dock.gate)
        assert.ok(dock.gate > 6.5 && dock.gate < 12.2)
        assert.equal(dock.top(dock.gate), waterY + (r.cargo ? freightDeck : passengerDeck))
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
  assert.equal(ferryRoute(0, 0).cargo, false)
  assert.equal(ferryRoute(0, -2).cargo, true)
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
