import { defaults, performanceLevels } from '../src/ui/preferences.ts'
import { build, preview } from 'vite'
import { chromium } from 'playwright'
import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'

function report({ scene, frame, gpu, active, simulation }) {
  assert.equal(frame.length, 600)
  const stats = (a) => {
    a.sort((a, b) => a - b)
    return [
      a.reduce((x, y) => x + y, 0) / a.length,
      ...[0.5, 0.95, 0.99].map((p) => a[Math.floor(p * a.length)]),
      a.at(-1),
    ]
      .map((x) => x.toFixed(2))
      .join(' ')
  }
  console.log(scene, 'frame', stats(frame), 'gpu', gpu.length ? stats(gpu) : 'unavailable')
  if (active && simulation) {
    assert.equal(active.length, frame.length)
    assert.equal(simulation.length, frame.length)
    console.log(scene, 'active', stats(active), 'simulation', stats(simulation))
  }
}
console.log('Milliseconds: mean median p95 p99 max')
if (process.argv[2]) {
  const lines = readFileSync(process.argv[2], 'utf8').split(/\r?\n/)
  const rows = lines.filter((l) => l.startsWith('RESULT '))
  assert.equal(rows.length, 4)
  for (const line of rows) report(JSON.parse(line.slice(7)))
  process.exit(0)
}
// Inject timing hooks only into a separate production build.
const config = { build: { outDir: 'artifacts/benchmark-dist' } }
await build({
  ...config,
  plugins: [
    {
      name: 'benchmark',
      enforce: 'pre',
      transform(code, id) {
        if (!id.endsWith('/src/main.ts')) return
        // Measure through the end of the gameplay frame regardless of the
        // current audio arguments. Fail at build time if the hook moves.
        const draw = /^  sound\.update\(game, playing && !tour,.*$/m
        if (!code.includes('game.advance(dt)') || !draw.test(code))
          throw Error('Missing frame timing hook')
        return code
          .replace(
            'game.advance(dt)',
            'window.measureStart?.(game,view);game.advance(dt);window.simulationEnd?.()',
          )
          .replace(draw, (call) => call + '; window.measureEnd?.()')
      },
    },
  ],
})
const server = await preview({ ...config, preview: { port: 4185, host: '127.0.0.1' } })
const browser = await chromium.launch({
  channel: 'chrome',
  args: process.env.UNCAPPED ? ['--disable-frame-rate-limit', '--disable-gpu-vsync'] : [],
})
try {
  const viewport = { width: 1920, height: Number(process.env.VIEWPORT_HEIGHT ?? 1080) }
  const page = await browser.newPage({ viewport })
  const level = performanceLevels([0, 2, 4, 8]).find(({ name }) => name === process.env.LEVEL)
  if (process.env.LEVEL && !level) throw Error('Unknown performance level ' + process.env.LEVEL)
  if (level)
    await page.addInitScript(
      (values) => localStorage.setItem('nightwalk', JSON.stringify(values)),
      level.values,
    )
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(server.resolvedUrls.local[0])
  for (const name of ['New game', 'Start game'])
    await page.getByRole('button', { name, exact: true }).click()
  await page.locator('#boot').waitFor({ state: 'detached' })
  await page.waitForTimeout(1800)
  const results = await page.evaluate(async () => {
    const gl = document.querySelector('canvas').getContext('webgl2')
    const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2')
    const debug = gl.getExtension('WEBGL_debug_renderer_info')
    const result = {
      device: debug && gl.getParameter(debug.UNMASKED_RENDERER_WEBGL),
      size: [gl.drawingBufferWidth, gl.drawingBufferHeight],
      rows: [],
    }
    for (const [scene, y, pitch] of [
      ['street', 3, 0.12],
      ['skyline', 260, -0.2],
      ['sky', 300, 0.75],
      ['traversal', 260, -0.45],
    ]) {
      const frame = [],
        active = [],
        simulation = [],
        gpu = [],
        queries = []
      let i = scene === 'street' ? -600 : -240,
        last = 0
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(Error('No active session')), 90000)
        let camera
        window.measureStart = (g, view) => {
          camera = view.camera
          const now = performance.now()
          if (i >= 0) {
            frame.push(now - last)
            if (ext) {
              const q = gl.createQuery()
              gl.beginQuery(ext.TIME_ELAPSED_EXT, q)
              queries.push(q)
            }
          }
          last = now
          g.flight = true
          g.velocity.setScalar(0)
          g.position.set(1, y - g.eyeHeight, 8 - (scene === 'traversal' ? Math.max(i, 0) : 0))
          g.pitch = pitch
          g.yaw = -0.25 + Math.max(i, 0) * 0.00025
          g.renderOffset.setScalar(0)
          g.world.update(g.position)
        }
        // Include streaming in simulation. Active time also includes any
        // wait for the graphics driver while submitting the frame.
        window.simulationEnd = () => {
          if (i >= 0) simulation.push(performance.now() - last)
        }
        window.measureEnd = () => {
          if (i >= 0) {
            if (ext) gl.endQuery(ext.TIME_ELAPSED_EXT)
            active.push(performance.now() - last)
          }
          if (++i === 600) {
            result[scene] = [...camera.position.toArray(), camera.fov]
            clearTimeout(timeout)
            delete window.measureStart
            delete window.simulationEnd
            delete window.measureEnd
            resolve()
          }
        }
      })
      if (queries.length) {
        // Uncapped callbacks can run through a frame-count limit before
        // the GPU finishes. Poll outside the sample window in wall time.
        const deadline = performance.now() + 1000
        while (
          performance.now() < deadline &&
          !gl.getQueryParameter(queries.at(-1), gl.QUERY_RESULT_AVAILABLE)
        )
          await new Promise((resolve) => setTimeout(resolve, 5))
        if (
          gl.getQueryParameter(queries.at(-1), gl.QUERY_RESULT_AVAILABLE) &&
          !gl.getParameter(ext.GPU_DISJOINT_EXT)
        )
          for (const q of queries) gpu.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6)
        for (const q of queries) gl.deleteQuery(q)
      }
      result.rows.push({ scene, frame, gpu, active, simulation })
    }
    return result
  })
  assert.deepEqual(errors, [])
  const scale = level?.values.scale ?? defaults.scale
  assert.deepEqual(results.size, [
    Math.round(viewport.width * scale),
    Math.round(viewport.height * scale),
  ])
  writeFileSync('artifacts/web-bench.json', JSON.stringify(results))
  const { rows, ...info } = results
  console.log(info)
  rows.forEach(report)
} finally {
  await browser.close()
  await server.close()
}
