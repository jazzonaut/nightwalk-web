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
      view = new View()
    view.resize(1)
    g.yaw = 0
    g.pitch = 0.36
    window.pose = (name) => {
      let t = 4
      if (name === 'gem') g.position.set(26.75, 0, 29.4)
      if (name === 'plasma') {
        g.position.z = 26.75
        g.tick(1 / 60)
        g.position.z = 32.5
        g.pitch = 0.16
        for (let i = 0; i < 15; i++) g.tick(1 / 60)
        t += 0.25
      }
      g.tick(1 / 60)
      view.draw(g, 0, t, 'game', true)
      const buffer = document.createElement('canvas'),
        ctx = buffer.getContext('2d')
      buffer.width = 960
      buffer.height = 540
      ctx.drawImage(view.renderer.domElement, 0, 0)
      const pixels = ctx.getImageData(335, 140, 290, 300).data
      let pink = 0,
        gold = 0,
        violet = 0
      for (let i = 0; i < pixels.length; i += 4) {
        const [r, h, b] = [pixels[i], pixels[i + 1], pixels[i + 2]]
        if (r > 200 && b > 200 && h < 220) pink++
        if (r > 145 && h > 120 && b < h * 0.8) gold++
        if (r > 65 && b > 145 && h < r * 0.9) violet++
      }
      const objects = view.effects.objects
      return {
        pink,
        gold,
        violet,
        bolts: objects.bolts.count,
      }
    }
  })
  for (const name of ['gem', 'plasma']) {
    const stats = await page.evaluate((n) => window.pose(n), name)
    console.log(name, stats)
    if (name === 'gem') assert.ok(stats.pink > 5500 && stats.pink < 17000)
    if (name === 'plasma') {
      assert.equal(stats.bolts, 128)
      assert.ok(stats.violet > 1000)
    }

    await page.screenshot({
      path: 'artifacts/' + (process.env.CAPTURE ?? 'web') + '-' + name + '.jpg',
      quality: 95,
    })
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
