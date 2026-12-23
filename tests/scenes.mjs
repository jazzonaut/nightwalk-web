import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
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
    const view = new View()
    view.resize(1)
    const zip = new Game(0)
    zip.position.set(0, 6.3, -21)
    zip.tool = 'Zipline'
    zip.yaw = -Math.PI / 2
    window.zipline = (stage) => {
      if (stage === 'pending') {
        zip.click()
        zip.yaw = Math.PI / 2
      }
      if (stage === 'placed') {
        zip.click()
        zip.tool = ''
        zip.position.set(11, 6.3, -18)
        zip.yaw = -Math.atan2(3.5, 3)
      }
      if (stage === 'highlight') zip.tool = 'Zipline'
      view.draw(zip, 0, 4, 'game', true)
      const { anchors, preview, spans } = view.effects.objects.ziplines
      if (stage === 'placed' || stage === 'highlight') {
        const surface = document.createElement('canvas')
        const ctx = surface.getContext('2d')
        ctx.drawImage(view.renderer.domElement, 0, 0, 300, 150)
        const { data } = ctx.getImageData(150, 75, 1, 1)
        const [r, , b] = data
        if (!(stage === 'placed' ? b > r : r > b)) throw Error('Unexpected anchor color ' + data)
      }
      return [anchors.count, preview.count, spans.count, !!zip.hoveredCable]
    }
  })
  for (const [stage, expected] of Object.entries({
    preview: [0, 1, 0, false],
    pending: [1, 1, 0, false],
    placed: [2, 0, 24, false],
    highlight: [2, 0, 24, true],
  })) {
    assert.deepEqual(await page.evaluate((n) => window.zipline(n), stage), expected, stage)
    await page.screenshot({ path: 'artifacts/zipline-' + stage + '.jpg', quality: 94 })
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
