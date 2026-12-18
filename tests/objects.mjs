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
    window.decoyCheck = () => {
      const game = new Game(0, 'deployment')
      game.key('KeyE')
      game.world.update(g.position)
      game.tool = 'Decoy'
      game.yaw = -Math.PI / 2
      game.pitch = 0
      const sizes = []
      for (const x of [0, 12, 14.1, 14.2]) {
        game.position.set(x, 0.05, 18)
        view.draw(game, 0, 4, 'game', true)
        const dot = view.effects.objects.dot
        const distance = game.preview().point.distanceTo(view.camera.position)
        const radius = dot.geometry.parameters.radius * dot.instanceMatrix.array[0]
        sizes.push(
          dot.count
            ? (radius * view.camera.projectionMatrix.elements[5]) /
                Math.sqrt(distance ** 2 - radius ** 2)
            : 0,
        )
      }
      return sizes
    }
    const site = g.world.sites.find((q) => q.id === '0/-1/1')
    g.yaw = 0
    g.flight = true
    // Sweep across the glass just above the roof with animation time fixed.
    window.beaconSweep = () => {
      const canvas = document.createElement('canvas')
      canvas.width = 960
      canvas.height = 540
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      const yaw = g.yaw
      let previous,
        maxJump = 0
      for (let i = -12; i <= 12; i++) {
        g.yaw = yaw + i * 0.002
        view.draw(g, 0, 4, 'game', true)
        ctx.drawImage(view.renderer.domElement, 0, 0, 960, 540)
        const data = ctx.getImageData(470, 352, 20, 16).data
        let green = 0
        for (let n = 1; n < data.length; n += 4) green += data[n]
        green /= data.length / 4
        if (previous !== undefined) maxJump = Math.max(maxJump, Math.abs(green - previous))
        previous = green
      }
      g.yaw = yaw
      view.draw(g, 0, 4, 'game', true)
      return maxJump
    }
    window.pose = (name) => {
      let t = 4
      if (name === 'gem') g.position.set(26.75, 0, -24.1)
      if (name === 'plasma') {
        g.position.z = -26.75
        g.tick(1 / 60)
        g.position.z = -21
        for (let i = 0; i < 15; i++) g.tick(1 / 60)
        t += 0.25
      }
      if (name === 'beacon') {
        for (let i = 0; i < 60; i++) g.tick(1 / 60)
        g.position.copy(site.p)
        g.position.z += 4
        g.pitch = -0.52
      }
      if (name === 'pov') {
        g.pitch = 0
        g.position.z = site.p.z + 1.75
        g.key('KeyE')
        view.draw(g, 0, t, 'game', true)
        for (let i = 0; i < 21; i++) g.tick(1 / 60)
      }
      if (name === 'side') {
        g.key('KeyE')
        g.position.copy(site.p)
        g.position.x += 3
        g.position.z += 4
        g.yaw = 0.64
        view.draw(g, 0, t, 'game', true)
        for (let i = 0; i < 21; i++) g.tick(1 / 60)
      }
      if (name === 'sky') {
        g.key('KeyE')
        if (!g.viewPrism) throw Error('Returning to prism view failed')
        g.look(0, -0.85)
        view.draw(g, 0, t, 'game', true)
        for (let i = 0; i < 21; i++) g.tick(1 / 60)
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
        glass: objects.povLens.count,
        frames: objects.cage.count,
        markers: objects.beamSegments.count,
      }
    }
  })
  for (const name of ['gem', 'plasma', 'beacon', 'pov', 'side', 'sky']) {
    const stats = await page.evaluate((n) => window.pose(n), name)
    if (name === 'gem') assert.ok(stats.pink > 5500 && stats.pink < 17000)
    if (name === 'plasma') {
      assert.equal(stats.bolts, 128)
      assert.ok(stats.violet > 1000)
    }
    if (name === 'beacon') {
      assert.ok(stats.gold > 8000)
      assert.equal(stats.bolts, 0)
      const jump = await page.evaluate(() => window.beaconSweep())
      console.log('Beacon maximum brightness step', jump)
      assert.ok(jump < 4, 'Beacon glass flickered against the roof during camera rotation')
    }
    if (name === 'pov' || name === 'sky') {
      assert.equal(stats.glass, 1)
      assert.ok(stats.gold > 500 && stats.gold < 12000)
      assert.ok(stats.markers > 2)
    }
    if (name === 'side') {
      assert.equal(stats.glass, 0)
      assert.equal(stats.frames, 1)
      assert.ok(stats.gold > 4000)
    }
    console.log(name, stats)
    await page.screenshot({
      path: 'artifacts/' + (process.env.CAPTURE ?? 'web') + '-' + name + '.jpg',
      quality: 95,
    })
  }
  const [far, near, close, wall] = await page.evaluate(() => window.decoyCheck())
  console.log('Decoy screen fractions', { far, near, close, wall })
  assert.ok(
    far > 0 && near > far && near <= 0.03501 && close <= 0.03501,
    'Decoy marker should stay small near a wall',
  )
  assert.equal(wall, 0)
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
