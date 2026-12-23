// Indigo assignment, shell generation and interaction with the original parcel.
import { readFileSync } from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { generate } from '../src/core/buildings.ts'
import { frontage } from '../src/core/frontage.ts'
import { validateIndigo, assignIndigo } from '../src/core/indigo-tower.ts'
import { scenery, worldgen, validateIndigoFinishes } from '../src/core/config.ts'
import { indigoGeometry, podiumHeight } from '../src/render/models/indigo-tower.ts'

const address = '-4/5/r2/-240/320/0'
function reference(decorated = false) {
  return generate(-4, 5, decorated).blocks.filter((b) => b.id === address)
}

test('the West Gardens study comes from the fitted plan, with or without decorations', () => {
  const tower = reference(),
    detailed = reference(true)
  assert.equal(tower.length, 4)
  assert.deepEqual(
    tower.map((b) => b.indigo),
    detailed.map((b) => b.indigo),
  )
  const plan = tower[0].indigo
  assert.equal(plan.top, 211.25)
  assert.equal(plan.salonFace, 3)
  assert.ok(frontage(tower[0]).boulevardMask & (1 << plan.salonFace))
  assert.ok(tower.every((b) => b.indigo === plan))
  const before = generate(-4, 5, true)
  const chance = worldgen.indigo_tower.chance
  try {
    worldgen.indigo_tower.chance = 0
    const off = generate(-4, 5, true)
    assert.equal(
      off.blocks.some((b) => b.indigo),
      false,
    )
    assert.deepEqual(before.sites, off.sites)
    const shape = (cell) => cell.blocks.map(({ id, box, seed }) => ({ id, box, seed }))
    assert.deepEqual(shape(before), shape(off))
  } finally {
    worldgen.indigo_tower.chance = chance
  }
})

test('reserved walls, rooftop rooms and returning upper wings retain their own architecture', () => {
  for (const option of [{ stationFace: 1 }, { gallery: true }, { roof: true }]) {
    const blocks = reference()
    for (const b of blocks) delete b.indigo
    Object.assign(blocks[1], option)
    assignIndigo(blocks, 0)
    assert.ok(blocks.every((b) => !b.indigo))
  }
})

test('Indigo meshes reproduce fitted heights, including an off-centre tower, with stable finite buffers', () => {
  const variants = new Set()
  for (const tower of [reference(), generate(-1, 1).blocks.filter((b) => b.indigo)]) {
    assert.ok(tower.length)
    variants.add(tower[0].indigo.seed)
    for (const [i, block] of tower.entries())
      for (const near of [false, true]) {
        const build = () => indigoGeometry(block, tower[i + 1], near)
        const geometry = build()
        const other = build()
        for (const [name, attr] of Object.entries(geometry.attributes)) {
          assert.ok(attr.array.every(Number.isFinite))
          assert.deepEqual(attr.array, other.attributes[name].array)
        }
        assert.ok(geometry.index.array.every((v) => v < geometry.attributes.position.count))
        geometry.computeBoundingBox()
        const { min, max } = geometry.boundingBox
        const soffit = near && !block.box.min.y ? 0.72 : 0
        assert.ok(min.y >= (block.box.min.y || podiumHeight) - soffit - 0.001)
        assert.ok(max.y <= block.box.max.y + (near ? 3 : 0) + 0.001)
        if (!near) assert.ok(Math.abs(max.y - block.box.max.y) < 0.001)
      }
  }
  assert.equal(variants.size, 2)
})

test('Blender modules have a single primitive with complete surface channels', () => {
  for (const name of ['salon', 'sash', 'myrtle']) {
    const bytes = readFileSync(new URL(`../src/render/models/indigo-${name}.glb`, import.meta.url))
    assert.equal(bytes.toString('ascii', 0, 4), 'glTF')
    const asset = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)))
    assert.equal(asset.meshes.length, 1)
    const { primitives } = asset.meshes[0]
    assert.equal(primitives.length, 1)
    const { attributes } = primitives[0]
    const positions = asset.accessors[attributes.POSITION]
    for (const channel of ['NORMAL', 'COLOR_0', 'TEXCOORD_0', 'TEXCOORD_1'])
      assert.equal(asset.accessors[attributes[channel]].count, positions.count)
    if (name === 'salon') assert.ok(positions.min[2] < -1)
  }
})

test('salon and garden mounts follow the fitted tiers without changing fallback geometry', () => {
  const tower = reference()
  let trees = 0
  for (const [i, block] of tower.entries()) {
    const sockets = { trees: [], sashes: [] }
    for (const near of [false, true]) {
      const build = (mounts) => indigoGeometry(block, tower[i + 1], near, mounts)
      const geometry = build(sockets)
      assert.deepEqual(geometry.attributes.position.array, build().attributes.position.array)
      const finish = geometry.attributes.finish
      const lane = near ? 64 : 32
      const fallback = finish.array.some((v, j) => j % 4 === 2 && Math.abs(v - lane) < 10)
      assert.equal(fallback, near ? sockets.trees.length > 0 : !!sockets.salon)
    }
    assert.ok(sockets.sashes.length)
    if (sockets.salon) assert.equal(sockets.salon.elements[13], block.box.min.y || podiumHeight)
    for (const tree of sockets.trees) assert.equal(tree.elements[13], block.box.max.y + 0.4)
    trees += sockets.trees.length
  }
  assert.ok(trees > 0)
})

test('Indigo rejects invalid probabilities, tier counts and unsafe finishes', () => {
  for (const overrides of [
    { chance: -0.1 },
    { chance: 1.04 },
    { minimum_span_m: 0 },
    { minimum_tiers: 1.2 },
    { minimum_height_m: Infinity },
  ]) {
    assert.throws(() => validateIndigo({ ...worldgen.indigo_tower, ...overrides }), RangeError)
  }
  for (const overrides of [
    { corner_radius_m: 0 },
    { lantern_height_m: Infinity },
    { module_fade_seconds: 0 },
    { stone_brightness: NaN },
    { salon_spill: 3.01 },
    { glazes: [] },
    { glazes: ['blue'] },
  ])
    assert.throws(
      () => validateIndigoFinishes({ ...scenery.indigo_tower, ...overrides }),
      RangeError,
    )
})
