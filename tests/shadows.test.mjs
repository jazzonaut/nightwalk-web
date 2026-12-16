import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Scene, Vector3 } from 'three'
import { CityShadows } from '../src/render/shadows.ts'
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
