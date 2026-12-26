// Match the camera, clock and preset across powers, including streamed city boundaries.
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
    const g = new Game(1)
    window.shot = (x, y, z, yaw, pitch, mode) => {
      g.powers.reset()
      g.range = undefined
      g.position.set(x, y, z)
      g.world.update(g.position)
      g.street.traffic.tick(0, g.position)
      g.position.set(x, y, z)
      g.pitch = pitch
      g.yaw = yaw
      if (mode.includes('well')) g.key(actions.gravity_well)
      if (mode.includes('scan')) g.key(actions.spectral)
      if (mode.includes('both')) {
        g.key(actions.gravity_well)
        g.key(actions.spectral)
        g.key(actions.overclock)
      }
      for (let i = 0; i < 100; i++) {
        g.powers.tick(timestep, timestep)
        g.range?.tick(g, timestep, timestep)
      }
      if (mode === 'orbit' || mode === 'burst') {
        g.key(actions.gravity_well)
        for (let i = 0; i < 100; i++) g.tick(timestep)
        if (mode === 'burst') {
          g.key(actions.gravity_well)
          for (let i = 0; i < 18; i++) g.tick(timestep)
        }
      }
      view.antiAlias.reset()
      view.draw(g, 0, 4, 'game', true)
      const canvas = view.renderer.domElement
      return canvas.toDataURL('image/jpeg', 0.94).split(',')[1]
    }
  })
  for (const [name, pose] of Object.entries({
    street: [0, 0, 0, -0.08, 0.055],
    flight: [0, 65, -65, -0.55, -0.49],
    roof: [21, 123, -13, 0.9, -0.44],
    motion: [0, 0, 0, -0.08, 0.055],
  })) {
    const modes =
      name === 'motion'
        ? ['orbit', 'burst']
        : name === 'street'
          ? ['plain', 'well', 'scan', 'both']
          : ['plain', 'scan', 'both']
    const shots = new Set()
    for (const mode of modes) {
      const data = await page.evaluate(([pose, mode]) => window.shot(...pose, mode), [pose, mode])
      await writeFile('artifacts/powers-' + name + '-' + mode + '.jpg', Buffer.from(data, 'base64'))
      assert.deepEqual(errors, [])
      shots.add(data)
    }
    assert.equal(shots.size, modes.length)
  }
} finally {
  await browser.close()
}
