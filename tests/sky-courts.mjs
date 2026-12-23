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
    westRear: [-14, 58, 427, 0.02, -0.2, 4],
    wingGap: [334, 71, 1071, Math.PI, -0.38, 4],
    stationArch: [0, 41, 427, Math.PI, 0.1, 4],
    motorway: [880, 6, 6, -1.47, 0.45, 4],
    portal: [-0.35, 49.5, 471, 0, 0.03, 4],
    hall: [0, 49.8, 456, -0.72, 0.05, 4],
    under: [-646.25, 31.95, 57, 0, 0.115, 42],
    return: [-646.25, 31.95, 105, Math.PI, 0.1, 42],
    drive: [0.1, 50.4, 424.5, 0.05, -0.16, 42],
    panorama: [-5, 57, 422.5, -0.45, -0.39, 42],
    street: [-6, 32, 377.5, 0.07, 0.29, 41],
    junction: [644, 54, -374.5, 0.18, -0.34, 42],
    tower: [-3, 64, 391.5, -2.62, -0.28, 41],
    tunnel: [-642, 51, 96, -0.13, -0.17, 43],
    sweep: [-635, 59, 103, 0.34, -0.33, 44],
    lift: [6.5, 53, 407.5, 1.22, -0.2, 42],
    bend: [640, 50.8, -428.5, 3.13, -0.1, 43],
    sky: [0, 80, 435.5, 0.02, -0.64, 43],
  }
  const district = atrium
    ? {
        overlook: [13.6, 49, 433.5, 0.64, -0.42, 42],
        express: [13.6, 34, 420.5, 0.73, -0.08, 42],
        grove: [13.6, 59, 425.5, 0.82, -0.26, 43],
        railyard: [12, 43, 398.5, 1.8, -0.52, 42],
        galleria: [-5.67, 31.95, 418.5, 0.27, 0.12, 42],
        passage: [-3, 73.2, 423.5, 0.29, 0.01, 46],
        bridge: [-3, 118, 367.5, -2.62, -0.35, 6],
        lounge: [0, 31.95, 402.5, 0, 0.05, 42],
        street: [-2, 2, 398.5, 0.028, 0.48, 45],
        balconies: [6, 84, 430.5, 0.61, -0.3, 42],
        lanterns: [5, 114.45, 407.5, 1.05, -0.08, 4],
        cab: [-3, 58, 412.5, -1.02, -0.31, 42],
        platform: [-6, 32, 358.5, -1.72, 0.1, 35],
        skywalk: [-4, 62, 392.5, -2.97, -0.45, 42],
        terrace: [-5, 78, 431.5, 0.26, -0.27, 45],
        dusk: [-6, 106, 387.5, -0.18, 0.06, 31],
      }
    : {
        arch: [-2, 2, 398.5, 0.028, 0.48, 45],
        arcade: [-5, 31.9, 357.5, -0.69, 0.06, 30],
        ride: [0, 31.95, 402.5, 0, 0.05, 42],
        common: [5, 114.45, 407.5, 1.05, -0.08, 4],
        approach: [-10.9, 1.9, 340.6, Math.PI, 0.28, 2],
        transfer: [-5, 31.95, 354.5, -1.69, 0.02, 23],
        crossing: [7, 53, 404.5, 0, -0.42, 42],
        gardens: [6.25, 114.45, 365.5, 0, 0.02, 33],
        underpass: [-640, 4.4, 88, 0, 0.48, 34],
        crescent: [646, 39, -414.5, 0.19, -0.12, 45],
        high: [-6, 106, 387.5, -0.18, 0.06, 31],
        market: [-6.25, 31.95, 376.5, 0.01, 0.05, 42],
        comet: [633.8, 31.95, -400.5, -1.35, 0.04, 42],
        lift: [5, 65, 335.5, -2.36, 0.1, 39],
        row: [-3, 73.2, 423.5, 0.29, 0.01, 46],
        avenue: [-3, 73.2, 376.5, -2.73, 0.013, 46],
        arrival: [4, 32, 358.5, 2.4, 0.26, 35],
        funicular: [-3, 58, 412.5, -1.02, -0.31, 42],
        walkway: [-6, 32, 399.5, -1.26, 0.04, 42],
        trams: [-5, 34, 411.5, -0.75, -0.26, 42],
        loggia: [-5, 78, 431.5, 0.26, -0.27, 45],
        level: [-5, 73, 357.5, -0.61, 0.12, 18],
        stack: [-1, 86, 442.5, 0.19, -0.46, 42],
        shop: [-6, 73.12, 400.9, 1.3, 0.04, 24],
        store: [-9, 73.06, 405, 1.68, 0.04, 24],
        boulevard: [4, 17, 327.5, -3, 0.29, 5],
        keyhole: [-639, 22, 32, -3.065, 0.36, 48],
        gate: [-636, 28, 95, 0.04, 0.16, 39],
        depot: [643, 51, -384.5, 0.03, -0.15, 42],
        mezzanine: [-4, 62, 392.5, -2.97, -0.45, 42],
        roof: [-3, 140, 323.5, -3, -0.56, 6],
        runway: [2, 114.45, 354.5, -0.64, 0.055, 21],
        liner: [0, 115.5, 348.5, -0.78, -0.13, 21],
        cabin: [6.25, 114.45, 162.5, 0, 0.03, 33.5],
        skyride: [6.25, 114.45, 162.5, -1.34, 0.01, 33.5],
        tramway: [4, 38, 394.5, -2.61, -0.3, 44],
        streetvault: [-1, 2.1, 374.5, -0.05, 0.77, 47],
        switchback: [-5, 95, 346.5, -0.56, 0.04, 39],
        terminal: [8, 115, 453.5, 2.72, -0.03, 29],
        neighbour: [-3, 118, -11.5, -2.67, -0.13, 42],
        walk: [6.25, 114.45, 386.5, 3.04, -0.04, 40],
        south: [-5, 31.9, 447.5, -2.36, 0.1, 6],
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
