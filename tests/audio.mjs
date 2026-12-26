import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (['warning', 'error'].includes(m.type())) errors.push(m.text())
  })
  await page.route('**/fixture.html', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<button>Start</button>' }),
  )
  await page.goto('http://localhost:5181/fixture.html')
  await page.evaluate(async () => {
    const { Sound } = await import('/src/audio/sound.ts')
    window.expectedCues = (await import('/src/audio/synth.ts')).cues
    const { Game } = await import('/src/core/game.ts')
    window.actions = (await import('/src/core/actions.ts')).actions
    const sound = (window.sound = new Sound()),
      g = (window.g = new Game()),
      mix = (window.mix = {
        music: 0.5,
        sfx: 0.5,
        loop: true,
        rain: true,
        ambience: false,
        ambienceVolume: 0.5,
      })
    window.update = () => sound.update(g, true, mix)
    document.querySelector('button').onclick = () => {
      sound.start(mix)
      const analyser = sound.ctx.createAnalyser()
      sound.effectsBus.connect(analyser)
      sound.ambienceBus.connect(analyser)
      const data = new Float32Array(analyser.fftSize)
      window.peak = () => {
        analyser.getFloatTimeDomainData(data)
        return Math.max(...data)
      }
    }
  })
  await page.click('button')
  await page.waitForFunction(
    () =>
      sound.jet &&
      sound.wind &&
      sound.buffers.size === expectedCues.length &&
      expectedCues.every((cue) => sound.buffers.has(cue)) &&
      sound.music.current.currentTime > 0,
    null,
    { timeout: 5000 },
  )
  assert.ok(
    await page.evaluate(
      () =>
        sound.music.current.loop &&
        Math.abs(sound.music.current.volume - 0.02) < 1e-9 &&
        sound.effectsBus.gain.value === 1 &&
        peak() === 0,
    ),
  )
  // The time mix ducks the music and adds a heartbeat. Disabling the mix leaves no tail.
  await page.evaluate(() => {
    g.tool = ''
    g.key(actions.overclock)
    for (let i = 0; i < 60; i++) g.tick(1 / 60)
    update()
  })
  await page.waitForFunction(() => peak() > 0.015 && sound.music.current.volume < 0.01, null, {
    timeout: 2500,
  })
  await page.evaluate(() => {
    g.key(actions.overclock)
    for (let i = 0; i < 180; i++) g.tick(1 / 60)
    update()
  })
  await page.waitForFunction(
    () => peak() < 0.0001 && Math.abs(sound.music.current.volume - 0.02) < 1e-9,
    null,
    { timeout: 2500 },
  )
  // Both scan transitions are audible, then leave the headset quiet.
  for (let i = 0; i < 2; i++) {
    await page.evaluate(() => {
      g.key(actions.spectral)
      update()
    })
    await page.waitForFunction(() => peak() > 0.006, null, { timeout: 1500 })
    await page.waitForFunction(() => peak() < 0.0001, null, { timeout: 2200 })
  }
  // Interrupt a scan before its delayed echoes and verify that pause silences the entire gesture.
  await page.evaluate(() => {
    for (let i = 0; i < 4; i++) {
      g.key(actions.spectral)
      update()
    }
    sound.update(g, false, mix)
  })
  await page.waitForTimeout(300)
  assert.ok(await page.evaluate(() => peak() < 0.0001))
  // Keep the well open across pause and mute. Only a collapse should play the release.
  await page.evaluate(() => {
    g.key(actions.gravity_well)
    for (let i = 0; i < 60; i++) g.powers.tick(1 / 60, 1 / 60)
    update()
  })
  await page.waitForFunction(() => peak() > 0.012)
  await page.evaluate(() => sound.update(g, false, mix))
  await page.waitForFunction(() => peak() < 0.0001)
  await page.evaluate(() => update())
  await page.waitForFunction(() => peak() > 0.012)
  await page.evaluate(() => {
    mix.sfxEnabled = false
    update()
  })
  await page.waitForFunction(() => peak() < 0.0001)
  await page.evaluate(() => {
    mix.sfxEnabled = true
    update()
    g.key(actions.gravity_well)
    update()
  })
  await page.waitForFunction(() => peak() > 0.035)
  await page.waitForFunction(() => peak() < 0.0001)
  await page.evaluate(() => {
    g.powers.reset()
    update()
  })
  for (const kind of ['pickup', 'explosion', 'jet', 'wind']) {
    await page.evaluate((kind) => {
      if (kind === 'explosion') g.cues.push('Explosion')
      if (kind === 'pickup') g.cues.push('Collectible')
      if (kind === 'jet') g.thrustTime = 0.2
      if (kind === 'wind') g.velocity.y = -45
      update()
    }, kind)
    await page.waitForFunction(() => peak() > 0.025, null, { timeout: 2000 })
    await page.evaluate(() => {
      g.thrustTime = 0
      g.velocity.y = 0
      update()
    })
    await page.waitForFunction(() => peak() < 0.0001, null, { timeout: 2000 })
  }
  await page.evaluate(() => {
    mix.loop = false
    update()
    window.first = sound.music.current
    first.currentTime = first.duration - 1.4
    window.timer = setInterval(update, 16)
  })
  await page.waitForFunction(
    () => sound.music.next.currentTime > 0 && first.volume < 0.019 && first.volume > 0,
    null,
    { timeout: 3000 },
  )
  await page.waitForFunction(
    () =>
      sound.music.current !== first &&
      Math.abs(sound.music.current.volume - 0.02) < 1e-9 &&
      sound.effectsBus.gain.value === 1,
    null,
    { timeout: 4000 },
  )
  await page.evaluate(() => {
    clearInterval(timer)
    mix.ambience = true
    update()
  })
  await page.waitForFunction(() => peak() > 0.001)
  await page.evaluate(() => {
    mix.sfx = 0
    update()
  })
  await page.waitForFunction(() => sound.effectsBus.gain.value < 0.0001 && peak() > 0.001)
  await page.evaluate(() => {
    mix.ambienceVolume = 0
    mix.sfx = 0.5
    update()
  })
  await page.waitForFunction(() => peak() < 0.0001)
  await page.evaluate(() => {
    g.cues.push('Collectible')
    update()
  })
  await page.waitForFunction(() => peak() > 0.025)
  const protectedSamples = await page.evaluate(async () => {
    const { protectPeaks } = await import('/src/audio/levels.ts')
    const ctx = new OfflineAudioContext(1, 128, 44100)
    const source = ctx.createBufferSource()
    source.buffer = ctx.createBuffer(1, 128, 44100)
    source.buffer.getChannelData(0).set([0, 0.25, -0.5, 2, -4])
    protectPeaks(ctx, source).connect(ctx.destination)
    source.start()
    return Array.from((await ctx.startRendering()).getChannelData(0).slice(0, 5))
  })
  assert.deepEqual(protectedSamples.slice(0, 3), [0, 0.25, -0.5])
  assert.ok(protectedSamples[3] > 0.8 && protectedSamples[3] < 1)
  assert.equal(protectedSamples[4], -protectedSamples[3])
  const steps = await page.evaluate(async () => {
    const { Sound } = await import('/src/audio/sound.ts')
    const { audio } = await import('/src/core/config.ts')
    const player = audio.sfx.player
    const volume = player.footstep_volume
    async function render(wet, level) {
      const ctx = new OfflineAudioContext(2, 8820, 44100)
      const scene = new Sound()
      scene.effectsBus = ctx.createGain()
      scene.effectsBus.connect(ctx.destination)
      scene.ambienceBus = ctx.createGain()
      scene.ctx = ctx
      scene.ambience(ctx)
      player.footstep_volume = level
      scene.step(122, wet)
      return Math.max(...(await ctx.startRendering()).getChannelData(0).map(Math.abs))
    }
    try {
      return [await render(0, volume), await render(1, volume), await render(1, 0)]
    } finally {
      player.footstep_volume = volume
    }
  })
  console.log('Dry, wet and muted footstep peaks', steps)
  assert.ok(steps.slice(0, 2).every((peak) => peak > 0.001 && peak < 0.05))
  assert.equal(steps[2], 0)
  // Isolate the close rain taps from the continuous rain and city sounds.
  const drops = await page.evaluate(async () => {
    const { rainDrops } = await import('/src/audio/atmosphere.ts')
    const { audio } = await import('/src/core/config.ts')
    const ctx = new OfflineAudioContext(2, 44100 * 13, 44100)
    const filter = ctx.createBiquadFilter()
    filter.frequency.value = audio.sfx.player.open_cutoff_hz
    filter.connect(ctx.destination)
    rainDrops(ctx, filter)
    const result = await ctx.startRendering()
    return [0, 1].map((channel) => {
      const data = result.getChannelData(channel)
      return Math.sqrt(data.reduce((sum, v) => sum + v * v, 0) / data.length)
    })
  })
  console.log('Close rain tap RMS', drops)
  assert.ok(
    drops.every((level) => level > 0 && level < 0.0005),
    'Close rain taps should leave quiet gaps',
  )
  // Compare identical rain patterns with and without the steady noise.
  const rain = await page.evaluate(async () => {
    const { Sound } = await import('/src/audio/sound.ts')
    const { defaults, applySettings } = await import('/src/ui/preferences.ts')
    async function render(rainNoiseVolume) {
      const ctx = new OfflineAudioContext(2, 44100 * 3, 44100)
      const scene = new Sound()
      scene.ctx = ctx
      scene.effectsBus = ctx.createGain()
      scene.ambienceBus = ctx.createGain()
      scene.ambienceBus.connect(ctx.destination)
      const mix = { ...defaults, rainNoiseVolume, rain: true, spatial: false }
      applySettings(mix)
      scene.update(g, true, mix)
      return (await ctx.startRendering()).getChannelData(0).subarray(88200)
    }
    try {
      const taps = await render(0)
      const rms = (data) => Math.sqrt(data.reduce((sum, v) => sum + v * v, 0) / data.length)
      const hiss = (data) => rms(data.map((v, i) => v - taps[i]))
      const full = await render(1)
      const normal = await render(defaults.rainNoiseVolume)
      return { full: rms(full), normal: rms(normal), ratio: hiss(normal) / hiss(full) }
    } finally {
      applySettings(defaults)
    }
  })
  console.log('Rain RMS and steady noise gain', rain)
  assert.ok(Math.abs(rain.ratio - 0.12) < 0.001 && rain.normal < 0.0015)
  const levels = await page.evaluate(async () => {
    const { Sound } = await import('/src/audio/sound.ts')
    const { defaults } = await import('/src/ui/preferences.ts')
    const ctx = new OfflineAudioContext(2, 44100 * 9, 44100)
    const scene = new Sound()
    scene.ctx = ctx
    scene.effectsBus = ctx.createGain()
    scene.effectsBus.connect(ctx.destination)
    scene.ambienceBus = ctx.createGain()
    scene.ambienceBus.connect(ctx.destination)
    const view = {
      camera: { position: { y: 1.95 } },
      weather: { rain: 0 },
      sheltered: false,
      city: { uniforms: { flash: { value: 0 } } },
    }
    scene.update(g, true, { ...defaults, spatial: false }, view)
    view.camera.position.y = 60
    scene.atmosphere.update(view, 2)
    view.sheltered = true
    scene.atmosphere.update(view, 4)
    view.city.uniforms.flash.value = 1
    scene.atmosphere.update(view, 6)
    scene.atmosphere.update(view, 6.1)
    const result = await ctx.startRendering()
    return [1.5, 3.5, 5.5, 6.8, 7.46].map((t) => {
      const data = result.getChannelData(0).subarray(t * 44100, (t + 0.25) * 44100)
      return Math.sqrt(data.reduce((s, v) => s + v * v, 0) / data.length)
    })
  })
  const [street, roof, cover, before, roll] = levels
  console.log('RMS at street, roof, shelter, before thunder and during thunder', levels)
  assert.ok(street > 0.001 && street < 0.002 && roof > street && cover < roof)
  assert.ok(roll > before * 1.4)
  // Reverse the listener at a stationary stall, then leave the city. The
  // louder channel must swap sides and both channels must fade to silence.
  const stereo = await page.evaluate(async () => {
    const { Soundscape } = await import('/src/audio/soundscape.ts')
    const ctx = new OfflineAudioContext(2, 7 * 16000, 16000)
    const streets = new Soundscape(ctx, ctx.destination)
    const camera = { position: { x: 0, y: 2, z: 0 }, matrixWorld: { elements: [1, 0, 0] } }
    const city = {
      uniforms: { time: { value: 0 } },
      stalls: [{ x: 3, y: 2, z: 0 }],
      records: [],
      nightlife: { shelters: [], drones: [] },
    }
    const view = {
      camera,
      city,
      mist: { outlets: [] },
      effects: { rain: { visible: false } },
      weather: { rain: 0 },
    }
    streets.update(view, 0)
    camera.matrixWorld.elements[0] = -1
    streets.update(view, 1)
    streets.update(undefined, 2)
    // An upstairs waltz in isolation. Turn, wait for bedtime, then fly out of range.
    city.stalls = []
    city.homes = [{ x: 3, y: 2, z: 0, key: 1 << 8 }]
    city.uniforms.interiorStrength = { value: 1 }
    city.uniforms.nightCycle = { value: 300 }
    streets.update(view, 3)
    camera.matrixWorld.elements[0] = 1
    streets.update(view, 4)
    city.uniforms.time.value = 240
    streets.update(view, 5)
    city.uniforms.time.value = 0
    camera.position.y = 50
    streets.update(view, 6)
    const rendered = await ctx.startRendering()
    return [0, 1].map((channel) =>
      [0, 1, 2, 3, 4, 5, 6].map((second) => {
        const data = rendered
          .getChannelData(channel)
          .subarray(second * 16000 + 9600, (second + 1) * 16000)
        return Math.sqrt(data.reduce((s, v) => s + v * v, 0) / data.length)
      }),
    )
  })
  assert.ok(stereo[1][0] > 0.003 && stereo[0][0] < 0.0001)
  assert.ok(stereo[0][1] > 0.003 && stereo[1][1] < 0.0001)
  assert.ok(stereo.every((c) => c[2] < 0.0001))
  assert.ok(stereo[0][3] > 0.001 && stereo[1][3] < 0.0001)
  assert.ok(stereo[1][4] > 0.001 && stereo[0][4] < 0.0001)
  assert.ok(stereo.every((c) => c[5] < 0.0001 && c[6] < 0.0001))
  assert.deepEqual(errors, [])
  console.log('Audio output, fades, track handoff and effects mute passed')
} finally {
  await browser.close()
}
