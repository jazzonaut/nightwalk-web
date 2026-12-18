import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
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
  const captures = await page.evaluate(async () => {
    const { Game } = await import('/src/core/game.ts')
    const { View } = await import('/src/render/view.ts')
    const { garage } = await import('/src/core/motor.ts')
    const { roadTraffic, core, scenery } = await import('/src/core/config.ts')
    const view = new View()
    view.resize(1)
    const dt = 1 / 60,
      images = {}
    for (const [index, kind] of garage.entries()) {
      const g = new Game(1)
      g.tick(dt)
      const t = g.street.traffic,
        car = t.parked.find((c) => c.kind === 'coupe')
      g.position.copy(car.p)
      g.pitch = 1.5
      g.key('KeyF')
      for (let j = 0; j <= index; j++) g.key('KeyE')
      if (g.street.seat?.car !== car || car.kind !== kind) throw Error(kind)
      t.cars = []
      t.parked = [car]
      t.express.cars = []
      car.p.set(-2, 0.05, -10)
      car.prev.copy(car.p)
      car.lastYaw = car.yaw = 0
      car.speed = kind === 'lowrider' ? 3 : kind === 'monster' ? 7 : 16
      g.key('KeyG')
      const keys = g.keys
      keys.add('KeyW')
      if (kind === 'drift') keys.add('KeyA')
      if (kind === 'superbike') keys.add('KeyE')
      if (kind === 'rocket') keys.add('ShiftLeft')
      const frames = [44, 32, 19, 24, 45, 34][index]
      for (let i = 0; i <= frames; i++) {
        if (i === 4) {
          if (kind === 'lowrider') {
            keys.add('KeyA')
            g.key('KeyE')
          }
          if (['rocket', 'monster', 'monowheel'].includes(kind)) g.key('Space')
        }
        if (i === 25 && kind === 'monster') g.key('KeyE')
        if (i === 28 && kind === 'monowheel') g.key('Space')
        car.free.advance(car, keys, t, g.world, dt)
        t.time += dt
        g.time += dt
        g.position.copy(car.p)
        g.position.y = car.roof
        g.pitch = -roadTraffic.driver_pitch_radians
        g.yaw = car.yaw + Math.PI + 0.53
        if (i % 2 === 0 || i === frames) view.draw(g, dt, 4 + i * dt, 'game', true)
      }
      if (view.renderer.getContext().getError() || !view.motors.pools.get(kind).count)
        throw Error(kind)
      const { garageFX, jets } = view.motors
      if (kind === 'rocket') {
        if (jets.count !== 2 || jets.instanceColor.getY(0) <= 0)
          throw Error('Missing rocket plumes')
      } else if (
        !garageFX.visible ||
        !garageFX.count ||
        garageFX.count > garageFX.instanceMatrix.count ||
        !garageFX.instanceMatrix.array.every(Number.isFinite)
      )
        throw Error('Missing or invalid ' + kind + ' effects')
      images[kind] = view.renderer.domElement.toDataURL('image/jpeg', 0.94).split(',')[1]
      core.graphics.speed_effects = false
      view.draw(g, 0, 4 + frames * dt, 'game', true)
      if (garageFX.visible || (jets.count && jets.instanceColor.getY(0) > 0))
        throw Error('Speed effects still visible')
      core.graphics.speed_effects = true
      scenery.fleet.garage_glow = 0
      view.draw(g, 0, 4 + frames * dt, 'game', true)
      if (garageFX.visible) throw Error('Zero glow still visible')
      scenery.fleet.garage_glow = 1
    }
    return images
  })
  for (const [kind, image] of Object.entries(captures))
    await writeFile('artifacts/fx-' + kind + '.jpg', Buffer.from(image, 'base64'))
  assert.deepEqual(errors, [])
  console.log(Object.keys(captures))
} finally {
  await browser.close()
}
