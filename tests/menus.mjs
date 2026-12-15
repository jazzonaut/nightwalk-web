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
  await click('Enter')
  await capture('new')
  await page.keyboard.press('Escape')
  await click('Settings')
  await capture('settings')
  await page.getByLabel('Music Enabled').uncheck()
  await click('Gameplay')
  await page.getByLabel('Show Game Modes').check()
  await click('Back')
  await click('Enter')
  await click('Resonance')
  await capture('modes')
  await click('Back')
  await click('Settings')
  await click('Reset all')
  assert.ok(await page.getByLabel('Music Enabled').isChecked())
  await click('Gameplay')
  assert.ok(!(await page.getByLabel('Show Game Modes').isChecked()))
  for (const [width, height] of [
    [960, 540],
    [375, 667],
    [1280, 720],
  ]) {
    await page.setViewportSize({ width, height })
    for (const tab of ['Audio', 'Controls', 'Gameplay', 'Graphics']) {
      await click(tab)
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
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
