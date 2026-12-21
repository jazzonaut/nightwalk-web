import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5181')
  const click = (name) => page.getByRole('button', { name, exact: true }).click({ timeout: 3500 })
  async function capture(name) {
    await page.waitForTimeout(420)
    await page.screenshot({ path: 'artifacts/menu-' + name + '.jpg', quality: 96 })
  }
  await capture('title')
  await click('New game')
  const selected = (name) =>
    page.getByRole('button', { name, exact: true }).getAttribute('aria-pressed')
  assert.equal(await selected('Observer'), 'true')
  assert.equal(await selected('Silence'), 'true')
  await capture('new')
  await click('Architect')
  assert.equal(await selected('Architect'), 'true')
  assert.equal(await selected('Observer'), 'false')
  assert.ok(await page.getByText(/50% rewards/).isVisible())
  await page.keyboard.press('Escape')
  await click('Settings')
  await capture('settings')
  const control = (name) => page.getByLabel(name, { exact: true })
  const loop = control('Loop current song')
  assert.equal(await loop.isChecked(), false)
  await loop.check()
  const jump = (label) => control('Jump to section').selectOption({ label })
  assert.equal(await control('Ambience Volume').inputValue(), '0.5')
  await control('Ambience Volume').fill('0.27')
  await control('Footsteps').fill('0')
  await control('Rain hiss').fill('0')
  await control('SFX Enabled').uncheck()
  assert.ok(await control('Footsteps').isDisabled())
  assert.ok(await control('Ambience Volume').isEnabled())
  await jump('City sound mix')
  await control('Road & air traffic').fill('0.35')
  await control('Spatial city sounds').uncheck()
  assert.ok(await control('Waterfront').isDisabled())
  await control('Spatial city sounds').check()
  assert.equal(await control('Road & air traffic').inputValue(), '0.35')
  await page.getByLabel('Music Enabled').uncheck()
  await click('Gameplay')
  await control('Road traffic').fill('0.5')
  await control('Chase distance').fill('6.5')
  await control('Use mph').check()
  assert.ok(await control('Camera bob').isChecked())
  await control('Camera bob').uncheck()
  const bulletEffects = ['Bullet rain effects', 'Bullet time audio']
  for (const label of bulletEffects) {
    assert.ok(await control(label).isChecked())
    await control(label).uncheck()
  }
  await control('Vehicle prompts').uncheck()
  await capture('vehicles')
  await page.getByLabel('Compare game modes').check()
  await click('Back')
  await click('New game')
  assert.equal(await selected('Observer'), 'true')
  await click('Blacklist')
  assert.equal(await selected('Blacklist'), 'true')
  assert.match(await page.locator('fieldset p').first().innerText(), /Silence .*Blacklist/s)
  await page.getByRole('button', { name: 'Deploy', exact: true }).waitFor()
  assert.equal(await selected('Observer'), 'true')
  await click('Architect')
  assert.match(await page.getByRole('group', { name: 'Difficulty' }).innerText(), /2× score/)
  await click('Training')
  assert.equal(await selected('Architect'), 'true')
  await click('Back')
  assert.equal(await selected('Architect'), 'true')
  await click('Observer')
  await capture('modes')
  for (const [width, height] of [
    [1280, 720],
    [960, 540],
    [800, 450],
    [375, 667],
  ]) {
    await page.setViewportSize({ width, height })
    const launch = await page.locator('.launch').boundingBox()
    assert.ok(launch.y + launch.height <= height, 'Launch options at ' + width)
  }
  await page.setViewportSize({ width: 1280, height: 720 })
  await click('Silence')
  assert.equal(await selected('Observer'), 'true')
  await click('Blacklist')
  await page.reload()
  await click('New game')
  assert.equal(await selected('Blacklist'), 'true')
  await click('Training')
  await click('Back')
  assert.equal(await selected('Blacklist'), 'true')
  await click('Back')
  await click('Settings')
  await page.reload()
  await click('Settings')
  assert.equal(await control('Road & air traffic').inputValue(), '0.35')
  assert.equal(await control('Ambience Volume').inputValue(), '0.27')
  assert.equal(await loop.isChecked(), true)
  assert.equal(await control('Rain hiss').inputValue(), '0')
  await click('Reset audio')
  assert.equal(await loop.isChecked(), false)
  assert.equal(await control('Music Volume').inputValue(), '0.3')
  assert.equal(await control('Footsteps').inputValue(), '0.4')
  assert.equal(await control('Rain hiss').inputValue(), '0.12')
  for (const name of ['SFX Volume', 'Ambience Volume'])
    assert.equal(await control(name).inputValue(), '0.5')
  assert.ok(await control('SFX Enabled').isChecked())
  assert.equal(await control('Road & air traffic').inputValue(), '1')
  await control('Ambience Volume').fill('0')
  await click('Gameplay')
  assert.equal(await control('Chase distance').inputValue(), '6.5')
  assert.equal(await control('Road traffic').inputValue(), '0.5')
  assert.ok(await control('Use mph').isChecked())
  assert.ok(!(await control('Camera bob').isChecked()))
  for (const label of bulletEffects) assert.ok(!(await control(label).isChecked()))
  assert.ok(!(await control('Vehicle prompts').isChecked()))
  await click('Reset all')
  assert.equal(await control('Chase distance').inputValue(), '4')
  assert.equal(await control('Road traffic').inputValue(), '1')
  assert.ok(await control('Camera bob').isChecked())
  assert.ok(await control('Vehicle prompts').isChecked())
  for (const label of bulletEffects) assert.ok(await control(label).isChecked())
  await click('Audio')
  assert.equal(await control('Ambience Volume').inputValue(), '0.5')
  assert.equal(await control('Road & air traffic').inputValue(), '1')
  assert.ok(await page.getByLabel('Music Enabled').isChecked())
  await click('Gameplay')
  assert.ok(!(await page.getByLabel('Compare game modes').isChecked()))
  await click('Graphics')
  const performancePreset = control('Performance preset')
  assert.equal(await performancePreset.inputValue(), 'Ultra (default)')
  const originalSamples = await control('Anti-Aliasing').inputValue()
  await performancePreset.selectOption('Very low')
  assert.equal(await control('Resolution Scale').inputValue(), '0.5')
  assert.equal(await control('Anti-Aliasing').inputValue(), '0')
  assert.ok(await control('Shadow strength').isDisabled())
  await page.reload()
  await click('Settings')
  await click('Gameplay')
  assert.equal(await control('Road traffic').inputValue(), '0.25')
  await click('Graphics')
  assert.equal(await performancePreset.inputValue(), 'Very low')
  await performancePreset.selectOption('Low')
  assert.equal(await control('Resolution Scale').inputValue(), '0.75')
  await performancePreset.selectOption('Medium')
  assert.equal(await control('Resolution Scale').inputValue(), '1')
  assert.ok(!(await control('Full city detail').isChecked()))
  await performancePreset.selectOption('High')
  assert.equal(await control('Resolution Scale').inputValue(), '1.25')
  await performancePreset.selectOption('Ultra (default)')
  assert.equal(await control('Resolution Scale').inputValue(), '1.5')
  assert.ok(await control('Full city detail').isChecked())
  assert.equal(await control('Anti-Aliasing').inputValue(), originalSamples)
  assert.ok(await control('Shadow strength').isEnabled())
  await jump('City detail')
  await control('Shadow strength').fill('0.25')
  await control('Windblown debris').uncheck()
  await capture('city-detail')
  await jump('Weather & sky')
  await control('Lightning flashes').uncheck()
  await control('Ground mist').uncheck()
  const scale = page.getByLabel('Resolution Scale', { exact: true })
  assert.equal(await scale.inputValue(), '1.5')
  await scale.fill('1.1')
  assert.equal(await performancePreset.inputValue(), '')
  const msaa = page.getByLabel('Anti-Aliasing', { exact: true })
  const defaultSamples = await msaa.inputValue()
  assert.ok(await page.getByLabel('FXAA', { exact: true }).isChecked())
  assert.ok(!(await page.getByLabel('TAA', { exact: true }).isChecked()))
  const effects = [
    'City Shadows',

    'Color Grading',
    'Chromatic Aberration',
    'Film Grain',
    'Vignette',
  ].map((name) => page.getByLabel(name, { exact: true }))
  const readEffects = () => Promise.all(effects.map((control) => control.isChecked()))
  assert.deepEqual(await readEffects(), [true, true, true, false, false])
  for (const control of effects) await control.click()
  await msaa.selectOption('0')
  await page.getByLabel('FXAA', { exact: true }).uncheck()
  await page.getByLabel('TAA', { exact: true }).check()
  await page.reload()
  await click('Settings')
  await click('Graphics')
  assert.equal(await scale.inputValue(), '1.1')
  assert.equal(await performancePreset.inputValue(), '')
  assert.equal(await msaa.inputValue(), '0')
  assert.ok(!(await page.getByLabel('FXAA', { exact: true }).isChecked()))
  assert.ok(await page.getByLabel('TAA', { exact: true }).isChecked())
  assert.deepEqual(await readEffects(), [false, false, false, true, true])
  assert.ok(await control('Shadow strength').isDisabled())
  assert.equal(await control('Shadow strength').inputValue(), '0.25')
  for (const name of ['Windblown debris', 'Lightning flashes', 'Ground mist'])
    assert.ok(!(await control(name).isChecked()))
  await click('Reset all')
  assert.deepEqual(await readEffects(), [true, true, true, false, false])
  assert.equal(await scale.inputValue(), '1.5')
  assert.equal(await control('Shadow strength').inputValue(), '0.72')
  assert.ok(await control('Windblown debris').isChecked())
  assert.equal(await msaa.inputValue(), defaultSamples)
  await capture('graphics')
  for (const [width, height] of [
    [960, 540],
    [375, 667],
    [1280, 720],
  ]) {
    await page.setViewportSize({ width, height })
    for (const tab of ['Audio', 'Controls', 'Gameplay', 'Graphics']) {
      await click(tab)
      assert.equal(await selected(tab), 'true')
      for (const name of tab === 'Audio' ? ['Reset all', 'Reset audio'] : ['Reset all']) {
        const box = await page.getByRole('button', { name, exact: true }).boundingBox()
        assert.ok(
          box.x >= 0 && box.x + box.width <= width && box.y + box.height <= height,
          name + ' ' + width,
        )
      }
      if (tab !== 'Controls') assert.ok(await control('Jump to section').isVisible())
      if (width === 375 && tab === 'Graphics') await capture('mobile')
      assert.ok(
        await page.evaluate(
          () =>
            document.querySelector('main').scrollWidth <= innerWidth &&
            document.querySelector('article').scrollWidth <=
              document.querySelector('article').clientWidth,
        ),
        tab + ' ' + width,
      )
    }
  }
  await click('Back')
  for (const [width, height] of [
    [375, 667],
    [960, 540],
    [1280, 720],
  ]) {
    await page.setViewportSize({ width, height })
    for (const name of ['New game', 'Back']) {
      assert.ok(await page.evaluate(() => document.querySelector('main').scrollWidth <= innerWidth))
      const button = page.getByRole('button', { name, exact: true })
      const box = await button.boundingBox()
      assert.ok(box.y >= 0 && box.y + box.height <= height, name + ' ' + width)
      await click(name)
    }
  }
  await click('New game')
  await click('Blacklist')
  await click('Architect')
  await click('Deploy')
  await page.locator('#range-hud').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.session-actions strong').filter({ hasText: 'Architect' }).waitFor()
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
