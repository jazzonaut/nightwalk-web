// Matched Fold captures in Chrome, including a chunk crossing and the spectral pass.
import { chromium } from 'playwright'
import { mkdir, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

await mkdir('artifacts/fold', { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') {
      errors.push(m.text())
      console.error(m.text().slice(0, 600))
    }
  })
  await page.route('**/fixture.html', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<body style="margin:0"></body>' }),
  )
  await page.goto('http://localhost:5181/fixture.html')
  await page.evaluate(async () => {
    const { Game } = await import('/src/core/game.ts')
    const { View } = await import('/src/render/view.ts')
    const { actions } = await import('/src/core/actions.ts')
    const g = new Game(0),
      v = new View()
    v.resize(1)
    // The street directly above the eye must face backwards, with roofs below it.
    const { gameplay, worldgen } = await import('/src/core/config.ts')
    const { streetElevation } = await import('/src/core/street-elevation.ts')
    const point = { center: v.camera.position.clone(), radius: 0 }
    const expected = v.camera.position.clone()
    const { fold_radius_m: radius, fold_start_m: start } = gameplay.powers
    const road = worldgen.roads.road_height
    const reach = 2 * start + Math.PI * radius
    v.fold.update(v.camera, 1)
    for (const [offset, height] of [
      [0, 0],
      [1, 0],
      [0, 1],
    ]) {
      point.center.set(0, road + height, -reach - offset)
      // The returning street is above the origin before folding. Invert its full rise.
      const rise = streetElevation(0, point.center.z) - streetElevation(0, 0)
      expected.set(0, road + 2 * radius - height - rise, offset)
      if (v.fold.transform(point).center.distanceTo(expected) > 1e-6)
        throw Error('Fold did not return overhead with inverted height and direction')
    }
    await Promise.all([v.city.furnishings.ready, v.pedestriansReady])
    window.frame = ([x, y, z, yaw, pitch], fold, scan) => {
      g.position.set(x, y - g.eyeHeight, z)
      g.world.update(g.position)
      g.yaw = yaw
      g.pitch = pitch
      if (g.powers.folding !== fold) g.key(actions.fold)
      if (g.powers.spectral !== scan) g.key(actions.spectral)
      g.powers.tick(0, 10)
      v.antiAlias.reset()
      v.draw(g, 0, 4, 'game', true)
      return v.renderer.domElement.toDataURL('image/jpeg', 0.92)
    }
  })

  for (const [name, pose] of Object.entries({
    overhead: [0, 52, 0, -Math.PI / 2, 1.48],
    arc: [0, 52, 0, -Math.PI / 2, 0.81],
    skyline: [0, 78, -70, -Math.PI / 2, 0.65],
    scanOverhead: [0, 52, 0, -Math.PI / 2, 1.48],
    street: [0, 2, 0, 0, 0.32],
    roof: [21, 125, -13, 0.9, 0.03],
    flight: [0, 95, -63, -0.55, 0.03],
    crossing: [0, 95, -65, -0.55, 0.03],
    avenue: [0, 52, 0, -Math.PI / 2, 0.27],
    scan: [0, 2, 0, 0, 0.28],
  })) {
    let before
    for (const fold of [false, true]) {
      const data = await page.evaluate(
        ([pose, fold, scan]) => window.frame(pose, fold, scan),
        [pose, fold, name.startsWith('scan')],
      )
      assert.ok(data.length > 10000)
      if (fold) assert.notEqual(before, data)
      before = data
      await writeFile(
        'artifacts/fold/' + name + (fold ? '-on' : '-off') + '.jpg',
        Buffer.from(data.split(',')[1], 'base64'),
      )
    }
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
