// Capture the same physical gate and service from quay, cabin, flight and roof.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1120, height: 700 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.route('**/fixture.html', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<body style="margin:0"></body>' }),
  )
  await page.goto('http://localhost:5181/fixture.html')
  const flight = [45, 46, -71, -0.32, 0.08, 14]
  async function prepare(enabled) {
    await page.evaluate(async (enabled) => {
      const { worldgen } = await import('/src/core/config.ts')
      worldgen.moonport.enabled = enabled
      const { Game } = await import('/src/core/game.ts')
      const { View } = await import('/src/render/view.ts')
      const g = new Game(0),
        v = new View()
      v.resize(1)
      window.snap = ([x, y, z, yaw, pitch, t]) => {
        g.position.set(x, y - g.eyeHeight, z)
        g.yaw = yaw
        g.pitch = pitch
        g.time = t
        g.world.update(g.position)
        v.draw(g, 0, t, 'game', true)
        const gl = v.renderer.getContext()
        if (gl.getError()) throw Error('WebGL error')
        return v.renderer.domElement.toDataURL('image/jpeg', 0.94).split(',')[1]
      }
    }, enabled)
  }
  async function capture(name, pose) {
    const data = await page.evaluate((p) => window.snap(p), pose)
    await writeFile('artifacts/moonport-' + name + '.jpg', Buffer.from(data, 'base64'))
  }
  await prepare(false)
  await capture('off', flight)
  await page.reload()
  await prepare(true)
  for (const [name, pose] of Object.entries({
    flight,
    soffit: [80, 8, -130, 0, 0.53, 4],
    waterline: [55, -0.65, -130, -0.42, 0.21, 4],
    passage: [80, 1, -163, -1.05, 0.11, 4],
    rooms: [98, 77, -157, -0.13, 0.025, 33],
    orchard: [98, 89.8, -163, -0.13, 0.18, 33],
    lanterns: [57, 1.68, -76, -0.22, 0.24, 2],
    crossing: [58, 46, -228, -2.35, 0.08, 38],
    quay: [60, 1.7, -74, 0, 0.26, 2],
    ride: [60, 22.7, -120.36, 0, 0.12, 13],
    express: [64, 44, -232, -2.2, -0.02, 38],
    boarding: [80, 43.7, -175, 0, 0.08, 27],
    saloon: [80, 43.7, -212, 0, 0, 38],
    north: [74, 43.7, -261, 1.58, 0.04, 52],
    opposite: [60, 1.7, -277, Math.PI, 0.33, 71],
    gallery: [80, 43.7, -164, 0, 0.06, 21],
    roof: [80, 89.7, -163, 0, 0.03, 33],
    keyhole: [-900, 48, -83, -0.23, -0.04, 13],
    lantern: [1022, 54, -86, -0.16, 0.06, 11],
    gardens: [-2821, 53, -113, -0.28, 0.09, 16],
    crown: [-1884, 109, -1664, -0.28, -0.09, 12],
    halo: [-2771, 107, 1560, 0.35, 0.08, 17],
    viaduct: [540, 51, 1524, -0.33, 0.16, 18],
    twins: [1020, 70, 1581, -0.24, 0.14, 9],
    return: flight,
    counter: [80, 89.7, -172.14, 0, -0.06, 33],
  }))
    await capture(name, pose)
  // Check route selection through the real keyboard handler and visible HUD.
  await page.goto('http://localhost:5181')
  for (const name of ['New game', 'Explorer', 'Start game'])
    await page.getByRole('button', { name, exact: true }).click()
  await page.locator('#boot').waitFor({ state: 'detached' })
  await page.waitForFunction(() => /^FPS: /.test(document.querySelector('#fps').textContent))
  const board = page.locator('#transit')
  for (let n = 0; n < 6; n++) {
    await page.keyboard.press('Shift+KeyT')
    await page.waitForTimeout(500)
    if ((await board.innerText()).includes('P04')) break
  }
  assert.ok(await board.isVisible())
  assert.match(await board.innerText(), /P04/)
  await page.screenshot({ path: 'artifacts/moonport-guide.jpg' })
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
