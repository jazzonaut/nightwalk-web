// Time the same junction through a live Gravity Well, collapse and settled poses in Chrome.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  await page.route('**/fixture.html', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<body style="margin:0"></body>' }),
  )
  await page.goto('http://localhost:5181/fixture.html')
  const result = await page.evaluate(async (level) => {
    const { Game, timestep } = await import('/src/core/game.ts')
    const { View } = await import('/src/render/view.ts')
    const { actions } = await import('/src/core/actions.ts')
    const { defaults, performanceLevels, applySettings } = await import('/src/ui/preferences.ts')
    const view = new View()
    const preset = performanceLevels(view.antiAlias.supported).find((p) => p.name === level)
    if (!preset) throw Error('Unknown preset ' + level)
    const prefs = { ...defaults, ...preset.values }
    applySettings(prefs)
    view.antiAlias.configure(prefs.msaa, prefs.fxaa, prefs.taa)
    view.resize(prefs.scale)
    await Promise.all([view.pedestriansReady, view.courierReady, view.city.texturesReady])
    const g = new Game(0)
    g.position.set(0, 0, 0)
    g.tick(timestep)
    g.pitch = g.yaw = 0
    const rigs = view.pedestrians.batches.find((b) => b.name === 'ragdoll')
    const gl = view.renderer.getContext()
    const send = gl.texSubImage2D.bind(gl)
    const pixels = rigs.material.uniforms.jointFrames.value.image.data
    let bytes = 0
    gl.texSubImage2D = (...args) => {
      if (args[8] === pixels) bytes += args[4] * args[5] * 16
      return send(...args)
    }
    const stats = (a) =>
      [0.5, 0.95].map((p) => +a.sort((a, b) => a - b)[Math.floor(p * a.length)].toFixed(2))
    async function sample(frames, skip = 0) {
      const intervals = [],
        simulation = [],
        uploads = [],
        visible = []
      let last = 0
      for (let i = -skip - 1; i < frames; i++) {
        const now = await new Promise((resolve) => requestAnimationFrame(resolve))
        const start = performance.now()
        g.tick(timestep)
        const cpu = performance.now() - start
        bytes = 0
        view.draw(g, timestep, 4 + g.time, 'game', prefs.wet)
        if (i >= 0) {
          intervals.push(now - last)
          simulation.push(cpu)
          uploads.push(bytes)
          visible.push(rigs.count)
        }
        last = now
      }
      return {
        frameMs: stats(intervals),
        tickMs: stats(simulation),
        poseBytes: stats(uploads),
        visible: stats(visible),
      }
    }
    const street = await sample(60, 40)
    g.key(actions.gravity_well)
    const well = await sample(60, 39)
    g.key(actions.gravity_well)
    const release = await sample(60)
    const count = g.street.traffic.foot.fallen.filter((p) => p.ragdoll).length
    for (let i = 0; i < 420; i++) g.tick(timestep)
    const settled = await sample(60, 10)
    const frozenPose = () => {
      bytes = 0
      view.antiAlias.reset()
      view.draw(g, 0, 4 + g.time, 'game', prefs.wet)
      return [view.renderer.domElement.toDataURL(), bytes]
    }
    const [image, unchanged] = frozenPose()
    if (unchanged) throw Error('Repeated pose uploaded again')
    // Drop the texture as in context recovery. Every visible slot must return.
    rigs.material.uniforms.jointFrames.value.dispose()
    view.pedestrians.poses.invalidate()
    const [restored, reloaded] = frozenPose()
    if (!reloaded || restored !== image) throw Error('Pose texture did not recover')
    if (gl.getError() !== gl.NO_ERROR) throw Error('WebGL error')
    return { level, count, street, well, release, settled }
  }, process.env.LEVEL ?? 'Medium')
  console.log(JSON.stringify(result))
  assert.deepEqual(errors, [])
  assert.ok(result.count > 0 && result.release.visible[1] > 0)
  assert.ok(
    result.release.poseBytes[1] > 0 && result.release.poseBytes[1] <= result.count * 10 * 16 * 4,
  )
  assert.equal(result.settled.poseBytes[0], 0)
} finally {
  await browser.close()
}
