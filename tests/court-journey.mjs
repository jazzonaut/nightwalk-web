// A continuous Chrome playthrough using walking input. Optional frame output for the catalog film.
import { chromium } from 'playwright'
import { mkdir, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const frames = process.env.COURT_FRAMES === '1'
const root = 'artifacts/court-film'
if (frames) await mkdir(root, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1152, height: 648 } })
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
    const { nearestCourt, courtsNear, courtKit } = await import('/src/core/sky-courts.ts')
    const { portHint } = await import('/src/core/port-transit.ts')
    const g = new Game(0),
      v = new View()
    v.resize(1)
    await Promise.all([v.pedestriansReady, v.city.furnishings.ready])
    const c = courtsNear(0, 402.5, 2)[0]
    const p = g.position
    p.set(c.x, 0, c.z - c.reach)
    p.copy(nearestCourt(p).p)
    g.world.update(p)
    g.ground = true
    const north = c.z - c.reach,
      south = c.z + c.reach
    const liner = g.world.skyLinks.find((l) => l.north.z === c.z).lines[0]
    // Each target is a point to walk towards. During travel release all direction keys.
    const segments = [
      [20, 'z', c.lines[1].z, Math.PI],
      [22, 'z', north, Math.PI],
      [27, 'x', courtKit.walk, -Math.PI / 2],
      [35, 'z', c.lines[5].z, Math.PI],
      [49, null, 0, Math.PI],
      [52, 'z', south, Math.PI],
      [58, 'x', -courtKit.lift, Math.PI / 2],
      [66, null, 0, Math.PI],
      [72, 'z', c.lines[7].z, Math.PI],
      [86, null, 0, Math.PI],
      [89, 'z', south, 0],
      [95, 'x', courtKit.walk, -Math.PI / 2],
      [107, null, 0, Math.PI],
      [113, 'z', liner.z, Math.PI],
      [127, null, 0, Math.PI],
      [131, 'z', liner.z + liner.run + liner.length / 2 + 4, Math.PI],
    ]
    window.next = (target, draw, save) => {
      while (g.time < target - 0.001) {
        const [, axis, goal, yaw] = segments.find(([end]) => end > g.time + 0.001)
        g.keys.clear()
        g.yaw = yaw
        if (axis && Math.abs(goal - p[axis]) > 0.45) g.keys.add('KeyW')
        g.tick(1 / 60)
        if (!g.ground || g.flight || g.riddenCable)
          throw Error('Floor lost ' + JSON.stringify([g.time, p]))
      }
      let jpeg = ''
      if (draw) {
        const t = g.time
        g.pitch = 0.048
        if (t > 3 && t < 20) {
          g.yaw = Math.PI + 0.84 * Math.sin(((t - 3) * Math.PI) / 17)
          g.pitch = 0.14 * Math.sin(t * 0.36)
        }
        if (t > 35 && t < 49) {
          g.yaw = Math.PI - 1.21 * Math.sin(((t - 35) * Math.PI) / 14)
          g.pitch = -0.31 * Math.sin(((t - 35) * Math.PI) / 14)
        }
        if (t > 72 && t < 86) {
          g.yaw = Math.PI + 0.78 * Math.sin(((t - 72) * Math.PI) / 14)
          g.pitch = -0.23
        }
        if (t > 95 && t < 107) g.yaw = Math.PI + (1.12 * (107 - t)) / 12
        if (t > 113 && t < 127) {
          g.yaw = Math.PI + 0.88 * Math.sin(((t - 113) * Math.PI) / 14)
          g.pitch = -0.18
        }
        v.draw(g, 0, t, 'game', true)
        const gl = v.renderer.getContext()
        if (gl.getError()) throw Error('WebGL error')
        if (save) jpeg = v.renderer.domElement.toDataURL('image/jpeg', 0.94).split(',')[1]
      }
      return { p: p.toArray(), hint: portHint(g), jpeg }
    }
  })
  let frame = 0
  for (const [start, end] of [
    [0, 3],
    [13, 20],
    [27, 33],
    [36, 49],
    [52, 57],
    [73, 86],
    [89, 94],
    [103, 112],
    [114, 130],
  ]) {
    const rate = frames ? 20 : 1
    for (let step = 0; step < (end - start) * rate; step++) {
      const t = start + step / rate
      const { p, hint, jpeg } = await page.evaluate(
        ([t, save]) => window.next(t, true, save),
        [t, frames],
      )
      if (frames)
        await writeFile(
          root + '/' + String(frame++).padStart(5, '0') + '.jpg',
          Buffer.from(jpeg, 'base64'),
        )
      if (step === 0) console.log(t, p, hint)
    }
  }
  const status = await page.evaluate(() => window.next(131, true, false))
  console.log('arrival', status.p, status.hint, frame, 'frames')
  assert.ok(Math.abs(status.p[1] - 112.5) < 0.01 && status.p[2] > 345 && status.p[2] < 356)
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
