import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { Batch } from '../src/render/batch.ts'
import { CameraVolumes, StaticInstances } from '../src/render/visibility.ts'

test('reflected-only objects return to the same slots with their colors and fade ranges', () => {
  const front = new T.PerspectiveCamera(),
    rear = front.clone()
  rear.rotation.y = Math.PI
  const batch = new Batch(new T.Scene(), new T.BoxGeometry(), 1, 3)
  const spec = new T.InstancedBufferAttribute(new Float32Array([1, 10, 2, 10, 3, 4]), 2)
  const instances = new StaticInstances(batch, spec)
  const view = new CameraVolumes()
  const scale = new T.Vector3(1, 1, 1)
  // The second box crosses the far fade boundary. The third is entirely beyond it.
  batch.put(new T.Vector3(0, 0, 5), scale, new T.Color(1, 0, 0))
  batch.put(new T.Vector3(0, 0, -10.25), scale, new T.Color(0, 1, 0))
  batch.put(new T.Vector3(0, 0, -6), scale, new T.Color(0, 0, 1))
  instances.capture()
  view.update(front)
  instances.filter(view, front.position)
  assert.equal(batch.count, 1)
  assert.equal(spec.getX(0), 2)
  assert.equal(batch.instanceColor.getY(0), 1)
  const version = batch.instanceMatrix.version
  instances.filter(view, front.position)
  assert.equal(batch.instanceMatrix.version, version)
  view.update(front, rear)
  instances.filter(view, front.position)
  assert.equal(batch.count, 2)
  assert.equal(spec.getX(0), 1)
  assert.equal(spec.getX(1), 2)
  assert.equal(batch.instanceColor.getX(0), 1)
  assert.equal(batch.instanceMatrix.array[14], 5)
  view.update(front)
  instances.filter(view, front.position)
  assert.equal(batch.count, 1)
  assert.equal(batch.instanceMatrix.array[14], -10.25)
})

test('an empty chunk and a replacement chunk invalidate the compacted set', () => {
  const batch = new Batch(new T.Scene(), new T.BoxGeometry(), 1, 2)
  const instances = new StaticInstances(batch),
    view = new CameraVolumes(),
    camera = new T.PerspectiveCamera()
  view.update(camera)
  for (const z of [-5, null, -9]) {
    batch.count = 0
    if (z !== null) batch.put(new T.Vector3(0, 0, z), new T.Vector3(1, 1, 1), new T.Color())
    instances.capture()
    instances.filter(view, camera.position)
    assert.equal(batch.visible, z !== null)
    if (batch.visible) assert.equal(batch.instanceMatrix.array[14], z)
  }
})
