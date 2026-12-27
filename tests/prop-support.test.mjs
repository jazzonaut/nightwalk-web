// Check the actual contact vertices of the imported props on hills and crests.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { BufferGeometry, Float32BufferAttribute, Matrix4, Vector3 } from 'three'
import { scenery, modelEffects } from '../src/core/config.ts'
import { sidewalkTop } from '../src/core/crosswalks.ts'
import { streetElevation } from '../src/core/street-elevation.ts'
import { addStreetHardware } from '../src/render/models/street-hardware.ts'
import { propBase, standOnSlab, restOnPaving } from '../src/render/prop-support.ts'

function model(name) {
  const bytes = readFileSync(new URL('../src/render/models/' + name + '.glb', import.meta.url))
  const length = bytes.readUInt32LE(12)
  const asset = JSON.parse(bytes.toString('utf8', 20, 20 + length))
  const pos = asset.accessors[asset.meshes[0].primitives[0].attributes.POSITION]
  assert.equal(pos.componentType, 5126)
  const view = asset.bufferViews[pos.bufferView]
  const offset = 28 + length + (view.byteOffset ?? 0) + (pos.byteOffset ?? 0)
  const vertices = []
  for (let i = 0; i < pos.count; i++)
    for (let axis = 0; axis < 3; axis++) {
      const raw = bytes.readFloatLE(offset + i * (view.byteStride ?? 12) + axis * 4)
      vertices.push((raw - (axis === 1 ? pos.min[1] : 0)) * modelEffects.glb_to_effect_space[name])
    }
  const geometry = new BufferGeometry().setAttribute(
    'position',
    new Float32BufferAttribute(vertices, 3),
  )
  geometry.computeBoundingBox()
  return geometry
}

test('street fittings stay inside the reserved mesh and leave feet and rain coverage unchanged', () => {
  for (const name of ['shelter', 'vending', 'bin', 'cabinet', 'kiosk']) {
    const g = model(name)
    const count = g.attributes.position.count
    // Only positions are decoded by this fixture. Supply the other GLB streams for merging.
    g.setAttribute('normal', new Float32BufferAttribute(new Float32Array(count * 3), 3))
    g.setAttribute('uv', new Float32BufferAttribute(new Float32Array(count * 2), 2))
    g.setIndex([0, 1, 2])
    const detailed = addStreetHardware(name, g)
    assert.ok(detailed.attributes.position.count > count, name)
    assert.ok(g.boundingBox.equals(detailed.boundingBox), name + ' exceeds the model bounds')
    assert.ok(propBase(g).equals(propBase(detailed)), name + ' changed bearing area')
    assert.ok(
      detailed.attributes.uv.array.every((v) => v >= 0 && v <= 1),
      name,
    )
  }
})

test('pavement props clear uphill paving and touch either the footing or the street', () => {
  const point = new Vector3()
  for (const name of ['vending', 'shelter', 'bin', 'kiosk', 'cabinet', 'sacks', 'parcels']) {
    const geometry = model(name)
    const position = geometry.attributes.position
    const base = propBase(geometry)
    const loose = name === 'parcels' || name === 'sacks'
    for (const [x, z] of [
      [-510, 127],
      [320, 344],
      [-197, -345],
      [192, 364],
      [0, 0],
      [354, 350],
    ]) {
      for (const yaw of [0, Math.PI / 2, Math.PI - 0.12]) {
        const scale = scenery.model_scale[name] / modelEffects.glb_to_effect_space[name]
        const m = new Matrix4().makeRotationY(yaw).setPosition(x, sidewalkTop, z)
        if (loose) restOnPaving(m, geometry, scale)
        else standOnSlab(m, base, scale)
        assert.ok(Math.abs(m.determinant() - 1) < 1e-6)
        let contact = Infinity
        for (let i = 0; i < position.count; i++) {
          point.fromBufferAttribute(position, i).multiplyScalar(scale).applyMatrix4(m)
          const clearance =
            point.y + streetElevation(x, z) - sidewalkTop - streetElevation(point.x, point.z)
          assert.ok(clearance >= -1e-5, name + ' crossed the street surface')
          contact = Math.min(contact, loose ? clearance : point.y - m.elements[13])
        }
        assert.ok(Math.abs(contact) < 1e-5, name + ' is unsupported')
      }
    }
  }
})
