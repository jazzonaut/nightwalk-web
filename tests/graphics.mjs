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
    window.rain = view.effects.rain
    const { setPreset } = await import('/src/render/presets.ts')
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
      for (let i = 0; i < 9; i++) {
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
      g.p.set(x, y - g.eyeHeight, z)
      g.yaw = yaw
      g.pitch = pitch
      g.world.update(g.p)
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
    await view.city.furnishings.ready
    // A grazing view of a rooftop louvre used to produce an isolated HDR
    // spike as the edge crossed a multisample pixel. Inspect it before bloom.
    const target = view.aa.target
    const hdr = new Uint16Array(target.width * target.height * 4)
    for (const yaw of [-17.531, -17.53, -17.529]) {
      window.frame([14.34977965, 72.6, -61.4, yaw, 0.62, 4], false)
      view.renderer.readRenderTargetPixels(target, 0, 0, target.width, target.height, hdr)
      // Positive binary16 values are ordered by bits. 0x5000 is 32, well
      // above the brightest intentional light in this fixed view.
      if (hdr.some((bits) => bits >= 0x5000 && bits < 0x8000))
        throw Error('Rooftop trim produced an HDR flash at yaw ' + yaw)
    }
    const { scenery, sceneryEditor } = await import('/src/core/config.ts')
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
      ['bin', [...sceneryEditor.views['Recycling point'], 4]],
      ['parcels', [...sceneryEditor.views.Deliveries, 4]],
      ['sacks', [...sceneryEditor.views['Service entrance'], 4]],
      ['vending', [10.4, 2.35, 18.1, -1.06, -0.17, 4]],
      ['cooling', [25.2, 202.4, 33, -0.85, -0.48, 4]],
      ['shelter', [5.4, 3.52, 30.3, -1.06, -0.19, 4]],
      ['kiosk', [29, 2.87, 6.7, 0.55 - Math.PI, -0.18, 4]],
      ['cabinet', [34.6, 2.18, 10.3, -2.54, -0.17, 4]],
      ['dish', [21.1, 202.3, 33.4, -0.64, -0.44, 4]],
      ['duct', [32.6, 202, 28.1, 0.75, -0.5, 4]],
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
    // Hold camera and time fixed to catch stale uniforms and cached geometry.
    for (const [group, key, value, camera, clock = 4, wet = false] of [
      ['blocks', 'garden_chance', 0, 'Roof garden'],
      ['blocks', 'delivery_chance', 0, 'Courier flight', 24.65],
      ['street', 'pedestrian_chance', 0, 'Crosswalk'],
      ['street', 'pedestrian_chance', 0, 'Waiting for transit'],
      ['street', 'steam_strength', 0, 'Street steam'],
      ['street', 'vent_chance', 0, 'Wall vent', 8],
      ['street', 'splash_strength', 0, 'Rain rings'],
      ['street', 'ripple_strength', 0, 'Rain rings', 4, true],
      ['blocks', 'stall_chance', 0, 'Noodle counter'],
      ['blocks', 'district_strength', 0, 'Ember Market'],
      ['blocks', 'cable_chance', 0, 'Market cables'],
      ['blocks', 'train_speed', 6, 'Night express'],
      ['blocks', 'beam_strength', 0, 'Light beams'],
      ['blocks', 'fan_speed', 0, 'Cooling fans'],
      ['blocks', 'balcony_chance', 0, 'Laundry'],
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
    glyphs: [48, 27.988, 25, Math.PI / 2, 0, 4],
    billboard: [21.75, 63.125, 47, 0, 0, 4],
    corner: [48, 2, 31, 2.58, 0.18, 4],
    crossing: [0, 2, 0, -0.785, 0, 4],
    avenue: [0, 2, 10, -0.14, 0.16, 4],
    alley: [48, 3, -10, 0.05, 0.04, 4],
    skyline: [0, 158, 0, -0.22, -0.16, 4],
    storm: [0, 158, 0, -0.22, -0.16, 23.22],
    district: [0, 260, 0, 0, -0.21, 23.22],
    high: [0, 362, 0, -0.75, -1.28, 4],
    above: [0, 302, 0, -0.75, -1.28, 4],
  })) {
    const color = await page.evaluate((pose) => window.frame(pose), pose)
    frames[name] = color
    console.log(name, color)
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
    for (let i = 0; i <= 9; i++) {
      window.preset(i % 9)
      colors.push(window.frame([1, 3, 8, -0.25, 0.12, 4]))
    }
    return colors
  })
  console.log('Visual presets', looks)
  assert.deepEqual(looks[0], looks[9])
  assert.equal(new Set(looks.map((rgb) => rgb.join(','))).size, 9)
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
