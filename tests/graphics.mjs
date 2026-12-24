import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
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
  await page.evaluate(async () => {
    const { Game } = await import('/src/core/game.ts')
    const { View } = await import('/src/render/view.ts')
    const g = new Game(0),
      view = new View()
    view.resize(1)
    const { checkHighlights } = await import('/tests/hdr.mjs')
    window.checkHighlights = (label) => checkHighlights(view, label)
    window.rain = view.effects.rain
    const { setPreset } = await import('/src/render/presets.ts')
    window.lookCount = (await import('/src/core/config.ts')).presets.length
    window.preset = (i) => setPreset(view, i)
    // A level camera places the horizon exactly between the two center rows.
    // Use the median change across columns to reject isolated windows and spires.
    window.horizon = () => {
      const row = document.createElement('canvas')
      row.width = 960
      row.height = 10
      const ctx = row.getContext('2d', { willReadFrequently: true })
      const jumps = []
      const rain = window.rain.visible
      window.rain.visible = false
      for (let i = 0; i < window.lookCount; i++) {
        window.preset(i)
        window.frame([0, 260, 0, -0.25, 0, 4])
        ctx.drawImage(view.renderer.domElement, 0, -265)
        const pixels = ctx.getImageData(0, 0, row.width, row.height).data
        let peak = 0
        for (let y = 1; y < row.height; y++) {
          for (let c = 0; c < 3; c++) {
            const changes = []
            for (let x = 0; x < row.width; x++) {
              const k = (y * row.width + x) * 4 + c
              changes.push(pixels[k] - pixels[k - 4 * row.width])
            }
            changes.sort((a, b) => a - b)
            peak = Math.max(peak, Math.abs(changes[row.width / 2]))
          }
        }
        jumps.push(peak)
      }
      window.preset(0)
      window.rain.visible = rain
      return jumps
    }
    window.activateRoof = () => {
      const { walls, props } = view.city
      const matrixVersions = () => [
        walls.instanceMatrix.version,
        props.instanceMatrix.version,
        view.mist.mesh.instanceMatrix.version,
      ]
      const before = matrixVersions()
      const blocks = Array.from(g.world.cells.values()).flatMap((cell) => cell.blocks)
      const { id } = blocks.find((block) => !block.roof)
      g.climbed.add(id)
      view.draw(g, 0, 4, 'game', true)
      const active = Array.from({ length: walls.count }, (_, i) => walls.instanceColor.getY(i))
      return {
        before,
        after: matrixVersions(),
        active: active.filter(Boolean).length,
        expected: blocks.filter((block) => block.id === id).length,
      }
    }
    window.frame = ([x, y, z, yaw, pitch, time], wet = true) => {
      g.position.set(x, y - g.eyeHeight, z)
      g.yaw = yaw
      g.pitch = pitch
      g.world.update(g.position)
      view.draw(g, 0, time, 'game', wet)
      const surface = document.createElement('canvas')
      surface.width = 240
      surface.height = 135
      const ctx = surface.getContext('2d')
      ctx.drawImage(view.renderer.domElement, 0, 0, 240, 135)
      const data = ctx.getImageData(0, 0, 240, 135).data
      window.pixels = data
      window.pavement = data.slice(240 * 92 * 4)
      const mean = [0, 0, 0]
      for (let i = 0; i < data.length; i += 4)
        for (let j = 0; j < 3; j++) mean[j] += data[i + j] / (data.length / 4)
      return mean.map(Math.round)
    }
    // Check the local GLBs in the same street and roof views as the catalog.
    await Promise.all([view.city.furnishings.ready, view.pedestriansReady])
    // Compare the gap at the vanishing point with the distant facades
    // flanking it. Stay above the road and below moving air traffic.
    const stripCanvas = document.createElement('canvas')
    stripCanvas.width = 38
    stripCanvas.height = 9
    const stripContext = stripCanvas.getContext('2d', { willReadFrequently: true })
    for (const pose of [
      [0, 2, 4, Math.PI, 0.08, 5],
      [48, 3.4, 0, Math.PI, 0.08, 5],
    ]) {
      window.frame(pose)
      stripContext.drawImage(view.renderer.domElement, -461, -286)
      const medianBlue = (x) => {
        const pixels = stripContext.getImageData(x - 3, 0, 7, 9).data
        const blue = pixels.filter((_, i) => i % 4 === 2).sort()
        return blue[blue.length >> 1]
      }
      const gap = medianBlue(19),
        sides = (medianBlue(5) + medianBlue(33)) / 2
      if (Math.abs(gap - sides) > 8)
        throw Error('Street horizon seam at ' + pose + ': ' + gap + ' vs ' + sides)
    }
    // Shade a dark facade along a single ray so windows, signs and surface
    // colours cannot mask a reversal in the brightness of the air itself.
    const T = await import('/tests/fixtures/three.mjs')
    const camera = new T.OrthographicCamera()
    camera.position.set(0, 6, 0)
    const sky = view.city.sky.material
    // Each pixel advances 20 m. Amplify the linear output before byte
    // quantization and tolerate a one-step rounding change per channel.
    const samples = 24
    const strip = new T.WebGLRenderTarget(samples, 1, { depthBuffer: false })
    const probe = new T.Mesh(
      new T.PlaneGeometry(2, 2),
      new T.ShaderMaterial({
        uniforms: sky.uniforms,
        vertexShader: `varying vec3 P;
      void main(){
        P=cameraPosition+normalize(vec3(1.,.08,0.))*uv.x*480.;
        gl_Position=vec4(position.xy,0.,1.);
      }`,
        fragmentShader:
          sky.fragmentShader.slice(0, sky.fragmentShader.lastIndexOf('void main()')) +
          'void main(){gl_FragColor=vec4(fog(vec3(.002,.003,.009))*5.,1.);}',
      }),
    )
    probe.frustumCulled = false
    const pixels = new Uint8Array(samples * 4)
    for (const z of [0, -144]) {
      const game = new Game(0)
      game.position.z = z
      game.world.update(game.position)
      view.draw(game, 0, 4, 'game', false)
      view.renderer.setRenderTarget(strip)
      view.renderer.render(probe, camera)
      view.renderer.readRenderTargetPixels(strip, 0, 0, samples, 1, pixels)
      view.renderer.setRenderTarget(null)
      const brightness = Array.from(
        { length: samples },
        (_, i) => pixels[i * 4] + 2 * pixels[i * 4 + 1] + pixels[i * 4 + 2],
      )
      if (
        brightness.at(-1) <= brightness[0] ||
        brightness.some((v, i) => v + 4 < Math.max(...brightness.slice(0, i)))
      )
        throw Error('Street haze brightness reversed (z = ' + z + '): ' + brightness)
    }
    strip.dispose()
    probe.material.dispose()
    probe.geometry.dispose()
    // A grazing view of a rooftop louvre used to produce an isolated HDR
    // spike as the edge crossed a multisample pixel. Inspect it before bloom.
    for (const yaw of [-17.531, -17.53, -17.529]) {
      window.frame([14.34977965, 72.6, -61.4, yaw, 0.62, 4], false)
      checkHighlights(view, 'Rooftop trim at yaw ' + yaw)
    }
    // At deck height, MSAA coverage can extend past the rail. A few
    // overbright samples here previously lit up the entire bloom pass.
    for (const [x, z, yaw, heights] of [
      [-90, -165, 1.25, [9.07, 9.09, 9.1]],
      [90, -139, -1.26, [7.945, 7.955]],
      [400, -139, -1.26, [8.965, 8.975]],
    ]) {
      for (const y of heights) {
        window.frame([x, y, z, yaw, -0.083, 5])
        checkHighlights(view, 'Bridge at ' + [x, y, z])
      }
    }
    const { scenery, sceneryEditor } = await import('/src/core/config.ts')
    // Measure the people alone. The umbrella is a separate part above the crown.
    for (const [name, height] of [
      ['walker', scenery.interiors.staff_height],
      ['stroller', scenery.interiors.staff_height],
      ['commuter', 1.72],
      ['promenade', 1.72],
      ['passenger', 1.72],
      ['platform', 1.72],
      ['cyclist', 1.85],
      ['cleaner', 1.89],
    ]) {
      const mesh = view.scene.getObjectByName(name)
      if (!mesh) throw Error('Missing pedestrian ' + name)
      const { position, _rig } = mesh.geometry.attributes
      let sole = Infinity,
        crown = -Infinity,
        canopy = Infinity
      for (let i = 0; i < position.count; i++) {
        const y = position.getY(i)
        if ((name === 'walker' || name === 'stroller') && _rig.getX(i) >= 3) {
          if (_rig.getX(i) === 7) continue // Optional knit cap
          if (_rig.getX(i) >= 4) canopy = Math.min(canopy, y)
          continue
        }
        sole = Math.min(sole, y)
        crown = Math.max(crown, y)
      }
      if (Math.abs(sole) > 0.01 || Math.abs(crown - height) > 0.01 || canopy < crown + 0.05)
        throw Error('Pedestrian scale or ground contact failed for ' + name)
    }
    // Exercise the narrow eyelids at close range and through the pavement pass.
    for (const pose of [
      [11.635, 1.944, 27.75, -0.94, -0.499],
      [10.07, 1.71, 28.83, -0.97, -0.23],
    ]) {
      window.frame([...pose, 4])
      if (!view.scene.getObjectByName('passenger').count) throw Error('Missing shelter passenger')
      checkHighlights(view, 'Painted passenger at ' + pose)
    }
    // A negative interpolated lamp weight once poisoned the entire bloom pass.
    for (const name of [
      'Confluence',
      'Island lights',
      'High bridge',
      'Canal headland',
      'Under the arch',
    ]) {
      const pose = sceneryEditor.views[name]
      const rgb = window.frame([...pose, 5])
      checkHighlights(view, name)
      if (rgb.every((v) => v === 0)) throw Error('Invalid waterfront frame at ' + name)
    }
    const step = scenery.visibility.architecture_step
    // A millimetre of sideways motion used to swap the colours of the guard
    // and side panel. Sample their join at full resolution with time held still.
    const side = document.createElement('canvas')
    side.width = 440
    side.height = 276
    const ctx = side.getContext('2d', { willReadFrequently: true })
    let previous
    for (let i = 0; i < 5; i++) {
      window.frame([27.45 + i * 0.001, 9.3, 12.55, -2.18, 0, 4])
      ctx.drawImage(view.renderer.domElement, -260, -132)
      const pixels = ctx.getImageData(0, 0, side.width, side.height).data
      if (previous) {
        const jumps = pixels.filter((v, k) => Math.abs(v - previous[k]) > 16).length
        if (jumps > pixels.length * 0.003) throw Error('Balcony side flicker: ' + jumps)
      }
      previous = pixels
    }
    // A sub-millimetre step across x=0 used to swap entire balconies.
    // Repeat with a buffered batch refresh exactly at the boundary.
    for (const refresh of [false, true]) {
      const pose = (x) => window.frame([x, 140, 1, -0.7, 0, 4], false)
      pose(-3 * step)
      if (refresh) pose(-step)
      pose(-0.0001)
      const before = window.pixels
      const version = view.city.props.instanceMatrix.version
      pose(0.0001)
      if ((view.city.props.instanceMatrix.version !== version) !== refresh)
        throw Error('Unexpected facade upload at the world boundary')
      const jumps = window.pixels.filter((v, i) => Math.abs(v - before[i]) > 12).length
      if (jumps > before.length * 0.003) throw Error('Facade discontinuity at x=0: ' + jumps)
    }

    for (const [name, pose] of [
      ['Noodle service', [25.5, 2.4, 22.05, 1.57, -0.15, 4]],
      ['bin', [...sceneryEditor.views['Recycling point'], 4]],
      ['parcels', [...sceneryEditor.views.Deliveries, 4]],
      ['sacks', [...sceneryEditor.views['Service entrance'], 4]],
      ['vending', [...sceneryEditor.views['Vending machine'], 4]],
      ['cooling', [...sceneryEditor.views['Cooling fans'], 4]],
      ['shelter', [...sceneryEditor.views['Transit shelter'], 4]],
      ['kiosk', [...sceneryEditor.views['Holographic kiosk'], 4]],
      ['cabinet', [...sceneryEditor.views['Electrical cabinet'], 4]],
      ['dish', [...sceneryEditor.views['Service roof'], 4]],
      ['duct', [-63, 131, 19, -1, -0.5, 4]],
    ]) {
      window.frame(pose)
      const model = view.scene.getObjectByName(name)
      if (!model?.count || !model.visible) throw Error('Missing model ' + name)
      const pixels = window.pixels
      model.visible = false
      window.frame(pose)
      model.visible = true
      const changed = pixels.filter((v, i) => Math.abs(v - window.pixels[i]) > 10).length
      if (changed < 300) throw Error('Model did not render ' + name)
    }
    // Verify switches on the rendered image as well as on the shader inputs.
    const { core, presets } = await import('/src/core/config.ts')
    const gfx = core.graphics
    const pose = [0, 2, 10, -0.14, 0.16, 4]
    const capture = () => {
      window.frame(pose)
      return window.pixels
    }
    const sum = (pixels, edge = false) =>
      pixels.reduce((total, v, i) => {
        const x = (i >> 2) % 240,
          y = Math.floor(i / 960)
        return (
          total + (i % 4 !== 3 && (!edge || ((x < 28 || x >= 212) && (y < 20 || y >= 115))) ? v : 0)
        )
      }, 0)
    // The reduced shader must only run when all three effects are switched off.
    const mist = gfx.ground_mist_enabled
    const shadows = gfx.city_shadows.enabled
    for (const [fog, shade, mirror] of [
      [false, false, false],
      [true, false, false],
      [false, false, false],
      [false, true, false],
      [false, false, false],
      [false, false, true],
    ]) {
      gfx.ground_mist_enabled = fog
      gfx.city_shadows.enabled = shade
      window.frame(pose, mirror)
      for (const surface of [view.city.walls, view.city.ground]) {
        const reduced = !!surface.material.defines.NO_MIST_SHADOWS_OR_MIRROR
        if (reduced !== !(fog || shade || mirror))
          throw Error('Wrong street shader after settings change')
      }
    }
    gfx.ground_mist_enabled = mist
    gfx.city_shadows.enabled = shadows
    const original = capture()
    // Replay one resolved frame with different colours in the unused border.
    // No display pixel should depend on stale data, even during a sprint.
    const { renderer, composer } = view
    const savedClear = renderer.getClearColor(view.scene.fog.color.clone())
    const savedAlpha = renderer.getClearAlpha()
    const replay = (clear) => {
      renderer.setClearColor(clear, 1)
      for (const target of [composer.readBuffer, composer.writeBuffer]) {
        target.scissorTest = false
        renderer.setRenderTarget(target)
        renderer.clear()
      }
      renderer.setRenderTarget(null)
      composer.render(0)
      const gl = renderer.getContext()
      const width = gl.drawingBufferWidth,
        height = gl.drawingBufferHeight
      const frame = new Uint8Array(width * height * 4)
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, frame)
      return frame
    }
    for (const fxaa of [false, true]) {
      view.antiAlias.fxaa.enabled = fxaa
      for (const speed of [0, 1]) {
        view.grade.uniforms.speed.value = speed
        const a = replay(0xff0000)
        const b = replay(0x00ff00)
        if (
          (!composer.readBuffer.scissorTest && !composer.writeBuffer.scissorTest) ||
          a.some((v, i) => v !== b[i])
        )
          throw Error('Display scissor failed with FXAA ' + fxaa + ' and speed ' + speed)
      }
    }
    view.grade.uniforms.speed.value = 0
    view.antiAlias.fxaa.enabled = gfx.fxaa
    renderer.setClearColor(savedClear, savedAlpha)
    const defaultStrength = gfx.muted_neon_strength
    gfx.muted_neon_strength = 0
    window.preset(0)
    const vivid = capture()
    const chroma = (pixels) => {
      let total = 0
      for (let i = 0; i < pixels.length; i += 4) {
        const [r, g, b] = [pixels[i], pixels[i + 1], pixels[i + 2]]
        total += Math.max(r, g, b) - Math.min(r, g, b)
      }
      return total
    }
    if (chroma(vivid) <= chroma(original)) throw Error('Muted Neon did not reduce street chroma')
    gfx.muted_neon_strength = defaultStrength
    window.preset(0)
    if (chroma(capture()) !== chroma(original)) throw Error('Muted Neon did not restore the scene')
    view.bloom.enabled = false
    const noBloom = capture()
    view.bloom.enabled = true
    if (sum(original) <= sum(noBloom)) throw Error('Missing bloom around highlights')
    // Without depth effects the composer reads the scene or TAA history directly.
    const { scenery: lighting } = await import('/src/core/config.ts')
    const shafts = lighting.street.lamp_shafts
    lighting.street.lamp_shafts = 0
    const contact = gfx.city_shadows.contact_strength
    gfx.city_shadows.contact_strength = 0
    for (const temporal of [false, true]) {
      view.antiAlias.configure(gfx.msaa, gfx.fxaa, temporal)
      if (view.antiAlias.input.enabled) throw Error('Redundant scene copy')
      for (const enabled of [false, true]) {
        view.bloom.enabled = enabled
        view.antiAlias.reset()
        const direct = capture()
        view.antiAlias.reset()
        view.antiAlias.input.enabled = true
        const copied = capture()
        view.antiAlias.input.enabled = false
        if (Math.abs(sum(direct) - sum(copied)) > sum(copied) * 0.001)
          throw Error(
            'HDR bypass changed brightness with TAA ' + temporal + ' and bloom ' + enabled,
          )
      }
    }
    gfx.city_shadows.contact_strength = contact
    lighting.street.lamp_shafts = shafts
    view.antiAlias.configure(gfx.msaa, gfx.fxaa, gfx.taa)
    gfx.vignette_enabled = true
    window.preset(0)
    const ratio = sum(capture(), true) / sum(original, true)
    if (ratio < 0.2 || ratio > 0.98) throw Error('Lost vignette edge detail: ' + ratio)
    gfx.vignette_enabled = false
    gfx.color_grading_enabled = false
    window.preset(0)
    const grade = view.grade.uniforms
    if (grade.grading.value !== 0 || grade.saturation.value !== 1 || grade.contrast.value !== 1)
      throw Error('Grading switch left a colour transform enabled')
    gfx.color_grading_enabled = true
    for (const [i, p] of presets.entries()) {
      window.preset(i)
      const expected = i === 0 ? core.weather.rain_intensity : p.rain_intensity
      if (
        window.rain.geometry.instanceCount !==
        Math.floor(core.weather.rain_particle_count * expected)
      )
        throw Error('Rain density mismatch: ' + p.name)
    }
    window.preset(0)
    const u = view.city.uniforms
    window.frame(pose)
    const soaked = u.baseWetness.value
    window.frame([...pose.slice(0, 5), core.weather.cycle_seconds * 0.7])
    if (u.baseWetness.value >= soaked || u.rainContact.value.lengthSq() !== 0)
      throw Error('Pavement failed to dry')
    window.rain.visible = false
    window.frame(pose, true)
    if (window.rain.visible || u.rainContact.value.lengthSq() !== 0)
      throw Error('Mirror enabled hidden rain')
    window.rain.visible = true
    window.frame(pose)
    if (u.rainContact.value.lengthSq() === 0) throw Error('Missing rain impacts')
    // Hold camera and time fixed to catch stale uniforms and cached geometry.
    for (const [group, key, value, camera, clock = 4, wet = false] of [
      ['blocks', 'masonry_detail', 0, 'Warehouse sign'],
      ['blocks', 'runoff_strength', 0, 'Rain chain', 29],
      ['blocks', 'cloud_cover', 0, 'Cloud layer', 63],
      // Compare the previous timetable while the slower boat is leaving its berth.
      ['blocks', 'ferry_seconds', 72, 'Night Line pier', 14],
      ['blocks', 'terrace_chance', 0, 'Roof terrace'],
      ['blocks', 'night_cycle_seconds', 600, 'Last orders', 130.5],
      ['blocks', 'crown_height', 7, 'Market clock'],
      ['blocks', 'square_lighting', 0, 'Civic square'],
      ['blocks', 'residential_warmth', 0, 'Court windows'],
      ['blocks', 'garden_chance', 0, 'Roof garden'],
      ['blocks', 'delivery_chance', 0, 'Courier flight', 24.65],
      ['street', 'pedestrian_chance', 0, 'Crosswalk'],
      ['street', 'pedestrian_chance', 0, 'Waiting for transit'],
      ['street', 'shop_spill', 0, 'Record shop'],
      ['street', 'lamp_shafts', 0, 'Street canyon'],
      ['street', 'steam_strength', 0, 'Street steam'],
      ['street', 'vent_chance', 0, 'Wall vent', 8],
      ['street', 'splash_strength', 0, 'Rain rings'],
      ['street', 'ripple_strength', 0, 'Rain rings', 4, true],
      ['blocks', 'stall_chance', 0, 'Noodle counter'],
      ['blocks', 'counter_light', 0, 'Noodle counter'],
      ['blocks', 'counter_light', 0, 'Noodle counter', 4, true],
      ['blocks', 'district_strength', 0, 'Ember Market'],
      ['blocks', 'cable_chance', 0, 'Market cables'],
      ['blocks', 'train_speed', 6, 'Night express'],
      ['blocks', 'beam_strength', 0, 'Light beams'],
      ['blocks', 'fan_speed', 0, 'Cooling fans'],
      ['blocks', 'balcony_chance', 0, 'Laundry'],
      ['facades', 'market_housing', 0, 'Laundry'],
      ['blocks', 'cladding_strength', 0, 'Ribbed metal'],
      ['blocks', 'window_recess', 0, 'Window reveals'],
      ['interiors', 'shopkeeper_chance', 0, 'Late shift'],
      ['hologram', 'radius', 1.1, 'Holographic kiosk'],
      ['model_scale', 'vending', 2.5, 'Vending machine'],
      ['facades', 'steel', '#ff4422', 'Balconies'],
      ['shops', 'bay_width', 6, 'Shopfronts'],
      ['interiors', 'interior_strength', 0, 'Apartments'],
      ['interiors', 'resident_chance', 0, 'Apartments'],
      ['interiors', 'activity_speed', 0, 'Apartments'],
      ['interiors', 'shop_depth', 0, 'Record shop'],
      ['interiors', 'sign_brightness', 0, 'Pharmacy'],
      ['interiors', 'sign_speed', 0, 'Ramen bar'],
      ['interiors', 'sign_chance', 0, 'Pharmacy'],
      ['street', 'clutter_chance', 0, 'Recycling point'],
      ['street', 'decal_strength', 0, 'Gutter'],
      ['street', 'surface_wear', 0, 'Gutter'],
      ['visibility', 'fade_start_fraction', 0.01, 'Above the avenue'],
    ]) {
      const pose = [...sceneryEditor.views[camera], clock]
      const original = scenery[group][key]
      window.frame(pose, wet)
      const before = window.pixels
      scenery[group][key] = value
      view.city.refreshScenery(group, key)
      window.frame(pose, wet)
      const changed = before.filter((v, i) => Math.abs(v - window.pixels[i]) > 10).length
      scenery[group][key] = original
      view.city.refreshScenery(group, key)
      if (changed < 20) throw Error('No visible change to ' + key)
    }
  })
  const jumps = await page.evaluate(() => window.horizon())
  console.log('Horizon peak row changes', jumps)
  assert.ok(
    jumps.every((jump) => jump <= 1),
    'visible seam across the horizon',
  )
  const frames = {}
  for (const [name, pose] of Object.entries({
    horizon: [0, 260, 0, -0.25, 0, 4],
    nativeStreet: [0, 2, 0, -0.25, 0.12, 4],
    nativeSkyline: [0, 260, 0, -0.25, -0.2, 4],
    nativeSky: [0, 300, 0, -0.25, 0.75, 4],
    aurora: [0, 350, 0, -0.25, 0.41, 4],
    cloudflash: [0, 350, 0, 0.2, 0.41, 23.08],
    glyphs: [36.75, 26.727, -10.686, 0, 0, 4],
    billboard: [-27.75, 83.75, 4.36, 0, 0, 4],
    corner: [48, 2, 31, 2.58, 0.18, 4],
    crossing: [0, 2, 0, -0.785, 0, 4],
    avenue: [0, 2, 10, -0.14, 0.16, 4],
    alley: [47.2, 2.4, -29.934, -0.4, 0, 4],
    skyline: [0, 158, 0, -0.22, -0.16, 4],
    storm: [0, 158, 0, -0.22, -0.16, 23.22],
    district: [0, 260, 0, 0, -0.21, 23.22],
    high: [0, 362, 0, -0.75, -1.28, 4],
    above: [0, 302, 0, -0.75, -1.28, 4],
  })) {
    const color = await page.evaluate((pose) => window.frame(pose), pose)
    frames[name] = color
    if (name === 'alley') {
      // The amber noodle shop fills the right edge. Check the street and
      // shop separately so warm lanterns cannot mask a shift in the street.
      frames.alley = await page.evaluate(() => {
        const image = window.pixels
        const mean = (left, top, right, bottom) => {
          const rgb = [0, 0, 0]
          for (let y = top; y < bottom; y++)
            for (let x = left; x < right; x++)
              for (let c = 0; c < 3; c++) rgb[c] += image[(y * 240 + x) * 4 + c]
          return rgb.map((sum) => sum / ((right - left) * (bottom - top)))
        }
        const [r, g, b] = mean(192, 45, 240, 101)
        if (!(r > 90 && r > g * 1.2 && g > b)) throw Error('Missing amber noodle shop')
        return mean(0, 0, 180, 135)
      })
    }
    const peak = await page.evaluate((name) => window.checkHighlights(name), name)
    console.log(name, color, 'HDR peak', peak)
    assert.deepEqual(errors, [])
    await page.screenshot({
      path: 'artifacts/' + (process.env.CAPTURE ?? 'current') + '-' + name + '.jpg',
      quality: 95,
    })
  }
  // Isolate the reflection pass with the same eye, clock and weather in both frames.
  const difference = await page.evaluate(() => {
    function compare(pose) {
      window.frame(pose, true)
      const wet = window.pavement
      window.frame(pose, false)
      return (
        wet.reduce((sum, value, i) => sum + Math.abs(value - window.pavement[i]), 0) / wet.length
      )
    }
    return [compare([0, 2, 10, -0.14, 0.16, 4]), compare([0, 90, 0, -0.14, -1.25, 4])]
  })
  console.log('Reflection change at street level and above fade range', difference)
  assert.ok(difference[0] > 0.8 && difference[1] < 0.1, 'check reflection pass and altitude fade')
  assert.deepEqual(errors, [])
  const weather = await page.evaluate(() => {
    const pose = [0, 350, 0, -0.25, 0.41, 4]
    window.frame(pose, false)
    const rainy = window.pixels
    window.rain.visible = false
    window.frame(pose, false)
    const dry = window.pixels
    pose[5] = 12
    window.frame(pose, false)
    const later = window.pixels
    const changed = (a, b) => a.reduce((count, value, i) => count + Number(value !== b[i]), 0)
    return { rain: changed(rainy, dry), sky: changed(dry, later) }
  })
  console.log('Changed color channels', weather)
  assert.ok(weather.rain > 20 && weather.sky > 500, 'weather must affect the rendered sky')
  assert.deepEqual(errors, [])
  // Broad bounds flag lost fog, blown highlights or a missing lightning pass.
  for (const [name, [r, g, b]] of Object.entries(frames)) {
    if (name === 'cloudflash') {
      assert.ok(
        b > g && g > r && b > frames.aurora[2] + 20 && b < 155,
        'cloud flash lost its blue falloff',
      )
      continue
    }
    if (name === 'glyphs') {
      assert.ok(g > r * 1.55 && b > r * 1.55 && g > 32, 'cyan glyphs missing')
      continue
    }
    if (name === 'corner') {
      assert.ok(b > r && b > g && r > 15 && b < 90, 'lamp corner lost its warm highlights')
      continue
    }
    assert.ok(b > r * 1.5 && b > g * 1.35 && b > 30 && b < 100, name + ' lost the night palette')
  }
  const looks = await page.evaluate(() => {
    const colors = []
    window.rain.visible = true
    for (let i = 0; i <= window.lookCount; i++) {
      window.preset(i % window.lookCount)
      colors.push(window.frame([1, 3, 8, -0.25, 0.12, 4]))
    }
    return colors
  })
  console.log('Visual presets', looks)
  assert.deepEqual(looks[0], looks.at(-1))
  assert.equal(new Set(looks.map((rgb) => rgb.join(','))).size, looks.length - 1)
  const roof = await page.evaluate(() => {
    window.frame([0, 2, 0, -0.25, 0.12, 4])
    return window.activateRoof()
  })
  assert.ok(roof.active > 0)
  assert.equal(roof.active, roof.expected)
  assert.deepEqual(roof.after, roof.before, 'activating a roof rebuilt static instances')
  assert.deepEqual(errors, [])
  assert.ok(frames.storm[0] > frames.skyline[0] + 4, 'lightning should lift the skyline')
} finally {
  await browser.close()
}
