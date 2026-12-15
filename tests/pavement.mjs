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
    v.resize(0.85)
    v.renderer.domElement.style.cssText = 'display:block;width:100vw;height:100vh'
    window.view = v
    window.pose = ([x, y, z, yaw, pitch]) => {
      g.p.set(x, y - g.eyeHeight, z)
      g.yaw = yaw
      g.pitch = pitch
      g.world.update(g.p)
      v.draw(g, 0, 4, 'game', true)
    }
    window.pose([1, 3.4, 8, -0.25, -0.21])
  })
  await page.waitForFunction(
    () =>
      window.view.city.uniforms.puddleNoise.value.image?.complete &&
      window.view.city.uniforms.windowMasks.value.image?.complete,
  )
  const poses = [
    [7, 3.4, -18, -0.85, -0.47],
    [1, 3.4, 8, -0.25, -0.21],
    [-7, 3.4, -8, 0.55, -0.36],
  ]
  for (const [i, p] of poses.entries()) {
    await page.evaluate((p) => window.pose(p), p)
    await page.screenshot({
      path: 'artifacts/' + (process.env.CAPTURE ?? 'web') + '-curb' + i + '.jpg',
      quality: 95,
    })
  }
  // Pan a single HDR emitter through the right edge with weather and traffic isolated.
  for (const scale of [0.85, 1.5]) {
    const edge = await page.evaluate(async (scale) => {
      const { Mesh, MeshBasicMaterial, SphereGeometry } = await import('/tests/fixtures/three.mjs')
      const v = window.view
      v.resize(scale)
      const lamp = new Mesh(
        new SphereGeometry(0.28, 32, 24),
        new MeshBasicMaterial({ color: 0xffffff }),
      )
      lamp.material.color.multiplyScalar(8)
      lamp.position.set(0, 3.4, -20)
      lamp.layers.set(1)
      v.scene.add(lamp)
      v.camera.layers.set(1)
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      const { width, height } = v.renderer.domElement
      const focal = height / (2 * Math.tan((v.camera.fov * Math.PI) / 360))
      const values = []
      for (let x = -Math.round(height * 0.04); x <= Math.round(height * 0.1); x++) {
        window.pose([0, 3.4, 0, Math.atan((width / 2 + x) / focal), 0])
        ctx.drawImage(v.renderer.domElement, width - 34, height / 2 - 16, 20, 32, 0, 0, 20, 32)
        const data = ctx.getImageData(0, 0, 20, 32).data
        let sum = 0
        for (let i = 0; i < data.length; i += 4) sum += data[i]
        values.push(+(sum / 640).toFixed(2))
      }
      v.camera.layers.set(0)
      v.scene.remove(lamp)
      lamp.geometry.dispose()
      lamp.material.dispose()
      return values
    }, scale)
    const steps = edge.slice(1).map((v, i) => v - edge[i])
    const maxStep = Math.max(...steps.map(Math.abs))
    console.log('Lamp leaving viewport, scale and maximum brightness step', scale, maxStep)
    assert.ok(edge[0] > 150 && edge.at(-1) < 3, 'Light must pass completely out of frame')
    assert.ok(maxStep < 12 && Math.max(...steps) < 2, 'Glow should fade without a flash or cutoff')
  }
  await page.evaluate(() => {
    window.view.resize(1.5)
    window.pose([1, 3.4, 8, -0.25, -0.21])
  })
  await page.screenshot({ path: 'artifacts/street-150.jpg', quality: 96 })
  await page.evaluate(() => window.view.resize(0.85))
  const heights = await page.evaluate(async () => {
    const { Raycaster, Vector3 } = await import('/tests/fixtures/three.mjs')
    const { ground, pavement } = window.view.city
    const at = (x, z) =>
      new Raycaster(new Vector3(x, 2, z), new Vector3(0, -1, 0)).intersectObjects([
        ground,
        pavement.plots,
      ])[0].point.y
    return [
      [10.49, 15],
      [10.51, 15],
      [11, 10.49],
      [-11, -11],
      [12, 63.99],
      [12, 64.01],
    ].map(([x, z]) => +at(x, z).toFixed(3))
  })
  assert.deepEqual(heights, [0.05, 0.45, 0.05, 0.45, 0.45, 0.45])
  const walk = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 480
    c.height = 270
    const ctx = c.getContext('2d', { willReadFrequently: true })
    const light = []
    for (let i = 0; i < 80; i++) {
      window.pose([1, 1.6, 2 - i * 0.045, -0.25, -0.21])
      ctx.drawImage(window.view.renderer.domElement, 0, 0, 480, 270)
      const pixels = ctx.getImageData(0, 145, 480, 125).data
      let sum = 0
      for (let j = 0; j < pixels.length; j += 4) sum += Math.max(0, pixels[j] - pixels[j + 2])
      light.push(sum / 60000)
    }
    return light
  })
  console.log(
    'Walking warm light range',
    Math.min(...walk),
    Math.max(...walk),
    'maximum step',
    Math.max(...walk.slice(1).map((v, i) => Math.abs(v - walk[i]))),
  )
  assert.ok(Math.max(...walk) > 0.4)
  assert.ok(
    Math.max(...walk.slice(1).map((v, i) => Math.abs(v - walk[i]))) < 0.16,
    'lamp reflection jumped during a continuous walk',
  )
  const checks = await page.evaluate(() => {
    const v = window.view,
      gl = v.renderer.getContext()
    const c = document.createElement('canvas')
    c.width = 128
    c.height = 72
    const ctx = c.getContext('2d', { willReadFrequently: true })
    const values = []
    for (const mode of v.aa.supported) {
      for (const taa of [false, true]) {
        v.aa.configure(mode, taa, taa)
        v.resize(taa ? 0.75 : 0.85)
        for (let i = 0; i < 9; i++) window.pose([1, 2, 8 - i * 0.04, -0.25, -0.21])
        ctx.drawImage(v.renderer.domElement, 0, 0, 128, 72)
        const pixels = ctx.getImageData(0, 0, 128, 72).data
        if (pixels[3] < 254) throw Error('Depth leaked into display alpha')
        values.push([
          mode,
          taa,
          gl.getError(),
          pixels.filter((x, i) => i % 4 === 0 && x > 110).length,
        ])
      }
    }
    return values
  })
  console.log(checks)
  assert.deepEqual(errors, [])
  for (const [, , error, bright] of checks) {
    assert.equal(error, 0)
    assert.ok(bright > 10 && bright < 450)
  }
} finally {
  await browser.close()
}
