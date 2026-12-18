import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.route('**/fixture.html', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<body style="margin:0"></body>' }),
  )
  await page.goto('http://localhost:5181/fixture.html')
  await page.evaluate(async () => {
    const { Game } = await import('/src/core/game.ts')
    const { View } = await import('/src/render/view.ts')
    const g = new Game(0),
      v = new View()
    v.resize(1.5)
    v.renderer.domElement.style.cssText = 'display:block;width:100vw;height:100vh'
    window.view = v
    window.pose = ([x, y, z, yaw, pitch], wet = true) => {
      g.position.set(x, y - g.eyeHeight, z)
      g.yaw = yaw
      g.pitch = pitch
      g.world.update(g.position)
      v.draw(g, 0, 4, 'game', wet)
    }
    window.pose([1, 3.4, 8, -0.25, -0.21])
  })
  await page.waitForFunction(
    () =>
      window.view.city.uniforms.puddleNoise.value.image?.complete &&
      window.view.city.uniforms.windowMasks.value.image?.complete &&
      window.view.city.uniforms.shops.value.image?.complete,
  )

  await page.evaluate(async () => {
    await window.view.city.furnishings.ready
  })
  const views = await page.evaluate(
    async () => (await import('/src/core/config.ts')).sceneryEditor.views,
  )
  const { core } = await import('../src/core/config.ts')
  // Freeze time and rotate by fractions of a pixel at 150% render scale.
  // A flush planter light jumped by 0.91 levels without exceeding the HDR limit.
  const { chunkSize } = await import('../src/core/roads.ts')
  // Cross a streaming boundary during the turn on foot, in flight and at roof height.
  views['Street boundary'] = [0, 2, 18, -0.43, 0.07, 0.001]
  views['Flight boundary'] = [-chunkSize, 84, 3, 0.7, -0.2, 0.001]
  views['Roof boundary'] = [chunkSize, 226, 72, -0.23, -0.37, 0.001]
  const failures = []
  for (const [name, pose] of Object.entries(views)) {
    const result = await page.evaluate(async (pose) => {
      const { peakMagnitude } = await import('/tests/hdr.mjs')
      const v = window.view,
        c = document.createElement('canvas')
      c.width = 320
      c.height = 180
      const ctx = c.getContext('2d', { willReadFrequently: true })
      ctx.imageSmoothingQuality = 'high'
      const [x, y, z, yaw, pitch, step = 0] = pose
      window.pose(pose)
      let peak = 0,
        jump = 0,
        prev
      for (let i = -5; i <= 5; i++) {
        window.pose([x + step * i, y, z, yaw + i * 0.0006, pitch + i * 0.00045])
        peak = Math.max(peak, peakMagnitude(v.renderer, v.antiAlias.target))
        ctx.drawImage(v.renderer.domElement, 0, 0, c.width, c.height)
        const data = ctx.getImageData(0, 0, c.width, c.height).data
        let sum = 0
        for (let j = 0; j < data.length; j += 4) sum += data[j] + data[j + 1] + data[j + 2]
        const mean = sum / (3 * c.width * c.height)
        if (prev !== undefined) jump = Math.max(jump, Math.abs(mean - prev))
        prev = mean
      }
      return [peak, jump]
    }, pose)
    console.log(name, ...result)
    if (!(result[0] > 0 && result[0] < core.graphics.bloom_peak_limit && result[1] < 0.5))
      failures.push(name)
  }
  assert.deepEqual(errors, [])
  assert.deepEqual(failures, [])
} finally {
  await browser.close()
}
