import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { Batch, captureRun } from '../src/render/batch.ts'
import { CameraVolumes, StaticInstances } from '../src/render/visibility.ts'
import { StaticSections } from '../src/render/static-sections.ts'

test('translated court sections keep mirror-only pages and merge contiguous runs after a turn', () => {
  const geometry = new T.BufferGeometry()
  geometry.setAttribute(
    'position',
    new T.Float32BufferAttribute([-20, 0, -5, -20, 0, 5, -20, 0, -8], 3),
  )
  const page = 512 * 3
  const indices = new Uint16Array(page * 2 + 3)
  indices.fill(1, page, 2 * page)
  indices.fill(2, 2 * page)
  geometry.setIndex(new T.BufferAttribute(indices, 1))
  const material = new T.ShaderMaterial({ uniforms: { riverEnd: { value: 10 } } })
  const mesh = new StaticSections(geometry, material, 20, 0)
  const view = new CameraVolumes()
  const camera = new T.PerspectiveCamera()
  const mirror = camera.clone()
  mirror.rotation.y = Math.PI
  const eye = camera.position
  const runs = () => {
    mesh.filter(view, eye)
    return geometry.groups.map(({ start, count }) => [start, count])
  }
  view.update(camera)
  assert.deepEqual(runs(), [
    [0, page],
    [2 * page, 3],
  ])
  view.update(camera, mirror)
  assert.deepEqual(runs(), [[0, indices.length]])
  material.uniforms.riverEnd.value = 4
  assert.deepEqual(runs(), [])
  material.uniforms.riverEnd.value = 5
  assert.deepEqual(runs(), [[0, 2 * page]])
  view.update(camera)
  assert.deepEqual(runs(), [[0, page]])
})

test('static runs follow a changed cell order without aliasing their source slots', () => {
  const batch = new Batch(new T.Scene(), new T.BoxGeometry(), 1, 3)
  const spec = new T.InstancedBufferAttribute(new Float32Array(6), 2)
  function cell(...ids) {
    const start = batch.count
    for (const id of ids) {
      spec.setXY(batch.count, id, 10 * id)
      batch.putMatrix(new T.Matrix4().makeTranslation(id, 0, 0), new T.Color(0, id, 0))
    }
    return captureRun(batch, start, spec)
  }
  const first = cell(1, 2),
    second = cell(3)
  batch.count = 0
  second()
  first()
  assert.equal(batch.count, 3)
  for (const [i, id] of [3, 1, 2].entries()) {
    assert.equal(batch.instanceMatrix.array[i * 16 + 12], id)
    assert.equal(batch.instanceColor.getY(i), id)
    assert.equal(spec.getX(i), id)
    assert.equal(spec.getY(i), 10 * id)
  }
  assert.throws(second, RangeError)
  assert.equal(batch.count, 3)
})

test('affine bounds include off-centre overlays and survive flight out of range and back', () => {
  const batch = new Batch(new T.Scene(), new T.BoxGeometry(), 1, 1)
  const spec = new T.InstancedBufferAttribute(new Float32Array([0, 12]), 2)
  const source = new T.Box3(new T.Vector3(-2, -1, -3), new T.Vector3(4, 5, 1))
  const matrix = new T.Matrix4().set(1, 0, -1, 0, 0, -2, 0, 0, 0, 0.5, 1, -8, 0, 0, 0, 1)
  batch.putMatrix(matrix, new T.Color())
  const instances = new StaticInstances(batch, spec)
  instances.capture(source)
  const expected = source.clone().applyMatrix4(matrix).getBoundingSphere(new T.Sphere())
  const view = {
    intersects(bounds) {
      assert.deepEqual(bounds, expected)
      return true
    },
  }
  const eye = new T.Vector3()
  instances.filter(view, eye)
  assert.equal(batch.count, 1)
  instances.filter(view, eye.setY(300))
  assert.equal(batch.count, 0)
  instances.filter(view, eye.setY(0))
  assert.equal(batch.count, 1)
})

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

