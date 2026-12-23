// The glass and ceiling fittings must stay on the planned openings as the city streams.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { courtKit, courtsNear, teaBays, terraceLevels } from '../src/core/sky-courts.ts'
import { rowLintels, rowApartments, shopReturn } from '../src/render/models/lantern-row.ts'
import { Metalwork } from '../src/render/metalwork.ts'

test('Lantern Row and Tea Crescent castings face outward in pairs on the six shop bays', () => {
  for (const [x, z] of [
    [0, 402.5],
    [-320, 77.5],
    [640, -402.5],
    [-640, 80],
  ]) {
    const c = courtsNear(x, z, 1)[0]
    const mounts = rowLintels(c)
    assert.equal(mounts.length, c.middle ? 12 : 2 * teaBays(c))
    for (const m of mounts) {
      const a = m.elements
      assert.ok(a.every(Number.isFinite) && m.determinant() > 0)
      assert.equal(a[8], -1)
      const wall = c.contacts.find(
        (p) => ['shops', 'teaHouse'].includes(p.role) && p.box.min.z < a[14] && p.box.max.z > a[14],
      )
      assert.ok(wall)
      assert.ok(a[12] < wall.box.min.x && a[12] > wall.box.min.x - 0.2)
      assert.ok(a[13] >= wall.box.min.y && a[13] + 0.47 <= wall.box.max.y)
    }
  }
})

test('apartment room grids stop at every slab and the shop wall is glazed', () => {
  const court = courtsNear(0, 402.5, 1)[0]
  const m = new Metalwork()
  for (const {
    role,
    box: { min, max },
  } of court.contacts) {
    const centre = [
      (max.x + min.x) / 2 - court.x,
      (max.y + min.y) / 2,
      (max.z + min.z) / 2 - court.z,
    ]
    const size = [max.x - min.x, max.y - min.y, max.z - min.z]
    if (role === 'block' || role === 'arcade') rowApartments(m, court, centre, size)
    if (role === 'shops') shopReturn(m, centre, size)
  }
  const geometry = m.build()
  const { position, paint, pivot } = geometry.attributes
  const slabs = terraceLevels(court)
  let glazed = 0,
    homes = 0
  for (let i = 0; i < position.count; i++) {
    if (paint.getW(i) === 60) glazed++
    if (paint.getW(i) !== 59) continue
    homes++
    const pitch = pivot.getY(i),
      base = pivot.getX(i)
    // The market occupies one taller storey between the two terrace slabs.
    const marketHeight = courtKit.marketTerraceRise + 0.18 - 1.04
    if (Math.abs(base - court.market + 0.18) < 0.001)
      assert.ok(Math.abs(pitch - marketHeight) < 0.001)
    else assert.ok(pitch > 2 && pitch < 5)
    const y = position.getY(i)
    assert.ok(Math.abs((y - base) / pitch - Math.round((y - base) / pitch)) < 1e-4)
    for (const { top } of slabs) assert.ok(y <= top - 1.04 + 0.001 || base >= top - 0.001)
  }
  assert.ok(glazed > 0 && homes > 0)
  geometry.dispose()
})

test('Blender castings preserve the distinct enamel, metal and opal surfaces', () => {
  for (const file of ['palmette', 'opal-drop']) {
    const bytes = readFileSync(new URL('../src/render/models/' + file + '.glb', import.meta.url))
    const length = bytes.readUInt32LE(12)
    const asset = JSON.parse(bytes.toString('utf8', 20, 20 + length))
    const { primitives } = asset.meshes[0]
    assert.equal(primitives.length, 1)
    const { attributes } = primitives[0]
    const uv = asset.accessors[attributes.TEXCOORD_1]
    assert.equal(uv.componentType, 5126)
    assert.equal(asset.accessors[attributes.COLOR_0].count, uv.count)
    const view = asset.bufferViews[uv.bufferView]
    const offset = 28 + length + (view.byteOffset ?? 0) + (uv.byteOffset ?? 0)
    const finishes = new Set()
    let luminous = 0
    for (let i = 0; i < uv.count; i++) {
      const index = offset + i * (view.byteStride ?? 8)
      finishes.add(bytes.readFloatLE(index))
      if (bytes.readFloatLE(index + 4) > 0) luminous++
    }
    assert.ok(finishes.size >= 3)
    assert.ok(luminous > 0 && luminous < uv.count * 0.6)
  }
})
