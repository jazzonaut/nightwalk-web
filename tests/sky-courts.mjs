// Matched district views in Chrome with fixed service times and physical eyes.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
const skyways = process.env.SKYWAYS === '1'
const atrium = !skyways && process.env.ATRIUM === '1'
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({
    viewport: skyways
      ? { width: 1280, height: 820 }
      : atrium
        ? { width: 1040, height: 1120 }
        : { width: 1120, height: 700 },
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.route('**/fixture.html', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<body style="margin:0"></body>' }),
  )
  await page.goto('http://localhost:5181/fixture.html')

  async function prepare(enabled) {
    await page.evaluate(async (enabled) => {
      const { worldgen } = await import('/src/core/config.ts')
      worldgen.sky_courts.enabled = enabled
      const { Game } = await import('/src/core/game.ts')
      const { View } = await import('/src/render/view.ts')
      const g = new Game(0),
        v = new View()
      v.resize(1)
      await v.pedestriansReady
      if (!v.pedestrians) throw Error('Missing pedestrian batch')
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
    await writeFile('artifacts/court-' + name + '.jpg', Buffer.from(data, 'base64'))
  }

  const avenues = {
    under: [633.75, 31.95, 57, 0, 0.115, 42],
    return: [633.75, 31.95, 105, Math.PI, 0.1, 42],
    drive: [0.1, 50.4, 102, 0.05, -0.16, 42],
    panorama: [-5, 57, 100, -0.45, -0.39, 42],
    street: [-6, 32, 55, 0.07, 0.29, 41],
    junction: [964, 54, 428, 0.18, -0.34, 42],
    tower: [-3, 64, 69, -2.62, -0.28, 41],
    tunnel: [638, 51, 96, -0.13, -0.17, 43],
    sweep: [645, 59, 103, 0.34, -0.33, 44],
    lift: [6.5, 53, 85, 1.22, -0.2, 42],
    bend: [960, 50.8, 374, 3.13, -0.1, 43],
    sky: [0, 80, 113, 0.02, -0.64, 43],
  }
  const district = atrium
    ? {
        overlook: [13.6, 49, 111, 0.64, -0.42, 42],
        express: [13.6, 34, 98, 0.73, -0.08, 42],
        grove: [13.6, 59, 103, 0.82, -0.26, 43],
        railyard: [12, 43, 76, 1.8, -0.52, 42],
        galleria: [-5.67, 31.95, 96, 0.27, 0.12, 42],
        passage: [-3, 73.2, 101, 0.29, 0.01, 46],
        bridge: [-3, 118, 45, -2.62, -0.35, 6],
        lounge: [0, 31.95, 80, 0, 0.05, 42],
        street: [-2, 2, 76, 0.028, 0.48, 45],
        balconies: [6, 84, 108, 0.61, -0.3, 42],
        lanterns: [5, 114.45, 85, 1.05, -0.08, 4],
        cab: [-3, 58, 90, -1.02, -0.31, 42],
        platform: [-6, 32, 36, -1.72, 0.1, 35],
        skywalk: [-4, 62, 70, -2.97, -0.45, 42],
        terrace: [-5, 78, 109, 0.26, -0.27, 45],
        dusk: [-6, 106, 65, -0.18, 0.06, 31],
      }
    : {
        arch: [-2, 2, 76, 0.028, 0.48, 45],
        arcade: [-5, 31.9, 35, -0.69, 0.06, 30],
        ride: [0, 31.95, 80, 0, 0.05, 42],
        common: [5, 114.45, 85, 1.05, -0.08, 4],
        approach: [-10.9, 1.9, 18.1, Math.PI, 0.28, 2],
        transfer: [-5, 31.95, 32, -1.69, 0.02, 23],
        crossing: [7, 53, 82, 0, -0.42, 42],
        gardens: [6.25, 114.45, 43, 0, 0.02, 33],
        underpass: [640, 4.4, 88, 0, 0.48, 34],
        crescent: [966, 39, 388, 0.19, -0.12, 45],
        high: [-6, 106, 65, -0.18, 0.06, 31],
        market: [-6.25, 31.95, 54, 0.01, 0.05, 42],
        comet: [953.8, 31.95, 402, -1.35, 0.04, 42],
        lift: [5, 65, 13, -2.36, 0.1, 39],
        row: [-3, 73.2, 101, 0.29, 0.01, 46],
        avenue: [-3, 73.2, 54, -2.73, 0.013, 46],
        arrival: [4, 32, 36, 2.4, 0.26, 35],
        funicular: [-3, 58, 90, -1.02, -0.31, 42],
        walkway: [-6, 32, 77, -1.26, 0.04, 42],
        trams: [-5, 34, 89, -0.75, -0.26, 42],
        loggia: [-5, 78, 109, 0.26, -0.27, 45],
        level: [-5, 73, 35, -0.61, 0.12, 18],
        stack: [-1, 86, 120, 0.19, -0.46, 42],
        shop: [-6, 73.12, 78.4, 1.3, 0.04, 24],
        store: [-9, 73.06, 82.5, 1.68, 0.04, 24],
        boulevard: [4, 17, 5, -3, 0.29, 5],
        keyhole: [641, 22, 32, -3.065, 0.36, 48],
        gate: [644, 28, 95, 0.04, 0.16, 39],
        depot: [963, 51, 418, 0.03, -0.15, 42],
        mezzanine: [-4, 62, 70, -2.97, -0.45, 42],
        roof: [-3, 140, 1, -3, -0.56, 6],
        runway: [2, 114.45, 32, -0.64, 0.055, 21],
        liner: [0, 115.5, 26, -0.78, -0.13, 21],
        cabin: [6.25, 114.45, -160, 0, 0.03, 33.5],
        skyride: [6.25, 114.45, -160, -1.34, 0.01, 33.5],
        tramway: [4, 38, 72, -2.61, -0.3, 44],
        streetvault: [-1, 2.1, 52, -0.05, 0.77, 47],
        switchback: [-5, 95, 24, -0.56, 0.04, 39],
        terminal: [8, 115, 131, 2.72, -0.03, 29],
        neighbour: [-3, 118, -334, -2.67, -0.13, 42],
        walk: [6.25, 114.45, 64, 3.04, -0.04, 40],
        south: [-5, 31.9, 125, -2.36, 0.1, 6],
      }
  const views = skyways ? avenues : district
  for (const on of skyways || atrium || process.env.QUICK ? [true] : [false, true]) {
    if (on) await page.reload()
    await prepare(on)
    for (const [name, pose] of Object.entries(views))
      await capture((skyways ? 'way-' : atrium ? 'new-' : on ? '' : 'before-') + name, pose)
  }
  if (!skyways && !atrium && !process.env.QUICK) {
    await page.goto('http://localhost:5181')
    for (const name of ['New game', 'Explorer', 'Start game'])
      await page.getByRole('button', { name, exact: true }).click()
    await page.locator('#boot').waitFor({ state: 'detached' })
    await page.waitForFunction(() => /^FPS: /.test(document.querySelector('#fps').textContent))
    const board = page.locator('#transit')
    for (let i = 0; i < 7; i++) {
      await page.keyboard.press('Shift+KeyT')
      await page.waitForTimeout(600)
      if ((await board.innerText()).includes('S30')) break
    }
    assert.match(await board.innerText(), /S30.*Sky Court/)
    await page.screenshot({ path: 'artifacts/court-guide.jpg' })
  }
  console.log('captured', Object.keys(views).length)
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