test('static uploads keep the changed span and any edits still waiting for a draw', () => {
  const batch = new Batch(new T.Scene(), new T.BoxGeometry(), 1, 5)
  for (let x = 0; x < 5; x++)
    batch.putMatrix(new T.Matrix4().makeTranslation(x, 0, 0), new T.Color())
  const instances = new StaticInstances(batch)
  instances.capture()
  const filter = (...xs) =>
    instances.filter({ intersects: ({ center }) => xs.includes(center.x) }, new T.Vector3())
  filter(0, 1, 3)
  for (const attribute of [batch.instanceMatrix, batch.instanceColor]) attribute.clearUpdateRanges()
  filter(0, 2, 3)
  assert.deepEqual(batch.instanceMatrix.updateRanges, [{ start: 16, count: 16 }])
  assert.deepEqual(batch.instanceColor.updateRanges, [{ start: 3, count: 3 }])
  filter(0, 2, 4)
  assert.deepEqual(batch.instanceMatrix.updateRanges, [{ start: 16, count: 32 }])
  assert.deepEqual(batch.instanceColor.updateRanges, [{ start: 3, count: 6 }])
})

test('occlusion keeps silhouettes, objects in front and a clear line from the mirror', () => {
  const camera = new T.PerspectiveCamera(80, 1, 0.1, 100)
  camera.position.y = 2
  const mirror = camera.clone()
  mirror.position.y = -2
  const wall = { box: new T.Box3(new T.Vector3(-2, 0, -7), new T.Vector3(2, 8, -5)) }
  const view = new CameraVolumes()
  const sphere = new T.Sphere(new T.Vector3(0, 2, -15), 0.5)
  view.update(camera, undefined, [wall])
  assert.equal(view.intersects(sphere), false)
  const section = sphere.getBoundingBox(new T.Box3())
  assert.equal(view.intersectsBox(section), false)
  assert.equal(view.intersectsBox(wall.box), true)
  view.update(camera, undefined, [{ ...wall, indigo: {} }])
  assert.equal(view.intersectsBox(section), true)
  view.update(camera, undefined, [wall])
  sphere.center.x = 6
  assert.equal(view.intersects(sphere), true)
  sphere.center.set(0, 2, -4.9)
  assert.equal(view.intersects(sphere), true)
  sphere.center.z = -15
  view.update(camera, mirror, [wall])
  assert.equal(view.intersects(sphere), true)
  assert.equal(view.intersectsBox(section), true)
  sphere.center.y = 6
  assert.equal(view.intersects(sphere), false)
  // Opening a doorway must clear both sets without moving either camera.
  view.update(camera, mirror)
  assert.equal(view.intersects(sphere), true)
  assert.equal(view.intersectsBox(section), true)
})

test('a box behind a wall must clear both projected edges at every depth', () => {
  const camera = new T.PerspectiveCamera(90, 1, 0.1, 100)
  const view = new CameraVolumes()
  for (const sign of [-1, 1]) {
    const wall = new T.Box3().setFromCenterAndSize(
      new T.Vector3(sign * 2, 0, -6),
      new T.Vector3(2, 12, 2),
    )
    view.update(camera, undefined, [{ box: wall }])
    const section = new T.Box3().setFromCenterAndSize(
      new T.Vector3(sign * 5, 0, -15),
      new T.Vector3(1, 18, 10),
    )
    assert.equal(view.intersectsBox(section), false)
    section.min.z = -24
    assert.equal(view.intersectsBox(section), true)
    section.min.z = -20
    section.max.z = -9
    assert.equal(view.intersectsBox(section), true)
  }
})

test('near-clipped faces and disabled wall layers cannot occlude street props', () => {
  const camera = new T.PerspectiveCamera(75, 1, 1, 100)
  const view = new CameraVolumes()
  const wall = { box: new T.Box3(new T.Vector3(-4, -4, -3), new T.Vector3(4, 4, -0.5)) }
  const target = new T.Sphere(new T.Vector3(0, 0, -12), 1)
  view.update(camera, undefined, [wall])
  assert.equal(view.intersects(target), true)
  wall.box.max.z = -2
  view.update(camera, undefined, [wall])
  assert.equal(view.intersects(target), false)
  camera.layers.set(1)
  view.update(camera, undefined, [wall])
  assert.equal(view.intersects(target), true)
})

