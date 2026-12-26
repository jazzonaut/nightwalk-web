// Matched Kinesis captures in Chrome, with a live vehicle and a cross-cell personal rewind.
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'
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
    const { Game, timestep } = await import('/src/core/game.ts')
    const { actions } = await import('/src/core/actions.ts')
    const { View } = await import('/src/render/view.ts')
    const view = new View()
    view.resize(1)
    await Promise.all([view.pedestriansReady, view.courierReady])
    let g
    function reset() {
      g = new Game(0)
      g.position.set(0, 0, 0)
      g.selectToolSlot(1)
      g.tick(timestep)
    }
    function tick(n) {
      for (let i = 0; i < n; i++) g.tick(timestep)
    }
    window.renderKinesis = (name, before) => {
      if (!before) {
        if (name === 'grab') {
          reset()
          const v = g.street.traffic.cars.find(
            (c) => c.kind !== 'bus' && c.p.distanceTo(g.eye) < 30,
          )
          const d = v.p
            .clone()
            .setY(v.p.y + v.height / 2)
            .sub(g.eye)
          g.yaw = Math.atan2(-d.x, -d.z)
          g.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z))
          g.click()
          g.pitch = 0.17
          tick(60)
          if (!g.kinesis.holding) throw Error('Grab failed')
        } else if (name === 'throw') {
          g.click()
          tick(10)
        } else if (name === 'bus' || name === 'sky') {
          reset()
          const air = name === 'sky'
          if (air) tick(60)
          const target = air
            ? g.aircraft.pool.find(
                (c) => c.profile === 'drifter' && c.p.z < 0 && c.p.distanceTo(g.eye) < 35,
              )
            : g.street.traffic.cars.find((c) => c.kind === 'bus' && c.p.distanceTo(g.eye) < 30)
          const d = target.p
            .clone()
            .setY(target.roof - target.height / 2)
            .sub(g.eye)
          g.yaw = Math.atan2(-d.x, -d.z)
          g.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z))
          g.click()
          g.pitch = 0.46
          g.yaw = air ? -0.63 : 0.79
          tick(68)
          if ((air ? g.kinesis.aircraft : g.kinesis.car) !== target || target.p.y < 3)
            throw Error('Missed vehicle grab ' + name)
        } else if (name === 'sky-launch' || name === 'bus-launch') {
          g.click()
          tick(5)
          if (g.kinesis.holding) throw Error('Vehicle release failed')
        } else if (name === 'catch') {
          reset()
          g.pitch = g.yaw = 0
          g.key(actions.gravity_well)
          tick(100)
          const crowd = g.street.traffic.foot.fallen.filter((p) => p.motion?.centre.y > 4)
          if (crowd.length < 2) throw Error('Empty orbit')
          const closest = crowd.sort(
            (a, b) =>
              a.motion.centre.distanceToSquared(g.position) -
              b.motion.centre.distanceToSquared(g.position),
          )[0]
          const d = closest.motion.centre.clone().sub(g.eye)
          g.yaw = Math.atan2(-d.x, -d.z)
          g.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z))
          g.click()
          if (!g.kinesis.holds(closest)) throw Error('Missed orbital catch')
          g.wheel(-1)
          tick(60)
        } else if (name === 'fling') {
          g.key(actions.gravity_well)
          tick(4)
          if (!g.kinesis.holding) throw Error('Lost tether on collapse')
          g.click()
          tick(6)
        } else if (name === 'ledge') {
          reset()
          g.yaw = 2
          g.pitch = 0.52
          g.click(false, true)
          tick(21)
          if (!g.world.ledges.length) throw Error('No ledge')
        } else if (name === 'blink') {
          g.click(true)
          tick(6)
          if (!g.ground || g.position.y < 10) throw Error('Missed ledge')
          g.yaw = -0.73
          g.pitch = -0.48
        } else if (name === 'rewind') {
          reset()
          g.flight = true
          g.position.set(0, 65, -60)
          g.yaw = 0
          g.pitch = -0.42
          g.velocity.set(0, 0, -33)
          tick(30)
          if (g.world.center.z !== -2) throw Error('Missed crossing')
          g.click(true, true)
          tick(9)
          if (!g.kinesis.rewinding || g.world.center.z !== -1) throw Error('Missed rewind')
        }
      }
      const k = g.kinesis
      const saved = [k.holding, k.rewinding, k.pulse]
      const car = k.car,
        flight = k.flight,
        person = k.person
      if (before) {
        k.car = k.person = k.flight = undefined
        k.rewinding = false
        k.pulse = 0
      }
      view.antiAlias.reset()
      view.draw(g, 0, 4, 'game', true)
      if (before) {
        k.car = car
        k.flight = flight
        k.person = person
        k.rewinding = saved[1]
        k.pulse = saved[2]
      }
      const gl = view.renderer.getContext()
      if (gl.getError() !== gl.NO_ERROR) throw Error('GL error')
      return view.renderer.domElement.toDataURL('image/jpeg', 0.94).split(',')[1]
    }
  })
  for (const name of [
    'grab',
    'throw',
    'bus',
    'bus-launch',
    'sky',
    'sky-launch',
    'catch',
    'fling',
    'ledge',
    'blink',
    'rewind',
  ]) {
    const images = new Set()
    for (const before of [false, true]) {
      const data = await page.evaluate(([n, b]) => window.renderKinesis(n, b), [name, before])
      assert.deepEqual(errors, [])
      await writeFile(
        'artifacts/kinesis-' + name + (before ? '-plain' : '') + '.jpg',
        Buffer.from(data, 'base64'),
      )
      images.add(data)
    }
    assert.equal(images.size, 2, name)
  }
} finally {
  await browser.close()
}
