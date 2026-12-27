// Draw a single real GPU streak through the lip of a 25 cm awning.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.route('**/fixture.html', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<body></body>' }),
  )
  await page.goto('http://localhost:5181/fixture.html')
  const result = await page.evaluate(async () => {
    const { Game } = await import('/src/core/game.ts')
    const { View } = await import('/src/render/view.ts')
    const { RoofSet, RainCover } = await import('/src/render/rain-cover.ts')
    const { WebGLRenderTarget } = await import('/tests/fixtures/three.mjs')
    const game = new Game(0),
      v = new View()
    game.position.set(0, 0, 3)
    game.world.update(game.position)
    v.resize(1)
    v.draw(game, 0, 0, 'game', false)
    const { renderer, camera } = v
    const rain = v.effects.rain
    rain.visible = true
    camera.position.set(0, 2, 3)
    camera.rotation.set(0, 0, 0)
    const cover = new RainCover(),
      roofs = new RoofSet()
    roofs.add(0, 0, 0.25, 1, 2.4)
    cover.update(camera.position, [roofs])
    const uniforms = rain.material.uniforms
    uniforms.roofMap.value = cover.uniforms.roofMap.value
    uniforms.roofGrid.value.copy(cover.uniforms.roofGrid.value)
    // The test street runs beneath the expressway. Isolate the small roof.
    uniforms.fieldGrid.value.set(1000, 1000, 1, 0)
    uniforms.coverHeight.value = -1000
    uniforms.refuge.value.set(0, -1000, 0)
    uniforms.time.value = 0
    uniforms.height.value = 0
    uniforms.opacity.value = 1
    uniforms.tint.value.setScalar(1)
    // Ensure the streak covers a sample even on a pixel boundary.
    uniforms.dropSize.value.set(0.04, 0.4)
    const { emit, motion } = rain.geometry.attributes
    rain.geometry.instanceCount = 1
    motion.setXYZ(0, 0, -1, 0)
    motion.needsUpdate = true
    const target = new WebGLRenderTarget(256, 256)
    const pixels = new Uint8Array(256 * 256 * 4)
    renderer.setRenderTarget(target)
    renderer.setClearColor(0)
    function draw(x, y) {
      emit.setXYZW(0, x / (2 * uniforms.radius.value), y - camera.position.y, 0, 0)
      emit.needsUpdate = true
      renderer.render(rain, camera)
      renderer.readRenderTargetPixels(target, 0, 0, 256, 256, pixels)
      return pixels.some((channel, i) => i % 4 === 0 && channel > 0)
    }
    return [
      draw(-0.13, 2),
      draw(-0.12, 2),
      draw(0.12, 2),
      draw(0.13, 2),
      draw(0, 2.48),
      draw(0, 2.75),
    ]
  })
  assert.deepEqual(errors, [])
  assert.deepEqual(result, [true, false, false, true, false, true])
  console.log('GPU rain at both edges, underside, lip and above', result)
} finally {
  await browser.close()
}
