import { openLiveGame } from './live-game.mjs'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } })
  const errors = []
  await page.addInitScript(() => {
    const NativeAudio = window.Audio
    window.songs = []
    window.shots = []
    window.motionVoices = []
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (!this.loop) window.shots.push(this.buffer.duration)
      return start.apply(this, args)
    }
    window.AudioWorkletNode = class extends AudioWorkletNode {
      constructor(...args) {
        super(...args)
        window.motionVoices.push(args[1])
      }
    }
    window.Audio = class extends NativeAudio {
      constructor() {
        super()
        window.songs.push(this)
      }
    }
  })
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.log(e.message)
  })
  page.on('console', (m) => {
    if (m.type() === 'error') {
      errors.push(m.text())
      console.log(m.text())
    }
  })
  await openLiveGame(page)
  async function capture(name) {
    await page.waitForTimeout(900)
    await page.screenshot({ path: 'artifacts/' + name + '.jpg', quality: 92 })
  }
  await capture('title')
  const click = (name) => page.getByRole('button', { name, exact: true }).click({ timeout: 6000 })
  await click('New game')
  await capture('new')
  await click('Explorer')
  await click('Start game')
  await page.locator('#boot').waitFor({ state: 'detached' })
  await page.waitForFunction(
    () => /^FPS: \d+/.test(document.querySelector('#fps').textContent),
    null,
    { timeout: 6000 },
  )
  await capture('street')
  for (const [action, key] of [
    ['forward', 'W'],
    ['left', 'A'],
    ['back', 'S'],
    ['right', 'D'],
    ['flight', 'Tab'],
  ]) {
    assert.equal(
      await page.locator('#hint kbd[data-action=' + action + ']').textContent({ timeout: 3000 }),
      key,
    )
  }
  assert.equal(await page.locator('#power .lit').count(), 8)
  assert.ok(await page.locator('#fuel').isHidden())
  assert.ok(await page.locator('#fps').isHidden())
  assert.ok(
    await page.evaluate(() => window.songs.some((song) => !song.loop && song.currentTime > 0)),
  )
  const timing = await page.evaluate(async () => {
    const frames = []
    for (let i = 0; i < 31; i++)
      frames.push(await new Promise((resolve) => requestAnimationFrame(resolve)))
    const durations = frames
      .slice(1)
      .map((stamp, i) => stamp - frames[i])
      .sort((a, b) => a - b)
    return { median: durations[15], p95: durations[28] }
  })
  console.log('Street frame time (ms)', timing)
  for (const line of ['N07', 'A02', '']) {
    await page.keyboard.press('t')
    await page.waitForFunction(
      (line) => {
        const board = document.querySelector('#transit')
        return line ? !board.hidden && board.textContent.includes(line) : board.hidden
      },
      line,
      { timeout: 3000 },
    )
  }
  const presets = [
    'Original',
    'Clean',
    'Blade Runner',
    'Nightfall',
    'Burning Sky',
    'Synthwave',
    'Cinematic',
    'Downpour',
    'Noir',
    'Long Walk Home',
  ]
  async function selectPreset(n) {
    const current = await page.evaluate(() => JSON.parse(localStorage.getItem('nightwalk')).preset)
    for (let i = 0; i < Math.abs(n - 1 - current); i++)
      await page.keyboard.press(current < n - 1 ? 'ArrowDown' : 'ArrowUp')
    assert.equal(await page.locator('#preset').textContent(), 'Preset: ' + presets[n - 1])
    assert.equal(
      await page.evaluate(() => JSON.parse(localStorage.getItem('nightwalk')).preset),
      n - 1,
    )
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
  }
  assert.equal(
    await page.evaluate(async () => {
      const { presets } = await import('/src/core/config.ts')
      return presets[JSON.parse(localStorage.getItem('nightwalk')).preset].name
    }),
    'Amber stencil',
  )
  await page.keyboard.press('ArrowDown')
  assert.equal(await page.locator('#preset').textContent(), 'Preset: Original')
  await page.keyboard.press('ArrowUp')
  assert.equal(await page.locator('#preset').textContent(), 'Preset: Amber stencil')
  await page.keyboard.press('ArrowDown')
  for (let n = 2; n <= 9; n++) await selectPreset(n)
  await selectPreset(1)
  // Start at the market entrance so moving cars cannot block the audio and pickup check.
  // The viaduct walking test covers the full turn from spawn.
  await page.evaluate(() => {
    const g = window.liveGame
    g.position.set(26.75, 0, 14.5)
    g.yaw = Math.PI
  })
  await page.keyboard.down('w')
  await page.waitForFunction(() => document.querySelector('#score').textContent === '150', null, {
    timeout: 12000,
  })
  await page.keyboard.up('w')
  assert.equal(await page.locator('#popups b').first().textContent(), '+150')
  assert.deepEqual(await page.evaluate(() => window.motionVoices), [
    'nightwalk-motion',
    'nightwalk-motion',
  ])
  assert.ok(await page.evaluate(() => window.shots.some((d) => d >= 0.749 && d <= 0.831)))
  await page.keyboard.press('Tab')
  const look = (dy) =>
    page.evaluate((movementY) => {
      document
        .querySelector('canvas')
        .dispatchEvent(new MouseEvent('mousemove', { movementY, buttons: 1 }))
    }, dy)
  await look(-800)
  await page.keyboard.down('w')
  await page.keyboard.down('Shift')
  await page.waitForTimeout(1800)
  await page.keyboard.up('Shift')
  await page.keyboard.up('w')
  await look(900)
  await capture('flight')
  assert.ok(await page.locator('#fuel').isVisible())
  assert.match(await page.locator('#fuel-value').textContent(), /^\d+%$/)
  assert.match(await page.locator('#mode').textContent(), /Flight/)
  await page.keyboard.press('b')
  await capture('overhead')
  assert.match(await page.locator('#mode').textContent(), /Bird's Eye/)
  await page.keyboard.press('b')
  await page.waitForFunction(
    () => document.querySelector('#mode').textContent.includes('Walk'),
    null,
    { timeout: 4000 },
  )
  await page.keyboard.press('Escape')
  const looks = page.getByLabel('Visual preset', { exact: true })
  await looks.selectOption({ label: 'Deep Indigo' })
  assert.equal(await page.locator('#preset').textContent(), 'Preset: Deep Indigo')
  await looks.selectOption({ label: 'Original' })
  await click('Controls & help')
  assert.ok(await page.locator('.driving-help').evaluate((el) => el.open))
  await page.locator('.actions').getByRole('button', { name: 'Back', exact: true }).click()
  await click('Settings')
  await click('Controls')
  const help = page.locator('.driving-help')
  await help.locator('summary').click()
  assert.match(await help.innerText(), /N07/)
  assert.match(await help.innerText(), /A02/)
  await capture('driving-help')
  await page.locator('.bindings button').first().click()
  await page.keyboard.press('i')
  const forwardKeys = await help.locator('[data-action=KeyW]').allTextContents()
  assert.ok(forwardKeys.length > 0 && forwardKeys.every((key) => key === 'I'))
  await page
    .locator('.bindings label')
    .filter({ hasText: 'Transit guide' })
    .locator('button')
    .click()
  await page.keyboard.press('j')
  await click('Audio')
  await click('Graphics')
  await click('Back')
  await capture('pause')
  assert.match(await page.locator('.session-actions').innerText(), /L Find lift/)
  assert.doesNotMatch(await page.locator('.session-actions').innerText(), /Camera bob/i)
  assert.match(await page.locator('.session-actions').innerText(), /J Transit guide/)
  const resume = await page.getByRole('button', { name: 'Resume' }).boundingBox()
  assert.ok(resume.x + resume.width < page.viewportSize().width / 2)
  assert.ok(resume.height >= 44)
  await click('Main menu')
  await click('City tour')
  await selectPreset(6)
  await selectPreset(10)
  assert.equal(await page.locator('#preset').textContent(), 'Preset: Long Walk Home')
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('nightwalk')).preset), 9)
  await selectPreset(1)
  await selectPreset(6)
  assert.ok(await page.locator('main').isHidden())
  await capture('tour')
  await selectPreset(1)
  await page.keyboard.press('n')
  await click('New game')
  assert.equal(
    await page.getByRole('button', { name: 'Observer' }).getAttribute('aria-pressed'),
    'true',
  )
  await click('Start game')
  await page.waitForSelector('#hud')
  assert.ok(await page.locator('#points').isHidden())
  assert.equal(await page.locator('#hint kbd[data-action=forward]').textContent(), 'I')
  await page.keyboard.press('h')
  await page.locator('#hud').waitFor({ state: 'hidden', timeout: 3000 })
  await page.keyboard.press('h')
  await page.locator('#hud').waitFor({ timeout: 3000 })
  await page.keyboard.press('j')
  await page.waitForFunction(
    () =>
      document.querySelector('#hint kbd[data-action=transit]')?.textContent === 'J' &&
      document.querySelector('#hint').textContent.includes('Find air shuttle'),
    null,
    { timeout: 3000 },
  )
  await page.keyboard.press('j')
  await page.keyboard.press('j')
  await capture('observer')
  assert.equal(await page.locator('#score').textContent(), '')
  for (const [key, name] of [
    ['1', 'Kinesis'],
    ['2', 'Zipline'],
    ['3', 'Spotlight'],
    ['4', 'Rifle'],
    ['0', ''],
  ]) {
    await page.keyboard.press(key)
    await page.waitForFunction(
      (tool) => document.querySelector('#hud .equipment').textContent === tool,
      name,
    )
  }
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('nightwalk')).preset), 0)
  let toolHintStyle
  for (const tool of ['Kinesis', 'Zipline', 'Spotlight', 'Rifle', '']) {
    await page.mouse.wheel(0, 50)
    await page.waitForFunction(
      (name) => document.querySelector('#hud .equipment').textContent === name,
      tool,
    )
    const overlay = tool === 'Rifle' ? '#range-hud' : '#hud'
    const badge = page.locator(overlay + ' .equipment')
    assert.equal(await badge.textContent(), tool)
    assert.equal(await badge.isVisible(), !!tool)
    assert.equal(await page.locator(overlay + ' .crosshair').isVisible(), !!tool)
    assert.equal(await page.locator('#gear').textContent(), '')
    if (tool) {
      const style = await page.locator('#hint').evaluate((el) => {
        const bar = getComputedStyle(el)
        const key = getComputedStyle(el.querySelector('kbd:not([data-action])'))
        const bottom = getComputedStyle(el.parentElement)
        return [
          bar.fontSize,
          bar.gap,
          key.font,
          key.padding,
          key.color,
          key.borderColor,
          bottom.bottom,
          bottom.left,
        ]
      })
      toolHintStyle ??= style
      assert.deepEqual(style, toolHintStyle, tool)
      if (tool === 'Rifle') {
        assert.match(await page.locator('#hint').innerText(), /Fire/)
        assert.doesNotMatch(
          await page
            .locator('#hint kbd')
            .first()
            .evaluate((el) => getComputedStyle(el).fontFamily),
          /monospace/i,
        )
      }
      const box = await badge.boundingBox()
      const hint = await page.locator('#hint').boundingBox()
      assert.ok(box.x > 760 && box.y > 400)
      assert.ok(hint.x + hint.width <= box.x || hint.y + hint.height <= box.y)
    }
  }
  await page.keyboard.press('Escape')
  await page.getByLabel('Visual preset', { exact: true }).selectOption({ label: 'Long Walk Home' })
  await page.reload()
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('nightwalk')).preset), 9)
  await click('Settings')
  await click('Controls')
  assert.equal(await page.locator('.bindings button').first().textContent(), 'I')
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
