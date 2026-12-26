import { chromium } from 'playwright'
// Optional matched Moonport cameras. Each invocation gets a fresh simulation and renderer.
const courts = process.env.COURTS
if (courts !== undefined && !['off', 'on'].includes(courts)) throw Error('COURTS must be on or off')
const moonport = process.env.MOONPORT
if (moonport !== undefined && !['on', 'off'].includes(moonport))
  throw Error('MOONPORT must be on or off')
const passes = ['WALLS', 'ROAD', 'MIRROR'].filter((key) => process.env[key])
if (passes.length > 1) throw new Error('Choose one of WALLS, ROAD or MIRROR')
const pass = passes[0]?.toLowerCase() ?? null
const browser = await chromium.launch({
  channel: 'chrome',
  args: process.env.UNCAPPED ? ['--disable-frame-rate-limit', '--disable-gpu-vsync'] : [],
})
try {
  const page = await browser.newPage({
    viewport: { width: 1920, height: Number(process.env.VIEWPORT_HEIGHT ?? 1080) },
  })
  await page.route('**/fixture.html', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<body style="margin:0"></body>' }),
  )
  await page.goto(new URL('/fixture.html', process.env.GAME_URL ?? 'http://localhost:5181').href)
  const levels =
    process.env.LEVELS || process.env.LEVEL
      ? await page.evaluate(async () =>
          (await import('/src/core/config.ts')).settingsMenu.performance.levels.map((l) => l.name),
        )
      : [undefined]
  if (process.env.LEVEL) {
    if (!levels.includes(process.env.LEVEL))
      throw Error('Unknown performance level ' + process.env.LEVEL)
    levels.splice(0, levels.length, process.env.LEVEL)
  }
  for (const level of levels) {
    if (level !== levels[0]) await page.reload()
    const metrics = await page.evaluate(measure, {
      level,
      pass,
      moonport,
      courts,
      fold: process.env.FOLD === 'on',
    })
    console.log(JSON.stringify(metrics, null, 2))
  }

  async function measure({ level, pass, moonport, courts, fold }) {
    if (courts) (await import('/src/core/config.ts')).worldgen.sky_courts.enabled = courts === 'on'
    if (moonport) {
      const { worldgen } = await import('/src/core/config.ts')
      worldgen.moonport.enabled = moonport === 'on'
    }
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
    if (fold) {
      g.powers.folding = true
      g.powers.fold = 1
    }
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
      fold,
      level,
      msaa,
      renderer: debug
        ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)
        : gl.getParameter(gl.RENDERER),
    }
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))
    // Time either the whole frame or one draw pass. WebGL elapsed-time
    // queries cannot nest. Count skipped passes even without GPU timers.
    let passQuery = null,
      drawFraction = 0
    if (pass) result.pass = pass
    if (pass === 'walls' || pass === 'road') {
      // Only the main camera's colour draw, excluding depth and reflections.
      const surface = pass === 'road' ? view.city.ground : view.city.walls
      const draw = view.renderer.renderBufferDirect.bind(view.renderer)
      view.renderer.renderBufferDirect = (camera, scene, geometry, material, object, group) => {
        if (camera !== view.camera || object !== surface)
          return draw(camera, scene, geometry, material, object, group)
        drawFraction = 1
        if (passQuery) gl.beginQuery(ext.TIME_ELAPSED_EXT, passQuery)
        draw(camera, scene, geometry, material, object, group)
        if (passQuery) gl.endQuery(ext.TIME_ELAPSED_EXT)
      }
    } else if (pass === 'mirror') {
      const render = view.renderer.render.bind(view.renderer)
      view.renderer.render = (scene, camera) => {
        if (camera !== view.mirror) return render(scene, camera)
        const target = view.city.mirror
        drawFraction = target.scissorTest ? target.scissor.w / target.height : 1
        if (passQuery) gl.beginQuery(ext.TIME_ELAPSED_EXT, passQuery)
        render(scene, camera)
        if (passQuery) gl.endQuery(ext.TIME_ELAPSED_EXT)
      }
    }
    const poses = courts
      ? [
          ['arcade', 2, 0.52, 42, 1, 393.5, 0],
          ['saloon', 31.95, 0.05, 42, 0, 402.5, 0],
          ['common', 114.45, -0.08, 4, 5, 407.5, 1.05],
          ['crossing', 53, -0.42, 42, 7, 404.5, 0],
        ]
      : moonport
        ? [
            ['quay', 2, 0.26, 2, 60, -74],
            ['gate', 46, 0.08, 14, 45, -71],
            ['roof', 89.7, 0.04, 33, 80, -163],
            ['orchard', 89.8, 0.18, 33, 98, -163, -0.13],
            ['express', 44, -0.02, 38, 64, -232, -2.2],
          ]
        : pass
          ? [
              ['street', 2, 0.12, 4],
              ['horizon', 2, 0, 4],
              ['up', 2, 0.54, 4],
              ['overhead', 2, 1.25, 4],
              ['turn', 2, -0.21, 4],
              pass === 'walls' ? ['flight', 60, -0.48, 4, 40, 12] : ['pavement', 2, -0.72, 4],
              ['wetRoof', 54, -0.45, 4, 220, 147],
            ]
          : [
              ['street', 2, 0.12, 4],
              ['skyline', 260, -0.2, 4],
              ['storm', 260, -0.2, 23],
              ['sky', 300, 0.75, 4],
            ]
    for (const [name, y, pitch, t, x = 0, z = 0, yaw = -0.25] of poses) {
      g.position.set(x, y - g.eyeHeight, z)
      g.pitch = pitch
      if (moonport || courts) g.time = t
      g.world.update(g.position)
      const intervals = [],
        gpu = [],
        queries = []
      let last = 0,
        draws = 0,
        coverage = 0
      for (let i = -30; i < 90; i++) {
        const now = await frame()
        if (i >= 0) intervals.push(now - last)
        last = now
        g.yaw = yaw + 0.001 * i
        const q = ext && i >= 0 ? gl.createQuery() : null
        drawFraction = 0
        if (pass) passQuery = q
        else if (q) gl.beginQuery(ext.TIME_ELAPSED_EXT, q)
        view.draw(g, 1 / 60, t + i / 120, 'game', prefs.wet)
        if (pass && i >= 0) {
          if (!drawFraction) {
            if (q) gl.deleteQuery(q)
            continue
          }
          draws++
          coverage += drawFraction
        }
        if (q) {
          if (!pass) gl.endQuery(ext.TIME_ELAPSED_EXT)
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
      if (pass) result[name].draws = draws
      if (pass === 'mirror') result[name].meanHeightFraction = coverage / intervals.length
    }
    return result
  }
} finally {
  await browser.close()
}
