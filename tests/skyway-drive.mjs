// Drive the live network through the surface fork, an elevated right turn,
// and a return to the surface. Capture real chase-camera frames in Chrome.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 820 } })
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
    const { Motor } = await import('/src/core/motor-vehicle.ts')
    const view = new View()
    view.resize(1)
    await view.pedestriansReady
    window.prepare = (returning) => {
      const g = new Game(0),
        street = g.street,
        t = street.traffic
      g.position.set(returning ? 625 : 338, returning ? 49 : 0.05, returning ? 318.38 : 325.625)
      g.world.update(g.position)
      t.stream(g.position)
      const entry = t.express.entries.get('320,320/0')
      let car
      if (returning) {
        const edge = g.world.ways
          .flatMap((b) => b.edges)
          .find((e) => e.from === 'S30/63300/31838/2' && e.kind === 'sky')
        car = new Motor(
          -99999,
          'coupe',
          { edge, pass: false, offset: 0, branch: false },
          5,
          t.network,
        )
        car.p.copy(edge.points[0].p)
        car.p.x -= 5
        car.yaw = -Math.PI / 2
        t.express.cars = t.express.cars.filter((c) => c.p.distanceTo(car.p) > 10)
        t.express.cars.push(car)
      } else {
        car = new Motor(987, 'coupe', entry.street, entry.streetS - 0.01, t.network)
        car.pose()
        t.cars.push(car)
      }
      car.prev.copy(car.p)
      car.speed = 10
      street.seat = { car, keys: g.keys, drive: true }
      g.keys.add('KeyW')
      street.key(g, 'KeyM')
      let turn = false,
        slip = false
      window.advance = (end) => {
        while (g.time < end - 1e-4) {
          const p = car.p.clone()
          g.tick(1 / 60)
          if (p.distanceTo(car.p) > 0.65) throw Error('Jump at ' + p.toArray())
          const e = car.journey?.edge
          if (e?.kind === (returning ? 'exit' : 'entry')) slip = true
          if (!returning && !turn && e?.kind === 'sky') {
            street.key(g, 'KeyD')
            turn = true
          }
          if ((returning && slip && !e) || (!returning && car.p.z > 414)) break
        }
        view.draw(g, 0, g.time, 'game', true)
        return {
          p: car.p.toArray(),
          slip,
          kind: car.journey?.edge.kind,
          jpeg: view.renderer.domElement.toDataURL('image/jpeg', 0.94).split(',')[1],
        }
      }
    }
  })
  for (const returning of [false, true]) {
    await page.evaluate((flag) => window.prepare(flag), returning)
    for (const time of returning ? [10, 24, 150] : [5, 20, 33, 150]) {
      const { p, slip, kind, jpeg } = await page.evaluate((t) => window.advance(t), time)
      console.log(returning, time, p, kind)
      await writeFile(
        'artifacts/skyway-' + (returning ? 'exit' : 'entry') + '-' + time + '.jpg',
        Buffer.from(jpeg, 'base64'),
      )
      if (time === 150) {
        assert.ok(slip)
        if (returning) assert.ok(!kind && p[1] < 0.2)
        else assert.ok(p[2] > 414 && p[1] > 40)
      }
    }
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
