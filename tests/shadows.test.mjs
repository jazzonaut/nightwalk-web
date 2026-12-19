import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry, InstancedMesh, Matrix4, PerspectiveCamera, Scene, Vector3 } from 'three'
import { CityShadows } from '../src/render/shadows.ts'
import { CameraVolumes, StaticInstances } from '../src/render/visibility.ts'
import { core } from '../src/core/config.ts'

test('city shadow cache follows streamed geometry and stays registered during travel', (t) => {
  const settings = core.graphics.city_shadows
  const enabled = settings.enabled
  t.after(() => {
    settings.enabled = enabled
  })
  const shadows = new CityShadows(),
    scene = new Scene()
  let passes = 0,
    target = null
  const renderer = {
    getRenderTarget: () => target,
    setRenderTarget: (value) => {
      target = value
    },
    render: () => {
      passes++
    },
  }
  const draw = (x, version = 0) => shadows.update(renderer, scene, new Vector3(x, 0, 0), version)
  settings.enabled = false
  draw(0)
  assert.equal(passes, 0)
  settings.enabled = true
  draw(0)
  draw(1)
  assert.equal(passes, 1)
  const texel = () =>
    new Vector3()
      .applyMatrix4(shadows.uniforms.lightVP.value)
      .multiplyScalar(settings.resolution / 2)
  const initial = texel()
  draw(settings.span_m / 6)
  assert.equal(passes, 2)
  const delta = texel().sub(initial)
  for (const d of [delta.x, delta.y]) assert.ok(Math.abs(d - Math.round(d)) < 1e-6)
  draw(settings.span_m / 6, 1)
  assert.equal(passes, 3)
  shadows.invalidate()
  draw(settings.span_m / 6, 1)
  assert.equal(passes, 4)
  assert.equal(scene.overrideMaterial, null)
  assert.equal(target, null)
})

test('each light selects full caster bounds independently of eye and previous light draws', () => {
  const shadows = new CityShadows()
  const scene = new Scene()
  const mesh = new InstancedMesh(new BoxGeometry(), undefined, 3)
  const instances = new StaticInstances(mesh)
  shadows.addCasters(scene, mesh, instances)
  const shadow = scene.children[0]
  // A wide box crosses the right plane at x=10 even though its centre is outside.
  mesh.setMatrixAt(0, new Matrix4().makeScale(4, 1, 1).setPosition(11, 0, -10))
  mesh.setMatrixAt(1, new Matrix4().makeTranslation(40, 0, -10))
  mesh.setMatrixAt(2, new Matrix4().makeTranslation(-2, 0, -10))
  instances.capture()
  const camera = new PerspectiveCamera(90, 1, 0.1, 20)
  camera.position.x = 40
  const view = new CameraVolumes()
  view.update(camera)
  instances.filter(view, camera.position)
  assert.equal(mesh.count, 1)
  const renderer = { getRenderTarget: () => null, setRenderTarget() {}, render() {} }
  const project = (x) => {
    camera.position.x = x
    camera.updateMatrixWorld()
    shadows.project(renderer, scene, camera, null)
    return Array.from({ length: shadow.count }, (_, i) => shadow.instanceMatrix.array[i * 16 + 12])
  }
  assert.deepEqual(project(0), [11, -2])
  assert.deepEqual(project(80), [])
  assert.equal(shadow.visible, false)
  assert.deepEqual(project(40), [40])
  assert.equal(shadow.visible, true)
  assert.deepEqual(project(0), [11, -2])
  assert.equal(mesh.count, 1)
  assert.equal(mesh.instanceMatrix.array[12], 40)
  mesh.count = 0
  instances.capture()
  assert.deepEqual(project(0), [])
})
