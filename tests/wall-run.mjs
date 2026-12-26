// Matched wall runs, launch and climb captures at the same lighting time, including a chunk crossing.
import { chromium } from 'playwright'
import { writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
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
    window.wallShots = (name, x, y, z, yaw, pitch, count) => {
      const g = new Game(0)
      g.position.set(x, y, z)
      g.world.update(g.position)
      g.yaw = yaw
      g.pitch = pitch
      g.keys.add(actions.forward)
      g.keys.add(actions.run)
      g.key(actions.wall_run)
      for (let i = 0; i < count; i++) {
        if (name === 'jump' && i === 28) g.key(actions.jump)
        g.tick(timestep)
      }
      const run = g.wallRun
      if (name === 'jump' ? !run.kick : !run.active) throw Error('Missing wall action ' + name)
      if (name === 'crossing' && g.world.center.z !== 0) throw Error('No chunk crossing')
      const draw = () => {
        view.antiAlias.reset()
        view.draw(g, 0, 4, 'game', true)
        const gl = view.renderer.getContext()
        if (gl.getError() !== gl.NO_ERROR) throw Error('GL error')
        return view.renderer.domElement.toDataURL('image/jpeg', 0.94).split(',')[1]
      }
      const effect = draw()
      const pose = view.camera.quaternion.clone()
      if (['right', 'marquee', 'roof'].includes(name)) {
        const up = view.camera.up.clone().applyQuaternion(pose)
        if (up.dot(run.normal) < 0.99999) throw Error('Camera floor misses wall ' + name)
        if (view.camera.getWorldDirection(up).dot(g.dir) < 0.99999)
          throw Error('Reticle off target')
      }
      // Compare only the compositing pass. Preserve the exact camera pose and field of view.
      const fields = view.powerEffects
      const update = fields.update.bind(fields)
      fields.update = (v, g) => update(v, g, false)
      const plain = draw()
      fields.update = update
      if (!pose.equals(view.camera.quaternion)) throw Error('Unmatched camera')
      return { effect, plain, bank: run.roll, position: g.position.toArray() }
    }
  })
  for (const [name, ...args] of [
    ['street', 15, 0, -13.45, -1.7, -0.08, 23],
    ['marquee', 15, 0, -13.45, -1.7, -0.08, 27],
    ['edge', 15, 35, -13.45, -1.7, -0.35, 67],
    ['right', 38, 12, -13.45, 1.77, -0.27, 29],
    ['roof', 15, 69, -13.45, -1.74, -0.45, 29],
    ['crossing', 13.45, 15, 68, 0, -0.24, 21],
    ['climb', 13.45, 4, -21, -Math.PI / 2, 0, 44],
    ['jump', 38, 18, -13.45, 1.73, -0.28, 37],
  ]) {
    const pair = await page.evaluate((a) => window.wallShots(...a), [name, ...args])
    assert.deepEqual(errors, [])
    assert.ok(pair.plain !== pair.effect, name)
    console.log(name, pair.bank, pair.position)
    for (const mode of ['effect', 'plain'])
      await writeFile(
        'artifacts/wall-' + name + '-' + mode + '.jpg',
        Buffer.from(pair[mode], 'base64'),
      )
  }
} finally {
  await browser.close()
}
