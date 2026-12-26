// Chrome captures of a held pedestrian, release, side-on wall contact and the resulting tumble.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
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
    const { View } = await import('/src/render/view.ts')
    const { actions } = await import('/src/core/actions.ts')
    const view = new View()
    view.resize(1)
    await Promise.all([view.pedestriansReady, view.courierReady])
    let g, person, car
    window.throwAt = (vehicle) => {
      g = new Game(0)
      g.position.set(0, 0, 0)
      g.selectToolSlot(1)
      g.tick(timestep)
      const foot = g.street.traffic.foot
      const walker = foot.walkers.find((w) => !w.indoors && !w.threshold)
      walker.p.set(0, 0.3, -5)
      g.yaw = 0
      g.pitch = -0.14
      g.click()
      person = foot.fallen.find((p) => p.id === walker.id)
      if (!person) throw Error('Missing grab')
      g.flight = true
      if (vehicle) g.position.set(0, 0, 10)
      else g.position.set(27, 5, 4)
      g.yaw = g.pitch = 0
      for (let i = 0; i < 80; i++) g.tick(timestep)
      if (vehicle) {
        const t = g.street.traffic
        car = t.parked.find((c) => c.kind === 'coupe')
        t.cars = []
        t.express.cars = []
        t.parked = [car]
        car.p.set(0.85, 0.05, -7)
        car.prev.copy(car.p)
        car.lastYaw = car.yaw = Math.PI / 2
        g.pitch = -0.106
      } else g.yaw = -0.3
      g.click()
      if (!person.ragdoll) throw Error('Missing rig')
    }
    window.throwAt(false)
    window.frame = (steps, scan = false, vehicle = false) => {
      if (vehicle) window.throwAt(true)
      if (scan) g.key(actions.spectral)
      for (let i = 0; i < steps; i++) g.tick(timestep)
      if (vehicle && !car.free) throw Error('Missing vehicle recoil')
      const p = person.ragdoll.centre
      g.position.set(p.x - 3, p.y - g.eyeHeight + 0.4, p.z + 2.35)
      g.yaw = Math.atan2(-3, 2.35)
      g.pitch = -0.1
      if (car) {
        g.position.set(-4, 0.85, -2.3)
        g.yaw = -0.82
        g.pitch = -0.32
      }
      view.antiAlias.reset()
      view.draw(g, 0, 4 + g.time, 'game', true)
      if (!view.pedestrians.batches.find((b) => b.name === 'ragdoll')?.count)
        throw Error('Missing rig instance')
      const gl = view.renderer.getContext()
      if (gl.getError() !== gl.NO_ERROR) throw Error('GL error')
      return [p.toArray(), view.renderer.domElement.toDataURL('image/jpeg', 0.95).split(',')[1]]
    }
  })
  for (const [label, steps] of [
    ['release', 1],
    ['flight', 6],
    ['hit', 2],
    ['bounce', 9],
    ['tumble', 18],
    ['scan', 20],
    ['landing', 90],
    ['car', 7],
    ['recoil', 10],
  ]) {
    const [position, data] = await page.evaluate(
      ([n, s, v]) => window.frame(n, s, v),
      [steps, label === 'scan' || label === 'landing', label === 'car'],
    )
    console.log(label, position)
    await writeFile('artifacts/ragdoll-' + label + '.jpg', Buffer.from(data, 'base64'))
    assert.deepEqual(errors, [])
  }
} finally {
  await browser.close()
}
