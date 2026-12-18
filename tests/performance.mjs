import { chromium } from 'playwright'
const browser = await chromium.launch({
  channel: 'chrome',
  args: process.env.UNCAPPED ? ['--disable-frame-rate-limit', '--disable-gpu-vsync'] : [],
})
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
  await page.route('**/fixture.html', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<body style="margin:0"></body>' }),
  )
  await page.goto(new URL('/fixture.html', process.env.GAME_URL ?? 'http://localhost:5181').href)
  const levels = process.env.LEVELS
    ? await page.evaluate(async () =>
        (await import('/src/core/config.ts')).settingsMenu.performance.levels.map((l) => l.name),
      )
    : [undefined]
  for (const level of levels) {
    if (level !== levels[0]) await page.reload()
    const metrics = await page.evaluate(measure, level)
    console.log(JSON.stringify(metrics, null, 2))
  }

  async function measure(level) {
    const { Game } = await import('/src/core/game.ts')
    const { View } = await import('/src/render/view.ts')
    const { defaults, applySettings, performanceLevels } = await import('/src/ui/preferences.ts')
    const view = new View()
    const prefs = {
      ...defaults,
      ...performanceLevels(view.antiAlias.supported).find((l) => l.name === level)?.values,
    }
    applySettings(prefs)
    const g = new Game(0)
    const msaa = view.antiAlias.configure(prefs.msaa, prefs.fxaa, prefs.taa)
    view.resize(prefs.scale)
    g.world.update(g.position)
    view.draw(g, 0, 0, 'game', prefs.wet)
    for (let i = 0; i < 600; i++) view.effects.traffic.update(g.position, 0.1, g.world)
    g.climbed.add('0/0/0')
    g.collected.add('0/0/0')
    const gl = view.renderer.getContext(),
      ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'),
      debug = gl.getExtension('WEBGL_debug_renderer_info')
    const result = {
      level,
      msaa,
      renderer: debug
        ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)
        : gl.getParameter(gl.RENDERER),
    }
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))
    for (const [name, y, pitch, t] of [
      ['street', 2, 0.12, 4],
      ['skyline', 260, -0.2, 4],
      ['storm', 260, -0.2, 23],
      ['sky', 300, 0.75, 4],
    ]) {
      g.position.set(0, y - g.eyeHeight, 0)
      g.pitch = pitch
      g.world.update(g.position)
      const intervals = [],
        gpu = [],
        queries = []
      let last = 0
      for (let i = -30; i < 90; i++) {
        const now = await frame()
        if (i >= 0) intervals.push(now - last)
        last = now
        g.yaw = -0.25 + 0.001 * i
        const q = ext && i >= 0 ? gl.createQuery() : null
        if (q) gl.beginQuery(ext.TIME_ELAPSED_EXT, q)
        view.draw(g, 1 / 60, t + i / 120, 'game', prefs.wet)
        if (q) {
          gl.endQuery(ext.TIME_ELAPSED_EXT)
          queries.push(q)
        }
      }
      for (let i = 0; queries.length && i < 30; i++) {
        await frame()
        if (gl.getParameter(ext.GPU_DISJOINT_EXT)) {
          gpu.length = 0
          break
        }
        while (queries.length && gl.getQueryParameter(queries[0], gl.QUERY_RESULT_AVAILABLE)) {
          const q = queries.shift()
          gpu.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6)
          gl.deleteQuery(q)
        }
      }
      const stats = (a) =>
        a.length
          ? [0.5, 0.95].map((p) => +a.sort((a, b) => a - b)[Math.floor(a.length * p)].toFixed(2))
          : null
      result[name] = { frameMs: stats(intervals), gpuMs: stats(gpu) }
    }
    return result
  }
} finally {
  await browser.close()
}
