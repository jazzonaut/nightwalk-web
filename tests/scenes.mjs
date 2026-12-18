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
    g.position.copy(origin.p)
    g.position.z += 4
    g.yaw = 0
    g.pitch = -0.2
    const zip = new Game(0)
    zip.position.set(0, 6.3, 24)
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
        zip.position.set(11, 6.3, 27)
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
    window.scene = (kind) => {
      if (kind === 'decoy') {
        g.tool = 'Decoy'
        g.mode.ping(origin.p.clone().set(origin.p.x + 1.8, origin.p.y + 0.1, origin.p.z), true)
      }
      if (kind === 'pov') {
        g.position.copy(origin.p)
        g.key('KeyE')
        g.look(0, -0.5)
      }
      if (kind === 'warden') {
        g.endSync()
        g.pitch = 1.46
        for (let i = 0; i < 12; i++) g.mode.ping(g.position)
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
        // Seeded beacons can be amber. Count highlights across all hues.
        const peak = Math.max(pixels[i], pixels[i + 1], pixels[i + 2])
        if (peak < 140) dark++
        if (peak > 170) lit++
      }
      return { dark, lit }
    }
  })
  for (const name of ['beacon', 'decoy', 'pov', 'warden']) {
    const { dark, lit } = await page.evaluate((n) => window.scene(n), name)
    assert.ok(dark > 4500 && lit > 30, name + ' contrast ' + dark + ' / ' + lit)
    await page.screenshot({ path: 'artifacts/' + name + '.jpg', quality: 92 })
  }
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