test('all six solid faces occlude only beyond the nearest surface', () => {
  const view = new CameraVolumes()
  const camera = new T.PerspectiveCamera()
  const wall = { box: new T.Box3(new T.Vector3(-2, -2, -2), new T.Vector3(2, 2, 2)) }
  for (const axis of ['x', 'y', 'z'])
    for (const sign of [-1, 1]) {
      camera.position.set(0, 0, 0)[axis] = sign * 10
      camera.lookAt(0, 0, 0)
      view.update(camera, undefined, [wall])
      const sphere = new T.Sphere(camera.position.clone().multiplyScalar(-1), 1)
      assert.equal(view.intersects(sphere), false)
      assert.equal(view.intersectsBox(sphere.getBoundingBox(new T.Box3())), false)
      sphere.center.copy(camera.position).multiplyScalar(0.5)
      assert.equal(view.intersects(sphere), true)
      assert.equal(view.intersectsBox(sphere.getBoundingBox(new T.Box3())), true)
    }
})

test('translated fittings use world bounds and retain local instance matrices after filtering', () => {
  const camera = new T.PerspectiveCamera()
  const view = new CameraVolumes()
  const mesh = new T.InstancedMesh(new T.BoxGeometry(), new T.MeshBasicMaterial(), 2)
  const matrix = new T.Matrix4()
  mesh.setMatrixAt(0, matrix.makeTranslation(0, 0, 2))
  mesh.setMatrixAt(1, matrix.makeTranslation(-20, 0, 2))
  const list = new StaticInstances(mesh)
  list.capture(undefined, 0, new T.Vector3(20, 0, -12))
  view.update(camera)
  list.filter(view, camera.position, 10)
  assert.equal(mesh.count, 1)
  mesh.getMatrixAt(0, matrix)
  assert.deepEqual(matrix.elements.slice(12, 15), [-20, 0, 2])
  camera.position.x = 20
  view.update(camera)
  list.filter(view, camera.position, 10)
  assert.equal(mesh.count, 1)
  mesh.getMatrixAt(0, matrix)
  assert.deepEqual(matrix.elements.slice(12, 15), [0, 0, 2])
})

test('a side wall hides distant street fixtures even when the view is nearly parallel', () => {
  const view = new CameraVolumes()
  const camera = new T.PerspectiveCamera(75, 1, 0.1, 200)
  const wall = { box: new T.Box3(new T.Vector3(5, -4, -60), new T.Vector3(7, 8, -20)) }
  view.update(camera, undefined, [wall])
  const target = new T.Sphere(new T.Vector3(10, 0, -80), 1)
  assert.equal(view.intersects(target), false)
  assert.equal(view.intersectsBox(target.getBoundingBox(new T.Box3())), false)
  target.center.x = 7
  assert.equal(view.intersects(target), true)
  assert.equal(view.intersectsBox(target.getBoundingBox(new T.Box3())), true)
})

test('a candidate that shares a direction cell cannot hide a gap beside its edge', () => {
  const view = new CameraVolumes()
  const camera = new T.PerspectiveCamera()
  const wall = { box: new T.Box3(new T.Vector3(0.1, -2, -6), new T.Vector3(2, 2, -5)) }
  view.update(camera, undefined, [wall])
  // The sightline through x=0 shares the wall's first cell but misses its silhouette.
  const target = new T.Sphere(new T.Vector3(0, 0, -10), 0.02)
  assert.equal(view.intersects(target), true)
  target.center.x = 0.5
  assert.equal(view.intersects(target), false)
})

test('swaying scenery survives when only its displaced edge is within the fade range', () => {
  const batch = new Batch(new T.Scene(), new T.BoxGeometry(1, 1, 1), 1, 1)
  const spec = new T.InstancedBufferAttribute(new Float32Array([11, 10]), 2)
  batch.putMatrix(new T.Matrix4().makeTranslation(0, 0, -11), new T.Color())
  const instances = new StaticInstances(batch, spec)
  instances.capture(undefined, 0.2)
  const camera = new T.PerspectiveCamera()
  const view = new CameraVolumes()
  view.update(camera)
  instances.filter(view, camera.position)
  assert.equal(batch.count, 1)
  camera.position.z = 0.1
  view.update(camera)
  instances.filter(view, camera.position)
  assert.equal(batch.count, 0)
})
