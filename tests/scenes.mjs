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
    const g = new Game(0, true),
      view = new View()
    view.resize(1)
    const origin = g.world.sites.find((q) => q.id === '0/-1/1')
    g.p.copy(origin.p)
    g.p.z += 4
    g.yaw = 0
    g.pitch = -0.2
    window.scene = (kind) => {
      if (kind === 'pov') {
        g.p.copy(origin.p)
        g.key('KeyE')
        g.look(0, -0.5)
      }
      if (kind === 'warden') {
        g.endSync()
        g.pitch = 1.46
        for (let i = 0; i < 12; i++) g.mode.ping(g.p)
      }
      g.tick(0.01)
      view.draw(g, 0.016, 4, 'game', true)
      if (kind === 'pov' || kind === 'warden') {
        const start = view.camera.position.clone()
        for (let i = 0; i < 20; i++) g.tick(1 / 60)
        view.draw(g, 0.016, 4, 'game', true)
        if (start.distanceTo(view.camera.position) < 1)
          throw Error('Prism transition did not travel')
      }
      const surface = document.createElement('canvas')
      const ctx = surface.getContext('2d')
      ctx.drawImage(view.renderer.domElement, 0, 0, 300, 150)
      const pixels = ctx.getImageData(0, 0, 300, 150).data
      let dark = 0,
        lit = 0
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 2] < 140) dark++
        if (pixels[i + 2] > 170) lit++
      }
      return { dark, lit }
    }
  })
  for (const name of ['beacon', 'pov', 'warden']) {
    const { dark, lit } = await page.evaluate((n) => window.scene(n), name)
    assert.ok(dark > 4500 && lit > 30, name + ' contrast ' + dark + ' / ' + lit)
    await page.screenshot({ path: 'artifacts/' + name + '.jpg', quality: 92 })
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
