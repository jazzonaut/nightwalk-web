import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { worldgen } from '../src/core/config.ts'
const road = worldgen.roads.road_height
const sidewalk = road + worldgen.roads.curb_height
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
  await page.evaluate(
    (surfaces) => {
      window.surfaces = surfaces
    },
    { road, sidewalk },
  )
  await page.evaluate(async () => {
    const { Game } = await import('/src/core/game.ts')
    const { View } = await import('/src/render/view.ts')
    const g = new Game(0),
      v = new View()
    v.resize(0.85)
    v.renderer.domElement.style.cssText = 'display:block;width:100vw;height:100vh'
    window.view = v
    window.pose = ([x, y, z, yaw, pitch], wet = true) => {
      g.position.set(x, y - g.eyeHeight, z)
      g.yaw = yaw
      g.pitch = pitch
      g.world.update(g.position)
      v.draw(g, 0, 4, 'game', wet)
    }
    // Inspect the actual packed signs in a steep three-metre lane. Both
    // faces and the metalwork must step together between consecutive bays.
    const { dressPassage } = await import('/src/render/laneways.ts')
    const { StreetKit } = await import('/src/render/street-kit.ts')
    const { streetElevation } = await import('/src/core/street-elevation.ts')
    const kit = new StreetKit(new v.scene.constructor(), '', v.city.uniforms, 256)
    const lane = {
      across: true,
      line: 933.16,
      start: -465.5,
      end: -441,
      width: 3,
      ward: 7,
      seed: 1576552141,
      covered: false,
    }
    dressPassage(kit, lane, [], [])
    let beam,
      faces = 0
    const m = kit.instanceMatrix.array
    for (let i = 0; i < kit.count; i++) {
      const j = 16 * i
      const datum = kit.details.getZ(i)
      if (Math.abs(m[j + 10] - lane.width) < 1e-5) {
        beam = datum
        if (Math.abs(beam - streetElevation(m[j + 12], lane.line)) > 1e-4)
          throw Error('Crossbeam missed its bay')
      }
      const tag = kit.details.getX(i)
      if (tag >= 42 && tag < 74) {
        if (datum !== beam) throw Error('Detached sign face')
        faces++
      }
    }
    if (faces !== 8 || kit.datum !== -1) throw Error('Missing sign or leaked passage elevation')
    // Look along the slats at the end of the riverwalk bench.
    window.pose([42, 1.12, -69.8, -2.04, -0.29])
    const { checkBoxEnds } = await import('/tests/boxEnds.mjs')
    const quays = v.scene.getObjectByName('Quays and crossings')
    if (!quays.count) throw Error('Missing quay furniture')
    checkBoxEnds(quays, 0)
    window.pose([1, 3.4, 8, -0.25, -0.21])
  })
  await page.waitForFunction(
    () =>
      window.view.city.uniforms.puddleNoise.value.image?.complete &&
      window.view.city.uniforms.mineral.value.image?.complete &&
      window.view.city.uniforms.aggregate.value.image?.complete &&
      window.view.city.uniforms.windowMasks.value.image?.complete &&
      window.view.city.uniforms.shops.value.image?.complete,
  )
  // The first corner pole is at (11.9,11.9) with its lens over the footway. Isolate direct light without
  // changing lamp geometry, emissive materials or the background.
  const spill = await page.evaluate(() => {
    const { road, sidewalk } = window.surfaces
    const v = window.view
    const canvas = document.createElement('canvas')
    canvas.width = 960
    canvas.height = 540
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    v.resize(1)
    v.bloom.enabled = false
    const grid = v.city.uniforms.lampGrid.value
    const positions = grid.image.data.slice()
    const sample = (pose) => {
      window.pose(pose, false)
      ctx.drawImage(v.renderer.domElement, 0, 0)
      const pixels = ctx.getImageData(450, 240, 60, 60).data
      const rgb = [0, 0, 0]
      for (let i = 0; i < pixels.length; i += 4)
        for (let j = 0; j < 3; j++) rgb[j] += pixels[i + j] / 3600
      return rgb
    }
    const measure = (pose) => {
      const lit = sample(pose)
      grid.image.data.fill(0)
      grid.needsUpdate = true
      const dark = sample(pose)
      grid.image.data.set(positions)
      grid.needsUpdate = true
      return lit.map((x, i) => +(x - dark[i]).toFixed(2))
    }
    const result = {
      wall: measure([6, 10, 16, -Math.PI / 2, 0]),
      sidewalk: measure([12.8, 3 + sidewalk, 19, 0, -Math.atan2(3, 6.2)]),
      road: measure([9, 3 + road, 19, 0, -Math.atan2(3, 7)]),
      upperFloor: measure([6, 56, 16, -Math.PI / 2, 0]),
    }
    v.bloom.enabled = true
    v.resize(1.5)
    // Measure across one continuous wall normal. Projecting fins otherwise
    // put a perpendicular face halfway across the sample.
    v.city.props.visible = false
    window.pose([2, 6, 20, -1.05, 0.03])
    // Subtract the unlit frame so facade seams and dark window frames do
    // not register as discontinuities in the lamp contribution.
    ctx.drawImage(v.renderer.domElement, 0, 0, 960, 540)
    const illuminated = ctx.getImageData(0, 0, 960, 540).data
    grid.image.data.fill(0)
    grid.needsUpdate = true
    window.pose([2, 6, 20, -1.05, 0.03])
    ctx.drawImage(v.renderer.domElement, 0, 0, 960, 540)
    grid.image.data.set(positions)
    grid.needsUpdate = true
    v.city.props.visible = true
    window.pose([2, 6, 20, -1.05, 0.03])
    function steepest(x, y, w, h, vertical) {
      const pixels = ctx.getImageData(x, y, w, h).data
      const means = new Float64Array(vertical ? w : h)
      for (let j = 0; j < h; j++)
        for (let i = 0; i < w; i++)
          means[vertical ? i : j] +=
            (illuminated[((y + j) * 960 + x + i) * 4] - pixels[(j * w + i) * 4]) /
            (vertical ? h : w)
      let jump = 0
      for (let k = 4; k < means.length; k++)
        jump = Math.max(jump, Math.abs(means[k] - means[k - 4]))
      return jump
    }
    return {
      ...result,
      wallJump: steepest(544, 110, 56, 55, true),
      groundJump: steepest(440, 422, 62, 18, false),
    }
  })
  console.log('Street lamp contribution', spill)
  assert.ok(spill.wallJump < 5, 'Abrupt lamp cutoff on the wall')
  assert.ok(spill.groundJump < 3, 'Abrupt lamp cutoff on the pavement')
  for (const surface of ['wall', 'sidewalk', 'road']) {
    assert.ok(spill[surface][0] > 2, surface + ' must receive light with reflections and bloom off')
  }
  assert.ok(spill.sidewalk[0] > spill.sidewalk[2], 'Sidewalk should receive warm light')
  assert.deepEqual(spill.upperFloor, [0, 0, 0], 'Lamp reached beyond its 40 m range')
  await page.screenshot({
    path: 'artifacts/' + (process.env.CAPTURE ?? 'web') + '-lamps.jpg',
    quality: 96,
  })
  await page.evaluate(() => window.view.resize(0.85))
  // Cross the near wall of the first lamp volume. The old exit-face
  // depth test dropped the entire shaft over this patch of paving.
  const beam = await page.evaluate(async () => {
    const { scenery, defaultPreset } = await import('/src/core/config.ts')
    const { setPreset } = await import('/src/render/presets.ts')
    const v = window.view
    const original = scenery.street.lamp_shafts
    const canvas = document.createElement('canvas')
    canvas.width = 960
    canvas.height = 540
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    setPreset(v, defaultPreset)
    function sample(z, strength) {
      scenery.street.lamp_shafts = strength
      window.pose([7.1, 1.95, z, -2.36, -0.35], false)
      ctx.drawImage(v.renderer.domElement, 0, 0, 960, 540)
      const pixels = ctx.getImageData(500, 260, 70, 34).data
      let total = 0
      for (let i = 0; i < pixels.length; i += 4) total += pixels[i]
      return total / (70 * 34)
    }
    try {
      return [8.01, 8.05, 8.35].map((z) => sample(z, 1) - sample(z, 0))
    } finally {
      scenery.street.lamp_shafts = original
      setPreset(v, 0)
    }
  })
  console.log('Shaft contribution across the first lamp boundary', beam)
  assert.ok(Math.min(...beam) > 1, 'Light shaft disappeared over the pavement')
  assert.ok(Math.abs(beam[1] - beam[0]) < 2, 'Pavement popped on entering the lamp volume')
  const poses = [
    [7, 3.4, -18, -0.85, -0.47],
    [1, 3.4, 8, -0.25, -0.21],
    [-7, 3.4, -8, 0.55, -0.36],
  ]
  for (const [i, p] of poses.entries()) {
    await page.evaluate((p) => window.pose(p), p)
    await page.screenshot({
      path: 'artifacts/' + (process.env.CAPTURE ?? 'web') + '-curb' + i + '.jpg',
      quality: 95,
    })
  }
  // Pan a single HDR emitter through the right edge with weather and traffic isolated.
  for (const scale of [0.85, 1.5]) {
    const edge = await page.evaluate(async (scale) => {
      const { Mesh, MeshBasicMaterial, SphereGeometry } = await import('/tests/fixtures/three.mjs')
      const v = window.view
      v.resize(scale)
      const lamp = new Mesh(
        new SphereGeometry(0.28, 32, 24),
        new MeshBasicMaterial({ color: 0xffffff }),
      )
      lamp.material.color.multiplyScalar(8)
      lamp.position.set(0, 3.4, -20)
      lamp.layers.set(1)
      v.scene.add(lamp)
      v.camera.layers.set(1)
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      const { width, height } = v.renderer.domElement
      const focal = height / (2 * Math.tan((v.camera.fov * Math.PI) / 360))
      const values = []
      for (let x = -Math.round(height * 0.04); x <= Math.round(height * 0.1); x++) {
        window.pose([0, 3.4, 0, Math.atan((width / 2 + x) / focal), 0])
        ctx.drawImage(v.renderer.domElement, width - 34, height / 2 - 16, 20, 32, 0, 0, 20, 32)
        const data = ctx.getImageData(0, 0, 20, 32).data
        let sum = 0
        for (let i = 0; i < data.length; i += 4) sum += data[i]
        values.push(+(sum / 640).toFixed(2))
      }
      // Simulate a broken material. The original spike must remain detectable,
      // but the bright-pass texture must bound its contribution to the blur.
      const { peakMagnitude } = await import('/tests/hdr.mjs')
      const { core } = await import('/src/core/config.ts')
      const limit = core.graphics.bloom_peak_limit
      lamp.material.color.setRGB(8192, 4096, 2048)
      window.pose([0, 3.4, 0, 0, 0])
      const raw = peakMagnitude(v.renderer, v.antiAlias.target)
      const bright = peakMagnitude(v.renderer, v.bloom.renderTargetBright)
      if (!(raw > 1000 && bright > limit / 2 && bright <= limit))
        throw Error('Unbounded bloom from synthetic emitter ' + [raw, bright])
      v.camera.layers.set(0)
      v.scene.remove(lamp)
      lamp.geometry.dispose()
      lamp.material.dispose()
      return values
    }, scale)
    const steps = edge.slice(1).map((v, i) => v - edge[i])
    const maxStep = Math.max(...steps.map(Math.abs))
    console.log('Lamp leaving viewport, scale and maximum brightness step', scale, maxStep)
    assert.ok(edge[0] > 150 && edge.at(-1) < 3, 'Light must pass completely out of frame')
    assert.ok(maxStep < 12 && Math.max(...steps) < 2, 'Glow should fade without a flash or cutoff')
  }
  await page.evaluate(() => {
    window.view.resize(1.5)
    window.pose([1, 3.4, 8, -0.25, -0.21])
  })
  await page.screenshot({ path: 'artifacts/street-150.jpg', quality: 96 })
  // Poison the skipped rows with contrasting colours. Neither colour should
  // leak into the image through trilinear filtering or a disturbed puddle.
  const coverage = await page.evaluate(() => {
    const { renderer, city } = window.view
    const mirror = city.mirror
    const old = renderer.getClearColor(window.view.scene.fog.color.clone())
    const alpha = renderer.getClearAlpha()
    const canvas = document.createElement('canvas')
    canvas.width = renderer.domElement.width
    canvas.height = renderer.domElement.height
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    const capture = (pose, fill) => {
      mirror.scissorTest = false
      renderer.setRenderTarget(mirror)
      renderer.setClearColor(fill)
      renderer.clear()
      renderer.setRenderTarget(null)
      renderer.setClearColor(old, alpha)
      window.pose(pose)
      ctx.drawImage(renderer.domElement, 0, 0)
      return ctx.getImageData(0, 0, canvas.width, canvas.height).data
    }
    const results = []
    for (const pose of [
      [0, 2, 0, -0.25, 0.12],
      [42, 2, -69.8, -2.04, 0],
      [0, 2, 0, -0.25, -0.9],
      [0, 2, 0, -0.25, 1.35],
    ]) {
      window.pose(pose)
      const a = capture(pose, 0xff00ff)
      const b = capture(pose, 0x00ff00)
      let changed = 0
      for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 1) changed++
      results.push([city.uniforms.wet.value === 0 ? 0 : mirror.scissor.w / mirror.height, changed])
    }
    return results
  })
  console.log('Mirror height fractions and changed channels', coverage)
  assert.ok(coverage[0][0] > 0 && coverage[0][0] < 1)
  assert.equal(coverage[2][0], 1)
  assert.equal(coverage[3][0], 0)
  for (const [, changed] of coverage) assert.equal(changed, 0)

  // Follow fixed pavement points under the reflected windows. Compare the
  // same frame with window emission disabled only in the mirror pass.
  const reflections = await page.evaluate(() => {
    const v = window.view,
      { walls, uniforms } = v.city
    const canvas = document.createElement('canvas')
    const { width, height } = v.renderer.domElement
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    const points = []
    for (let x = 5; x <= 7; x += 0.1)
      for (let z = 182; z <= 185; z += 0.1)
        points.push(v.camera.position.clone().set(x, v.city.ground.position.y, z))
    const emission = uniforms.windowEmission
    const power = emission.value
    const original = walls.onBeforeRender
    let hide = false
    walls.onBeforeRender = (_renderer, _scene, camera) => {
      emission.value = hide && camera === v.mirror ? 0 : power
    }
    // Bilinear samples of the green channel avoid rounding motion to whole pixels.
    function sample(point, data) {
      const q = point.clone().project(v.camera)
      const x = (q.x + 1) * width * 0.5 - 0.5,
        y = (1 - q.y) * height * 0.5 - 0.5
      const u = x - Math.floor(x),
        w = y - Math.floor(y)
      const offset = 4 * (Math.floor(y) * width + Math.floor(x)) + 1
      const row = (i) => data[i] * (1 - u) + data[i + 4] * u
      return row(offset) * (1 - w) + row(offset + 4 * width) * w
    }
    try {
      return ['turn', 'walk'].map((motion) => {
        const frames = []
        for (let i = -8; i <= 8; i++) {
          const pose = [
            1,
            3.4,
            200 + (motion === 'walk' ? i * 0.015 : 0),
            -0.25 + (motion === 'turn' ? i * 0.002 : 0),
            -0.21,
          ]
          const [off, on] = [true, false].map((disabled) => {
            hide = disabled
            window.pose(pose)
            ctx.drawImage(v.renderer.domElement, 0, 0)
            const data = ctx.getImageData(0, 0, width, height).data
            return points.map((point) => sample(point, data))
          })
          frames.push(on.map((n, j) => n - off[j]))
        }
        const ranges = points.map((_, j) => {
          const levels = frames.map((f) => f[j])
          return Math.max(...levels) - Math.min(...levels)
        })
        return { motion, peak: Math.max(...frames[8]), range: Math.max(...ranges) }
      })
    } finally {
      walls.onBeforeRender = original
      emission.value = power
    }
  })
  console.log('Window reflections', reflections)
  for (const { motion, peak, range } of reflections) {
    assert.ok(peak >= 9, 'Reflected windows lost contrast')
    assert.ok(range < (motion === 'turn' ? 5 : 7), 'Reflected windows shimmer during ' + motion)
  }
  const mist = await page.evaluate(() => {
    const v = window.view
    const canvas = document.createElement('canvas')
    canvas.width = 960
    canvas.height = 540
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    const radius = v.city.uniforms.mistRadius
    const coverage = radius.value
    function capture(pose) {
      window.pose(pose)
      ctx.drawImage(v.renderer.domElement, 0, 0, 960, 540)
    }
    function median(region, blue = false) {
      const data = ctx.getImageData(...region).data
      const values = []
      for (let i = 0; i < data.length; i += 4) {
        values.push(
          blue ? data[i + 2] : 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2],
        )
      }
      return values.sort((a, b) => a - b)[values.length >> 1]
    }

    // At this pitch, rows 290–310 span approximately 60–30 m.
    // Track the road between reflections as the camera moves forward.
    const streetProfile = [8, 4, 0, -4].map((z) => {
      capture([0, 3.4, z, 0, 0])
      const road = [290, 294, 298, 302, 306, 310].map((y) => median([471, y - 2, 18, 5]))
      return { z, sky: median([471, 215, 18, 10]), rise: Math.max(...road) - road[0] }
    })
    function sample() {
      // Keep the sample on asphalt after allocating the eastern footway.
      capture([4, 3.4, -18, -0.85, -0.47])
      const closeBlue = median([415, 407, 241, 105], true)
      capture([0, 3.4, 8, 0, 0])
      const street = median([50, 360, 860, 160])
      const distant = median([354, 312, 333, 43])
      capture([0, 65, 8, 0, 0.25])
      const above = median([400, 120, 160, 60])
      // Look past the new elevated underpass onto the same ground-level junction.
      capture([8, 45, 2, 0, -1.470796])
      const intersection = median([410, 236, 123, 101])
      return { closeBlue, street, distant, above, intersection }
    }
    const on = sample()
    radius.value = 0
    const off = sample()
    radius.value = coverage
    capture([-23, 138, -30, 0, -1.45])
    const roofBlue = median([350, 320, 260, 120], true)
    capture([1, 320, 8, 0.9, -0.3])
    const aurora = median([385, 56, 395, 66])
    return { on, off, streetProfile, roofBlue, aurora }
  })
  console.log('Ground mist', mist)
  // Same camera and vertical FOV as the Godot aerial comparisons.
  assert.ok(Math.abs(mist.on.intersection - 14) < 5, 'Overhead road is too dark or washed out')
  assert.ok(mist.on.intersection > mist.off.intersection + 0.5, 'Mist missing from downward rays')
  assert.ok(mist.roofBlue < 7, 'Rooftop material is too bright')
  assert.ok(
    Math.abs(mist.aurora - 62) < 15,
    'Aurora brightness differs from the high skyline reference',
  )
  for (const { sky, rise } of mist.streetProfile) {
    assert.ok(Math.abs(sky - 77) < 9, 'Low sky between the towers should match Godot')
    assert.ok(rise < 4, 'Ground mist formed a bright band near 40 m')
  }
  // Matched Godot captures measure 6, 8 and 18 on the same 0–255 scales.
  assert.ok(Math.abs(mist.on.closeBlue - 6) <= 4, 'Unlit asphalt should remain near black')
  assert.ok(Math.abs(mist.on.street - 8) < 3)
  assert.ok(Math.abs(mist.on.distant - 18) < 5)
  assert.ok(mist.on.distant > mist.off.distant + 3, 'Low mist should soften the distant road')
  assert.ok(Math.abs(mist.on.above - mist.off.above) < 1, 'Ground mist leaked above its volume')
  await page.evaluate(() => window.view.resize(0.85))
  const heights = await page.evaluate(async () => {
    const { road, sidewalk } = window.surfaces
    const { Raycaster, Vector3 } = await import('/tests/fixtures/three.mjs')
    const { ground, pavement } = window.view.city
    const at = (x, z) =>
      new Raycaster(new Vector3(x, 2, z), new Vector3(0, -1, 0)).intersectObjects([
        ground,
        pavement.tiles,
      ])[0].point.y
    const { laneHalf, onStreet } = await import('/src/core/street-plan.ts')
    // Compare both hands of each bend, plus the two pedestrian links
    // of the same junction. The ray includes the instanced curb geometry.
    for (const [x, z] of [
      [48, 28],
      [23, 48],
      [65.5, 45],
      [65.5, 51],
      [78.5, 45],
      [78.5, 51],
      [45, 65.5],
      [51, 65.5],
      [45, 78.5],
      [51, 78.5],
    ]) {
      const height = at(x, z)
      if (Math.abs(height - (onStreet(x, z) ? road : sidewalk)) > 0.001)
        throw Error(
          'Street map and rendered surface disagree at ' + x + ',' + z + ' height ' + height,
        )
    }
    return [
      [laneHalf - 0.01, 15],
      [laneHalf + 0.01, 15],
      [10.49, 15],
      [10.51, 15],
      [11, 10.49],
      [-11, -11],
      [12, 63.99],
      [12, 64.01],
    ].map(([x, z]) => +at(x, z).toFixed(3))
  })
  assert.deepEqual(heights, [
    road,
    sidewalk,
    sidewalk,
    sidewalk,
    road,
    sidewalk,
    sidewalk,
    sidewalk,
  ])
  const walk = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 480
    c.height = 270
    const ctx = c.getContext('2d', { willReadFrequently: true })
    const light = []
    for (let i = 0; i < 80; i++) {
      window.pose([1, 1.6, 2 - i * 0.045, -0.25, -0.21])
      ctx.drawImage(window.view.renderer.domElement, 0, 0, 480, 270)
      const pixels = ctx.getImageData(0, 145, 480, 125).data
      let sum = 0
      for (let j = 0; j < pixels.length; j += 4) sum += Math.max(0, pixels[j] - pixels[j + 2])
      light.push(sum / 60000)
    }
    return light
  })
  console.log(
    'Walking warm light range',
    Math.min(...walk),
    Math.max(...walk),
    'maximum step',
    Math.max(...walk.slice(1).map((v, i) => Math.abs(v - walk[i]))),
  )
  assert.ok(Math.max(...walk) > 0.4)
  assert.ok(
    Math.max(...walk.slice(1).map((v, i) => Math.abs(v - walk[i]))) < 0.16,
    'lamp reflection jumped during a continuous walk',
  )
  const checks = await page.evaluate(() => {
    const v = window.view,
      gl = v.renderer.getContext()
    const c = document.createElement('canvas')
    c.width = 128
    c.height = 72
    const ctx = c.getContext('2d', { willReadFrequently: true })
    const values = []
    for (const mode of v.antiAlias.supported) {
      for (const taa of [false, true]) {
        v.antiAlias.configure(mode, taa, taa)
        v.resize(taa ? 0.75 : 0.85)
        for (let i = 0; i < 9; i++) window.pose([1, 2, 8 - i * 0.04, -0.25, -0.21])
        ctx.drawImage(v.renderer.domElement, 0, 0, 128, 72)
        const pixels = ctx.getImageData(0, 0, 128, 72).data
        if (pixels[3] < 254) throw Error('Depth leaked into display alpha')
        values.push([
          mode,
          taa,
          gl.getError(),
          pixels.filter((x, i) => i % 4 === 0 && x > 110).length,
        ])
      }
    }
    return values
  })
  console.log(checks)
  // A highlight on a small round fitting used to explode into a screen-wide
  // flash through bloom. Inspect the resolved HDR buffer before tone mapping.
  const highlights = await page.evaluate(async () => {
    const { checkHighlights } = await import('/tests/hdr.mjs')
    const v = window.view
    v.resize(1.5)
    v.antiAlias.configure(4, true, false)
    const target = v.antiAlias.target
    const region = [
      Math.floor(target.width / 2) - 360,
      Math.floor(target.height / 2) - 180,
      720,
      270,
    ]
    const peaks = []
    for (const [x, y, z, pitch] of [
      [-26.5, 2, -6, 0.045],
      [-27, 2.25, 191, 0.08],
    ]) {
      let peak = 0
      for (let i = -15; i <= 15; i++) {
        window.pose([x, y, z, i * 0.001, pitch + i * 0.00075])
        peak = Math.max(peak, checkHighlights(v, 'Cafe at z=' + z + ' step ' + i, region))
      }
      peaks.push(peak)
    }
    return peaks
  })
  console.log('Blue Hour and Kissa HDR peaks', highlights)
  for (const peak of highlights) assert.ok(peak > 1, 'Expected lit cafe signage during turn')
  // Track the same strips on each sign over one pixel of vertical motion.
  // Keep the awning in the depth buffer and isolate the neighbourhood batch.
  const borders = await page.evaluate(() => {
    const v = window.view
    v.resize(1)
    v.antiAlias.configure(4, true, false)
    v.bloom.enabled = false
    const batch = v.scene.getObjectByName('Neighbourhood details')
    batch.layers.enable(1)
    v.camera.layers.set(1)
    const canvas = document.createElement('canvas')
    canvas.width = 960
    canvas.height = 540
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    const results = []
    for (const [name, tag, x, z] of [
      ['Kissa', 2, -26.75, 185.77],
      ['Blue Hour', 1, -26.75, -11.73],
      ['Night Line', 3, 84.25, -85.74],
    ]) {
      const distance = 11
      window.pose([x, 4, z + distance, 0, 0], false)
      const i = Array.from({ length: batch.count }, (_, j) => j).find(
        (j) =>
          batch.details.getX(j) === tag &&
          Math.abs(batch.instanceMatrix.array[j * 16 + 12] - x) < 0.01 &&
          Math.abs(batch.instanceMatrix.array[j * 16 + 14] - z) < 0.2,
      )
      if (i === undefined) throw Error('Missing sign ' + name)
      const m = batch.instanceMatrix.array.subarray(i * 16)
      const center = m[13],
        height = m[5],
        front = m[14] + m[10] / 2
      const samples = [[], []]
      for (let j = 0; j < 10; j++) {
        window.pose([x + 0.2, center + j * 0.004, front + distance, 0, 0], false)
        ctx.drawImage(v.renderer.domElement, 0, 0)
        for (const [edge, side] of [-1, 1].entries()) {
          const y = center + side * height * (0.5 - 18 / 256)
          const point = v.camera.position.clone().set(x, y, front).project(v.camera)
          const data = ctx.getImageData(454, Math.floor((1 - point.y) * 270) - 1, 52, 3).data
          let energy = 0
          for (let k = tag === 3 ? 1 : 0; k < data.length; k += 4) energy += data[k]
          samples[edge].push(energy / 52)
        }
      }
      for (const levels of samples)
        results.push({ name, min: Math.min(...levels), max: Math.max(...levels) })
    }
    return results
  })
  console.log('Sign border brightness', borders)
  for (const { name, min, max } of borders) {
    assert.ok(
      min > 210 && min > 0.75 * max,
      name + ' border vanished or flashed during camera movement',
    )
  }

  assert.deepEqual(errors, [])
  for (const [, , error, bright] of checks) {
    assert.equal(error, 0)
    assert.ok(bright > 10 && bright < 450)
  }
} finally {
  await browser.close()
}
