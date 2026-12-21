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
    view.draw(g, 0, 0, 'game', true)
    const traffic = view.effects.traffic
    for (let i = 0; i < 12; i++) traffic.update(g.position, 0.1, g.world)
    const { CameraVolumes } = await import('/src/render/visibility.ts')
    window.visibility = () => {
      const fleet = view.effects.fleet
      const taxi = traffic.pool.find((c) => c.profile === 'drifter')
      const direct = view.camera.clone(),
        reflection = direct.clone()
      direct.position.set(0, 2, 0)
      reflection.position.set(0, -2, 0)
      direct.lookAt(0, -48, -20)
      reflection.lookAt(0, 48, -20)
      taxi.p.set(0, 48, -20)
      const count = (mirror) => {
        fleet.update([taxi], direct, mirror)
        return fleet.batches.reduce((sum, b) => sum + b.count, 0)
      }
      const counts = [count(), count(reflection)]
      // A wall between the reflection camera and the taxi hides the hull.
      // Keep drive effects in the broad frustum even when the body is hidden.
      const hullView = new CameraVolumes()
      const box = g.world.near[0].box.clone()
      box.min.set(-20, 17, -20)
      box.max.set(20, 19, 0)
      const wall = { box }
      hullView.update(direct, reflection, [wall])
      const effects = fleet.drives.mesh.count
      fleet.update([taxi], direct, reflection, 0, hullView)
      return [
        ...counts,
        fleet.batches.reduce((sum, b) => sum + b.count, 0),
        effects > 0 && fleet.drives.mesh.count === effects,
      ]
    }
    g.yaw = 0
    g.pitch = 0.27
    view.draw(g, 0, 1.2, 'game', true)
    window.warmup = () => {
      for (let i = 12; i < 600; i++) traffic.update(g.position, 0.1, g.world)
      // Moving the camera between fixtures must not despawn distant vehicles.
      traffic.update = () => {}
    }
    const canvas = document.createElement('canvas')
    canvas.width = 480
    canvas.height = 270
    const ctx = canvas.getContext('2d')
    window.fogContrast = (distance) => {
      const taxi = traffic.pool.find((c) => c.profile === 'drifter')
      traffic.pool.length = 0
      g.position.set(0, 3.4 - g.eyeHeight, 0)
      g.yaw = 0
      g.pitch = 0.1
      g.camera.fov = 14
      taxi.p.set(0, 3.4 + distance * Math.tan(g.pitch), -distance)
      taxi.yaw = Math.PI
      taxi.pitch = 0
      taxi.phase = 'cruise'
      const sample = () => {
        view.draw(g, 0, 72, 'game', true)
        ctx.drawImage(view.renderer.domElement, 0, 0, 480, 270)
        return ctx.getImageData(230, 125, 20, 20).data
      }
      const empty = sample()
      traffic.pool.push(taxi)
      const occupied = sample()
      let shadow = 0
      for (let i = 2; i < empty.length; i += 4) shadow = Math.max(shadow, empty[i] - occupied[i])
      return shadow
    }
    window.snapshot = (name, awake = true, time = 4) => {
      g.climbed.clear()
      g.collected.clear()
      if (awake) g.climbed.add('0/0/0')
      if (awake && name === 'roof') g.collected.add('0/0/0')
      const pose = {
        express: [0, 266, 10, 0, -0.22],
        commuter: [0, 150, 8, 0, -0.21],
        drifter: [0, 14, 9, 0, -0.2],
        trails: [0, 10, 50, 0, -0.4],
        windows: [26.75, 13, 49, 0, 0],
        roof: [26.75, 207, 47, 0, -0.1],
      }[name]
      const [x, y, z, yaw, pitch] = pose
      g.position.set(x, y - g.eyeHeight, z)
      g.yaw = yaw
      g.pitch = pitch
      const craft = traffic.pool.find((c) => c.profile === name)
      if (craft) {
        craft.p.set(awake ? 0 : 110, y - 2, 1)
        craft.yaw = name === 'commuter' ? 2.6 : 0.83
        craft.pitch = 0
        craft.phase = 'cruise'
      }
      view.draw(g, 0, time, 'game', true)
      ctx.drawImage(view.renderer.domElement, 0, 0, 480, 270)
      const pixels = ctx.getImageData(0, 0, 480, 270).data
      let change = 0
      if (window.last)
        for (let i = 0; i < pixels.length; i += 4)
          if (Math.abs(pixels[i] - window.last[i]) > 5) change++
      window.last = pixels
      return { change, count: traffic.pool.length }
    }
  })
  await page.screenshot({ path: 'artifacts/street-flight.jpg', quality: 94 })
  await page.evaluate(() => window.warmup())
  for (const name of ['express', 'commuter', 'drifter', 'windows', 'trails', 'roof']) {
    await page.evaluate((n) => window.snapshot(n, false), name)
    const result = await page.evaluate((n) => window.snapshot(n, true), name)
    assert.deepEqual(errors, [])
    assert.equal(result.count, 60)
    console.log(name, result)
    await page.screenshot({ path: 'artifacts/' + name + '.jpg', quality: 94 })
    assert.ok(result.change > 10)
  }
  // A high taxi can appear only in the road reflection when looking down.
  assert.deepEqual(await page.evaluate(() => window.visibility()), [0, 1, 0, true])
  // Against blue street haze, a distant body should barely darken the background.
  const [near, far] = await page.evaluate(() => [40, 256].map(window.fogContrast))
  assert.deepEqual(errors, [])
  assert.ok(near > 20, `Nearby taxi lost its contrast (${near})`)
  assert.ok(far < 10, `Distant taxi cut a dark hole in the haze (${far})`)
} finally {
  await browser.close()
}
