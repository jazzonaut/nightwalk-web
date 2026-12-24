// Regression checks for stable shop assignments and clearance on streamed façades.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Box3, Matrix4, Scene, ShaderMaterial, Vector3 } from 'three'
import { quarters } from '../src/core/places.ts'
import { shopCode, shopBay } from '../src/core/city-life.ts'
import { shopEdition, shopStyles, streetStyle } from '../src/render/street-style.ts'
import { FacadeParts } from '../src/render/facade-parts.ts'

const box = new Box3(new Vector3(-12, 0, -6), new Vector3(12, 48, 6))
const plan = {
  streetMask: 15,
  boulevardMask: 4,
  area: 0,
  quarter: 0,
  streetBlock: 108,
  front: 2,
  service: 1,
  apartments: false,
}

test('each tenant has the original artwork and four stable alternatives across all orientations', () => {
  for (let face = 0; face < 4; face++) {
    const choices = Array.from({ length: 8 }, () => new Set())
    for (let i = 0; i < 256; i++) {
      const code = shopCode(Math.imul(i, 0x85ebca6b), face)
      for (let bay = 0; bay < 4; bay++) {
        const { tile } = shopBay(code, bay)
        const edition = shopEdition(code, bay)
        // Check the uint arithmetic used by the wall shader independently of JS signed bitwise operations.
        const key = BigInt(code)
        const expected = BigInt.asUintN(32, key ^ (key >> 13n) ^ (BigInt(bay) * 0x9e3779b1n)) % 5n
        assert.equal(edition, Number(expected))
        choices[tile].add(edition)
      }
    }
    for (const variants of choices) assert.equal(variants.size, 5)
  }
})

test('shop fronts vary by lot and quarter without depending on visit order', () => {
  const lots = Array.from({ length: 192 }, (_, seed) => ({ seed, box }))
  const signatures = new Set()
  const all = new Set()
  for (const quarter of quarters.keys()) {
    const select = (block) => streetStyle(block, { ...plan, quarter }, 2)
    const sequence = lots.map(select)
    assert.deepEqual(lots.toReversed().map(select).reverse(), sequence)
    assert.ok(new Set(sequence).size >= 3)
    signatures.add(sequence.join(','))
    for (const style of sequence) all.add(style)
  }
  assert.equal(signatures.size, quarters.length)
  assert.deepEqual(all, new Set(shopStyles))
})

test('retain specialist geometry and leave service, mural and rear elevations alone', () => {
  for (let seed = 0; seed < 64; seed++) {
    const lot = { seed, box }
    assert.equal(streetStyle(lot, plan, 1), 'original')
    assert.equal(streetStyle(lot, { ...plan, streetMask: 0 }, 2), 'original')
    for (const field of ['gallery', 'stationFace', 'indigo'])
      assert.equal(streetStyle({ ...lot, [field]: true }, plan, 2), 'original')
    if (seed % 4 === 3) assert.equal(streetStyle(lot, plan, 3), 'original')
  }
})

test('bow windows clear neon panels, balconies and the preceding upload', () => {
  const scene = new Scene(),
    parts = new FacadeParts(scene, new ShaderMaterial())
  const eye = new Vector3(0, 6, 9)
  const front = { ...plan, streetMask: 4 }
  const lot = { seed: 0, box }
  while (lot.seed < 192 && streetStyle(lot, front, 2) !== 'bow') lot.seed++
  assert.ok(lot.seed < 192)
  function place(block, street = front) {
    parts.reset(eye)
    parts.add(block, street, [])
    parts.capture()
    parts.filter({ intersects: () => true }, eye)
    return scene.children.filter((m) => m.name.startsWith('Avenue ') && m.count)
  }
  const original = place(lot)
  assert.ok(original.length)
  const panel = { angle: 0, y: 23, h: 4, x: 0, w: 4 }
  const fitted = place({ ...lot, panels: [panel] })
  assert.ok(fitted.length)
  const transform = new Matrix4()
  for (const mesh of fitted) {
    mesh.geometry.computeBoundingBox()
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, transform)
      const world = mesh.geometry.boundingBox.clone().applyMatrix4(transform)
      assert.equal(transform.elements[14], box.max.z)
      assert.ok(world.max.z > box.max.z)
      assert.ok(world.max.y < panel.y - panel.h / 2)
    }
  }
  assert.equal(place(lot, { ...front, apartments: true }).length, 0)
  assert.equal(place(lot, { ...front, streetMask: 0 }).length, 0)
})
