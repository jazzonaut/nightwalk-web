import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  const texture = Promise.withResolvers()
  await page.route('**/puddle.png', async (route) => {
    await texture.promise
    await route.continue()
  })
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5181', {
    waitUntil: 'domcontentloaded',
  })
  await page.locator('#boot.live').waitFor({ state: 'attached' })
  const canvas = await page.locator('body > canvas').elementHandle()
  const recovery = page.locator('#graphics-recovery')
  async function recover() {
    const extension = await canvas.evaluateHandle((c) =>
      c.getContext('webgl2').getExtension('WEBGL_lose_context'),
    )
    await extension.evaluate((ext) => ext.loseContext())
    await recovery.waitFor({ timeout: 3000 })
    await page.keyboard.press('Escape')
    assert.ok(await recovery.isVisible())
    await extension.evaluate((ext) => ext.restoreContext())
    await recovery.waitFor({ state: 'hidden' })
  }
  await recover()
  texture.resolve()
  await page.getByRole('button', { name: 'New game', exact: true }).click()
  await page.getByRole('button', { name: 'Start game', exact: true }).click()
  await page.locator('#hud').waitFor()
  await page.locator('#power .lit').first().waitFor({ state: 'attached' })
  assert.ok(await page.locator('#points').isHidden())
  for (let i = 0; i < 2; i++) {
    await recover()
    // Sample the actual game canvas before the browser clears the drawing buffer.
    await page.waitForFunction((c) => {
      const ctx = document.createElement('canvas').getContext('2d')
      ctx.drawImage(c, 0, 0, 32, 18)
      const rgb = ctx.getImageData(0, 0, 32, 18).data.filter((_, i) => i % 4 !== 3)
      return Math.max(...rgb) - Math.min(...rgb) > 40
    }, canvas)
    assert.ok(await page.locator('#hud').isVisible())
    assert.ok(await page.locator('main').isHidden())
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
