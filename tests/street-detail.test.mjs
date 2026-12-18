import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { refineProp } from '../src/render/refine-prop.ts'
import { platformModel, signalModel } from '../src/render/motor-models.ts'

test('street detail splits rounded edges without opening seams or changing the footprint', () => {
  const g = new T.SphereGeometry(1, 10, 6)
  const count = g.index.count
  g.computeBoundingBox()
  const initial = g.boundingBox.clone()
  refineProp(g)
  assert.ok(g.index.count > count)
  g.computeBoundingBox()
  assert.ok(g.boundingBox.equals(initial))
  const { position, normal, uv } = g.attributes
  assert.equal(position.count, normal.count)
  assert.equal(position.count, uv.count)
  const seams = new Map()
  for (let i = 0; i < position.count; i++) {
    const u = uv.getX(i)
    if (u !== 0 && u !== 1) continue
    const key = uv.getY(i)
    const point = new T.Vector3().fromBufferAttribute(position, i)
    if (seams.has(key)) assert.ok(seams.get(key).distanceTo(point) < 0.00001)
    else seams.set(key, point)
  }
  assert.ok(seams.size > 6)
  const box = new T.BoxGeometry()
  const original = box.index.array.slice()
  refineProp(box)
  assert.deepEqual(box.index.array, original)
})
test('transit guides and lamp lenses keep independent, finite texture coordinates', () => {
  for (const [mesh, id] of [
    [platformModel(false), 15],
    [platformModel(true), 15],
    [signalModel(), 22],
  ]) {
    const { label, joint, position } = mesh.attributes
    assert.equal(position.count, label.count)
    assert.ok(label.array.every(Number.isFinite))
    assert.ok(joint.array.includes(id))
    assert.ok(mesh.index.array.every((i) => i < position.count))
  }
})
