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
    const { Sound } = await import('/src/audio.ts')
    const { Game } = await import('/src/core/game.ts')
    const sound = (window.sound = new Sound()),
      g = (window.g = new Game()),
      mix = (window.mix = { music: 0.3, sfx: 1, loop: true, rain: true, ambience: false })
    window.update = () => sound.update(g, true, mix)
    document.querySelector('button').onclick = () => {
      sound.start(mix)
      const analyser = sound.ctx.createAnalyser()
      sound.bus.connect(analyser)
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
      sound.jet && sound.wind && sound.buffers.size === 7 && sound.music.current.currentTime > 0,
    null,
    { timeout: 5000 },
  )
  assert.ok(
    await page.evaluate(
      () => sound.music.current.loop && sound.music.current.volume === 0.3 && peak() === 0,
    ),
  )
  for (const kind of ['pickup', 'jet', 'wind']) {
    await page.evaluate((kind) => {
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
    () => sound.music.next.currentTime > 0 && first.volume < 0.29 && first.volume > 0,
    null,
    { timeout: 3000 },
  )
  await page.waitForFunction(
    () => sound.music.current !== first && sound.music.current.volume === 0.3,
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
  await page.waitForFunction(() => peak() < 0.0001)
  // Reverse the listener at a stationary stall, then leave the city. The
  // louder channel must swap sides and both channels must fade to silence.
  const stereo = await page.evaluate(async () => {
    const { Soundscape } = await import('/src/audio/soundscape.ts')
    const ctx = new OfflineAudioContext(2, 48000, 16000)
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
    const rendered = await ctx.startRendering()
    return [0, 1].map((channel) =>
      [0, 1, 2].map((second) => {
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
  assert.deepEqual(errors, [])
  console.log('Audio output, fades, track handoff and effects mute passed')
} finally {
  await browser.close()
}
