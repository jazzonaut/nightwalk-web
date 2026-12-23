// Chrome phone emulation. Pass the production preview URL to exercise installation and offline play.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
const browser = await chromium.launchPersistentContext('', {
  channel: 'chrome',
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
})
try {
  const url = process.argv[2] ?? 'http://localhost:5181/'
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') console.error(m.text())
  })
  const client = await page.context().newCDPSession(page)
  const tap = (name) => page.getByRole('button', { name, exact: true }).tap()
  const capture = (name) =>
    page.screenshot({
      animations: 'disabled',
      path: 'artifacts/mobile-' + name + '.jpg',
      quality: 88,
    })
  if (!process.argv[2])
    await page.route('**/src/main.ts*', async (route) => {
      const response = await route.fetch()
      await route.fulfill({ response, body: (await response.text()) + '\nwindow.getGame=()=>game' })
    })
  await page.goto(url)
  await page.locator('main.title').waitFor()
  if (process.argv[2]) {
    await page.getByText('Ready offline').waitFor()
    await page.waitForFunction(() => navigator.serviceWorker.controller)
    assert.deepEqual((await client.send('Page.getInstallabilityErrors')).installabilityErrors, [])
    await client.send('Network.clearBrowserCache')
    await page.context().setOffline(true)
    await page.reload()
    await page.locator('main.title').waitFor()
    assert.deepEqual(
      await page.evaluate(async () => {
        const response = await fetch('./neon_rooftop_drift_01.mp3', {
          headers: { Range: 'bytes=1-10' },
        })
        return [response.status, (await response.arrayBuffer()).byteLength]
      }),
      [206, 10],
    )
  }
  await capture('title')
  await tap('Fullscreen')
  await page.waitForFunction(() => document.fullscreenElement !== null)
  await tap('Exit fullscreen')
  await tap('New game')
  await capture('new')
  await tap('Start game')
  await page.locator('#boot').waitFor({ state: 'detached', timeout: 60000 })
  await page.locator('#hud').waitFor()
  await capture('play')
  const send = (type, ...touchPoints) =>
    client.send('Input.dispatchTouchEvent', { type, touchPoints })
  const stick = { x: 76, y: 714, id: 1 },
    look = { x: 240, y: 350, id: 2 }
  const before = await page.evaluate(() => window.getGame?.().yaw)
  await send('touchStart', stick, look)
  stick.y -= 45
  look.x += 60
  await send('touchMove', stick, look)
  if (!process.argv[2]) {
    await page.waitForFunction((yaw) => getGame().keys.has('KeyW') && getGame().yaw !== yaw, before)
  }
  await page.locator('#touch small').waitFor({ state: 'hidden', timeout: 4000 })
  await send('touchCancel')
  if (!process.argv[2]) await page.waitForFunction(() => getGame().keys.size === 0)
  await tap('Next tool or zoom out')
  await page.locator('#hud .equipment', { hasText: 'Spotlight' }).waitFor()
  await page.setViewportSize({ width: 844, height: 390 })
  await capture('landscape')
  await tap('Actions')
  await capture('wheel')
  await page.locator('.hub').tap()
  await tap('Pause')
  await capture('pause')
  await tap('Settings')
  await capture('settings')
  await tap('Back')
  await tap('Resume')
  await tap('Pause')
  await tap('Main menu')
  await tap('City tour')
  await tap('End tour')
  await page.locator('main.title').waitFor()
  await tap('New game')
  await tap('Start game')
  await tap('Next tool or zoom out')
  await tap('Next tool or zoom out')
  await tap('Scope')
  await page.locator('#range-hud.scoped').waitFor()
  await capture('scope')
  await tap('Fire')
  await tap('Pause')
  await tap('Controls & help')
  await page.locator('.touch-help').waitFor()
  assert.deepEqual(errors, [])
  console.log('Mobile checks passed')
} finally {
  await browser.close()
}
